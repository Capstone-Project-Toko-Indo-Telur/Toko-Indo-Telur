import { Activity, useEffect, useRef, useState } from 'react'
import './AuthGate.css'
import { apiRequest, unauthorizedEvent } from './dashboardApi.js'
import { restrictToOffline } from './apiFetch.js'
import { offlineAuth } from './offlineAuth.js'
import { readDashboardProfile } from './DashboardProfile.jsx'
import { panelShapes, sweepFrames } from './loginWave.js'

const accountKey = 'indo-telur-account-v1'
const logoutKey = 'indo-telur-logout-pending-v1'
const expiredNotice = 'Sesi berakhir atau password berubah. Masuk online dengan password terbaru. Antrean nota tetap tersimpan.'
const sessionRejected = error => [401, 403].includes(error.status)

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

// Light flecks in the iris, pointing out from the pupil; fixed positions, so they never jump between renders.
const flecks = Array.from({ length: 48 }, (_, i) => {
  const angle = i * 2.39996 // golden angle: spreads them evenly without a visible pattern
  const from = 21 + (i * 7) % 15
  return [Math.cos(angle), Math.sin(angle), from, from + (i * 5) % 6]
})

// Recovery shows two eyes instead of the egg: the yolk is the iris and they follow the mouse; they blink and
// close while the email is typed (AuthGate.css). name keeps the SVG ids unique per eye.
function RecoveryEye({ name }) {
  const eye = useRef(null)
  const iris = useRef(null)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    function look({ clientX, clientY }) {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = eye.current.getBoundingClientRect()
        const dx = clientX - box.left - box.width / 2
        const dy = clientY - box.top - box.height / 2
        const angle = Math.atan2(dy, dx)
        const reach = Math.min(1, Math.hypot(dx, dy) / 360) // looks fully aside once the mouse is 360px away
        iris.current.style.transform = `translate(${Math.cos(angle) * 40 * reach}px, ${Math.sin(angle) * 10 * reach}px)`
      })
    }
    addEventListener('pointermove', look)
    return () => {
      removeEventListener('pointermove', look)
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <svg ref={eye} className="login-eye" viewBox="0 0 240 100">
      <defs>
        <clipPath id={`${name}-shape`}><path d="M6 50C60 -12 180 -12 234 50C180 112 60 112 6 50Z" /></clipPath>
        <radialGradient id={`${name}-white`} cx="120" cy="50" r="120" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f6f7f5" />
          <stop offset=".45" stopColor="#dfeae8" />
          <stop offset="1" stopColor="#8fb0ae" />
        </radialGradient>
        <radialGradient id={`${name}-yolk`} cx=".38" cy=".32" r=".75">
          <stop offset="0" stopColor="#ffd98a" />
          <stop offset=".5" stopColor="#f2b53a" />
          <stop offset="1" stopColor="#c98a18" />
        </radialGradient>
        <linearGradient id={`${name}-lid`} x2="0" y2="1">
          <stop offset="0" stopColor="#2f666a" />
          <stop offset="1" stopColor="#245559" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${name}-shape)`}>
        <rect width="240" height="100" fill={`url(#${name}-white)`} />
        <g ref={iris} className="login-eye-iris">
          <circle cx="117" cy="50" r="52" fill="#fff" opacity=".45" />
          <circle cx="121.5" cy="54.5" r="41" fill="#d9762a" />
          <circle cx="120" cy="53" r="41" fill={`url(#${name}-yolk)`} />
          <g stroke="#fff4d6" strokeLinecap="round" opacity=".85">
            {flecks.map(([cos, sin, from, to], i) => (
              <line key={i} x1={120 + cos * from} y1={53 + sin * from} x2={120 + cos * to} y2={53 + sin * to} strokeWidth={[1.1, 1.7, 2.4][i % 3]} />
            ))}
          </g>
          <circle cx="120" cy="52" r="17" fill="#173b3e" />
        </g>
        {/* Lids: they wait above and below the eye and, shut, meet on the same curve a little below the middle. */}
        <path className="login-eyelid login-eyelid-lower" d="M0 50H6C60 87 180 87 234 50H240V130H0Z" fill="#26575b" stroke="#1b4447" />
        <path className="login-eyelid" d="M0 50H6C60 87 180 87 234 50H240V-30H0Z" fill={`url(#${name}-lid)`} stroke="#163a3d" strokeWidth="1.5" />
      </g>
    </svg>
  )
}

