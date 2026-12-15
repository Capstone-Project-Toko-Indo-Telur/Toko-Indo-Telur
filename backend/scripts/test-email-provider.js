import assert from "node:assert/strict";
import { sendEmailCode } from "../src/services/email.service.js";
process.env.NODE_ENV="development";
process.env.EMAIL_PROVIDER="brevo";
process.env.BREVO_API_KEY="fake-test-key";
process.env.BREVO_FROM_EMAIL="sender@example.test";
process.env.BREVO_FROM_NAME="Toko Indo Telur";
const originalFetch=globalThis.fetch;
const originalTimeout=AbortSignal.timeout;
const message={email:"recipient@example.test",code:"123456",purpose:"reset"};
let passed=0;
try {
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,"https://api.brevo.com/v3/smtp/email");
    assert.equal(options.headers["api-key"],"fake-test-key");
    assert.equal(options.redirect,"error");
    const payload=JSON.parse(options.body);
    assert.match(payload.subject,/Reset Password/);
    assert.match(payload.textContent,/10 menit/);
    return new Response(null,{status:201});
  };
  assert.equal((await sendEmailCode(message)).accepted,true);passed++;
  for(const status of [400,401,429,500]){
    globalThis.fetch=async()=>new Response("sensitive provider body",{status});
    await assert.rejects(sendEmailCode(message),{message:"Pengiriman Brevo gagal"});passed++;
  }
  globalThis.fetch=async()=>{throw Error("network secret")};
  await assert.rejects(sendEmailCode(message),{message:"Pengiriman Brevo gagal"});passed++;
  AbortSignal.timeout=ms=>{assert.equal(ms,15000);return originalTimeout(5)};
  globalThis.fetch=async(_url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
  });
  const keepAlive=setInterval(()=>{},100);
  try{await assert.rejects(sendEmailCode(message),{message:"Pengiriman Brevo gagal"});passed++}finally{clearInterval(keepAlive)}
  for(const key of ["BREVO_API_KEY","BREVO_FROM_EMAIL","BREVO_FROM_NAME"]){
    const value=process.env[key];delete process.env[key];
    globalThis.fetch=()=>{throw Error("must not fetch")};
    await assert.rejects(sendEmailCode(message),{message:"Konfigurasi Brevo tidak lengkap"});
    process.env[key]=value;passed++;
  }
  process.env.NODE_ENV="test";
  await assert.rejects(sendEmailCode(message),/mock/);passed++;
  console.log(passed+" provider checks PASS");
} finally {globalThis.fetch=originalFetch;AbortSignal.timeout=originalTimeout}
