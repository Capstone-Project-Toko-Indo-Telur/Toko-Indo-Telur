import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import './AuthGate.css'
import { apiRequest, unauthorizedEvent } from './dashboardApi.js'
import { readDashboardProfile } from './DashboardProfile.jsx'

const accountKey = 'indo-telur-account-v1'
const logoutKey = 'indo-telur-logout-pending-v1'
const guestSessionKey = 'indo-telur-guest-session-v1'
const supportsGuest = Capacitor.getPlatform() === 'android' && Boolean(import.meta.env.VITE_ANDROID_API_ORIGIN)
const guestAccount = { displayName: 'Tamu', username: 'tamu' }

// An offline logout must block session recovery until the server clears its HttpOnly cookie.
let logoutRequest
function logoutPending() {
  try {
    return localStorage.getItem(logoutKey) === '1'
  } catch {
    return false
  }
}

function finishLogout() {
  if (!logoutRequest) {
    logoutRequest = apiRequest('/api/auth/logout', 'POST', undefined, AbortSignal.timeout(10000))
      .then(() => {
        try { localStorage.removeItem(logoutKey) } catch { /* Storage disabled. */ }
      })
      .finally(() => { logoutRequest = undefined })
  }
  return logoutRequest
}

function readCachedAccount() {
  try {
    const account = JSON.parse(localStorage.getItem(accountKey))
    return typeof account?.username === 'string' && typeof account?.displayName === 'string' ? account : null
  } catch {
    return null
  }
}

function cacheAccount(account) {
  try {
    if (account) localStorage.setItem(accountKey, JSON.stringify(account))
    else localStorage.removeItem(accountKey)
  } catch {
    // Without storage the app still works online; only offline start-up loses the remembered name.
  }
}

function PasswordInput({ name, autoComplete, minLength }) {
  const [visible, setVisible] = useState(false)
  return (
    <span className="login-password">
      <input name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength} required />
      <button type="button" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? 'Sembunyikan' : 'Tampilkan'}</button>
    </span>
  )
}

function LoginPage({ signIn, enterGuest, notice: initialNotice }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(initialNotice)
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const { storeName } = readDashboardProfile()
  const resendWait = Math.max(0, Math.ceil((resendAt - now) / 1000))

  useEffect(() => {
    function retryLogout() {
      if (!logoutPending()) return
      finishLogout().then(
        () => setNotice('Kamu sudah keluar.'),
        () => setNotice('Kamu sudah keluar di perangkat ini. Sesi server akan ditutup saat tersambung kembali.'),
      )
    }
    retryLogout()
    window.addEventListener('online', retryLogout)
    return () => window.removeEventListener('online', retryLogout)
  }, [])

  useEffect(() => {
    if (resendAt <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [resendAt])

  function go(nextMode, message = '') {
    setMode(nextMode)
    setError('')
    setNotice(message)
  }

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure.offline ? 'Server kasir tidak bisa dijangkau. Pastikan backend menyala, lalu coba lagi.' : failure.message)
    } finally {
      setBusy(false)
    }
  }

  function login(event) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    run(async () => {
      if (logoutPending() || logoutRequest) await finishLogout()
      signIn(await apiRequest('/api/auth/login', 'POST', { username, password }))
    })
  }

  function requestCode(event) {
    event?.preventDefault()
    run(async () => {
      const data = await apiRequest('/api/auth/forgot', 'POST', { email })
      setResendAt(Date.now() + data.resendAfterSeconds * 1000)
      setNow(Date.now())
      go('reset', data.message)
    })
  }

  function resetPassword(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      setError('Password baru belum sama. Ketik yang sama di kedua kolom.')
      return
    }
    run(async () => {
      await apiRequest('/api/auth/reset', 'POST', { email, code: form.get('code'), newPassword: form.get('newPassword') })
      go('login', 'Password diganti. Masuk dengan password baru.')
    })
  }

  const emailField = <label>Email pemulihan<input type="email" autoComplete="email" maxLength={254} value={email}
    onChange={event => setEmail(event.target.value)} required readOnly={mode === 'reset'} /></label>

  const usernameField = (
    <label>Username
      <input name="username" value={username} onChange={(event) => setUsername(event.target.value)}
        autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus={!supportsGuest && mode !== 'reset'} readOnly={mode === 'reset'} />
    </label>
  )

  return (
    <div className="login-page">
      <div className="login-card">
      <section className="login-brand" aria-hidden="true">
        <div className="login-egg" />
        <p className="login-store">{storeName}</p>
      </section>
      <main className="login-main">
        {mode === 'login' && (
          <form key="login" className="login-form" onSubmit={login}>
            <h1>Masuk ke kasir</h1>
            <p className="login-lead">Pakai akun toko untuk membuat nota dan mengelola stok.</p>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {usernameField}
            <label>Password<PasswordInput name="password" autoComplete="current-password" /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
            <button className="login-link" type="button" onClick={() => go('forgot')}>Lupa password?</button>
            {supportsGuest && <div className="login-guest">
              <button type="button" disabled={busy} onClick={() => run(enterGuest)}>Masuk sebagai tamu</button>
              <small>Tanpa internet. Data tamu hanya tersimpan di perangkat ini.</small>
            </div>}
          </form>
        )}
        {mode === 'forgot' && (
          <form key="forgot" className="login-form" onSubmit={requestCode}>
            <h1>Pulihkan akun</h1>
            <p className="login-lead">Kode 6 digit dikirim ke email pemulihan yang sudah diverifikasi.</p>
            {emailField}
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Mengirim…' : 'Kirim kode OTP'}</button>
            <button className="login-link" type="button" onClick={() => go('login')}>Kembali ke halaman masuk</button>
          </form>
        )}
        {mode === 'reset' && (
          <form key="reset" className="login-form" onSubmit={resetPassword}>
            <h1>Masukkan kode OTP</h1>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {emailField}
            <label>Kode OTP
              <input className="login-otp" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                placeholder="••••••" title="6 digit angka" required autoFocus />
            </label>
            <label>Password baru<PasswordInput name="newPassword" autoComplete="new-password" minLength={8} /></label>
            <label>Ulangi password baru<PasswordInput name="confirmPassword" autoComplete="new-password" minLength={8} /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Mengganti…' : 'Ganti password'}</button>
            <div className="login-actions">
              <button className="login-link" type="button" disabled={busy || resendWait > 0} onClick={() => requestCode()}>
                {resendWait > 0 ? `Kirim ulang kode dalam ${resendWait} detik` : 'Kirim ulang kode'}
              </button>
              <button className="login-link" type="button" onClick={() => go('login')}>Batal</button>
            </div>
          </form>
        )}
      </main>
      </div>
    </div>
  )
}