function LoginPage({ signIn, notice: initialNotice }) {
  const [mode, setMode] = useState('login')
  // Password recovery puts the teal panel on the right; the wave sweeps across on every switch. side follows mode,
  // but during a sweep only once the egg or eyes have faded out where they were (see go).
  const [side, setSide] = useState('left')
  const [sweeping, setSweeping] = useState(false)
  const card = useRef(null)
  const sideTarget = useRef('left')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(() => offlineAuth && !navigator.onLine && logoutPending()
    ? 'Kamu sudah keluar di HP ini. Sesi server akan ditutup saat tersambung kembali.'
    : initialNotice)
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
    if (!offlineAuth || navigator.onLine) retryLogout()
    window.addEventListener('online', retryLogout)
    return () => window.removeEventListener('online', retryLogout)
  }, [])

  useEffect(() => {
    if (resendAt <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [resendAt])

  function go(nextMode, message = '') {
    const nextSide = nextMode === 'login' ? 'left' : 'right'
    sideTarget.current = nextSide
    if (nextSide !== side) {
      // Wide screens only, like the CSS; phones keep the band on top and reduced motion just swaps sides.
      if (card.current?.animate && !matchMedia('(max-width: 760px), (prefers-reduced-motion: reduce)').matches) {
        setSweeping(true)
        const done = () => setSweeping(false)
        card.current.animate(sweepFrames(nextSide), { duration: 1200, pseudoElement: '::before' }).finished.then(done, done)
        // The egg or eyes fade out first (AuthGate.css); a click meanwhile changes the target, so side matches mode.
        setTimeout(() => setSide(sideTarget.current), 330)
      } else setSide(nextSide)
    }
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
      setError(failure.offline ? 'Server kasir tidak bisa dijangkau. Periksa koneksi, lalu coba lagi.' : failure.message)
    } finally {
      setBusy(false)
    }
  }

  function login(event) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    run(async () => {
      let account
      try {
        if (offlineAuth && !navigator.onLine) throw Object.assign(new Error(), { offline: true })
        if (logoutPending() || logoutRequest) await finishLogout()
        account = await apiRequest('/api/auth/login', 'POST', { username, password })
      } catch (error) {
        // An explicit server response (including 401, 429 and 5xx) is never a local login.
        if (offlineAuth && error.status === 401) await offlineAuth.rejected(username, password)
        if (!offlineAuth || !error.offline || error.status) throw error
        const grant = await offlineAuth.unlock(username, password)
        signIn(grant.account, { offlineUntil: grant.expiresAt, unlocked: true })
        return
      }
      const grant = await offlineAuth?.enroll(account, password).catch(() => null)
      signIn(account, { unavailable: Boolean(offlineAuth && !grant) })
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
      // Reset by email doesn't return an account id. Discard stale grants on this installation.
      const cleared = !offlineAuth || await offlineAuth.forget().then(() => true, () => false)
      go('login', cleared ? 'Password diganti. Masuk dengan password baru.'
        : 'Password diganti. Akses offline lama gagal dihapus. Masuk online dengan password baru.')
    })
  }

  const emailField = <label>Email pemulihan<input type="email" autoComplete="email" maxLength={254} value={email}
    onChange={event => setEmail(event.target.value)} required readOnly={mode === 'reset'} /></label>

  const usernameField = (
    <label>Username
      <input name="username" value={username} onChange={(event) => setUsername(event.target.value)}
        autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus={!offlineAuth && mode !== 'reset'} readOnly={mode === 'reset'} />
    </label>
  )

  return (
    <div className="login-page">
      <div ref={card} className="login-card" style={panelShapes} data-side={side} data-sweeping={sweeping || undefined}>
      <section className="login-brand" aria-hidden="true">
        {side === 'left' ? <div className="login-egg" /> : <div className="login-eyes"><RecoveryEye name="eye-l" /><RecoveryEye name="eye-r" /></div>}
        <p className="login-store">{storeName}</p>
        <p className="login-tagline">{side === 'left'
          ? <>Jatuh pun tetap utuh,<br />begitu juga catatan tokomu.</>
          : <>Tenang, kami tidak mengintip.<br />Mata kami terpejam selama kamu mengetik.</>}</p>
      </section>
      <main className="login-main">
        {mode === 'login' && (
          <form key="login" className="login-form" onSubmit={login}>
            <h1>Masuk ke kasir</h1>
            <p className="login-lead">{offlineAuth
              ? 'Login online sekali untuk bisa masuk tanpa internet selama 7 hari di HP ini.'
              : 'Pakai akun toko untuk membuat nota dan mengelola stok.'}</p>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {usernameField}
            <label>Password<PasswordInput name="password" autoComplete="current-password" /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
            <button className="login-link" type="button" disabled={busy} onClick={() => go('forgot')}>Lupa password?</button>
          </form>
        )}
        {mode === 'forgot' && (
          <form key="forgot" className="login-form login-recover" onSubmit={requestCode}>
            <h1>Pulihkan akun</h1>
            <p className="login-lead">Kode 6 digit dikirim ke email pemulihan yang sudah diverifikasi.</p>
            {emailField}
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Mengirim…' : 'Kirim kode OTP'}</button>
            <button className="login-link" type="button" onClick={() => go('login')}>Kembali ke halaman masuk</button>
          </form>
        )}
        {mode === 'reset' && (
          <form key="reset" className="login-form login-recover" onSubmit={resetPassword}>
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
  if (offlineAuth) {
    const cached = readCachedAccount()
    if (!cached) return { status: 'signed-out' }
    if (cached.unlocked) return { status: 'checking' }
  }
  return { status: logoutPending() ? 'signed-out' : 'checking' }
}

export default function AuthGate({ children }) {
  const [state, setState] = useState(initialSession)

  function signIn(account, options = {}) {
    restrictToOffline(Boolean(options.offlineUntil))
    cacheAccount(options.unlocked ? { ...account, unlocked: true } : account)
    setState({ status: 'signed-in', account, ...options })
  }

  useEffect(() => {
    if (state.status === 'signed-out' || state.status === 'reauth') restrictToOffline(false)
  }, [state.status])

  useEffect(() => {
    if (state.status !== 'checking') return
    const controller = new AbortController()
    async function restore() {
      const cached = readCachedAccount()
      try {
        if (offlineAuth && !navigator.onLine) throw Object.assign(new Error(), { offline: true })
        if (cached?.unlocked && logoutPending()) await finishLogout()
        const account = await apiRequest('/api/auth/me', 'GET', undefined, controller.signal)
        if (controller.signal.aborted) return
        if (offlineAuth && cached && cached.id !== account.id) {
          await offlineAuth.forget(cached.id).catch(() => {})
          if (controller.signal.aborted) return
          cacheAccount(null)
          return setState({ status: 'signed-out', notice: 'Akun server berbeda. Masuk lagi dengan akun pembuat nota.' })
        }
        if (offlineAuth && cached && cached.username !== account.username) await offlineAuth.forget(cached.id)
        if (!controller.signal.aborted) signIn(account)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error.offline && cached) {
          if (!offlineAuth) return setState({ status: 'signed-in', account: cached })
          const grant = await offlineAuth.resume(cached).catch(() => null)
          if (controller.signal.aborted) return
          if (grant) return signIn(grant.account, { offlineUntil: grant.expiresAt, unlocked: cached.unlocked })
        }
        if (offlineAuth && cached && sessionRejected(error)) await offlineAuth.forget(cached.id).catch(() => {})
        if (controller.signal.aborted) return
        if (!error.offline) cacheAccount(null)
        setState({ status: 'signed-out', notice: cached && sessionRejected(error)
          ? expiredNotice
          : error.offline ? 'Masuk online untuk mengaktifkan kembali akses offline.' : '' })
      }
    }
    void restore()
    return () => controller.abort()
  }, [state.status])

  useEffect(() => {
    if (state.status !== 'signed-in') return
    function expired(event) {
      if (event.type === unauthorizedEvent) offlineAuth?.forget(state.account.id).catch(() => {})
      cacheAccount(null)
      setState(current => ({ ...current, status: 'reauth', notice: expiredNotice }))
    }
    function otherTab(event) {
      if (event.key === logoutKey && event.newValue === '1') expired(event)
    }
    window.addEventListener(unauthorizedEvent, expired)
    window.addEventListener('storage', otherTab)
    return () => {
      window.removeEventListener(unauthorizedEvent, expired)
      window.removeEventListener('storage', otherTab)
    }
  }, [state.status, state.account?.id])

  useEffect(() => {
    if (state.status !== 'signed-in') return
    const { account, offlineUntil } = state
    const controller = new AbortController()
    const { signal } = controller
    let checking = false
    function requireLogin(notice) {
      cacheAccount(null)
      setState({ ...state, status: 'reauth', notice })
    }
    let retry = false
    async function check() {
      if (signal.aborted) return
      if (checking) {
        retry = true
        return
      }
      checking = true
      try {
        if (offlineAuth && !offlineUntil && !navigator.onLine) {
          const grant = await offlineAuth.resume(account).catch(() => null)
          if (signal.aborted || navigator.onLine) return
          if (!grant) return requireLogin('Akses offline belum aktif atau sudah berakhir. Masuk lagi saat online.')
          signIn(grant.account, { offlineUntil: grant.expiresAt })
          return
        }
        if (offlineUntil && Date.now() >= offlineUntil) return requireLogin('Akses offline berakhir. Masuk online lagi untuk menyinkronkan nota.')
        if (!navigator.onLine) return
        if (logoutPending() || logoutRequest) await finishLogout()
        const remote = await apiRequest('/api/auth/me', 'GET', undefined, signal)
        if (signal.aborted) return
        if (remote.id !== account.id || remote.username !== account.username) {
          await offlineAuth?.forget(account.id).catch(() => {})
          if (!signal.aborted) requireLogin('Akun server berbeda. Masuk lagi dengan akun pembuat nota.')
          return
        }
        if (offlineUntil && navigator.onLine) signIn(remote)
      } catch (error) {
        if (signal.aborted || !sessionRejected(error)) return
        await offlineAuth?.forget(account.id).catch(() => {})
        if (!signal.aborted) requireLogin(expiredNotice)
        retry = false
      } finally {
        checking = false
        if (retry) {
          retry = false
          void check()
        }
      }
    }
    function checkVisible() {
      if (!document.hidden) void check()
    }
    if (offlineUntil || !navigator.onLine) void check()
    const timer = setInterval(checkVisible, offlineUntil ? 30000 : 60000)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    document.addEventListener('visibilitychange', checkVisible)
    return () => {
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
      document.removeEventListener('visibilitychange', checkVisible)
    }
  }, [state])

  function updateAccount(account) {
    if (offlineAuth && account.username !== state.account.username) {
      offlineAuth.forget(state.account.id).catch(() => {})
      return signIn(account, { unavailable: true })
    }
    signIn(account, { unavailable: state.unavailable })
  }

  async function signOut() {
    cacheAccount(null)
    await offlineAuth?.lock().catch(() => {})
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
  if (state.status === 'signed-out') return <LoginPage signIn={signIn} notice={state.notice} />
  // Suspend the cashier while reauthenticating. Only the same account resumes its cart.
  const locked = state.status === 'reauth'
  return <>
    <Activity key={state.account.id} mode={locked ? 'hidden' : 'visible'}>
      {children({ account: state.account, setAccount: updateAccount, signOut,
        offlineUntil: state.offlineUntil, offlineUnavailable: state.unavailable })}
    </Activity>
    {locked && <LoginPage signIn={signIn} notice={state.notice} />}
  </>
}
