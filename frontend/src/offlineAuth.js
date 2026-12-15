import { Capacitor, registerPlugin } from '@capacitor/core'

const lifetime = 7 * 24 * 60 * 60 * 1000
const cooldown = 15 * 60 * 1000
const onlineRequired = 'Masuk online dulu di HP ini. Akses offline berlaku 7 hari sejak login online.'
const denied = 'Username atau password salah, atau akun belum tersedia untuk login offline.'
const normalize = value => value.trim().toLowerCase()

async function derive(password, salt) {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: new Uint8Array(salt),
  }, secret, 256)
  return Array.from(new Uint8Array(bits))
}

async function matches(record, password) {
  const candidate = await derive(password, record.salt)
  return candidate.reduce((diff, byte, i) => diff | (byte ^ record.digest[i]), 0) === 0
}

export function createOfflineAuth(vault, origin, now = Date.now) {
  // Serialize read/modify/write so parallel attempts can't reuse the same retry budget.
  let pending = Promise.resolve()
  function exclusive(action) {
    const task = pending.then(action)
    pending = task.catch(() => {})
    return task
  }
  async function load() {
    const { value } = await vault.read()
    const data = value && JSON.parse(value)
    if (!data || data.origin !== origin) return []
    return data.records.filter(r => r.created <= now() && now() < r.created + lifetime)
  }
  function save(records) {
    return vault.write(records.length ? { value: JSON.stringify({ origin, records }) } : {})
  }
  function activate(records, record) {
    for (const entry of records) entry.active = entry === record
    return save(records)
  }
  function session(record) {
    return { account: record.account, expiresAt: record.created + lifetime }
  }
  return {
    // Call only after the server accepts the password. An offline unlock never renews the lease.
    enroll: (account, password) => exclusive(async () => {
      const { id, username, displayName } = account
      const records = await load().catch(() => [])
      const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      const record = {
        account: { id, username, displayName }, salt, digest: await derive(password, salt),
        created: now(), failures: 0, lockedUntil: 0,
      }
      await activate([...records.filter(r => r.account.id !== id && r.account.username !== username), record], record)
      return session(record)
    }),
    unlock: (username, password) => exclusive(async () => {
      const records = await load()
      const record = records.find(r => r.account.username === normalize(username))
      if (!records.length) throw new Error(onlineRequired)
      if (!record || !password || password.length > 128) throw new Error(denied)
      if (record.lockedUntil > now()) throw new Error('Login offline dikunci sementara. Coba lagi setelah 15 menit.')
      if (!await matches(record, password)) {
        record.failures++
        if (record.failures >= 5) {
          record.lockedUntil = now() + cooldown
          record.failures = 0
        }
        await save(records)
        throw new Error(record.lockedUntil > now() ? 'Terlalu banyak percobaan. Tunggu 15 menit.' : denied)
      }
      record.failures = record.lockedUntil = 0
      await activate(records, record)
      if (now() >= record.created + lifetime) throw new Error(onlineRequired)
      return session(record)
    }),
    lock: () => exclusive(async () => activate(await load(), null)),
    // Neither a cached profile nor an expired grant can reopen the app on its own.
    resume: account => exclusive(async () => {
      const record = (await load()).find(r => r.account.id === account.id && r.account.username === account.username)
      if (!record?.active || record.lockedUntil > now()) return null
      return session(record)
    }),
    forget: id => exclusive(async () => {
      if (id == null) return save([])
      await save((await load()).filter(r => r.account.id !== id))
    }),
    // A typing mistake must not invalidate a different, still valid offline password.
    rejected: (username, password) => exclusive(async () => {
      const records = await load()
      const record = records.find(r => r.account.username === normalize(username))
      if (record && await matches(record, password)) await save(records.filter(r => r !== record))
    }),
  }
}

const origin = import.meta.env?.VITE_ANDROID_API_ORIGIN
export const offlineAuth = Capacitor.getPlatform() === 'android' && origin
  ? createOfflineAuth(registerPlugin('OfflineVault'), origin) : null
