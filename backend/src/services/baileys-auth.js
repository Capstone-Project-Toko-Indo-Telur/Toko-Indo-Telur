import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys";
import { baileysPool as pool } from "../config/database.js";

// A checked-out connection owns the lock until destroyed, never returned idle.
export async function acquireOwner(name, onLost) {
  const client = await pool.connect();
  let released = false, heartbeat, failed = false;
  const lost = () => {
    if (released || failed) return;
    failed = true;
    clearInterval(heartbeat);
    onLost();
  };
  client.on("error", lost);
  client.once("end", lost);
  const release = () => {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    client.release(true);
  };
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(73129, hashtext($1)) AS owned", [name]);
    if (!result.rows[0].owned) {
      release();
      return null;
    }
    heartbeat = setInterval(() => {
      client.query({ text: "SELECT 1", query_timeout: 5000 }).catch(lost);
    }, 15000);
    heartbeat.unref();
    return { client, release };
  } catch (error) {
    release();
    throw error;
  }
}

// Small single-account installations only. One statement atomically commits
// the entire encrypted snapshot; the caller serializes mutations.
export async function postgresAuth(client, session, secret, allowNew) {
  const key = Buffer.from(secret || "", "base64");
  if (key.length !== 32 || key.toString("base64") !== secret) throw Error("invalid_auth_key");
  const aad = Buffer.from("baileys:v1:" + session);
  const { rows } = await client.query("SELECT snapshot FROM baileys_auth WHERE session_id=$1", [session]);
  let creds, records = new Map();
  if (rows.length) {
    const data = rows[0].snapshot;
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0,12));
    decipher.setAAD(aad);
    decipher.setAuthTag(data.subarray(12,28));
    const plain = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    const parsed = JSON.parse(plain.toString(), BufferJSON.reviver);
    creds = parsed.creds;
    records = new Map(parsed.entries);
  } else {
    if (!allowNew) throw Error("missing_session");
    creds = initAuthCreds();
  }
  async function commit(next) {
    const plain = Buffer.from(JSON.stringify({ creds, entries: [...next] }, BufferJSON.replacer));
    if (plain.length > 16 * 1024 * 1024) throw Error("snapshot_limit");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    await client.query(`INSERT INTO baileys_auth(session_id,snapshot) VALUES ($1,$2)
      ON CONFLICT(session_id) DO UPDATE SET snapshot=excluded.snapshot, updated_at=now()`,
      [session, Buffer.concat([iv,cipher.getAuthTag(),body])]);
    records = next;
  }
  const decode = (type, value) => type === "app-state-sync-key"
    ? proto.Message.AppStateSyncKeyData.fromObject(value) : value;
  const keys = {
    async get(type, ids) {
      const result = Object.create(null);
      for (const id of ids) {
        const value = records.get(JSON.stringify([type,id]));
        if (value != null) result[id] = decode(type,value);
      }
      return result;
    },
    async set(data) {
      const next = new Map(records);
      for (const [type, group] of Object.entries(data)) {
        for (const [id,value] of Object.entries(group)) {
          const ref = JSON.stringify([type,id]);
          if (value == null) next.delete(ref);
          else next.set(ref,value);
        }
      }
      await commit(next);
    },
    clear: () => commit(new Map()),
    async *listIds(type) {
      for (const ref of records.keys()) {
        const [kind,id] = JSON.parse(ref);
        if (kind === type) yield id;
      }
    },
    async *list(type) {
      for await (const id of keys.listIds(type)) yield [id,(await keys.get(type,[id]))[id]];
    },
  };
  return { state: { creds, keys }, saveCreds: () => commit(records) };
}

export function trackAuth(auth, report) {
  let tail = Promise.resolve(), failure, sealed = false;
  function run(kind, fn) {
    if (sealed) return Promise.reject(Error("retired_session"));
    const task = tail.then(() => {
      if (failure) throw failure;
      return fn();
    });
    tail = task.then(() => {}, error => {
      if (!failure) {
        failure = error;
        report(kind);
      }
    });
    return task;
  }
  const keys = { ...auth.state.keys };
  for (const method of ["set","clear","get"]) {
    if (keys[method]) keys[method] = (...args) => run("keys." + method, () => auth.state.keys[method](...args));
  }
  return {
    keys,
    save: () => run("creds", auth.saveCreds).catch(() => {}),
    async flush(seal = false) {
      if (seal) sealed = true;
      let current;
      do { current = tail; await current; } while (current !== tail);
      if (failure) throw failure;
    },
  };
}
