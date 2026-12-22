import { useRef, useState } from 'react'
import { remainingBill } from './ReceiptReturns.jsx'

const methods = { cash: 'Tunai', transfer: 'Transfer Bank', qris: 'QRIS' }
const labels = { unpaid: 'Belum Lunas', paid: 'Lunas', partial: 'Pembayaran sebagian (data lama)' }
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' })
const timestamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })

export default function ReceiptPayment({ receipt, record, busy, offline }) {
  const dialog = useRef(null)
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [method, setMethod] = useState('cash')
  const [error, setError] = useState('')
  const eligible = receipt.status === 'delivered' && receipt.paymentStatus === 'unpaid'
    && remainingBill(receipt) > 0
    && !receipt.local && !receipt.pending && !receipt.failed
  const paidDate = receipt.paidAt ? new Date(receipt.paidAt) : null

  async function submit(event) {
    event.preventDefault()
    if (submitting.current || busy || !eligible) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      if (await record(receipt, method)) dialog.current.close()
      else setError('Pembayaran belum terkonfirmasi. Periksa pesan kesalahan dan koneksi. Coba lagi dengan metode yang sama atau muat ulang nota untuk memeriksa hasil server.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return <section className="nota-detail-status" aria-label="Pembayaran nota">
    <h2>Pembayaran</h2>
    <p><strong className={'nota-sync-badge nota-sync-' + (receipt.paymentStatus === 'paid' ? 'success' : 'pending')}>
      {receipt.status === 'cancelled' ? 'Tidak ditagih (dibatalkan)' : receipt.paymentStatus === 'unpaid' && remainingBill(receipt) === 0 ? 'Tidak ada tagihan setelah retur' : labels[receipt.paymentStatus] ?? 'Status pembayaran belum tersedia'}
    </strong></p>
    {receipt.paymentStatus === 'paid' && <p>
      {methods[receipt.paymentMethod] ?? 'Metode tidak tersedia'} · {paidDate && Number.isFinite(paidDate.getTime())
        ? timestamp.format(paidDate) + ' WITA' : 'Waktu pembayaran tidak tersedia pada data lama'}
    </p>}
    {receipt.paymentStatus === 'unpaid' && receipt.status !== 'cancelled' && remainingBill(receipt) > 0 && <button className="nota-primary" disabled={!eligible || busy} onClick={() => { setError(''); dialog.current.showModal() }}>Catat Pembayaran</button>}
    {eligible && offline && <p>Pembayaran disimpan lokal; tunggu sinkronisasi untuk konfirmasi server.</p>}
    <dialog ref={dialog} className="nota-customer-dialog" aria-labelledby="receipt-payment-title"
      onCancel={event => { if (submitting.current) event.preventDefault() }}>
      <form onSubmit={submit}>
        <header><h2 id="receipt-payment-title">Catat Pembayaran</h2></header>
        <div className="nota-customer-fields">
          <p>Nota <strong>{receipt.number}</strong><br />{receipt.customer.name}</p>
          <p>Total tagihan setelah retur: <strong>{rupiah.format(remainingBill(receipt))}</strong></p>
          <p>Konfirmasikan hanya jika pembayaran sudah diterima secara tunai, transfer bank, atau QRIS. Aplikasi tidak memindahkan uang.</p>
          <label>Metode pembayaran<select value={method} disabled={saving} onChange={event => setMethod(event.target.value)}>
            {Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button type="button" disabled={saving} onClick={() => dialog.current.close()}>Batal</button>
          <button type="submit" className="nota-primary" disabled={saving || busy || !eligible} aria-busy={saving}>
            {saving ? 'Mencatat…' : 'Konfirmasi Pembayaran'}
          </button>
        </footer>
      </form>
    </dialog>
  </section>
}
