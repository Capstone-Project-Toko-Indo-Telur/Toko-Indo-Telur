import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { baileysPool as pool } from "../src/config/database.js";
import { acquireOwner, postgresAuth, trackAuth } from "../src/services/baileys-auth.js";
import { createInbox } from "../src/services/baileys-queue.js";
import { startBaileysClient as start, stopBaileysClient as stop, resetBaileysRuntimeForTest as reset,
  baileysDiagnostics as status, sendBaileysTextReply as send } from "../src/services/baileys.service.js";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.PGHOST, "127.0.0.1");
assert.match(process.env.PGUSER, /qa/i);
assert.ok(process.env.DOTENV_CONFIG_PATH);
Object.assign(process.env, { WHATSAPP_PROVIDER:"baileys", WHATSAPP_PAIRING:"false",
  WHATSAPP_BAILEYS_AUTH_STORE:"file", WHATSAPP_RECEIVE_ENABLED:"true",
  WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN:"10000", WHATSAPP_BAILEYS_PER_RECIPIENT:"10000",
  CHATBOT_ADMIN_API_KEY:randomUUID() });
const session = randomUUID(), key = randomBytes(32).toString("base64");
const lease = await acquireOwner(session, () => assert.fail("lost lock"));
try {
  const child = spawnSync(process.execPath, ["--input-type=module","-e",
    `import {acquireOwner} from './src/services/baileys-auth.js';
     process.exit(await acquireOwner('${session}',()=>{}) ? 1 : 0)`], { timeout:10000 });
  assert.equal(child.status,0);
  const db = lease.client;
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout=20");
  await assert.rejects(db.query("SELECT pg_sleep(1)"), {code:"57014"});
  await db.query("ROLLBACK");
  await db.query("BEGIN");
  const auth = await postgresAuth(db,session,key,true);
  auth.state.creds.me = { id:"private-fixture" };
  const writer = trackAuth(auth, () => assert.fail("auth failed"));
  await Promise.all(Array.from({length:20},(_,i) => writer.keys.set({session:{[i]:Buffer.from([i])}})));
  await writer.keys.set({"app-state-sync-key":{a:{keyData:Buffer.from([2])}}});
  await writer.save();
  await writer.flush(true);
  const restored = await postgresAuth(db,session,key,false);
  assert.deepEqual(restored.state.creds.noiseKey.private,auth.state.creds.noiseKey.private);
  assert.equal((await Array.fromAsync(restored.state.keys.listIds("session"))).length,20);
  assert.deepEqual((await restored.state.keys.get("session",["3"]))["3"],Buffer.from([3]));
  assert.equal((await restored.state.keys.get("app-state-sync-key",["a"])).a.keyData[0],2);
  await assert.rejects(postgresAuth(db,session,randomBytes(32).toString("base64"),false));
  await assert.rejects(postgresAuth(db,randomUUID(),key,false));
  assert.ok(!(await db.query("SELECT snapshot FROM baileys_auth WHERE session_id=$1",[session])).rows[0].snapshot.includes("private-fixture"));
  await db.query("ROLLBACK");
} finally { lease.release(); }

// Cross-connection recovery in a disposable schema, never a real session.
const schema = "qa_" + randomBytes(10).toString("hex");
await pool.query("CREATE SCHEMA " + schema);
try {
  const first = await acquireOwner(session, () => assert.fail("lost first owner"));
  try {
    await first.client.query("SET search_path TO " + schema);
    await first.client.query("CREATE TABLE baileys_auth (LIKE public.baileys_auth INCLUDING ALL)");
    const fixture = await postgresAuth(first.client,session,key,true);
    fixture.state.creds.me = {id:"test-owner"};
    await fixture.state.keys.set({session:{sample:Buffer.from([42])}});
  } finally { first.release(); }
  const second = await acquireOwner(session, () => assert.fail("lost second owner"));
  try {
    await second.client.query("SET search_path TO " + schema);
    const recovered = await postgresAuth(second.client,session,key,false);
    assert.equal(recovered.state.creds.me.id,"test-owner");
    assert.equal((await recovered.state.keys.get("session",["sample"])).sample[0],42);
    await second.client.query("UPDATE baileys_auth SET snapshot=set_byte(snapshot,0,255-get_byte(snapshot,0))");
    await assert.rejects(postgresAuth(second.client,session,key,false));
  } finally { second.release(); }
} finally { await pool.query("DROP SCHEMA " + schema + " CASCADE"); }

for (const kind of ["keys.set","creds"]) {
  const fail = async () => { throw Error("fixture"); };
  const failures = [];
  const broken = trackAuth({state:{keys:{set:fail}},saveCreds:fail}, k=>failures.push(k));
  if (kind === "creds") await broken.save();
  else await assert.rejects(broken.keys.set({}));
  await assert.rejects(broken.flush());
  assert.deepEqual(failures,[kind]);
}
const queue = createInbox(2,1);
const gate = Promise.withResolvers();
queue.add("one",()=>gate.promise);
queue.add("two",()=>{});
assert.equal(queue.add("three",()=>{}),null);
gate.resolve();
await queue.drain();
assert.equal(queue.depth,0);

