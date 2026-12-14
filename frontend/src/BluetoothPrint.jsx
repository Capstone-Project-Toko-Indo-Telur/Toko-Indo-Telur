import { registerPlugin } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'

const printer = registerPlugin('ThermalPrinter')
const testSlip = [
  '       TES PRINTER 58 MM',
  '================================',
  '12345678901234567890123456789012',
  'Telur ayam ras',
  '  1 rak x 56.000          56.000',
  '================================',
  '         TES SELESAI',
].join('\n')

function readPrinter(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (typeof saved?.address === 'string' && typeof saved.name === 'string') return saved
  } catch {
    // A new printer can be selected even when a saved preference is unreadable.
  }
  return null
}

export default function BluetoothPrint({ text, guest, notify, systemPrint, children }) {
  const key = guest ? 'indo-telur-printer-guest' : 'indo-telur-printer'
  const [saved, setSaved] = useState(() => readPrinter(key))
  const [devices, setDevices] = useState([])
  const [address, setAddress] = useState(saved?.address ?? '')
  const [action, setAction] = useState('')
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  const dialog = useRef(null)
  const inProgress = useRef(false)
  const selected = devices.find(device => device.address === address)
  const busy = Boolean(action)

  async function loadPrinters() {
    if (inProgress.current) return
    inProgress.current = true
    setAction('list')
    setDevices([])
    setError(null)
    setMessage('')
    try {
      const result = await printer.listPaired()
      setDevices(result.devices.map(device => ({ ...device, name: device.name || 'Perangkat Bluetooth' })))
    } catch (failure) {
      setError(failure)
    } finally {
      inProgress.current = false
      setAction('')
    }
  }

  function choosePrinter() {
    setAddress(saved?.address ?? '')
    dialog.current.showModal()
    void loadPrinters()
  }

  async function settings() {
    try {
      await printer.openSettings({ permissions: error?.code === 'PERMISSION' })
    } catch (failure) {
      setError(failure)
    }
  }

  useEffect(() => {
    function resume() {
      if (dialog.current?.open && document.visibilityState === 'visible') void loadPrinters()
    }
    document.addEventListener('visibilitychange', resume)
    return () => document.removeEventListener('visibilitychange', resume)
  }, [])

  async function send(target, test = false) {
    if (inProgress.current) return
    if (!target) return choosePrinter()
    inProgress.current = true
    setAction(test ? 'test' : 'print')
    setMessage('')
    setError(null)
    try {
      await printer.print({ address: target.address, text: test ? testSlip : text })
      if (test) {
        setMessage('Tes terkirim. Periksa hasil cetak di printer.')
        return
      }
      dialog.current?.close()
      setSaved(target)
      try {
        localStorage.setItem(key, JSON.stringify(target))
      } catch {
        notify('warning', 'Nota terkirim.', 'Pilihan printer gagal disimpan di perangkat.')
        return
      }
      notify('success', 'Nota dikirim ke ' + target.name + '.')
    } catch (failure) {
      if (dialog.current?.open) setError(failure)
      else notify('error', 'Cetak gagal.', failure.message + ' Pilih Atur printer untuk memeriksa koneksi.')
    } finally {
      inProgress.current = false
      setAction('')
    }
  }

  return (
    <>
      <div className="nota-detail-actions">
        <button className="nota-primary nota-wide-button" disabled={busy} aria-busy={action === 'print'}
          onClick={() => send(saved)}>
          {action === 'print' && <span className="nota-button-spinner" aria-hidden="true" />}
          {action === 'print' ? 'Mengirim…' : 'Cetak langsung'}
        </button>
        {children}
      </div>
      <section className="nota-printer" aria-label="Printer Bluetooth">
        <span>{saved ? saved.name + ' · 58 mm' : 'Printer belum dipilih'}</span>
        <button type="button" disabled={busy} className="nota-text-button" aria-haspopup="dialog" onClick={choosePrinter}>Atur printer</button>
      </section>
      <button className="nota-text-button" disabled={busy} onClick={systemPrint}>Cetak lewat sistem Android</button>
      <dialog className="nota-customer-dialog nota-printer-dialog" ref={dialog} aria-labelledby="printer-title"
        onCancel={event => { if (busy) event.preventDefault() }}>
        <header>
          <h2 id="printer-title">Printer Bluetooth 58 mm</h2>
          <button type="button" disabled={busy} onClick={() => dialog.current.close()} aria-label="Tutup">×</button>
        </header>
        <div className="nota-customer-fields">
          {action === 'list' && <p role="status">Memuat perangkat yang dipasangkan…</p>}
          {devices.length > 0 && <>
            <label>Perangkat yang dipasangkan
              <select value={selected?.address ?? ''} disabled={busy} onChange={event => {
                setAddress(event.target.value)
                setMessage('')
                setError(null)
              }}>
                <option value="">Pilih printer</option>
                {devices.map(device => <option key={device.address} value={device.address}>
                  {device.name} · {device.address.slice(-5)}
                </option>)}
              </select>
            </label>
            <p className="nota-muted">Setelah nota terkirim, aplikasi akan memakai printer ini untuk cetakan berikutnya.</p>
          </>}
          {!busy && !devices.length && !error && <p>Pasangkan printer POS-58 di pengaturan Bluetooth HP, lalu muat ulang daftar.</p>}
          {error && <p className="nota-backup-error" role="alert">{error.message}</p>}
          {message && <p role="status">{message}</p>}
          <div className="nota-printer-links">
            <button className="nota-text-button" disabled={busy} onClick={settings}>
              {error?.code === 'PERMISSION' ? 'Pengaturan izin aplikasi' : 'Pengaturan Bluetooth'}
            </button>
            <button className="nota-text-button" disabled={busy} onClick={loadPrinters}>Muat ulang</button>
          </div>
        </div>
        <footer>
          <button disabled={!selected || busy} onClick={() => send(selected, true)}>{action === 'test' ? 'Mengirim…' : 'Tes cetak'}</button>
          <button className="nota-primary" disabled={!selected || busy} onClick={() => send(selected)}>{action === 'print' ? 'Mengirim…' : 'Cetak nota'}</button>
        </footer>
      </dialog>
    </>
  )
}
