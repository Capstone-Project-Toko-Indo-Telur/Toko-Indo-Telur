import assert from 'node:assert/strict'
import test from 'node:test'
import { loginAttempt } from '../src/loginAttempt.js'

const account = { id: '1', username: 'kasir' }
const credentials = { username: 'kasir', password: 'test-only' }
test('login always attempts server before considering an offline grant', async () => {
  let contacted = false
  const result = await loginAttempt({ ...credentials,
    onlineLogin: async () => { contacted = true; return account },
    offlineAuth: { unlock() { assert.fail('offline login must not run') } },
  })
  assert.ok(contacted)
  assert.deepEqual(result, { account })
})
test('transport failure permits an already valid offline grant', async () => {
  const grant = { account, expiresAt: 12345 }
  const result = await loginAttempt({ ...credentials,
    onlineLogin: async () => { throw { offline: true } },
    offlineAuth: { unlock: async () => grant },
  })
  assert.deepEqual(result, { account, grant })
})
test('first offline login reports the server failure as well as the missing grant', async () => {
  await assert.rejects(loginAttempt({ ...credentials,
    onlineLogin: async () => { throw { offline: true } },
    offlineAuth: { unlock: async () => { throw new Error('Masuk online dulu di HP ini.') } },
  }), /APK tidak berhasil menghubungi server.*Masuk online dulu di HP ini/)
})
test('server responses never fall back to offline login; 401 invalidates the rejected credential', async () => {
  for (const status of [400, 401, 403, 429, 500, 503]) {
    const error = Object.assign(new Error('server response'), { status, offline: status >= 500 })
    let rejected = 0
    await assert.rejects(loginAttempt({ ...credentials,
      onlineLogin: async () => { throw error },
      offlineAuth: { rejected: async () => { rejected++ }, unlock() { assert.fail('must not bypass server') } },
    }), e => e === error)
    assert.equal(rejected, status === 401 ? 1 : 0)
  }
})