function initialSession() {
  if (supportsGuest) {
    try {
      if (localStorage.getItem(guestSessionKey) === 'active') return { status: 'guest' }
    } catch {
      return { status: 'signed-out', notice: 'Penyimpanan perangkat tidak tersedia.' }
    }
    if (!readCachedAccount()) return { status: 'signed-out' }
  }
  return { status: logoutPending() ? 'signed-out' : 'checking' }
}

export default function AuthGate({ children }) {
  const [state, setState] = useState(initialSession)

  useEffect(() => {
    if (state.status !== 'checking') return
    const controller = new AbortController()
    apiRequest('/api/auth/me', 'GET', undefined, controller.signal)
      .then((account) => {
        if (controller.signal.aborted) return
        cacheAccount(account)
        setState({ status: 'signed-in', account })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const cached = readCachedAccount()
        // Offline with a remembered account: keep the offline cashier usable; the server still refuses data until sign-in.
        if (error.offline && cached) return setState({ status: 'signed-in', account: cached, offline: true })
        if (!error.offline) cacheAccount(null)
        setState({ status: 'signed-out', notice: error.offline ? 'Server kasir belum bisa dijangkau.' : '' })
      })
    return () => controller.abort()
  }, [state.status])

  useEffect(() => {
    if (state.status !== 'signed-in') return
    function expired() {
      cacheAccount(null)
      setState({ status: 'signed-out', notice: 'Sesi berakhir. Masuk lagi untuk melanjutkan.' })
    }
    function otherTab(event) {
      if (event.key === logoutKey && event.newValue === '1') expired()
    }
    window.addEventListener(unauthorizedEvent, expired)
    window.addEventListener('storage', otherTab)
    return () => {
      window.removeEventListener(unauthorizedEvent, expired)
      window.removeEventListener('storage', otherTab)
    }
  }, [state.status])

  function enterGuest() {
    localStorage.setItem(guestSessionKey, 'active')
    setState({ status: 'guest' })
  }

  function signIn(account) {
    cacheAccount(account)
    setState({ status: 'signed-in', account })
  }

  async function signOut() {
    if (state.status === 'guest') {
      localStorage.removeItem(guestSessionKey)
      setState({ status: 'signed-out' })
      return
    }
    cacheAccount(null)
    try {
      localStorage.setItem(logoutKey, '1')
      setState({ status: 'signed-out', notice: 'Menutup sesi…' })
    } catch {
      const notice = await finishLogout().then(() => 'Kamu sudah keluar.',
        () => 'Sesi server belum ditutup. Sambungkan ke internet dan coba keluar lagi.')
      setState({ status: 'signed-out', notice })
    }
  }

  if (state.status === 'checking') return <p className="login-checking" role="status">Memeriksa sesi…</p>
  if (state.status === 'signed-out') return <LoginPage signIn={signIn} enterGuest={enterGuest} notice={state.notice} />
  if (state.status === 'guest') return children({ guest: true, account: guestAccount, signOut })
  return children({ account: state.account, setAccount: signIn, signOut })
}
