import assert from 'node:assert/strict'
import test from 'node:test'
import { createOfflineAuth } from '../src/offlineAuth.js'
import { readReceiptQueue, saveReceiptQueue } from '../src/dashboardApi.js'

function device() {
  let value
  let time = 100000
  const vault = {
    async read() { return { value } },
    async write(record) { value = record.value },
  }
  const open = (origin = 'https://kasir.example') => createOfflineAuth(vault, origin, () => time)
  return { open, advance: ms => { time += ms }, saved: () => value }
}
const user = { id: '1', username: 'kasir', displayName: 'Kasir' }
const pass = 'fixture-password'

test('only enrolled accounts can unlock after logout, for seven days from online login', async () => {
  const phone = device()
  const auth = phone.open()
  await assert.rejects(auth.unlock(user.username, pass))
  const issued = await auth.enroll(user, pass)
  assert.ok(!phone.saved().includes(pass))
  assert.deepEqual(await auth.resume(user), issued)
  await auth.lock()
  assert.equal(await phone.open().resume(user), null)
  await assert.rejects(phone.open('https://other.example').unlock(user.username, pass))
  await assert.rejects(auth.unlock('other', pass))
  await assert.rejects(auth.unlock(user.username, 'wrong'))
  phone.advance(7 * 86400000 - 1)
  assert.deepEqual(await phone.open().unlock(' KASIR ', pass), issued)
  phone.advance(1)
  assert.equal(await auth.resume(user), null)
  await assert.rejects(auth.unlock(user.username, pass))
})

test('lockout persists across restart, is per account and expires', async () => {
  const phone = device()
  const auth = phone.open()
  await auth.enroll(user, pass)
  await auth.enroll({ ...user, id: '2', username: 'kedua' }, pass)
  await auth.lock()
  for (let i = 0; i < 5; ++i) await assert.rejects(auth.unlock('kasir', 'wrong'))
  await assert.rejects(phone.open().unlock('kasir', pass), /15 menit/)
  assert.equal((await auth.unlock('kedua', pass)).account.id, '2')
  phone.advance(900000)
  assert.deepEqual((await auth.unlock('kasir', pass)).account, user)
})

test('a password or username change, revocation and reset retire obsolete grants', async () => {
  const auth = device().open()
  await auth.enroll(user, pass)
  await auth.enroll({ ...user, username: 'baru' }, 'new-test-password')
  await assert.rejects(auth.unlock('kasir', pass))
  await assert.rejects(auth.unlock('baru', pass))
  await auth.rejected('baru', 'typo')
  await auth.unlock('baru', 'new-test-password')
  await auth.rejected('baru', 'new-test-password')
  await assert.rejects(auth.unlock('baru', 'new-test-password'))
  await auth.enroll(user, pass)
  await auth.forget(user.id)
  assert.equal(await auth.resume(user), null)
  await auth.enroll(user, pass)
  await auth.forget()
  await assert.rejects(auth.unlock('kasir', pass))
})

test('one Android cashier never submits or clears another cashier’s pending receipts', () => {
  let data
  const storage = { getItem: () => data, setItem: (_, value) => { data = value } }
  saveReceiptQueue([{ payload: { clientId: 'a' } }], storage, '1')
  assert.deepEqual(readReceiptQueue(storage, '2'), [])
  saveReceiptQueue([{ payload: { clientId: 'b' } }], storage, '2')
  saveReceiptQueue([], storage, '1')
  assert.equal(readReceiptQueue(storage, '2')[0].payload.clientId, 'b')
})
