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

function PasswordInput({ name, autoComplete, minLength, autoFocus }) {
  const [visible, setVisible] = useState(false)
  return (
    <span className="login-password">
      <input name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength} autoFocus={autoFocus} required />
      <button type="button" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? 'Sembunyikan' : 'Tampilkan'}</button>
    </span>
  )
}

// Recovery shows two friendly cartoon eyes instead of the egg: the yolk is the iris and they follow the mouse; they
// blink and close while anything is typed (AuthGate.css). name keeps the SVG ids unique per eye.
// Left eye outline: round outer corner (left), top peak near the outer side, pointed inner corner low on the right.
const EYE_SHAPE = 'M0 47C15 0 120 -30 199 80C170 120 110 130 70 116C40 106 10 80 0 47Z'

function RecoveryEye({ name, flip = false }) {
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
        iris.current.style.transform = `translate(${Math.cos(angle) * 20 * reach}px, ${Math.sin(angle) * 8 * reach}px)`
      })
    }
    addEventListener('pointermove', look)
    return () => {
      removeEventListener('pointermove', look)
      cancelAnimationFrame(frame)
    }
  }, [])
  // Drawn as the left eye (round outer corner with lashes on the left, pointed pink inner corner on the right); the
  // right eye mirrors everything except the iris, so both shines stay top-left like in the artwork.
  const mirror = flip ? 'matrix(-1 0 0 1 170 0)' : undefined
  const irisX = flip ? 66 : 104
  return (
    <svg ref={eye} className="login-eye" viewBox="-45 -32 260 162">
      <defs>
        <clipPath id={`${name}-shape`}><path d={EYE_SHAPE} transform={mirror} /></clipPath>
        <clipPath id={`${name}-iris`}><circle cx={irisX} cy="56" r="57" /></clipPath>
        <linearGradient id={`${name}-lid`} x2="0" y2="1">
          <stop offset="0" stopColor="#2f666a" />
          <stop offset="1" stopColor="#245559" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${name}-shape)`}>
        <g transform={mirror}>
          <path d={EYE_SHAPE} fill="#fffaf0" stroke="#e8dcc6" strokeWidth="18" />
          <circle cx="193" cy="84" r="11" fill="#f2c8b2" />
        </g>
        <g ref={iris} className="login-eye-iris">
          <circle cx={irisX} cy="56" r="57" fill="#e28c1a" />
          <g clipPath={`url(#${name}-iris)`}>
            <ellipse cx={irisX} cy="80" rx="48" ry="30" fill="#f4a222" />
            {/* Egg-yolk speckles: darker on the left, lighter on the right of the pale half. */}
            <g fill="#dc8418">
              <circle cx={irisX - 32} cy="70" r="2.6" /><circle cx={irisX - 26} cy="82" r="2" /><circle cx={irisX - 36} cy="84" r="1.6" /><circle cx={irisX - 18} cy="92" r="1.8" /><circle cx={irisX - 10} cy="86" r="1.3" />
            </g>
            <g fill="#ffcf73">
              <circle cx={irisX + 26} cy="78" r="5.5" /><circle cx={irisX + 18} cy="84" r="3.6" /><circle cx={irisX + 32} cy="68" r="2.2" /><circle cx={irisX + 12} cy="92" r="2" /><circle cx={irisX + 30} cy="88" r="1.6" />
            </g>
          </g>
          <circle cx={irisX} cy="56" r="55" fill="none" stroke="#1b4242" strokeWidth="4.5" />
          <circle cx={irisX} cy="54" r="28" fill="#1b4242" />
          {/* Cartoon shine: one big and one small highlight make the eyes look cheerful rather than staring. */}
          <circle cx={irisX - 22} cy="30" r="14" fill="#fff8ec" />
          <circle cx={irisX - 8} cy="48" r="5" fill="#fff8ec" />
        </g>
        {/* Lids: they wait above and below the eye and, shut, meet on the curve where the lash line lands (AuthGate.css). */}
        <g transform={mirror}>
          <path className="login-eyelid login-eyelid-lower" d="M-50 47H0C1.7 80.4 93.9 127.5 199 80H220V170H-50Z" fill="#26575b" />
          <path className="login-eyelid" d="M-50 47H0C1.7 80.4 93.9 127.5 199 80H220V-70H-50Z" fill={`url(#${name}-lid)`} />
        </g>
      </g>
      <g transform={mirror} strokeLinecap="round" fill="none">
        {/* Warm amber accents: an arc hugging the lid and one along the outer lower edge. */}
        <path className="login-brow" d="M-4 20C26 -26 140 -38 192 32" stroke="#e8a22a" strokeWidth="4" />
        <path d="M-9 54C-6 82 18 106 46 116" stroke="#e8a22a" strokeWidth="4" />
        {/* Outline: thin all round, plus the thick lid line with its three leaf-shaped lashes, which folds down with the
            lids to become the shut eye's lash line (one line, never two). */}
        <path d={EYE_SHAPE} stroke="#0b2222" strokeWidth="4" />
        <g className="login-lashline">
          <path d="M-6 50L0 47C15 0 120 -30 199 80" stroke="#0b2222" strokeWidth="9" vectorEffect="non-scaling-stroke" />
          <g fill="#0b2222">
            <path d="M28 8Q10 -10 -12 -8Q6 0 18 18Z" /><path d="M14 20Q-6 4 -30 8Q-10 14 6 30Z" /><path d="M5 33Q-16 22 -40 28Q-18 31 -1 44Z" />
          </g>
        </g>
      </g>
    </svg>
  )
}

