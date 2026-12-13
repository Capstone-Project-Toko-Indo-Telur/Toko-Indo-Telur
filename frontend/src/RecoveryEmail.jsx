import { useState } from 'react'
import { apiRequest } from './dashboardApi.js'

export default function RecoveryEmail({ account, setAccount }) {
  const [pending, setPending] = useState('')
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setMessage('')
    try {
      if (removing) {
        setAccount(await apiRequest('/api/auth/email', 'DELETE', { currentPassword: fields.get('currentPassword') }))
        setRemoving(false)
        setPending('')
        setMessage('Email pemulihan sudah dilepas.')
      } else if (pending) {
        setAccount(await apiRequest('/api/auth/email/verify', 'POST', { email: pending, code: fields.get('code') }))
        setPending('')
        setMessage('Email pemulihan berhasil diverifikasi.')
      } else {
        const email = fields.get('email').trim()
        await apiRequest('/api/auth/email/request', 'POST', { email, currentPassword: fields.get('currentPassword') })
        setPending(email)
        setMessage('Periksa email Anda. Kode berlaku 10 menit.')
      }
      form.reset()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }
  return <form className="nota-order-panel nota-account-card" onSubmit={submit}>
    <h2>Email pemulihan</h2>
    <p>{account.emailVerified ? account.email + ' (terverifikasi)' : 'Belum ada email terverifikasi.'}</p>
    {removing ? <><p>Setelah dilepas, kamu tidak bisa mereset password lewat email sampai email pemulihan diverifikasi lagi.</p>
      <label>Password saat ini<input key="remove-password" name="currentPassword" type="password" autoComplete="current-password" required /></label></>
      : pending ? <label>Kode verifikasi untuk {pending}<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required /></label>
      : <><label>Email baru<input name="email" type="email" maxLength={254} autoComplete="email" required /></label>
        <label>Password saat ini<input name="currentPassword" type="password" autoComplete="current-password" required /></label></>}
    {message && <p role="status">{message}</p>}
    <button className="nota-primary" disabled={busy}>{busy ? 'Memproses…' : removing ? 'Konfirmasi lepas email' : pending ? 'Verifikasi email' : 'Kirim kode verifikasi'}</button>
    {account.email && <button className="nota-primary" type="button" disabled={busy} onClick={() => { setRemoving(!removing); setMessage('') }}>
      {removing ? 'Batal' : 'Lepas email pemulihan'}</button>}
    {!removing && pending && <button className="nota-primary" type="button" disabled={busy} onClick={() => { setPending(''); setMessage('') }}>Ganti email atau minta kode baru</button>}
  </form>
}
