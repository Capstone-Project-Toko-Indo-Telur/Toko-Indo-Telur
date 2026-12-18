import { useEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import './ApkUpdater.css'

const updater = registerPlugin('AppUpdater')
export default function ApkUpdater() {
  const [release, setRelease] = useState(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [progress, setProgress] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const lock = useRef(false)
  const dialog = useRef(null)

  async function check(manual = false) {
    if (lock.current) return
    lock.current = true
    if (manual) setOpen(true)
    setBusy('check'); setMessage('')
    try {
      const result = await updater.check()
      setRelease(result)
      if (manual) setDismissed(false)
      if (!result.available) setMessage('Aplikasi sudah menggunakan versi terbaru.')
    } catch (error) {
      // Offline use remains available; failed background checks never interrupt the cashier.
      if (manual) setMessage(error.message || 'Tidak bisa memeriksa pembaruan. Periksa koneksi internet.')
    } finally { lock.current = false; setBusy('') }
  }

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let active = true
    const listener = updater.addListener('progress', ({ percent }) => { if (active) setProgress(percent) })
    const timer = setTimeout(() => { void check() }, 2000)
    const manual = () => { void check(true) }
    const online = () => { void check() }
    window.addEventListener('kasir:check-update', manual)
    window.addEventListener('online', online)
    return () => {
      active = false; clearTimeout(timer)
      listener.then(handle => handle.remove()).catch(() => {})
      window.removeEventListener('kasir:check-update', manual)
      window.removeEventListener('online', online)
    }
  }, [])

  useEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal() }, [open])

  async function install() {
    if (lock.current) return
    lock.current = true; setBusy('install'); setProgress(0); setMessage('')
    try {
      const result = await updater.install()
      setMessage(result.permissionRequired
        ? 'Aktifkan “Izinkan dari sumber ini”, kembali ke aplikasi, lalu tekan Unduh dan pasang lagi.'
        : 'Pemasang Android sudah dibuka. Pilih Update/Perbarui. Jika dibatalkan, kamu bisa mencoba lagi.')
    } catch (error) { setMessage(error.message || 'Pembaruan gagal. Silakan coba lagi.') }
    finally { lock.current = false; setBusy('') }
  }

  if (!Capacitor.isNativePlatform()) return null
  return <>
    {release?.available && !dismissed && !open && <aside className="apk-update-notice" aria-label="Pembaruan aplikasi">
      <button onClick={() => setOpen(true)}>Versi {release.versionName} tersedia · Lihat pembaruan</button>
      <button aria-label="Ingatkan nanti" onClick={() => setDismissed(true)}>×</button>
    </aside>}
    {open && <dialog ref={dialog} className="apk-update-dialog" aria-labelledby="apk-update-title"
      onCancel={event => { if (busy) event.preventDefault() }} onClose={() => setOpen(false)}>
      <h2 id="apk-update-title">Pembaruan aplikasi</h2>
      {release && <p>Versi terpasang: {release.currentVersion}</p>}
      {release?.available && <>
        <p><strong>Versi {release.versionName}</strong> tersedia ({(release.size / 1048576).toFixed(1)} MB).</p>
        <p>Simpan nota yang sedang dibuat sebelum memperbarui. Android akan meminta konfirmasi pemasangan. Jangan hapus aplikasi lama agar data lokal tetap tersimpan.</p>
      </>}
      {busy === 'check' && <p role="status">Memeriksa pembaruan…</p>}
      {busy === 'install' && <div role="status"><p>Mengunduh dan memeriksa APK… {progress}%</p><progress value={progress} max="100" /></div>}
      {message && <p role="status">{message}</p>}
      <footer>
        <button disabled={!!busy} onClick={() => { setDismissed(true); dialog.current.close() }}>Nanti</button>
        {release?.available
          ? <button className="apk-update-primary" disabled={!!busy} onClick={install}>Unduh dan pasang</button>
          : <button className="apk-update-primary" disabled={!!busy} onClick={() => check(true)}>Periksa lagi</button>}
      </footer>
    </dialog>}
  </>
}