// Shell shards for the break, fanned upward from the split (cqw: a share of the egg's width, so any egg size works).
const EGG_SHARDS = Array.from({ length: 14 }, (_, i) => {
  const angle = (-170 + i * 160 / 13) * Math.PI / 180
  const distance = 55 + (i * 23) % 35
  return {
    '--x': (Math.cos(angle) * distance).toFixed(1) + 'cqw', '--y': (Math.sin(angle) * distance).toFixed(1) + 'cqw',
    '--r': (i % 2 ? 1 : -1) * (120 + (i * 37) % 200) + 'deg', '--s': 6 + (i * 5) % 7 + 'cqw', animationDelay: (i % 4) * 25 + 'ms',
  }
})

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
  const otp = useRef('') // verified OTP, sent again with the new password
  const [code, setCode] = useState('')
  const [verified, setVerified] = useState(false)
  const [notice, setNotice] = useState(() => offlineAuth && !navigator.onLine && logoutPending()
    ? 'Kamu sudah keluar di HP ini. Sesi server akan ditutup saat tersambung kembali.'
    : initialNotice)
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const { storeName } = readDashboardProfile()
  const resendWait = Math.max(0, Math.ceil((resendAt - now) / 1000))
  // The egg cracks with each wrong password (the server says how many tries are left) and breaks on the lockout.
  const egg = useRef(null)
  const [crack, setCrack] = useState(0)
  const [lockUntil, setLockUntil] = useState(0)
  const [eggRound, setEggRound] = useState(0) // a new egg drops in once the lockout ends
  const [eggBack, setEggBack] = useState(false) // back on the login side while locked: the broken egg drops in again
  const lockWait = Math.max(0, Math.ceil((lockUntil - now) / 1000))
  const eggLevel = lockUntil ? 3 : crack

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
    // After a refresh: pick up this device's wrong tries; the lockout comes back as the egg breaking on landing.
    apiRequest('/api/auth/login-status').then(({ attemptsLeft, retryAfter }) => {
      if (retryAfter) {
        setEggBack(true)
        setLockUntil(Date.now() + retryAfter * 1000)
        setNow(Date.now())
      } else setCrack(3 - attemptsLeft)
    }, () => {})
  }, [])

  const tickUntil = Math.max(resendAt, lockUntil)
  useEffect(() => {
    if (tickUntil <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [tickUntil])
  useEffect(() => {
    if (!lockUntil || lockUntil > now) return
    setLockUntil(0)
    setCrack(0)
    setEggRound(round => round + 1)
  }, [now, lockUntil])

  function hitEgg({ attemptsLeft, retryAfter }) {
    if (retryAfter) {
      setEggBack(false)
      setLockUntil(Date.now() + retryAfter * 1000)
      setNow(Date.now())
      return
    }
    setCrack(3 - attemptsLeft) // shortcut: mirrors maxFailures = 3 in auth.routes.js; change both together
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      egg.current?.animate({ rotate: ['0deg', '-10deg', '8deg', '-5deg', '3deg', '0deg'] }, { duration: 500, easing: 'ease-out' })
    }
  }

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
    if (nextMode === 'reset') { setCode(''); setVerified(false) }
    if (nextMode !== 'login') setEggBack(true)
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
        if (error.data?.attemptsLeft !== undefined) {
          hitEgg(error.data)
          if (error.data.attemptsLeft) error.message += ` Sisa ${error.data.attemptsLeft} percobaan.`
        }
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
    // The form skips the browser's bubble (noValidate) so the error shows in the page, like the others.
    if (event && !event.currentTarget.checkValidity()) {
      setError(email ? 'Format email belum benar. Contoh: nama@email.com' : 'Isi email pemulihan dulu.')
      return
    }
    run(async () => {
      const data = await apiRequest('/api/auth/forgot', 'POST', { email })
      setResendAt(Date.now() + data.resendAfterSeconds * 1000)
      setNow(Date.now())
      go('reset', data.message)
    })
  }

  function verifyCode(event) {
    event.preventDefault()
    run(async () => {
      await apiRequest('/api/auth/reset/verify', 'POST', { email, code })
      otp.current = code
      setVerified(true)
      await new Promise(done => setTimeout(done, 900)) // let the boxes morph into the check (AuthGate.css)
      go('password', 'Kode benar. Buat password baru.')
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
      try {
        await apiRequest('/api/auth/reset', 'POST', { email, code: otp.current, newPassword: form.get('newPassword') })
      } catch (failure) {
        // The code expired or was replaced meanwhile: back to the OTP step, where run shows the message.
        if (failure.status === 400 && /kode/i.test(failure.message)) go('reset')
        throw failure
      }
      // Reset by email doesn't return an account id. Discard stale grants on this installation.
      const cleared = !offlineAuth || await offlineAuth.forget().then(() => true, () => false)
      go('login', cleared ? 'Password diganti. Masuk dengan password baru.'
        : 'Password diganti. Akses offline lama gagal dihapus. Masuk online dengan password baru.')
    })
  }

  const emailField = (
    <label>Email pemulihan
      <span className="login-icon-field">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></svg>
        <input type="email" autoComplete="email" maxLength={254} value={email} placeholder="contoh@email.com"
          onChange={event => setEmail(event.target.value)} required readOnly={mode === 'reset'} />
      </span>
    </label>
  )

  const usernameField = (
    <label>Username
      <input name="username" value={username} onChange={event => setUsername(event.target.value)}
        autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus={!offlineAuth && mode !== 'reset'} readOnly={mode === 'reset'} />
    </label>
  )

  return (
    <div className="login-page">
      <div ref={card} className="login-card" style={panelShapes} data-side={side} data-sweeping={sweeping || undefined}>
      <section className="login-brand" aria-hidden="true">
        {side === 'left' ? <div key={eggRound} ref={egg} className="login-egg" data-crack={eggLevel || undefined} data-back={(eggBack && eggLevel === 3) || undefined}>
          {/* 2nd try: the shell splits along a zigzag; 3rd: it breaks apart in a burst of shards. */}
          {eggLevel >= 2 && <><span className="login-egg-half" /><span className="login-egg-half login-egg-top" /></>}
          {/* 1st try: a hairline crack along the middle of the zigzag the shell later splits on (same points as the clip). */}
          {eggLevel === 1 && <svg className="login-crack" viewBox="0 0 100 100" preserveAspectRatio="none">
            <path pathLength="100" d="M21 48L30 39L39 47L48 37L57 49L65 38L74 47L83 37M48 37L46 31M57 49L59 55M74 47L77 52" />
          </svg>}
          {eggLevel === 3 && !eggBack && EGG_SHARDS.map((style, i) => <span key={i} className={'login-shard' + (i % 3 ? '' : ' login-shard-in')} style={style} />)}
        </div> : <div className="login-eyes"><RecoveryEye name="eye-l" /><RecoveryEye name="eye-r" flip /></div>}
        <p className="login-store">{storeName}</p>
        <p className="login-tagline">{side === 'left' && eggLevel === 3 ? <>Ups, telurnya pecah.<br />Tunggu sebentar, ya.</> : side === 'left'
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
            {lockWait > 0
              ? <p className="login-error" role="alert">Password salah 3 kali, telurnya pecah. Coba lagi dalam {Math.floor(lockWait / 60)}:{String(lockWait % 60).padStart(2, '0')}.</p>
              : error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy || lockWait > 0} aria-busy={busy}>{busy ? 'Memeriksa…' : lockWait > 0 ? 'Tunggu dulu' : 'Masuk'}</button>
            <button className="login-link" type="button" disabled={busy} onClick={() => go('forgot')}>Lupa password?</button>
          </form>
        )}
        {mode === 'forgot' && (
          <form key="forgot" className="login-form login-recover" onSubmit={requestCode} noValidate>
            <h1>Pulihkan akun</h1>
            <p className="login-lead">Kami akan mengirimkan kode 6 digit ke email pemulihan yang sudah diverifikasi.</p>
            {emailField}
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Mengirim…' : 'Kirim kode OTP'}</button>
            <button className="login-link" type="button" onClick={() => go('login')}><span aria-hidden="true">←</span> Kembali ke halaman masuk</button>
          </form>
        )}
        {mode === 'reset' && (
          <form key="reset" className="login-form login-recover" onSubmit={verifyCode}>
            <h1>Masukkan kode OTP</h1>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {emailField}
            <label>Kode OTP
              {/* One real input (autofill, paste, screen readers) drawn as six boxes. */}
              <span className="login-otp" data-ok={verified || undefined}>
                <input name="code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" title="6 digit angka"
                  required autoFocus readOnly={verified} />
                {[0, 1, 2, 3, 4, 5].map(i => <span key={i} aria-hidden="true" data-active={i === code.length || undefined}>{code[i]}</span>)}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              </span>
            </label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy && !verified}>{verified ? 'Kode benar' : busy ? 'Memeriksa…' : 'Verifikasi kode'}</button>
            <div className="login-actions">
              <button className="login-link" type="button" disabled={busy || resendWait > 0} onClick={() => requestCode()}>
                {resendWait > 0 ? `Kirim ulang kode dalam ${resendWait} detik` : 'Kirim ulang kode'}
              </button>
              <button className="login-link" type="button" onClick={() => go('login')}>Batal</button>
            </div>
          </form>
        )}
        {mode === 'password' && (
          <form key="password" className="login-form login-recover" onSubmit={resetPassword}>
            <h1>Buat password baru</h1>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            <label>Password baru<PasswordInput name="newPassword" autoComplete="new-password" minLength={8} autoFocus /></label>
            <label>Ulangi password baru<PasswordInput name="confirmPassword" autoComplete="new-password" minLength={8} /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Mengganti…' : 'Ganti password'}</button>
            <button className="login-link" type="button" onClick={() => go('login')}>Batal</button>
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