let sockets=0, writes=0, ai=0, unavailable=false, failAI=false, maxDepth=0;
const sent=[], claimed=new Set(), recorded=[];
const adapters = {
  loadAuth: async()=>({state:{creds:{},keys:{}},saveCreds:async()=>{writes++;}}),
  createSocket({logger}) {
    sockets++;
    logger.warn({ token:"private-fixture" },"private-fixture");
    return {ev:new EventEmitter(),end(){},async sendMessage(to,{text}) {
      await sleep(1);
      sent.push({to,text});
      return {key:{id:randomUUID()}};
    }};
  },
  messageDeps:{
    async beginOrInspectWebhookDelivery({externalMessageId:id}) {
      if (unavailable) throw Error("db");
      if (claimed.has(id)) return {action:"ignore"};
      claimed.add(id);
      return {action:"process_ai",record:{id,processing_claim_token:"qa"}};
    },
    async requestChatbotRespond({senderId,message}) {
      ai++;
      if (failAI) throw Error("offline");
      await sleep(1);
      return {data:{reply:senderId+"|"+message}};
    },
    saveWebhookAiResult:async()=>({delivery_claim_token:"qa"}),
    markWebhookProcessingFailed:async()=>{},
    recordWebhookDeliveryAttempt:async({deliveryResult})=>recorded.push(deliveryResult.status),
  },
};
const event = (sock,name) => sock.ev.listeners(name)[0];
const close = (sock,code) => event(sock,"connection.update")({connection:"close",lastDisconnect:{error:{output:{statusCode:code}}}});
const open = async () => {
  const before = sockets;
  const all = await Promise.all(Array.from({length:20},()=>start(adapters)));
  assert.equal(new Set(all).size,1);
  assert.equal(sockets,before+1);
  const sock=all[0];
  assert.equal(sock.ev.listenerCount("messages.upsert"),1);
  await event(sock,"connection.update")({connection:"open"});
  return sock;
};
const info = console.info;
console.info = line => {
  assert.ok(!line.includes("private-fixture") && !line.includes("@lid"));
  const row=JSON.parse(line);
  maxDepth=Math.max(maxDepth,row.depth || 0);
};
for (const code of [440,403,411,500,408,428,503,515,undefined]) {
  reset();
  const sock=await open();
  await close(sock,code);
  const terminal=[440,403,411,500].includes(code);
  assert.equal(status().reconnect_attempts,terminal?0:1);
  assert.equal(status().status,code===440?"conflict":terminal?"stopped":"reconnecting");
  if (code===440) assert.equal(await start(adapters),null);
  await stop("SIGTERM");
}
reset();
for (let i = 0; i < 9; i++) {
  const unstable = await open();
  await close(unstable,408);
}
assert.equal(status().last_error, "retry_exhausted");
assert.equal(status().reconnect_attempts, 8);
reset();
let sock=await open();
const msg=(id,i=0)=>({key:{remoteJid:(100+i)+(i%2?"@lid":"@s.whatsapp.net"),id},messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:id}});
const notify=(...messages)=>event(sock,"messages.upsert")({messages,type:"notify"});
unavailable=true;
await notify(msg("recovery"));
assert.equal(ai,0);
assert.equal(sent.length,0);
unavailable=false;
await notify(msg("recovery"),msg("recovery"));
assert.equal(ai,1);
assert.equal(sent.length,1);
failAI=true;
await notify(msg("ai-failure"));
failAI=false;
assert.equal(sent.length,1);
const cpu=process.cpuUsage(), startTime=Date.now(), rss=process.memoryUsage().rss;
let expected=1;
for(let round=0;round<Number(process.env.SOAK_ROUNDS || 100);round++) {
  const n=[2,5,10][round%3];
  sock.ev.emit("creds.update",{});
  await Promise.all(Array.from({length:n},(_,i)=>notify(msg(round+"-"+i,i))));
  expected+=n;
  assert.equal(sent.length,expected);
  assert.equal(ai,expected+1);
  assert.equal(status().queue,0);
  if(round && round % 250 === 0) {
    unavailable=true;
    await notify(msg("fault-"+round));
    unavailable=false;
    assert.equal(sent.length,expected);
  }
  if(round===10) {
    await close(sock,515);
    await sleep(1100);
    sock=await start(adapters);
    await event(sock,"connection.update")({connection:"open"});
  }
}
assert.equal(recorded.length,expected);
assert.ok(recorded.every(x=>x==="sent"));
for(const {to,text} of sent) {
  const [sender,id]=text.split("|");
  assert.equal(to,sender);
  if(id!=="recovery") assert.equal(to,msg(id,Number(id.split("-")[1])).key.remoteJid);
}
process.env.WHATSAPP_BAILEYS_PER_RECIPIENT="1";
assert.equal((await send({to:sent[0].to,text:"limited"})).reason,"baileys_rate_limited");
process.env.WHATSAPP_BAILEYS_SEND_TIMEOUT_MS="20";
sock.sendMessage=()=>new Promise(()=>{});
assert.equal((await send({to:"999@lid",text:"timeout"})).status,"unknown");
await close(sock,401);
assert.equal(await start(adapters),null);
const {app}=await import("../src/server.js");
const http=app.listen(0,"127.0.0.1");
await once(http,"listening");
const base="http://127.0.0.1:"+http.address().port+"/api/";
try {
  const health=(await (await fetch(base+"health")).json()).data;
  assert.equal(health.whatsapp_status,"logged_out");
  assert.equal(health.whatsapp_connected,false);
  const url=base+"chatbot/baileys/diagnostics";
  assert.equal((await fetch(url)).status,401);
  const diag=await (await fetch(url,{headers:{Authorization:"Bearer "+process.env.CHATBOT_ADMIN_API_KEY}})).json();
  assert.equal(diag.data.last_disconnect_code,401);
} finally { http.close(); }
reset();
sock=await open();
const before=sent.length;
const pending=notify(msg("shutdown",88));
await stop("SIGTERM");
await pending;
assert.equal(status().queue,0);
assert.equal(sent.length,before);
console.info=info;
await pool.end();
console.log("PASS",JSON.stringify({expected,ai,writes,sockets,maxDepth,elapsed_ms:Date.now()-startTime,cpu:process.cpuUsage(cpu),rss_delta:process.memoryUsage().rss-rss}));
