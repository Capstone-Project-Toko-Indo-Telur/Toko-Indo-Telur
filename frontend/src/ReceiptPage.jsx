import RecoveryEmail from './RecoveryEmail.jsx'
import ReceiptPayment from './ReceiptPayment.jsx'
import ReceiptReturns, { remainingBill } from './ReceiptReturns.jsx'
import BluetoothPrint from './BluetoothPrint.jsx'
import { createReceiptPdf } from './receiptPdf.js'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './ReceiptPage.css'
import { Pagination, usePagination } from './Pagination.jsx'
import { ProfileAvatar, ProfileDialog, readDashboardProfile } from './DashboardProfile.jsx'
import {
  apiRequest,
  dashboardRequest as remoteDashboardRequest,
  removeReceiptQueueEntry,
  syncQueuedReceipts,
  upsertReceiptQueueEntry,
} from './dashboardApi.js'
import { availableCatalog, readOfflineCatalog } from './offlineCatalog.js'
import { offlineAuth } from './offlineAuth.js'
import { createLocalWorkspace } from './localWorkspace.js'
import { openWorkspaceDatabase } from './workspaceDatabase.js'
import ConflictRepairDialog from './ConflictRepairDialog.jsx'

const productIcons = [
  ['egg', 'Telur'], ['grain', 'Beras'], ['oil', 'Minyak'], ['candy', 'Gula'], ['bread', 'Tepung'],
  ['noodles', 'Mi instan'], ['coffee', 'Kopi'], ['bottle', 'Minuman'], ['box', 'Lainnya'],
]

const historyStatuses = {
  draft: 'Draft',
  ready: 'Siap',
  delivered: 'Diantar',
  cancelled: 'Dibatalkan',
}

const itemUnitFilters = [
  ['all', 'Semua'], ['dus', 'Dus'], ['pcs', 'Pcs'],
  ['karung', 'Karung'], ['renceng', 'Renceng'], ['other', 'Lainnya'],
]
const commonItemUnits = new Set(['dus', 'pcs', 'karung', 'renceng'])

function historyDate(daysAgo = 0) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Makassar' }).format(new Date(Date.now() - daysAgo * 86400000))
}



const icons = {
  receipt: 'M5 3l2 1 2-1 3 1 3-1 2 1 2-1v18l-2-1-2 1-3-1-3 1-2-1-2 1z M8 8h8m-8 4h8m-8 4h5',
  history: 'M3 4v5h5 M3.5 9a9 9 0 1 1 0 6 M12 7v5l3 2',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5z m0 0 9 5 9-5 M12 12v10 M7.5 4.5l9 5v4',
  shop: 'M3 9l3-6h12l3 6v2a3 3 0 0 1-5 2 3 3 0 0 1-4 0 3 3 0 0 1-4 0 3 3 0 0 1-5-2z M5 14v7h14v-7 M10 21v-5h4v5',
  archive: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
  sync: 'M21 3v6h-6 M3 21v-6h6 M20 9a8.5 8.5 0 0 0-15-3L3 9m1 6a8.5 8.5 0 0 0 15 3l2-3',
  exit: 'M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5 M9 12h12m-5-5 5 5-5 5',
  wifi: 'M2 8a16 16 0 0 1 20 0 M5 12a11 11 0 0 1 14 0 M8 16a6 6 0 0 1 8 0 M12 20h.01',
  person: 'M14 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 8v8m-4-4h8',
  ledger: 'M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2z M6 17a2 2 0 0 1 2-2h11 M10 7h5 M10 11h3',
  more: 'M3.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0 M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0 M17.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  arrow: 'M4 12h15m-7-7 7 7-7 7',
  check: 'm5 12 4 4L19 6',
  back: 'm15 6-6 6 6 6',
  search: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  basket: 'M2 11h20M4 11l2 9h12l2-9M8 4l-4 7m12-7 4 7M9 12l1 8m5-8-1 8M5 15h14',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  download: 'M12 3v12m-5-5 5 5 5-5M3 15v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5',
  syncOk: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M7 12l3 3 6-6',
  syncPending: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 7v6m0 4h.01',
  upload: 'M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5',
  file: 'M5 2h9l5 5v15H5z M14 2v6h5 M12 18v-7m-3 3 3-3 3 3',
  shield: 'M12 2c2 2 5 3 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5c3 0 6-1 8-3z M8 12l3 3 5-6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 6v6l4 2',
  edit: 'm14 5 5 5M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 11v6m0-10h.01',
  plus: 'M12 5v14M5 12h14',
  oil: 'M9 19a7 7 0 0 0 12-5c0-4-5-7-7-12-1 2-2 4-4 6m-2-3c-2 4-5 6-5 9a4 4 0 0 0 8 0c0-3-2-5-3-9z',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM7 11h.01',
  share: 'M9 10l6-4m-6 8 6 4M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  truck: 'M2 4h12v13H2zM14 8h4l4 5v4h-8M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  egg: 'M12 2c4 0 8 7 8 12a8 8 0 1 1-16 0c0-5 4-12 8-12z',
  grain: 'M3 21 20 4M8 16c-4 0-5-3-2-6 3 0 4 3 2 6zm0 0c0 4 3 5 6 2 0-3-3-4-6-2zm5-5c-4 0-5-3-2-6 3 0 4 3 2 6zm0 0c0 4 3 5 6 2 0-3-3-4-6-2zm4-4c-1-3 1-5 5-5 0 4-2 6-5 5z',
  candy: 'M7 15a5 5 0 0 1 0-7l3-3a5 5 0 0 1 7 7l-3 3a5 5 0 0 1-7 0zM6 13l-4 1 2 3v3l4-4M16 5l4-2v3l2 2-4 1M9 6l3 10M12 4l3 10',
  bread: 'M3 14a2 2 0 0 1 0-4l4-4 5-2 5 2 4 4a2 2 0 0 1 0 4l-3 1-2 4-4 1-4-1-2-4zM7 6l1 9M17 6l-1 9M3 14l5 1m8 0 5-1',
  noodles: 'M3 12h18a9 9 0 0 1-5 8H8a9 9 0 0 1-5-8zM8 9c-3-2 2-3 0-5m4 5c-3-2 2-3 0-5m4 5c-3-2 2-3 0-5',
  coffee: 'M3 8h13v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 9h2a3.5 3.5 0 0 1 0 7h-2M6 3v2m4-2v2m4-2v2',
  bottle: 'M8 3h8m-7 0v4l-2 3v10a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V10l-2-3V3M7 13c4-3 6 3 10 0',
}

const thousands = new Intl.NumberFormat('id-ID')
function money(amount) {
  return 'Rp ' + thousands.format(amount)
}

function Icon({ name }) {
  return (
    <svg className="nota-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  )
}

function ActionIcon({ name, loading }) {
  return loading ? <span className="nota-button-spinner" aria-hidden="true" /> : <Icon name={name} />
}

const toastIcons = { success: 'syncOk', error: 'syncPending', warning: 'clock' }

function OperationToast({ notification, dismiss }) {
  const popover = useRef(null)

  useEffect(() => {
    const element = popover.current
    if (element?.showPopover) {
      if (element.matches(':popover-open')) element.hidePopover()
      element.showPopover()
    }
    const timer = window.setTimeout(() => dismiss(null), notification.type === 'success' ? 4500 : 7500)
    return () => window.clearTimeout(timer)
  }, [notification, dismiss])

  const toast = (
    <aside ref={popover} popover="manual" className={'nota-toast nota-toast-' + notification.type}>
      <Icon name={toastIcons[notification.type]} />
      <div role={notification.type === 'error' ? 'alert' : 'status'}>
        <strong>{notification.title}</strong>
        {notification.detail && <p>{notification.detail}</p>}
      </div>
      <button type="button" aria-label="Tutup notifikasi" onClick={() => dismiss(null)}>×</button>
    </aside>
  )
  return notification.dialog ? createPortal(toast, notification.dialog) : toast
}

const device = registerPlugin('KasirDevice')
async function downloadFile(name, blob) {
  if (Capacitor.isNativePlatform()) {
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return device.saveFile({ name, type: blob.type.split(';')[0], content })
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ReportExport({ disabled, exporting, onExport }) {
  const dialog = useRef(null)
  function submit(event) {
    event.preventDefault()
    const format = new FormData(event.currentTarget).get('format')
    dialog.current.close()
    if (!disabled) onExport(format)
  }
  return (
    <>
      <button type="button" className="nota-primary nota-export" disabled={disabled} aria-busy={exporting}
        aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>
        <ActionIcon name="download" loading={exporting} /> {exporting ? 'Mengekspor…' : 'Ekspor'}
      </button>
      <dialog ref={dialog} className="nota-customer-dialog" aria-label="Ekspor laporan"
        onClose={(event) => event.currentTarget.querySelector('form').reset()}>
        <form onSubmit={submit}>
          <header><h2>Ekspor laporan</h2></header>
          <div className="nota-export-options" role="radiogroup" aria-label="Format file">
            <label><input type="radio" name="format" value="xlsx" defaultChecked /> Excel (.xlsx)</label>
            <label><input type="radio" name="format" value="csv" /> CSV (.csv)</label>
          </div>
          <footer>
            <button type="button" onClick={() => dialog.current.close()}>Batal</button>
            <button type="submit" className="nota-primary" disabled={disabled}>Ekspor</button>
          </footer>
        </form>
      </dialog>
    </>
  )
}

function downloadCsv(name, rows) {
  const csv = rows.map((row) => row.map((value) => {
    const field = String(value ?? '')
    // Prefix cells a spreadsheet would run as a formula.
    const safeField = /^[\s]*[=+@-]|^[\t\r\n]/.test(field) ? "'" + field : field
    return '"' + safeField.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
  return downloadFile(name, new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
}

const historyPeriods = [
  ['all', 'Semua waktu'],
  ['0', 'Hari ini'],
  ['6', '7 hari'],
  ['29', '30 hari'],
]

const shortHistoryDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Makassar' })
const longHistoryDate = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Makassar' })

function ReceiptHistory({ receipts, openReceipt, exportReport, busy, exporting }) {
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const [period, setPeriod] = useState('all')
  const [status, setStatus] = useState('all')
  const today = historyDate()
  const yesterday = historyDate(1)
  const earliest = period === 'all' ? '' : historyDate(Number(period))
  const search = query.trim().toLocaleLowerCase('id-ID')
  const matchingTime = receipts.filter((receipt) =>
    (receipt.number + ' ' + receipt.customer.name).toLocaleLowerCase('id-ID').includes(search) &&
    (date ? receipt.date === date : receipt.date >= earliest),
  )
  const visible = matchingTime.filter((receipt) => status === 'all' || receipt.status === status)
  const historyPage = usePagination(visible, 10, JSON.stringify([search, date, period, status]))
  const total = visible.reduce((sum, receipt) => sum + remainingBill(receipt), 0)

  function exportHistory(format) {
    return exportReport(format, {
      title: 'Riwayat nota', filename: 'riwayat-nota', scope: date || historyPeriods.find(([key]) => key === period)[1],
      headers: ['Nomor', 'Pelanggan', 'Alamat', 'Tanggal', 'Waktu', 'Total (Rp)', 'Status', 'Sinkron'],
      amountColumn: 5, dateColumn: 3,
      rows: visible.map((receipt) => [receipt.number, receipt.customer.name, receipt.customer.address || receipt.customer.area,
        receipt.date, receipt.time.replace('.', ':'), remainingBill(receipt), historyStatuses[receipt.status], syncLabel(receipt)]),
    })
  }

  return (
    <>
      <div className="nota-heading nota-history-heading">
        <div><h1>Riwayat nota</h1><p>{receipts.length} nota tercatat</p></div>
        <ReportExport disabled={!visible.length || busy} exporting={exporting} onExport={exportHistory} />
      </div>
      <section className="nota-order-panel nota-history-filters" aria-label="Filter riwayat">
        <div className="nota-history-search">
          <label className="nota-item-search"><Icon name="search" /><input type="search" aria-label="Cari nomor nota atau nama toko" placeholder="Cari nomor nota atau nama toko" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label className="nota-history-date">Tanggal <input type="date" value={date} onChange={(event) => { setDate(event.target.value); setPeriod('all') }} /></label>
        </div>
        <div className="nota-categories nota-history-chips" role="group" aria-label="Rentang waktu">
          {historyPeriods.map(([value, label]) => <button key={value} aria-pressed={!date && period === value} onClick={() => { setPeriod(value); setDate('') }}>{label}</button>)}
        </div>
        <div className="nota-categories nota-history-chips" role="group" aria-label="Status nota">
          {Object.entries({ all: 'Semua', ...historyStatuses }).map(([value, label]) => {
            const count = value === 'all' ? matchingTime.length : matchingTime.filter((receipt) => receipt.status === value).length
            return <button key={value} aria-pressed={status === value} onClick={() => setStatus(value)}>{label} ({count})</button>
          })}
        </div>
      </section>
      <p className="nota-history-summary" role="status">{visible.length} nota · total <strong>{money(total)}</strong></p>
      <div className="nota-order-panel nota-history-table" id="nota-history-list">
        <table aria-label="Riwayat nota">
          <thead><tr>{['Nomor', 'Pelanggan', 'Waktu', 'Total', 'Status', 'Sinkron'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {historyPage.entries.map((receipt) => {
              const dateLabel = receipt.date === today ? 'Hari ini' : receipt.date === yesterday ? 'Kemarin' : formatReceiptDate(receipt.date)
              const synced = syncStatus(receipt) === 'success'
              return (
                <tr key={receipt.number} className="nota-history-row" onClick={() => openReceipt(receipt.number)}>
                  <th scope="row"><button type="button" className="nota-history-open" aria-label={'Lihat nota ' + receipt.number + ' untuk ' + receipt.customer.name} onClick={(event) => { event.stopPropagation(); openReceipt(receipt.number) }}>{receipt.number}</button></th>
                  <td><strong>{receipt.customer.name}</strong><small>{receipt.customer.area || '—'}</small></td>
                  <td><time dateTime={receipt.date + 'T' + receipt.time.replace('.', ':')}>{dateLabel}, {receipt.time}</time></td>
                  <td><strong>{money(remainingBill(receipt))}</strong>{receipt.reversals?.length > 0 && <small>Setelah pembatalan/retur</small>}</td>
                  <td><span className={'nota-history-status nota-history-' + receipt.status}>{historyStatuses[receipt.status]}</span></td>
                  <td><span className={'nota-history-sync' + (synced ? '' : ' nota-history-pending')} role="img" aria-label={syncLabel(receipt)}><Icon name={synced ? 'syncOk' : 'syncPending'} /></span></td>
                </tr>
              )
            })}
            {!visible.length && <tr><td colSpan={6}>Tidak ada nota yang cocok dengan filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pagination pagination={historyPage} label="riwayat nota" listId="nota-history-list" />
    </>
  )
}

function ItemIcon({ item }) {
  return <span className={'nota-item-icon nota-item-' + item.icon}><Icon name={item.icon} /></span>
}

function ItemCard({ item, quantity, setQuantity }) {
  return (
    <article className={'nota-item-card' + (quantity ? ' nota-item-selected' : '')}>
      <div className="nota-item-head">
        <ItemIcon item={item} />
        <div><h2>{item.name}</h2><strong>{money(item.price)}</strong> <span className="nota-muted">/ {item.unit}</span></div>
      </div>
      <div className="nota-item-controls">
        <span className="nota-muted">Stok {item.available} {item.unit}{item.reserved > 0 && <small className="nota-reserved">{item.reserved} {item.unit} di antrean</small>}</span>
        <div className="nota-quantity">
          <button type="button" aria-label={'Kurangi ' + item.name} disabled={!quantity} onClick={() => setQuantity(Math.max(0, quantity - 1))}>−</button>
          <output aria-label={'Jumlah ' + item.name}>{quantity}</output>
          <button type="button" className="nota-primary" aria-label={'Tambah ' + item.name} disabled={quantity >= item.available} onClick={() => setQuantity(Math.min(quantity + 1, item.available))}>+</button>
        </div>
      </div>
    </article>
  )
}

function Total({ total }) {
  return <div className="nota-total"><span>Total</span><strong>{money(total)}</strong></div>
}

function subtotal(item) {
  return Math.round(Math.round(item.price * 100) * Math.round(item.quantity * 1000) / 1000) / 100
}

function ItemRows({ items, remove, changePrice }) {
  const [editingKey, setEditingKey] = useState(null)
  const editing = items.find(item => itemKey(item) === editingKey)
  return <>{items.map((item) => (
    <div className="nota-order-row" key={itemKey(item)}>
      <ItemIcon item={item} />
      <div>
        <strong>{item.name}</strong>
        <div className="nota-muted">{item.quantity} {item.unit} × {remove ? thousands.format(item.price) : money(item.price)}</div>
        {remove && <strong>{money(subtotal(item))}</strong>}
      </div>
      {remove
        ? <div className="nota-cart-item-actions">
          {changePrice && <button type="button" className="nota-text-button" aria-label={'Ganti harga ' + item.name} aria-haspopup="dialog" onClick={() => setEditingKey(itemKey(item))}><Icon name="edit" /></button>}
          <button type="button" className="nota-text-button" aria-label={'Hapus ' + item.name} onClick={() => remove(itemKey(item))}><Icon name="trash" /></button>
        </div>
        : <strong>{money(subtotal(item))}</strong>}
    </div>
  ))}{editing && changePrice && <ReceiptPriceDialog item={editing} close={() => setEditingKey(null)} save={price => { changePrice(itemKey(editing), price); setEditingKey(null) }} />}</>
}

function ReceiptPriceDialog({ item, save, close }) {
  function submit(event) {
    event.preventDefault()
    const price = Number(new FormData(event.currentTarget).get('price'))
    if (Number.isFinite(price) && price >= 0 && price <= 999999999999.99) save(price)
  }
  return <dialog className="nota-customer-dialog" aria-labelledby="nota-price-title"
    ref={element => { if (element && !element.open) element.showModal() }}
    onCancel={event => { event.preventDefault(); close() }}>
    <form onSubmit={submit}>
      <header><h2 id="nota-price-title">Ganti harga</h2><button type="button" aria-label="Tutup" onClick={close}>×</button></header>
      <div className="nota-customer-fields">
        <strong>{item.name}</strong>
        <label>Harga per {item.unit} (Rp)<input name="price" type="number" inputMode="decimal" min="0" max="999999999999.99" step="0.01" required defaultValue={item.price} autoFocus /></label>
        <p className="nota-muted">Harga ini hanya berlaku untuk nota ini. Harga di daftar produk tetap sama.</p>
      </div>
      <footer><button type="button" onClick={close}>Batal</button><button type="submit" className="nota-primary">Ganti harga</button></footer>
    </form>
  </dialog>
}

const secondaryViews = new Set(['backup', 'sync', 'account'])

// Outline of the notch cut out of the phone tab bar: concave flares at the top edge, rounded bottom corners.
// x0 shifts it right, so the same shape can also clip a box that starts at the left flare.
function tabBarHole(width, height, x0 = 0, flare = 16, round = 16) {
  const x = (value) => value + x0
  return `M ${x(-flare)} 0 A ${flare} ${flare} 0 0 1 ${x(0)} ${flare} V ${height - round} A ${round} ${round} 0 0 0 ${x(round)} ${height}` +
    ` H ${x(width - round)} A ${round} ${round} 0 0 0 ${x(width)} ${height - round} V ${flare} A ${flare} ${flare} 0 0 1 ${x(width + flare)} 0 Z`
}

function Sidebar({ view, setView, pendingCount, profile, editProfile, signOut }) {
  // Phone only: the bottom tab bar keeps four main menus; the rest open from "Lainnya".
  // 'closing' keeps the sheet mounted until its exit animation ends.
  const [moreState, setMoreState] = useState('closed')
  const moreOpen = moreState === 'open'
  function closeMore() {
    setMoreState((state) => state === 'closed' || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'closed' : 'closing')
  }
  const navRef = useRef(null)
  const [notch, setNotch] = useState(null)
  useLayoutEffect(() => {
    const nav = navRef.current
    // Slide only when the menu changes; layout shifts (fonts, resize) snap without animation.
    const place = (still) => {
      // Phone keeps Backup/Sinkron/Akun under "Lainnya", so the visible active tab may be that button instead.
      const active = [...nav.querySelectorAll('[aria-current="page"], .nota-more.nota-selected')].find((element) => element.offsetWidth)
      const next = active && { top: active.offsetTop, height: active.offsetHeight, left: active.offsetLeft, width: active.offsetWidth, still }
      setNotch((prev) => prev && next && ['top', 'height', 'left', 'width'].every((key) => prev[key] === next[key]) ? prev : next)
    }
    place(false)
    const observer = new ResizeObserver(() => place(true))
    observer.observe(nav)
    return () => observer.disconnect()
  }, [view])
  const menus = [
    ['new', 'receipt', 'Nota baru'], ['history', 'history', 'Riwayat'], ['finance', 'ledger', 'Catatan keuangan', 'Keuangan'],
    ['products', 'box', 'Produk'], ['customers', 'shop', 'Pelanggan'],
    ['backup', 'archive', 'Backup'], ['sync', 'sync', 'Sinkron'], ['account', 'person', 'Akun'],
  ]
  const syncCount = pendingCount > 0 && <span className="nota-count">{pendingCount}</span>

  function open(key) {
    closeMore()
    setView(key)
  }

  return (
    <aside className="nota-sidebar">
      <button type="button" className="nota-brand" aria-haspopup="dialog" aria-label={'Pengaturan profil ' + profile.name} onClick={editProfile}>
        <ProfileAvatar profile={profile} />
        <span><strong>{profile.name}</strong><small>{profile.storeAddress}</small></span>
      </button>
      <nav id="nota-navigation" aria-label="Menu nota" ref={navRef}>
        {notch && <span className={'nota-notch' + (notch.still ? ' nota-notch-still' : '')} aria-hidden="true" style={{
          '--notch-y': notch.top + 'px', '--notch-h': notch.height + 'px',
          // Phone: a blur layer cut to exactly the hole shape, flares included (16px each side).
          '--notch-x': notch.left - 16 + 'px', '--notch-w': notch.width + 32 + 'px', '--notch-clip': "path('" + tabBarHole(notch.width, notch.top + notch.height, 16) + "')",
        }} />}
        {/* Phone tab bar: the dark background is drawn with a real hole, so whatever scrolls behind shows through the notch. */}
        {notch && <svg className="nota-tabbar-bg" aria-hidden="true" focusable="false">
          <mask id="nota-tabbar-mask">
            <rect width="100%" height="100%" fill="#fff" />
            <path className={'nota-tabbar-hole' + (notch.still ? ' nota-notch-still' : '')} d={tabBarHole(notch.width, notch.top + notch.height)}
              style={{ transform: 'translateX(' + notch.left + 'px)' }} />
          </mask>
          <rect width="100%" height="100%" mask="url(#nota-tabbar-mask)" />
        </svg>}
        {menus.map(([key, icon, label, shortLabel]) => (
          <Fragment key={key}>
            {key === 'backup' && <hr />}
            <button type="button" data-view={key} className={(view === key ? 'nota-selected ' : '') + (secondaryViews.has(key) ? 'nota-nav-secondary' : '')}
              aria-current={view === key ? 'page' : undefined} onClick={() => open(key)}>
              <Icon name={icon} /> {shortLabel ? <><span className="nota-label-long">{label}</span><span className="nota-label-short">{shortLabel}</span></> : <span>{label}</span>}{key === 'sync' && syncCount}
            </button>
          </Fragment>
        ))}
        <button type="button" className={'nota-more' + (secondaryViews.has(view) ? ' nota-selected' : '')} data-more
          aria-expanded={moreOpen} aria-controls="nota-more-sheet" onClick={() => (moreOpen ? closeMore() : setMoreState('open'))}>
          <Icon name="more" /> <span>Lainnya</span>
          {pendingCount > 0 && <span className="nota-more-dot" role="img" aria-label={pendingCount + ' nota belum sinkron'} />}
        </button>
      </nav>
      {moreState !== 'closed' && <>
        <button type="button" className={'nota-more-backdrop' + (moreOpen ? '' : ' is-closing')} aria-label="Tutup menu lainnya" onClick={closeMore} />
        <div id="nota-more-sheet" className={'nota-more-sheet' + (moreOpen ? '' : ' is-closing')} onKeyDown={(event) => event.key === 'Escape' && closeMore()}
          onAnimationEnd={(event) => event.target === event.currentTarget && !moreOpen && setMoreState('closed')}>
          {menus.filter(([key]) => secondaryViews.has(key)).map(([key, icon, label]) => (
            <button key={key} type="button" className={view === key ? 'nota-selected' : undefined} aria-current={view === key ? 'page' : undefined}
              onClick={() => open(key)} autoFocus={key === 'backup'}>
              <Icon name={icon} /> {label}{key === 'sync' && syncCount}
            </button>
          ))}
          <button type="button" onClick={signOut}><Icon name="exit" /> Keluar</button>
        </div>
      </>}
      <div className="nota-exit"><button type="button" onClick={signOut}><Icon name="exit" /> <span>Keluar</span></button></div>
    </aside>
  )
}

export default function ReceiptPage(props) {
  const scope = (import.meta.env.VITE_ANDROID_API_ORIGIN || location.origin) + ':' + props.account.id
  const [storage, setStorage] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true, opened
    openWorkspaceDatabase(scope, props.account.id).then(database => {
      opened = database
      if (active) { setStorage({ scope, database }); setError('') } else database.close()
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false; opened?.close() }
  }, [scope, props.account.id, attempt])
  if (storage?.scope !== scope) return <div className="login-checking" role="status">
    <p>{error || 'Menyiapkan penyimpanan offline…'}</p>
    {error && <><p>Data lama tidak dihapus. Jangan hapus data aplikasi.</p><button onClick={() => { setError(''); setAttempt(value => value + 1) }}>Coba lagi</button></>}
  </div>
  return <ReceiptWorkspace key={scope} {...props} storage={storage.database} />
}

function ReceiptWorkspace({ initialView = 'new', account, setAccount, signOut, offlineUntil, offlineUnavailable, storage }) {
  const workspaceScope = (import.meta.env.VITE_ANDROID_API_ORIGIN || location.origin) + ':' + account.id
  const offlineState = useRef(offlineUntil)
  useLayoutEffect(() => { offlineState.current = offlineUntil }, [offlineUntil])
  const [workspace] = useState(() => createLocalWorkspace(storage,
    workspaceScope,
    remoteDashboardRequest, () => !offlineState.current && navigator.onLine))
  const dashboardRequest = workspace.request
  const [localProfile, setProfile] = useState(() => workspace.view().profile || readDashboardProfile(workspaceScope))
  // Store settings and cached work are scoped to the server and account.
  const profile = { ...localProfile, name: account.displayName }
  const [editingProfile, setEditingProfile] = useState(false)
  const [directory, setDirectory] = useState([])
  const [items, setItems] = useState([])
  const [customUnits, setCustomUnits] = useState([])
  const [view, setView] = useState(initialView)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [customer, setCustomer] = useState(null)
  const [step, setStep] = useState(0)
  const [quantities, setQuantities] = useState({})
  const [specialPrices, setSpecialPrices] = useState({})
  const [savedReceipts, setReceipts] = useState([])
  const [incomeEntries, setIncomeEntries] = useState([])
  const [queue, setQueue] = useState(() => storage.readQueue())
  const [repairing, setRepairing] = useState(null)
  const queueRef = useRef(queue)
  const [receiptNumber, setReceiptNumber] = useState(null)
  const [editingDraft, setEditingDraft] = useState(null)
  const [reviewingQueued, setReviewingQueued] = useState(null)
  const [draftStockNotice, setDraftStockNotice] = useState(null)
  const historySelection = useRef(null)
  const [lastBackup, setLastBackup] = useState('')
  const [lastSync, setLastSync] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const [catalogAt, setCatalogAt] = useState(null)
  const catalogLoaded = useRef(false)
  const [notification, setNotification] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [activeOperation, setActiveOperation] = useState(null)
  const busy = activeOperation !== null
  const inProgress = useRef(false)
  const [notice, setNotice] = useState('')
  const [itemQuery, setItemQuery] = useState('')
  const [unitFilter, setUnitFilter] = useState('all')
  const [saveAs, setSaveAs] = useState('ready')

  function notify(type, title, detail) {
    const dialog = type === 'error' ? document.querySelector('.nota-page dialog[open]') : null
    setNotification({ type, title, detail, dialog })
  }

  function askConfirmation(title, message, labels) {
    return new Promise((resolve) => setConfirmation({ title, message, ...labels, resolve }))
  }

  const hasOpenReceipt = view === 'new' && (step === 1 || step === 2)
  useEffect(() => {
    if (!hasOpenReceipt) return
    function warnBeforeUnload(event) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [hasOpenReceipt])

  async function leaveReceipt(navigate) {
    if (activeOperation === 'save-receipt') return
    if (hasOpenReceipt) {
      const message = editingDraft || reviewingQueued
        ? 'Jika kamu meninggalkan halaman ini, perubahan nota yang belum disimpan akan dibatalkan.'
        : 'Jika kamu meninggalkan halaman ini, nota yang sedang dibuat akan dibatalkan.'
      const leave = await askConfirmation(step === 2 ? 'Tinggalkan halaman simpan nota?' : 'Tinggalkan pemilihan barang?', message,
        { cancelLabel: 'Tetap', acceptLabel: 'Tinggalkan' })
      if (!leave) return
    }
    navigate()
  }

  async function confirmSignOut() {
    if (busy || confirmation) return
    const message = 'Apakah Anda yakin ingin keluar?' + (hasOpenReceipt
      ? ' Perubahan nota yang belum disimpan akan dibatalkan.' : '')
    if (await askConfirmation('Keluar dari aplikasi?', message,
      { cancelLabel: 'Batal', acceptLabel: 'Keluar' })) {
      await signOut()
    }
  }

  async function saveProfile(values) {
    await dashboardRequest('/profile', 'PUT', values)
    setProfile(values)
    void refresh()
    notify('success', 'Pengaturan profil disimpan.')
  }

  async function updateQueue(entries) {
    await storage.writeQueue(entries)
    queueRef.current = entries
    setQueue(entries)
  }

  async function mutate(action, failureMessage, operation = 'update') {
    if (inProgress.current) return false
    inProgress.current = true
    setActiveOperation(operation)
    try {
      await action()
      return true
    } catch (error) {
      notify('error', failureMessage, error.message)
      return false
    } finally {
      inProgress.current = false
      setActiveOperation(null)
    }
  }

  async function applySnapshot(data) {
    if (data.profile) setProfile(data.profile)
    setCustomer(current => current ? workspace.resolve(current) : current)
    setQuantities(current => Object.fromEntries(Object.entries(current).map(([key, value]) => [key.endsWith(':selectedOrder') ? workspace.resolve(key.slice(0, -14)) + ':selectedOrder' : workspace.resolve(key), value])))
    setSpecialPrices(current => Object.fromEntries(Object.entries(current).map(([key, value]) => [workspace.resolve(key), value])))
    const capturedAt = data.capturedAt || new Date().toISOString()
    catalogLoaded.current = true
    setCatalogAt(capturedAt)
    setDirectory(data.customers)
    setItems(data.items)
    setCustomUnits(data.productUnits ?? [])
    setReceipts(data.receipts)
    setIncomeEntries(data.incomeEntries ?? [])
    setLastBackup(data.lastBackup ? formatBackupDate(new Date(data.lastBackup)) : 'Belum ada backup')
    setLastSync(data.lastSync ? formatBackupDate(new Date(data.lastSync)) : '')
    setLoadError(workspace.connectionError())
    const sentIds = new Set(data.receipts.map((receipt) => receipt.clientId))
    const remaining = workspace.resolve(queueRef.current.filter(({ payload }) => !sentIds.has(payload.clientId)))
    if (JSON.stringify(remaining) !== JSON.stringify(queueRef.current)) await updateQueue(remaining)
  }

  function loadSnapshot(signal) {
    const timeout = AbortSignal.timeout(6000)
    return dashboardRequest('', 'GET', undefined, signal ? AbortSignal.any([signal, timeout]) : timeout)
  }

  async function refresh(signal) {
    try {
      const data = await loadSnapshot(signal)
      if (!signal?.aborted) {
        await applySnapshot(data)
        return data
      }
    } catch (error) {
      if (signal?.aborted) return
      setLoadError(error.message)
      if (!catalogLoaded.current) {
        const cached = await readOfflineCatalog(workspaceScope).catch(() => null)
        if (!signal?.aborted && !catalogLoaded.current && cached) {
          catalogLoaded.current = true
          setDirectory(cached.customers)
          setItems(cached.items)
          setCustomUnits(cached.productUnits ?? [])
          setReceipts(cached.receipts ?? [])
          setIncomeEntries(cached.incomeEntries ?? [])
          setCatalogAt(cached.capturedAt)
        }
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  async function syncQueueEntries({ includeFailed = true, automatic = false } = {}) {
    if (offlineUntil || !navigator.onLine) {
      if (!automatic) notify('warning', 'Nota belum terkirim.', 'Tunggu koneksi dan verifikasi akun sebelum menyinkronkan.')
      return
    }
    const hasPending = workspace.pending().length || queueRef.current.some((entry) => includeFailed || !entry?.receipt?.failed)
    if (!hasPending) return
    await mutate(async () => {
      await workspace.sync()
      const result = await syncQueuedReceipts({
        sendReceipt: (payload, signal) => dashboardRequest('/receipts', 'POST', payload, signal),
        readQueue: () => queueRef.current,
        writeQueue: updateQueue,
        deferRemoval: true,
        includeFailed,
      })
      if (result.totalAttempted === 0) return
      const snapshot = await refresh()
      if (!snapshot && result.syncedCount) {
        notify('warning', 'Stok belum diperbarui.', 'Nota terkirim tetap di antrean sampai data server dimuat kembali.')
        return
      }
      if (!result.failedCount && !result.pendingCount) {
        if (result.syncedCount > 0) {
          notify('success', 'Sinkronisasi berhasil.', result.syncedCount + ' nota terkirim ke server.')
        }
      } else if (!automatic || result.syncedCount > 0 || result.failedCount > 0) {
        notify(
          result.syncedCount || result.pendingCount ? 'warning' : 'error',
          'Sinkronisasi belum selesai.',
          result.syncedCount + ' berhasil, ' + result.pendingCount + ' menunggu, ' + result.failedCount + ' gagal.',
        )
      }
    }, 'Sinkronisasi gagal.', 'sync')
  }

  async function refreshAndSync(signal) {
    const data = await refresh(signal)
    if (!signal?.aborted && data && queueRef.current.some((entry) => !entry?.receipt?.failed)) {
      await syncQueueEntries({ includeFailed: false, automatic: true })
    }
  }

  const loadDashboard = useEffectEvent(refreshAndSync)
  useEffect(() => {
    const controller = new AbortController()
    void loadDashboard(controller.signal)
    function online() {
      setIsOnline(true)
      void loadDashboard(controller.signal)
    }
    function offline() {
      setIsOnline(false)
    }
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    const syncTimer = setInterval(() => { if (!document.hidden) void loadDashboard(controller.signal) }, 30000)
    return () => {
      clearInterval(syncTimer)
      controller.abort()
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [offlineUntil])

  const receipts = [
    ...queue.filter(({ payload }) => !savedReceipts.some((receipt) => receipt.clientId === payload.clientId)).map(({ receipt }) => receipt),
    ...savedReceipts,
  ]
  const matched = directory.filter(({ name, owner }) =>
    (name + ' ' + owner).toLocaleLowerCase('id-ID').includes(query.trim().toLocaleLowerCase('id-ID')),
  )
  const customerPickerPage = usePagination(matched, 6, query.trim().toLocaleLowerCase('id-ID'))
  const pendingCount = receipts.filter((receipt) => syncStatus(receipt) !== 'success').length
  const availableItems = availableCatalog(items.filter(item => !item.archived), queue, reviewingQueued?.payload.clientId)
  const activeReceipt = receipts.find((receipt) => receipt.number === receiptNumber)
  const searchItem = itemQuery.trim().toLocaleLowerCase('id-ID')
  const visibleItems = availableItems.filter((item) => {
    const unit = item.unit.trim().toLocaleLowerCase('id-ID')
    const matchesUnit = unitFilter === 'all' || (unitFilter === 'other' ? !commonItemUnits.has(unit) : unit === unitFilter)
    return matchesUnit && item.name.toLocaleLowerCase('id-ID').includes(searchItem)
  })
  const itemPickerPage = usePagination(visibleItems, 8, JSON.stringify([searchItem, unitFilter]))
  const selectedItems = availableItems
    .map((item) => ({ ...item, price: specialPrices[itemKey(item)] ?? item.price, customPrice: specialPrices[itemKey(item)] !== undefined, quantity: readQuantity(quantities, itemKey(item)) }))
    .filter(({ quantity }) => quantity > 0)
    .sort((a, b) => (quantities[String(itemKey(a)) + ':selectedOrder'] ?? Number.MAX_SAFE_INTEGER) - (quantities[String(itemKey(b)) + ':selectedOrder'] ?? Number.MAX_SAFE_INTEGER))
  const total = selectedItems.reduce((sum, item) => sum + subtotal(item), 0)

  function openView(nextView) {
    historySelection.current = null
    setReceiptNumber(null)
    setEditingDraft(null)
    setReviewingQueued(null)
    setDraftStockNotice(null)
    setView(nextView)
    setQuery('')
    setAdding(false)
    setNotice('')
    window.scrollTo(0, 0)
    if (nextView !== 'customers' || hasOpenReceipt) {
      setCustomer(null)
      setStep(0)
      setQuantities({})
      setSpecialPrices({})
      setItemQuery('')
      setUnitFilter('all')
      setSaveAs('ready')
      customerPickerPage.setPage(1)
      itemPickerPage.setPage(1)
    }
  }

  function chooseCustomer(entry) {
    setCustomer(entry)
    setView('new')
    setStep(1)
    setNotice('')
    itemPickerPage.setPage(1)
    window.scrollTo(0, 0)
  }

  function showReceipt(number) {
    setReceiptNumber(number)
    window.scrollTo(0, 0)
  }

  function reviewQueuedReceipt(receipt) {
    const entry = queue.find((entry) => entry.receipt.number === receipt.number)
    if (!entry?.receipt.failed) return
    openView('new')
    chooseCustomer(receipt.customer)
    setReviewingQueued(entry)
    setSaveAs(receipt.status)
    setSpecialPrices(Object.fromEntries((receipt.lines || []).map(line => [line.key, line.price])))
    const adjusted = adjustDraftStock(receipt.quantities, availableCatalog(items, queue, entry.payload.clientId), receipt.lines)
    setQuantities(adjusted.quantities)
    setDraftStockNotice(adjusted)
    setNotice('Tinjau kembali nota ' + receipt.number + ' sebelum dikirim. Harga mengikuti katalog saat ini.')
  }

  async function openHistoryReceipt(number) {
    const selection = Symbol()
    historySelection.current = selection
    let receipt = receipts.find((entry) => entry.number === number)
    if (receipt?.local && receipt.failed) {
      reviewQueuedReceipt(receipt)
      return
    }
    if (receipt?.status !== 'draft') {
      showReceipt(number)
      return
    }

    let catalog = items
    let stockVerified = false
    if (!receipt.local) {
      let snapshot
      try {
        snapshot = await loadSnapshot()
      } catch {
        // The draft can still be opened with the last loaded catalog.
      }
      if (historySelection.current !== selection) return
      if (snapshot) {
        await applySnapshot(snapshot)
        if (historySelection.current !== selection) return
        receipt = snapshot.receipts.find((entry) => entry.number === number)
        if (!receipt) {
          notify('error', 'Nota tidak ditemukan.', number)
          return
        }
        if (receipt.status !== 'draft') {
          showReceipt(number)
          return
        }
        catalog = snapshot.items
        stockVerified = true
      }
    }

    openView('new')
    chooseCustomer(receipt.customer)
    setEditingDraft(receipt)
    setSaveAs('draft')
    setSpecialPrices(Object.fromEntries((receipt.lines || []).map(line => [line.key, line.price])))
    const adjusted = adjustDraftStock(receipt.quantities, availableCatalog(catalog, queueRef.current), receipt.lines)
    setQuantities(adjusted.quantities)
    setDraftStockNotice(adjusted)
    if (receipt.local) setNotice('Perubahan draft disimpan di perangkat dan dikirim saat koneksi kembali.')
    else setNotice('Melanjutkan draft ' + number + '. Harga mengikuti katalog saat ini.' +
      (stockVerified ? '' : ' Stok terbaru belum bisa diperiksa.'))
  }

  function saveCustomer(values, existing) {
    return mutate(async () => {
      const saved = await dashboardRequest(existing ? '/customers/' + existing.id : '/customers', existing ? 'PUT' : 'POST', values)
      setDirectory((current) => existing ? current.map((entry) => entry.id === saved.id ? saved : entry) : [...current, saved])
      await refresh()
      if (!existing) setQuery('')
      notify('success', existing ? 'Data pelanggan diperbarui.' : 'Pelanggan berhasil ditambahkan.', saved.name)
    }, existing ? 'Perubahan pelanggan gagal disimpan.' : 'Pelanggan gagal ditambahkan.')
  }

  async function saveReceipt() {
    await mutate(async () => {
      const adjusted = adjustDraftStock(quantities, availableItems, selectedItems)
      if (adjusted.removed.length || adjusted.reduced.length) {
        setQuantities(adjusted.quantities)
        setDraftStockNotice(adjusted)
        setStep(1)
        window.scrollTo(0, 0)
        return
      }
      const lines = selectedItems.map(({ key, name, unit, quantity, price, customPrice }) => ({ key, name, unit, quantity, price, customPrice }))
      const items = lines.map(({ key, quantity, price, customPrice }) => ({ key, quantity, price, customPrice }))
      if (editingDraft) {
        if (editingDraft.local) {
          const entry = queueRef.current.find(x => x.receipt.number === editingDraft.number)
          if (!entry || !entry.receipt.unsent) throw new Error('Nota sudah dikirim. Muat ulang sebelum mengedit.')
          await updateQueue(upsertReceiptQueueEntry(queueRef.current, {
            payload: { ...entry.payload, status: saveAs, items },
            receipt: { ...entry.receipt, status: saveAs, lines, quantities, total, failed: false, unsent: true },
          }))
          openView('history'); notify('success', 'Perubahan draft tersimpan di perangkat.'); return
        }
        let saved
        try {
          saved = await dashboardRequest('/receipts/' + encodeURIComponent(editingDraft.number) + '/draft', 'PUT', { status: saveAs, items })
        } catch (error) {
          if (error.status === 409) {
            const current = await refresh()
            const draft = current?.receipts.find((entry) => entry.number === editingDraft.number)
            if (draft?.status === 'draft') {
              const adjusted = adjustDraftStock(quantities, availableCatalog(current.items, queueRef.current), editingDraft.lines)
              if (adjusted.removed.length || adjusted.reduced.length) {
                setQuantities(adjusted.quantities)
                setDraftStockNotice(adjusted)
                setStep(1)
                window.scrollTo(0, 0)
                notify('warning', 'Stok berubah. Periksa kembali barang di draft.')
                return
              }
            }
          }
          throw error
        }
        const updated = await refresh()
        openView('history')
        if (saveAs === 'ready' && updated) showReceipt(saved.number)
        notify('success', 'Nota berhasil diperbarui.', saved.number)
        return
      }

      const clientId = reviewingQueued?.payload.clientId ?? crypto.randomUUID()
      const now = new Date()
      const payload = {
        clientId, customerId: customer.id, status: saveAs, createdAt: reviewingQueued?.payload.createdAt ?? now.toISOString(), items,
      }
      const receipt = {
        number: reviewingQueued?.receipt.number ?? 'Lokal-' + clientId.slice(0, 8),
        date: reviewingQueued?.receipt.date ?? historyDate(), time: reviewingQueued?.receipt.time ?? formatTime(now),
        customer, total, status: saveAs, quantities, lines, pending: true, local: true, failed: false,
      }
      const unsent = Boolean(offlineUntil || !navigator.onLine)
      const entry = { payload, receipt: { ...receipt, unsent } }
      await updateQueue(upsertReceiptQueueEntry(queueRef.current, entry))
      if (unsent) {
        setLoadError('Server tidak dapat dijangkau.')
        openView(saveAs === 'ready' ? 'history' : 'new')
        if (saveAs === 'ready') setReceiptNumber(receipt.number)
        notify('warning', 'Nota tersimpan di antrean perangkat.', saveAs === 'ready'
          ? 'Stok tersedia di perangkat ini sudah dikurangi sementara.' : 'Draft tidak mengurangi stok.')
        return
      }
      let saved
      try {
        saved = await dashboardRequest('/receipts', 'POST', payload, AbortSignal.timeout(10000))
      } catch (error) {
        if (error.status === 401) return // Keep the pending receipt for sync after sign-in.
        if (!error.offline) {
          const nextQueue = reviewingQueued
            ? upsertReceiptQueueEntry(queueRef.current, {
                payload,
                receipt: { ...receipt, failed: true, syncError: error.message },
              })
            : removeReceiptQueueEntry(queueRef.current, clientId)
          await updateQueue(nextQueue)
          await refresh()
          throw error
        }
        if (error.unsent) await updateQueue(upsertReceiptQueueEntry(queueRef.current, { payload, receipt: { ...receipt, unsent: true } }))
        setLoadError(error.message)
        openView(saveAs === 'ready' ? 'history' : 'new')
        if (saveAs === 'ready') setReceiptNumber(receipt.number)
        notify('warning', 'Nota tersimpan di antrean perangkat.', 'Buka menu Sinkron saat koneksi kembali.')
        return
      }
      // Remove the reservation only together with the server stock in applySnapshot.
      const updated = await refresh()
      if (saveAs === 'ready' && updated) {
        openView('history')
        showReceipt(saved.number)
      } else {
        openView('new')
      }
      notify('success', saveAs === 'draft' ? 'Draft berhasil disimpan.' : 'Nota berhasil disimpan.', saved.number)
    }, 'Nota gagal disimpan.', 'save-receipt')
  }

  async function updateReceiptStatus(receipt, status) {
    return mutate(async () => {
      await dashboardRequest('/receipts/' + encodeURIComponent(receipt.number) + '/status', 'PATCH', { status })
      await refresh()
      notify('success', 'Status nota diperbarui.', receipt.number + ' · ' + historyStatuses[status])
    }, 'Status nota gagal diperbarui.')
  }

  function recordPayment(receipt, paymentMethod) {
    return mutate(async () => {
      const payment = await dashboardRequest('/receipts/' + encodeURIComponent(receipt.number) + '/payment',
        'PATCH', { paymentMethod }, AbortSignal.timeout(10000))
      await refresh()
      // A confirmed payment remains valid even if refreshing the full snapshot fails.
      setReceipts(current => current.map(entry => entry.number === payment.number ? { ...entry, ...payment } : entry))
      notify('success', 'Pembayaran tercatat.', payment.number)
    }, 'Pembayaran belum terkonfirmasi.', 'payment')
  }

  async function receiptAdjustment(receipt, action, body) {
    if (action === 'refund' && !await askConfirmation('Konfirmasi pengembalian uang',
      'Apakah uang benar-benar sudah dikembalikan kepada pelanggan? Aplikasi hanya mencatat dan tidak memindahkan uang.',
      { cancelLabel: 'Belum', acceptLabel: 'Sudah dikembalikan' })) return false
    return mutate(async () => {
      await dashboardRequest('/receipts/' + encodeURIComponent(receipt.number) + '/' + action, action === 'refund' ? 'PATCH' : 'POST', body)
      await refresh()
      notify('success', 'Permintaan tersimpan.', workspace.pending().length ? 'Menunggu konfirmasi server. Periksa antrean sinkronisasi.' : 'Data nota dan stok sudah diperbarui.')
    }, 'Pembatalan/retur gagal disimpan.')
  }

  async function exportBackup() {
    return mutate(async () => {
      const data = await dashboardRequest('/backup', 'POST')
      await downloadFile('backup-indo-telur-' + historyDate() + '.json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      setLastBackup(formatBackupDate(new Date(data.createdAt)))
      notify('success', 'Backup berhasil dibuat.', 'File JSON siap diunduh.')
    }, 'Backup gagal dibuat.', 'backup')
  }

  function exportReport(format, report) {
    return mutate(async () => {
      const exportedOn = historyDate()
      const filename = report.filename + '-' + exportedOn + '.' + format
      const clickWindow = new Promise((resolve) => window.setTimeout(resolve, 400))
      await new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 0)))
      try {
        if (format === 'xlsx') {
          const { createReportWorkbook } = await import('./reportWorkbook.js')
          await downloadFile(filename, await createReportWorkbook(report, exportedOn))
        } else {
          await downloadCsv(filename, [report.headers, ...report.rows])
        }
        notify('success', 'Laporan siap diunduh.', filename)
      } finally {
        await clickWindow
      }
    }, 'Ekspor laporan gagal.', 'report')
  }

  async function restoreBackup(data, filename) {
    if (workspace.pending().length) { notify('warning', 'Selesaikan antrean perubahan sebelum memulihkan backup.'); return }
    if (!await askConfirmation('Pulihkan backup dari ' + filename + '?',
      'Menggunakan file backup akan mengosongkan database dan menggantinya dengan file backup, apakah anda yakin?')) return
    return mutate(async () => {
      if (queueRef.current.length) throw new Error('Selesaikan antrean sinkron sebelum memulihkan backup.')
      await applySnapshot(await dashboardRequest('/restore?replace=true', 'POST', data))
      notify('success', 'Data berhasil dipulihkan.')
    }, 'Pemulihan backup gagal.')
  }

  async function syncReceipts() {
    await mutate(async () => { await workspace.sync(); await refresh() }, 'Sinkronisasi perubahan gagal.', 'sync')
    await syncQueueEntries({ includeFailed: true, automatic: false })
  }

  async function discardReceipt(number) {
    if (!await askConfirmation('Hapus nota dari antrean?', 'Hapus nota ' + number + ' dari antrean perangkat ini?')) return
    return mutate(async () => {
      const entry = queueRef.current.find(({ receipt }) => receipt.number === number)
      if (!entry || !(entry.receipt.failed || entry.receipt.unsent)) {
        throw new Error('Status nota sudah berubah. Periksa kembali antrean.')
      }
      await updateQueue(removeReceiptQueueEntry(queueRef.current, entry.payload.clientId))
      notify('success', 'Nota dihapus dari antrean.', number)
    }, 'Nota gagal dihapus dari antrean.')
  }

  function changeQuantity(name, quantity) {
    setQuantities((current) => {
      const next = { ...current, [name]: quantity }
      const orderKey = String(name) + ':selectedOrder'
      if (quantity > 0 && next[orderKey] === undefined) next[orderKey] = Math.max(0, ...Object.entries(next).filter(([key, value]) => key.endsWith(':selectedOrder') && Number.isFinite(value)).map(([, value]) => value)) + 1
      if (quantity <= 0) delete next[orderKey]
      return next
    })
  }

  function saveItem(values, existing) {
    return mutate(async () => {
      await dashboardRequest('/products' + (existing ? '/' + existing.key : ''), existing ? 'PUT' : 'POST', { ...values, expectedStock: existing?.stock })
      await refresh()
      notify('success', existing ? 'Produk berhasil diperbarui.' : 'Produk berhasil ditambahkan.', values.name)
    }, 'Produk gagal disimpan.')
  }

  async function addProductUnit(value) {
    let saved
    await mutate(async () => {
      const { name } = await dashboardRequest('/product-units', 'POST', { name: value })
      setCustomUnits((current) => current.includes(name) ? current : [...current, name])
      saved = name
    }, 'Satuan gagal ditambahkan.', 'product-unit')
    return saved
  }

  async function archiveItem(entry) {
    if (!await askConfirmation('Hapus produk?', 'Hapus “' + entry.name + '” dari daftar produk?')) return false
    return mutate(async () => {
      await dashboardRequest('/products/' + entry.key, 'DELETE')
      await refresh()
      notify('success', 'Produk dihapus dari daftar.', entry.name)
    }, 'Produk gagal dihapus.')
  }

  function addIncome(values) {
    return mutate(async () => {
      await dashboardRequest('/income', 'POST', values)
      await refresh()
      notify('success', 'Pemasukan dicatat.', values.description + ' · ' + money(values.amount))
    }, 'Pemasukan gagal dicatat.')
  }

  async function removeIncome(entry) {
    if (!await askConfirmation('Hapus pemasukan?', 'Hapus pemasukan “' + entry.description + '”?')) return false
    return mutate(async () => {
      await dashboardRequest('/income/' + entry.id, 'DELETE')
      await refresh()
      notify('success', 'Pemasukan dihapus.', entry.description)
    }, 'Pemasukan gagal dihapus.')
  }

  return (
    <div className="nota-page">
      {confirmation && <ConfirmDialog {...confirmation} finish={(accepted) => {
        setConfirmation(null)
        confirmation.resolve(accepted)
      }} />}
      {notification && <OperationToast notification={notification} dismiss={setNotification} />}
      <Sidebar view={view} setView={(nextView) => leaveReceipt(() => openView(nextView))}
        pendingCount={pendingCount} profile={profile} editProfile={() => setEditingProfile(true)} signOut={confirmSignOut} />
      {editingProfile && <ProfileDialog profile={profile} save={saveProfile} close={() => setEditingProfile(false)} />}
      {repairing && <ConflictRepairDialog context={repairing} busy={busy} close={() => setRepairing(null)} save={body => mutate(async () => {
        await workspace.repair(repairing.op.operationId, body)
        setRepairing(null)
        await refresh()
        notify('success', 'Perbaikan tersimpan di perangkat.', workspace.pending().length ? 'Periksa antrean untuk hasil sinkronisasi.' : 'Sinkronisasi selesai.')
      }, 'Perbaikan gagal disimpan.')} />}
      <div className="nota-workspace">
        <header className="nota-topbar">
          <div className="nota-store-heading"><strong>{profile.storeName}</strong><div className="nota-date">{longHistoryDate.format(new Date())}</div></div>
          <div className="nota-account">
            <span className={'nota-online' + (!isOnline || loadError ? ' nota-offline' : '')}><Icon name="wifi" /> {loading ? 'Memuat' : !isOnline || loadError ? 'Offline' : 'Online'}</span></div>
        </header>

        <main className="nota-content">
          {loading && <p className="nota-message" role="status">Memuat data toko…</p>}
          {workspace.pending().length > 0 && <div className="nota-message" role="status">
            <p>{workspace.pending().length} perubahan tersimpan di perangkat, belum dikonfirmasi server.</p>
            <button disabled={busy} onClick={syncReceipts}>Sinkronkan perubahan</button>
            {workspace.pending()[0]?.error && <><p>{workspace.pending()[0].error}</p>
              <button disabled={busy} onClick={() => mutate(async () => {
                setRepairing(await workspace.inspect(workspace.pending()[0].operationId))
              }, 'Data server belum bisa diperiksa. Sambungkan internet dan coba lagi.')}>Perbaiki dan coba lagi</button>
              <button disabled={busy} onClick={async () => {
              const pending = workspace.pending()[0]
              if (await askConfirmation('Batalkan perubahan gagal?', 'Perubahan ini beserta perubahan lokal yang bergantung padanya akan dibatalkan. Data server tetap dipertahankan.')) {
                await mutate(async () => {
                  if (pending.localId && queueRef.current.some(entry => JSON.stringify(entry.payload).includes(pending.localId))) {
                    throw new Error('Masih ada nota yang memakai data ini. Batalkan nota tersebut di menu Sinkron terlebih dahulu.')
                  }
                  await workspace.discard(pending.operationId); await refresh()
                }, 'Perubahan belum bisa dibatalkan.')
              }
            }}>Batalkan perubahan gagal</button></>}
          </div>}
          {offlineUnavailable && <p className="nota-message" role="status">Akses offline belum aktif. Masuk ulang saat online untuk mengaktifkannya.</p>}
          {!loading && (offlineUntil || !isOnline || loadError) && <div className="nota-draft-stock-notice" role="status">
            <Icon name="info" />
            <div>
              <strong>Mode offline</strong>
              <p>{catalogAt ? 'Stok dan harga terakhir diterima ' + formatBackupDate(new Date(catalogAt)) + '. Nota baru masuk antrean.'
                : 'Katalog belum tersimpan. Sambungkan ke server untuk memuat produk dan pelanggan.'}</p>
              {offlineUntil && <p>Akses offline sampai {formatBackupDate(new Date(offlineUntil))}. Akun akan diperiksa sebelum sinkronisasi.</p>}
              {loadError && <p>{loadError}</p>}
              {loadError && !offlineUntil && <button className="nota-text-button" onClick={() => refreshAndSync()}>Coba sambungkan lagi</button>}
            </div>
          </div>}
          {view === 'new' && <div className="nota-heading">
            <div>
              <h1>Buat nota</h1>
              {view === 'new' && <p>Tiga langkah: pilih pelanggan, isi barang, lalu simpan.</p>}
            </div>
            {view === 'new' && (
              <ol className="nota-steps" aria-label="Langkah pembuatan nota">
                {['Pelanggan', 'Barang', 'Simpan'].map((label, index) => (
                  <li key={label} className={index < step ? 'nota-step-done' : undefined} aria-current={step === index ? 'step' : undefined}><span>{index < step ? <Icon name="check" /> : index + 1}</span>{label}</li>
                ))}
              </ol>
            )}
          </div>}
          {view === 'new' && editingDraft && !editingDraft.local && <button className="nota-text-button" disabled={busy}
            onClick={() => leaveReceipt(() => { const number = editingDraft.number; openView('history'); setReceiptNumber(number) })}>Lihat nota tersimpan / pembatalan</button>}

          {notice && <p className="nota-message" role="status">{notice}</p>}
          {view === 'new' && draftStockNotice &&
            <DraftStockNotice changes={draftStockNotice} draft={Boolean(editingDraft)} />}

          {view === 'new' && step === 0 && (
            <>
              <div className="nota-tools">
                <input type="search" aria-label="Cari nama toko atau pemilik" placeholder="Cari nama toko atau pemilik" value={query} onChange={(event) => setQuery(event.target.value)} />
                <button type="button" onClick={() => { setAdding(true); setNotice('') }} aria-haspopup="dialog"><Icon name="person" /> Pelanggan baru</button>
              </div>

              {adding && <CustomerForm save={saveCustomer} close={() => setAdding(false)} busy={busy} />}

              <div className="nota-grid" id="nota-customer-picker-list">
                {customerPickerPage.entries.map((entry) => (
                  <button type="button" className="nota-card" key={customerKey(entry)} onClick={() => chooseCustomer(entry)}>
                    <span className="nota-initial" aria-hidden="true">{entry.initial}</span>
                    <span className="nota-card-copy">
                      <strong>{entry.name}</strong>
                    <span>{[entry.owner, entry.area].filter(Boolean).join(' · ')}</span>
                    <small>{customerLastOrder(receipts, entry)}</small>
                    </span>
                    <Icon name="arrow" />
                  </button>
                ))}
              </div>
              <Pagination pagination={customerPickerPage} label="pemilihan pelanggan" listId="nota-customer-picker-list" />
              {matched.length === 0 && <p className="nota-message">Pelanggan tidak ditemukan.</p>}
              {view === 'new' && <p className="nota-repeat">Mau mengulang pesanan lama? <button onClick={() => openView('customers')}>Buka daftar pelanggan</button></p>}
            </>
          )}

          {view === 'new' && step === 1 && (
            <div className="nota-order-layout">
              <div className="nota-product-picker">
                <div className="nota-order-panel nota-customer-bar">
                  <Icon name="shop" />
                  <div><strong>{customer.name}</strong><div className="nota-muted">{customer.address || customer.area}</div></div>
                  {!editingDraft && !reviewingQueued && <button className="nota-text-button" onClick={() => { setStep(0); setQuery(''); window.scrollTo(0, 0) }}>Ganti</button>}
                </div>
                <label className="nota-item-search"><Icon name="search" /><input type="search" aria-label="Cari barang" placeholder="Cari barang, misal: telur" value={itemQuery} onChange={(event) => setItemQuery(event.target.value)} /></label>
                <div className="nota-categories nota-item-unit-filters" role="group" aria-label="Filter satuan barang">
                  {itemUnitFilters.map(([value, label]) => (
                    <button key={value} aria-pressed={unitFilter === value} onClick={() => setUnitFilter(value)}>{label}</button>
                  ))}
                </div>
                <div className="nota-item-grid" id="nota-item-picker-list">
                  {itemPickerPage.entries.map((item) => <ItemCard key={itemKey(item)} item={item} quantity={readQuantity(quantities, itemKey(item))} setQuantity={(quantity) => changeQuantity(itemKey(item), quantity)} />)}
                </div>
                <Pagination pagination={itemPickerPage} label="pemilihan barang" listId="nota-item-picker-list" />
                {!visibleItems.length && <p className="nota-muted">Barang tidak ditemukan.</p>}
              </div>
              {selectedItems.length > 0 && <a className="nota-cart-shortcut" href="#nota-cart">Keranjang · {money(total)} <Icon name="arrow" /></a>}
              <section id="nota-cart" className="nota-order-panel nota-cart" aria-labelledby="nota-cart-title" tabIndex={-1}>
                <div className="nota-order-header">
                  <h2 id="nota-cart-title">Keranjang nota</h2><span className="nota-cart-count">{selectedItems.length} barang</span>
                </div>
                {selectedItems.length
                  ? <div className="nota-order-rows"><ItemRows items={selectedItems} changePrice={(key, value) => { const price = Number(value); if (Number.isFinite(price) && price >= 0 && price <= 999999999999.99) setSpecialPrices(current => ({ ...current, [key]: Math.round(price * 100) / 100 })) }} remove={(key) => changeQuantity(key, 0)} /></div>
                  : <div className="nota-cart-empty"><Icon name="basket" /><strong>Keranjang masih kosong</strong><p>Tekan tombol + pada barang.</p></div>}
                <div className="nota-cart-footer">
                  <Total total={total} />
                  <button className="nota-primary nota-wide-button" disabled={!selectedItems.length} onClick={() => { setStep(2); window.scrollTo(0, 0) }}>Lanjut simpan nota <Icon name="arrow" /></button>
                </div>
              </section>
            </div>
          )}

          {view === 'new' && step === 2 && (
            <div className="nota-order-layout">
              <div className="nota-review">
                <section className="nota-order-panel nota-recipient">
                  <p className="nota-muted">Nota untuk</p>
                  <h2>{customer.name}</h2>
                  <p className="nota-muted">{customer.address || customer.area}</p>
                </section>
                <section className="nota-order-panel">
                  <div className="nota-order-header"><h2>Periksa barang</h2><button className="nota-text-button" onClick={() => setStep(1)}><Icon name="back" /> Ubah barang</button></div>
                  <div className="nota-order-rows"><ItemRows items={selectedItems} /></div>
                </section>
              </div>
              <form className="nota-order-panel nota-save" onSubmit={(event) => { event.preventDefault(); saveReceipt() }}>
                <fieldset>
                  <legend>Simpan sebagai</legend>
                  <label><input type="radio" name="nota-status" value="ready" checked={saveAs === 'ready'} onChange={() => setSaveAs('ready')} /><span><strong>Siap diantar</strong><small>Stok tersedia langsung berkurang di perangkat ini.</small></span></label>
                  <label><input type="radio" name="nota-status" value="draft" checked={saveAs === 'draft'} onChange={() => setSaveAs('draft')} /><span><strong>Draft</strong><small>Belum final. Stok belum berkurang.</small></span></label>
                </fieldset>
                <Total total={total} />
                <button className="nota-primary nota-wide-button" disabled={busy || !selectedItems.length}>{busy ? 'Menyimpan…' : 'Simpan nota'}</button>
              </form>
            </div>
          )}

          {view === 'history' && <>
            <div hidden={Boolean(activeReceipt)}><ReceiptHistory receipts={receipts} openReceipt={openHistoryReceipt}
              exportReport={exportReport} busy={busy} exporting={activeOperation === 'report'} /></div>
            {activeReceipt && <ReceiptDetail key={activeReceipt.number} receipt={activeReceipt} items={items} profile={profile}
              back={() => { setReceiptNumber(null); window.scrollTo(0, 0) }} updateStatus={updateReceiptStatus} busy={busy} notify={notify} adjustment={receiptAdjustment}
              recordPayment={recordPayment} offline={Boolean(offlineUntil || !isOnline || loadError)} />}
          </>}
          {view === 'customers' && <CustomersView customers={directory} receipts={receipts} items={items}
            save={saveCustomer} busy={busy}
            add={() => { openView('new'); setAdding(true) }}
            repeat={(entry, receipt) => {
              openView('new')
              chooseCustomer(entry)
              setSpecialPrices(Object.fromEntries((receipt.lines || []).map(line => [line.key, line.price])))
              const savedOrder = new Map((receipt.lines || []).map((line, index) => [String(line.key), index + 1]))
              setQuantities(Object.fromEntries(availableItems.flatMap((item, index) => {
                const quantity = Math.min(item.available, readQuantity(receipt.quantities, itemKey(item)))
                return quantity > 0 ? [[itemKey(item), quantity], [String(itemKey(item)) + ':selectedOrder', savedOrder.get(String(itemKey(item))) ?? (receipt.lines || []).length + index + 1]] : []
              })))
              setNotice('Periksa barang dan jumlah sebelum menyimpan nota baru.')
            }} />}
          {view === 'finance' && <FinanceView receipts={savedReceipts} entries={incomeEntries} add={addIncome} remove={removeIncome}
            busy={busy} offline={!isOnline || Boolean(loadError)} exportReport={exportReport} exporting={activeOperation === 'report'} />}
          {view === 'products' && <ProductsView items={availableItems} customUnits={customUnits} addUnit={addProductUnit}
            save={saveItem} archive={archiveItem} busy={busy} savingUnit={activeOperation === 'product-unit'} />}
          {view === 'backup' && <BackupView items={items} customers={directory} receipts={savedReceipts} lastBackup={lastBackup}
            exportBackup={exportBackup} restore={restoreBackup} busy={busy} exporting={activeOperation === 'backup'} notify={notify} />}
          {view === 'sync' && <SyncView receipts={receipts} lastSync={lastSync} sync={syncReceipts} discard={discardReceipt} review={reviewQueuedReceipt}
            busy={busy} syncing={activeOperation === 'sync'} />}
          {view === 'account' && <AccountView account={account} setAccount={setAccount} signOut={confirmSignOut} profile={profile}
            editProfile={() => setEditingProfile(true)} notify={notify} />}
        </main>
      </div>
    </div>
  )
}

function formatTime(date) {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date).replace(':', '.')
}

function formatReceiptDate(date) {
  return shortHistoryDate.format(new Date(date + 'T00:00:00+08:00'))
}

function formatBackupDate(date) {
  return shortHistoryDate.format(date) + ', ' + formatTime(date)
}

function readQuantity(quantities, name) {
  return quantities && Object.hasOwn(quantities, name) ? quantities[name] : 0
}

function itemKey(item) {
  return item.key ?? item.name
}

function adjustDraftStock(quantities, items, lines = []) {
  const catalog = new Map(items.map((item) => [itemKey(item), item]))
  const names = new Map(lines.map((line) => [line.key, line.name]))
  const adjusted = { quantities: {}, removed: [], reduced: [] }
  const savedOrder = new Map(lines.map((line, index) => [String(line.key), index + 1]))
  for (const [key, quantity] of Object.entries(quantities ?? {})) {
    if (key.endsWith(':selectedOrder')) continue
    if (quantity <= 0) continue
    const item = catalog.get(key)
    const name = item?.name ?? names.get(key) ?? 'Produk #' + key
    if (!item || item.archived || item.available <= 0) {
      adjusted.removed.push(name + (!item || item.archived ? ' (tidak aktif)' : ' (stok habis)'))
      continue
    }
    adjusted.quantities[key] = Math.min(quantity, item.available)
    adjusted.quantities[key + ':selectedOrder'] = quantities[key + ':selectedOrder'] ?? savedOrder.get(key) ?? savedOrder.size + Object.keys(adjusted.quantities).length
    if (quantity > item.available) adjusted.reduced.push(name + ' (' + quantity + ' → ' + item.available + ' ' + item.unit + ')')
  }
  return adjusted
}

function DraftStockNotice({ changes, draft }) {
  if (!changes.removed.length && !changes.reduced.length) return null
  return (
    <div className="nota-draft-stock-notice" role="status">
      <Icon name="info" />
      <div>
        <strong>Barang di {draft ? 'draft' : 'nota'} disesuaikan</strong>
        {changes.removed.length > 0 && <p>Dihapus dari keranjang karena stok habis atau produk tidak aktif: {changes.removed.join(', ')}.</p>}
        {changes.reduced.length > 0 && <p>Jumlah dikurangi sesuai stok tersedia: {changes.reduced.join(', ')}.</p>}
        <p>{draft ? 'Simpan nota untuk menerapkan perubahan pada draft.' : 'Periksa kembali jumlah barang sebelum menyimpan nota.'}</p>
      </div>
    </div>
  )
}

function ConfirmDialog({ title, message, finish, cancelLabel = 'No', acceptLabel = 'Yes' }) {
  const dialogRef = useRef(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={dialogRef} className="nota-customer-dialog nota-confirm-dialog" aria-labelledby="confirm-title"
      aria-describedby="confirm-message" onCancel={(event) => { event.preventDefault(); finish(false) }}>
      <header><h2 id="confirm-title">{title}</h2></header>
      <p id="confirm-message" className="nota-customer-fields">{message}</p>
      <footer>
        <button type="button" autoFocus onClick={() => finish(false)}>{cancelLabel}</button>
        <button type="button" className="nota-primary" onClick={() => finish(true)}>{acceptLabel}</button>
      </footer>
    </dialog>
  )
}

function BackupView({ items, customers, receipts, lastBackup, exportBackup, restore, busy, exporting, notify }) {
  async function importBackup(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    let data
    try {
      data = JSON.parse(await file.text())
      if (![2,3].includes(data?.version)) throw new Error()
    } catch {
      notify('error', 'File backup tidak valid.', 'Pilih file JSON dari backup akun toko.')
      return
    }
    await restore(data, file.name)
  }

  return (
    <div className="nota-maintenance">
      <div className="nota-heading"><div><h1>Backup dan pulihkan</h1><p>Simpan salinan data ke file, lalu pulihkan jika ganti HP atau data hilang.</p></div></div>
      <div className="nota-backup-grid">
        <section className="nota-order-panel nota-backup-card">
          <span className="nota-maintenance-icon"><Icon name="archive" /></span>
          <h2>Simpan cadangan</h2>
          <p>Produk, pelanggan, dan nota yang tersimpan di PostgreSQL dicadangkan ke satu file.</p>
          <div className="nota-last-backup"><Icon name="shield" /> <span>Backup terakhir: <strong>{lastBackup}</strong></span></div>
          <dl className="nota-backup-counts">
            {[['Produk', items.filter((item) => !item.archived).length], ['Pelanggan', customers.length], ['Nota', receipts.length]].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
          </dl>
          <button className="nota-primary nota-wide-button" disabled={busy} aria-busy={exporting} onClick={exportBackup}>
            <ActionIcon name="download" loading={exporting} /> {exporting ? 'Membuat backup…' : 'Ekspor file backup'}
          </button>
        </section>
        <section className="nota-order-panel nota-backup-card">
          <span className="nota-maintenance-icon nota-restore-icon"><Icon name="upload" /></span>
          <h2>Pulihkan dari file</h2>
          <p>Pilih file backup (.json) untuk mengganti data toko. Riwayat pergerakan stok lama akan terhapus. Akun tetap dapat digunakan.</p>
          <label className="nota-file-button"><input type="file" accept=".json,application/json" disabled={busy} onChange={importBackup} /><Icon name="file" /> Pilih file backup</label>
        </section>
      </div>
    </div>
  )
}

const syncStatuses = {
  pending: ['Menunggu', 'clock'],
  failed: ['Gagal', 'syncPending'],
  success: ['Berhasil', 'syncOk'],
}

function syncStatus(receipt) {
  return receipt.failed ? 'failed' : receipt.pending ? 'pending' : 'success'
}

function syncLabel(receipt) {
  const status = syncStatus(receipt)
  return status === 'success' ? 'Tersinkron' : syncStatuses[status][0]
}

function AccountView({ account, setAccount, signOut, profile, editProfile, notify }) {
  const [saving, setSaving] = useState('')

  async function saveAccount(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving('account')
    try {
      setAccount(await apiRequest('/api/auth/account', 'PUT', { username: form.get('username'), displayName: form.get('displayName') }))
      notify('success', 'Data akun disimpan.')
    } catch (error) {
      notify('error', 'Data akun belum disimpan.', error.message)
    } finally {
      setSaving('')
    }
  }

  async function changePassword(event) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      notify('error', 'Password baru belum sama.', 'Ketik password baru yang sama di kedua kolom.')
      return
    }
    setSaving('password')
    try {
      await apiRequest('/api/auth/password', 'PUT', { currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') })
      formElement.reset()
      if (offlineAuth) {
        try {
          await offlineAuth.forget(account.id)
          await offlineAuth.enroll(account, form.get('newPassword'))
        } catch {
          notify('warning', 'Password diganti.', 'Akses offline gagal diperbarui. Masuk ulang saat online.')
          return
        }
      }
      notify('success', 'Password diganti.', 'Perangkat lain yang memakai akun ini sudah dikeluarkan.')
    } catch (error) {
      notify('error', 'Password belum diganti.', error.message)
    } finally {
      setSaving('')
    }
  }

  return (
    <div className="nota-maintenance">
      <div className="nota-heading"><div><h1>Akun</h1><p>Atur nama, username, dan password untuk masuk ke kasir.</p></div></div>
      <div className="nota-account-grid">
        <section className="nota-order-panel nota-account-card nota-account-summary">
          <ProfileAvatar profile={profile} />
          <h2>{account.displayName}</h2>
          <p>@{account.username}</p>
          <button type="button" onClick={editProfile}><Icon name="person" /> Ubah foto dan tampilan toko</button>
          <button type="button" className="nota-text-button" onClick={signOut}><Icon name="exit" /> Keluar dari perangkat ini</button>
        </section>
        <form className="nota-order-panel nota-account-card" onSubmit={saveAccount}>
          <h2>Data login</h2>
          <label>Nama tampilan<input name="displayName" defaultValue={account.displayName} maxLength={80} required /></label>
          <label>Username<input name="username" defaultValue={account.username} minLength={3} maxLength={32} pattern="[a-zA-Z0-9._]+"
            autoCapitalize="none" spellCheck="false" autoComplete="username" required /></label>
          <p className="nota-account-hint">Huruf kecil, angka, titik, atau garis bawah. Dipakai saat masuk.</p>
          <button className="nota-primary" type="submit" disabled={saving !== ''}>{saving === 'account' ? 'Menyimpan…' : 'Simpan data login'}</button>
        </form>
        <form className="nota-order-panel nota-account-card" onSubmit={changePassword}>
          <h2>Ganti password</h2>
          <label>Password saat ini<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
          <label>Password baru<input name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
          <label>Ulangi password baru<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
          <p className="nota-account-hint">Minimal 8 karakter. Perangkat lain akan otomatis keluar.</p>
          <button className="nota-primary" type="submit" disabled={saving !== ''}>{saving === 'password' ? 'Mengganti…' : 'Ganti password'}</button>
        </form>
        <RecoveryEmail account={account} setAccount={setAccount} />
      </div>
    </div>
  )
}

const makassarDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Makassar' })
const monthNames = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('id-ID', { month: 'long' }).format(new Date(2026, index, 15)))
const incomeCategories = ['Penjualan lain', 'Titipan', 'Lain-lain']
const financePageSize = 10

function financeDateLabel(date) {
  return shortHistoryDate.format(new Date(date + 'T12:00:00+08:00'))
}

function IncomeDialog({ save, close, busy }) {
  const today = historyDate()
  const [category, setCategory] = useState('Lain-lain')
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const saved = await save({
      date: form.get('date'),
      description: form.get('description').trim(),
      category: category || form.get('customCategory').trim(),
      amount: Number(form.get('amount')),
    })
    if (saved) close()
  }
  return (
    <dialog className="nota-customer-dialog" aria-labelledby="nota-income-title"
      ref={(element) => { if (element && !element.open) element.showModal() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <form onSubmit={submit}>
        <header><h2 id="nota-income-title">Catat pemasukan</h2><button type="button" aria-label="Tutup" onClick={close}>×</button></header>
        <div className="nota-customer-fields">
          <label>Tanggal<input name="date" type="date" defaultValue={today} max={today} required /></label>
          <label>Keterangan<input name="description" placeholder="Misal: Jual kardus bekas" maxLength={200} required pattern=".*\S.*" /></label>
          <label>Kategori
            <select name="category" value={category} onChange={(event) => setCategory(event.target.value)}>
              {incomeCategories.map((name) => <option key={name} value={name}>{name}</option>)}
              <option value="">Tulis kategori sendiri…</option>
            </select>
          </label>
          {category === '' && <label>Nama kategori<input name="customCategory" maxLength={60} required pattern=".*\S.*" /></label>}
          <label>Nominal (Rp)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="Misal: 25000" required /></label>
          <p className="nota-account-hint">Pemasukan dari nota yang sudah dibayar tercatat otomatis. Isi ini hanya untuk uang masuk di luar nota.</p>
        </div>
        <footer><button type="button" onClick={close}>Batal</button><button type="submit" disabled={busy} className="nota-primary">Simpan pemasukan</button></footer>
      </form>
    </dialog>
  )
}

function FinanceView({ receipts, entries, add, remove, busy, offline, exportReport, exporting }) {
  const [selectedNumber, setSelectedNumber] = useState(null)
  const selectedReceipt = receipts.find(receipt => receipt.number === selectedNumber)
  const [today] = useState(historyDate)
  const [month, setMonth] = useState(today.slice(5, 7))
  const [year, setYear] = useState(today.slice(0, 4))
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)

  // Paid receipts count on the day they were paid; manual entries on their own date.
  const records = [
    ...receipts.filter((receipt) => receipt.paymentStatus === 'paid' && receipt.paidAt).map((receipt) => ({
      key: 'nota-' + receipt.number, date: makassarDay.format(new Date(receipt.paidAt)),
      receiptNumber: receipt.number, title: receipt.customer.name, detail: 'Penjualan', category: 'Penjualan', amount: receipt.paidAmount ?? receipt.total,
    })),
    ...receipts.flatMap(receipt => (receipt.reversals || []).filter(entry => entry.refunded && entry.refundedAt).map(entry => ({
      key: 'refund-' + entry.id, date: makassarDay.format(new Date(entry.refundedAt)),
      receiptNumber: receipt.number, title: receipt.customer.name, detail: entry.reason || 'Pengembalian uang', category: 'Retur', amount: -entry.refundDue,
    }))),
    ...entries.map((entry) => ({
      key: 'manual-' + entry.id, entry, date: entry.date,
      title: entry.description, detail: 'Dicatat manual', category: entry.category, amount: entry.amount,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
  const years = [...new Set([today.slice(0, 4), ...records.map((record) => record.date.slice(0, 4))])].sort().reverse()
  const prefix = year + (month === 'all' ? '' : '-' + month)
  const search = query.trim().toLocaleLowerCase('id-ID')
  const visible = records.filter((record) => record.date.startsWith(prefix) &&
    (record.title + ' ' + record.detail + ' ' + record.category + ' ' + (record.receiptNumber || '')).toLocaleLowerCase('id-ID').includes(search))
  const total = visible.reduce((sum, record) => sum + record.amount, 0)
  const average = visible.length ? Math.round(total / visible.length) : 0
  const periodLabel = month === 'all' ? 'Tahun ' + year : monthNames[Number(month) - 1] + ' ' + year
  const pages = Math.max(1, Math.ceil(visible.length / financePageSize))
  const currentPage = Math.min(page, pages)
  const shown = visible.slice((currentPage - 1) * financePageSize, currentPage * financePageSize)
  const firstPage = Math.max(1, Math.min(currentPage - 2, pages - 4))
  const pageNumbers = Array.from({ length: Math.min(5, pages) }, (_, index) => firstPage + index)

  function filter(update) {
    update()
    setPage(1)
  }

  function exportFinance(format) {
    return exportReport(format, {
      title: 'Catatan pemasukan', filename: 'catatan-keuangan-' + prefix, scope: periodLabel,
      headers: ['Tanggal', 'Keterangan', 'Pelanggan / catatan', 'Kategori', 'Jenis', 'Nominal (Rp)'],
      amountColumn: 5, dateColumn: 0,
      rows: visible.map((record) => [record.date, record.title, record.detail, record.category, record.amount < 0 ? 'Keluar' : 'Masuk', record.amount]),
    })
  }

  return (
    <div className="nota-finance">
      <div className="nota-heading nota-history-heading">
        <div><h1>Catatan keuangan</h1><p>Ringkasan dan riwayat pemasukan usaha dalam satu tempat.</p></div>
        <div className="nota-finance-actions">
          <ReportExport disabled={!visible.length || busy} exporting={exporting} onExport={exportFinance} />
          <button type="button" className="nota-primary" disabled={busy} title={offline ? 'Disimpan lokal dan disinkronkan nanti.' : undefined}
            aria-haspopup="dialog" onClick={() => setAdding(true)}>+ Pemasukan</button>
        </div>
      </div>
      {adding && <IncomeDialog save={add} close={() => setAdding(false)} busy={busy} />}
      {selectedReceipt && <FinanceReceiptDialog receipt={selectedReceipt} close={() => setSelectedNumber(null)} />}

      <section className="nota-finance-summary" aria-label={'Ringkasan ' + periodLabel}>
        <div className="nota-finance-card nota-finance-total"><span>Pemasukan bersih setelah refund</span><strong>{money(total)}</strong><small>{periodLabel}</small></div>
        <div className="nota-finance-card"><span>Transaksi pemasukan</span><strong>{visible.length} transaksi</strong><small>Tercatat pada periode ini</small></div>
        <div className="nota-finance-card"><span>Rata-rata per transaksi</span><strong>{money(average)}</strong><small>Total pemasukan ÷ {visible.length} transaksi</small></div>
      </section>

      <section className="nota-order-panel nota-finance-filters" aria-labelledby="nota-finance-report">
        <h2 id="nota-finance-report">Laporan pemasukan</h2>
        <div className="nota-finance-filter-row">
          <label>Bulan
            <select value={month} onChange={(event) => filter(() => setMonth(event.target.value))}>
              <option value="all">Semua bulan</option>
              {monthNames.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
            </select>
          </label>
          <label>Tahun
            <select value={year} onChange={(event) => filter(() => setYear(event.target.value))}>
              {years.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="nota-item-search"><Icon name="search" /><input type="search" aria-label="Cari nota atau pelanggan" placeholder="Cari nota atau pelanggan…"
            value={query} onChange={(event) => filter(() => setQuery(event.target.value))} /></label>
        </div>
        <p className="nota-finance-hint">Pilih “Semua bulan” untuk melihat laporan tahunan.</p>
      </section>

      <section className="nota-order-panel nota-finance-history" aria-labelledby="nota-finance-list">
        <header><h2 id="nota-finance-list">Riwayat pemasukan</h2><span>{visible.length} pemasukan</span></header>
        <table className="nota-finance-table" aria-labelledby="nota-finance-list">
          <thead><tr><th scope="col">Tanggal</th><th scope="col">Keterangan</th><th scope="col">Kategori</th><th scope="col">Jenis</th><th scope="col">Nominal</th><th scope="col"><span className="nota-visually-hidden">Aksi</span></th></tr></thead>
          <tbody>
            {shown.map((record) => (
              <tr key={record.key} className={record.receiptNumber ? 'nota-finance-receipt-row' : undefined}
                onClick={record.receiptNumber ? () => setSelectedNumber(record.receiptNumber) : undefined}>
                <td><time dateTime={record.date}>{financeDateLabel(record.date)}</time></td>
                <th scope="row">{record.receiptNumber ? <button type="button" className="nota-finance-receipt-link"
                  aria-haspopup="dialog" aria-label={'Lihat rincian pesanan ' + record.title + ', ' + record.receiptNumber}
                  onClick={event => { event.stopPropagation(); setSelectedNumber(record.receiptNumber) }}>{record.title}</button>
                  : <strong>{record.title}</strong>}<small>{record.detail}</small></th>
                <td>{record.category}</td>
                <td><span className="nota-finance-in">{record.amount < 0 ? 'Keluar' : 'Masuk'}</span></td>
                <td className="nota-finance-amount">{record.amount >= 0 ? '+' : ''}{money(record.amount)}</td>
                <td>{record.entry && <button type="button" className="nota-finance-remove" disabled={busy}
                  aria-label={'Hapus pemasukan ' + record.title} onClick={() => remove(record.entry)}><Icon name="trash" /></button>}</td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={6} className="nota-finance-empty">
              {records.length ? 'Tidak ada pemasukan yang cocok di ' + periodLabel + '.' : 'Belum ada pemasukan. Nota yang sudah dibayar akan muncul di sini.'}
            </td></tr>}
          </tbody>
        </table>
        <footer>
          <span>{visible.length ? 'Menampilkan ' + ((currentPage - 1) * financePageSize + 1) + '–' + ((currentPage - 1) * financePageSize + shown.length) + ' dari ' + visible.length + ' pemasukan' : 'Tidak ada data'}</span>
          {pages > 1 && <nav className="nota-finance-pages" aria-label="Halaman riwayat pemasukan">
            {pageNumbers.map((number) => <button key={number} type="button" aria-current={number === currentPage ? 'page' : undefined} onClick={() => setPage(number)}>{number}</button>)}
          </nav>}
        </footer>
      </section>
      <p className="nota-finance-note">Total pemasukan adalah uang masuk yang tercatat, bukan laba usaha.</p>
    </div>
  )
}

function FinanceReceiptDialog({ receipt, close }) {
  return <dialog className="nota-customer-dialog" aria-labelledby="finance-receipt-title"
    ref={element => { if (element && !element.open) element.showModal() }}
    onCancel={event => { event.preventDefault(); close() }}>
    <header><h2 id="finance-receipt-title">Rincian pesanan</h2><button type="button" aria-label="Tutup" onClick={close}>×</button></header>
    <div className="nota-customer-fields">
      <div><h3>{receipt.customer.name}</h3><p>{receipt.number}</p><p>{receipt.customer.area || receipt.customer.address}</p></div>
      <ul className="nota-finance-receipt-items">
        {(receipt.lines || []).map(line => <li key={line.key}><div><strong>{line.name}</strong>
          <p>{line.quantity} {line.unit} × {money(line.price)}</p></div><strong>{money(Math.round(line.quantity * line.price * 100) / 100)}</strong></li>)}
      </ul>
      <p>Total nota: <strong>{money(receipt.total)}</strong></p>
      {(receipt.reversals || []).map(entry => <div key={entry.id}>
        <strong>{entry.type === 'cancel' ? 'Pembatalan' : 'Retur'}: −{money(entry.value)}</strong>
        {entry.reason && <p>{entry.reason}</p>}
        <p>{entry.lines.map(line => { const item = receipt.lines.find(item => item.key === line.key); return `${item?.name || line.key}: ${line.quantity} ${item?.unit || ''}` }).join('; ')}</p>
      </div>)}
      {!!receipt.reversals?.length && <p>Nilai setelah pembatalan/retur: <strong>{money(remainingBill(receipt))}</strong></p>}
    </div>
    <footer><button type="button" className="nota-primary" onClick={close}>Tutup rincian</button></footer>
  </dialog>
}

function SyncView({ receipts, lastSync, sync, discard, review, busy, syncing }) {
  const [filter, setFilter] = useState('all')
  const counts = { pending: 0, failed: 0, success: 0 }
  for (const receipt of receipts) counts[syncStatus(receipt)]++
  const hasQueue = counts.pending + counts.failed > 0
  const visible = receipts.filter((receipt) => filter === 'all' || syncStatus(receipt) === filter)
  const syncPage = usePagination(visible, 10, filter)
  const today = historyDate()
  const yesterday = historyDate(1)

  return (
    <div className="nota-maintenance">
      <div className="nota-heading nota-history-heading">
        <div><h1>Status sinkron</h1><p>{lastSync ? 'Terakhir tersinkron ' + lastSync : 'Belum ada sinkronisasi di sesi ini.'}</p></div>
        <button className="nota-primary nota-export nota-sync-button" disabled={!hasQueue || busy}
          aria-busy={syncing} onClick={() => { sync(); setFilter('all') }}>
          <ActionIcon name="sync" loading={syncing} /> {syncing ? 'Menyinkronkan…' : 'Sinkronkan sekarang'}
        </button>
      </div>
      <p className={'nota-sync-banner ' + (hasQueue ? 'nota-sync-pending' : 'nota-sync-success')} role="status"><Icon name={hasQueue ? 'clock' : 'syncOk'} />{hasQueue ? 'Ada nota dalam antrean sinkronisasi' : 'Semua nota sudah tersinkron'}</p>
      <dl className="nota-sync-counts">
        {Object.entries(syncStatuses).map(([key, [label, icon]]) => (
          <div className="nota-order-panel" key={key}>
            <span className={'nota-maintenance-icon nota-sync-' + key}><Icon name={icon} /></span>
            <div><dt>{label}</dt><dd>{counts[key]}</dd></div>
          </div>
        ))}
      </dl>
      <div className="nota-categories nota-sync-filters" role="group" aria-label="Filter sinkronisasi">
        {Object.entries({ all: ['Semua'], ...syncStatuses }).map(([key, [label]]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      <ul className="nota-order-panel nota-sync-list" id="nota-sync-list">
        {syncPage.entries.map((receipt) => {
          const status = syncStatus(receipt)
          const [label, icon] = syncStatuses[status]
          const day = receipt.date === today ? 'Hari ini' : receipt.date === yesterday ? 'Kemarin' : formatReceiptDate(receipt.date)
          return (
            <li key={receipt.number}>
              <div><strong><code>{receipt.number}</code> · {receipt.customer.name}</strong><p>{day}, {receipt.time} · {money(receipt.total)}</p>{receipt.syncError && <p>{receipt.syncError}</p>}</div>
              <div><span className={'nota-sync-badge nota-sync-' + status}><Icon name={icon} />{status === 'success' ? 'Tersinkron' : label}</span>
                {receipt.local && (receipt.failed || receipt.unsent) && <div className="nota-queue-actions">
                  {receipt.failed && <button className="nota-text-button" disabled={busy} onClick={() => review(receipt)}>Tinjau nota</button>}
                  <button className="nota-text-button" disabled={busy} onClick={() => discard(receipt.number)}>Hapus dari antrean</button>
                </div>}
              </div>
            </li>
          )
        })}
        {!visible.length && <li>Tidak ada nota untuk status ini.</li>}
      </ul>
      <Pagination pagination={syncPage} label="daftar sinkron" listId="nota-sync-list" />
    </div>
  )
}

const productUnits = ['rak', 'krat', 'butir', 'kg', 'karung', 'sak', 'dus', 'liter', 'pak', 'renceng', 'bal']

function UnitDropdown({ options, value, change, add, button }) {
  const root = useRef(null)
  const list = useRef(null)
  const addButton = useRef(null)
  const [active, setActive] = useState(null)
  const [menu, setMenu] = useState({ above: true, height: 224 })
  const expanded = active !== null

  useEffect(() => {
    if (!expanded) return
    function closeOnOutsidePress(event) {
      if (!root.current?.contains(event.target)) setActive(null)
    }
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress)
  }, [expanded])

  useEffect(() => {
    const menu = list.current
    const option = menu?.children[active]
    if (!option) return
    const top = option.offsetTop
    const bottom = top + option.offsetHeight
    if (top < menu.scrollTop) menu.scrollTop = top
    if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }, [active])

  function open() {
    const anchor = button.current.getBoundingClientRect()
    const fields = root.current.closest('.nota-product-fields').getBoundingClientRect()
    const above = anchor.top - fields.top
    const below = fields.bottom - anchor.bottom
    const openAbove = above >= 232 || above >= below
    setMenu({ above: openAbove, height: Math.max(84, Math.min(224, (openAbove ? above : below) - 8)) })
    setActive(options.indexOf(value))
  }

  function select(option) {
    change(option)
    setActive(null)
  }

  function handleKey(event) {
    const { key } = event
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (!expanded) open()
      else setActive(Math.min(options.length - 1, Math.max(0, active + (key === 'ArrowDown' ? 1 : -1))))
    } else if (expanded && (key === 'Home' || key === 'End')) {
      event.preventDefault()
      setActive(key === 'Home' ? 0 : options.length - 1)
    } else if (expanded && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      select(options[active])
    } else if (expanded && key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      addButton.current?.focus({ preventScroll: true })
    } else if (expanded && (key === 'Escape' || (key === 'Tab' && event.shiftKey))) {
      if (key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
      }
      setActive(null)
    }
  }

  return (
    <div className="nota-product-unit">
      <span id="nota-product-unit-label">Satuan</span>
      <div className="nota-product-select" ref={root}>
        <button type="button" role="combobox" className="nota-unit-trigger" ref={button}
          aria-labelledby="nota-product-unit-label" aria-expanded={expanded} aria-controls="nota-unit-options"
          aria-activedescendant={expanded ? 'nota-unit-' + active : undefined}
          onClick={() => { if (expanded) setActive(null); else open() }}
          onKeyDown={handleKey}>
          {value}
        </button>
        {expanded && (
          <div className={'nota-unit-menu' + (menu.above ? ' nota-unit-menu-above' : '')} style={{ maxHeight: menu.height }}>
            <ul id="nota-unit-options" className="nota-unit-options" role="listbox" aria-labelledby="nota-product-unit-label" ref={list}>
              {options.map((option, index) => (
                <li key={option} id={'nota-unit-' + index} role="option" aria-selected={option === value}
                  className={index === active ? 'nota-unit-active' : undefined}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => select(option)}>
                  {option}
                </li>
              ))}
            </ul>
            <button ref={addButton} type="button" className="nota-unit-add" onClick={() => { setActive(null); add() }}
              onBlur={(event) => { if (!root.current?.contains(event.relatedTarget)) setActive(null) }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                event.stopPropagation()
                setActive(null)
                button.current.focus()
              }}><Icon name="plus" /> Tambah satuan</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ProductDialog({ item, items, customUnits, addUnit, save, close, busy, savingUnit }) {
  const dialog = useRef(null)
  const unitButton = useRef(null)
  const unitInput = useRef(null)
  const [unit, setUnit] = useState(item.unit ?? productUnits[0])
  const [addingUnit, setAddingUnit] = useState(false)
  const [unitError, setUnitError] = useState('')
  const [error, setError] = useState('')
  const units = [...new Map([...productUnits, ...customUnits, item.unit ?? unit, unit]
    .map((name) => [name.toLocaleLowerCase('id-ID'), name])).values()]
  const currentIcon = item.icon ?? productIcons[0][0]

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  useEffect(() => {
    if (addingUnit) unitInput.current?.focus()
  }, [addingUnit])

  function closeUnitEditor() {
    setAddingUnit(false)
    setUnitError('')
    window.requestAnimationFrame(() => unitButton.current?.focus({ preventScroll: true }))
  }

  async function submitUnit() {
    if (busy) return
    const name = unitInput.current.value.trim()
    if (!name) {
      setUnitError('Isi nama satuan.')
      return
    }
    const existing = units.find((option) => option.toLocaleLowerCase('id-ID') === name.toLocaleLowerCase('id-ID'))
    const saved = existing ?? await addUnit(name)
    if (!saved) return
    setUnit(saved)
    closeUnitEditor()
  }

  async function submit(event) {
    event.preventDefault()
    if (addingUnit) return
    setError('')
    const form = new FormData(event.currentTarget)
    const name = form.get('name').trim()
    if (!name) {
      setError('Isi nama produk.')
      return
    }
    if (items.some((other) => itemKey(other) !== itemKey(item) && other.name.toLocaleLowerCase('id-ID') === name.toLocaleLowerCase('id-ID'))) {
      setError('Nama produk sudah digunakan.')
      return
    }
    const values = {
      name,
      category: form.get('category'),
      unit,
      stock: Number(form.get('stock')),
      price: Number(form.get('price')),
    }
    if (await save(values, item.name ? item : null)) dialog.current?.close()
  }

  return (
    <dialog ref={dialog} className="nota-editor-dialog" aria-labelledby="nota-product-dialog-title"
      onClose={close} onCancel={(event) => { if (busy) event.preventDefault() }}>
      <form onSubmit={submit}>
        <header>
          <h2 id="nota-product-dialog-title">{item.name ? 'Ubah produk' : 'Tambah produk'}</h2>
          <button type="button" aria-label="Tutup" disabled={busy} onClick={() => dialog.current.close()}>×</button>
        </header>
        <fieldset className="nota-product-fields" disabled={busy}>
          <label>Nama produk
            <input name="name" placeholder="Misal: Telur ayam ras" defaultValue={item.name} maxLength={200} required />
          </label>
          <fieldset className="nota-product-icons">
            <legend>Ikon</legend>
            <div className="nota-product-icon-grid">
              {productIcons.map(([icon, category]) => (
                <label key={icon} title={category}>
                  <input type="radio" name="category" aria-label={category}
                    value={icon === currentIcon && item.category ? item.category : category} defaultChecked={icon === currentIcon} required />
                  <ItemIcon item={{ icon }} />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="nota-product-measures">
            <UnitDropdown options={units} value={unit} change={setUnit} add={() => setAddingUnit(true)} button={unitButton} />
            <label>Stok
              {item.reserved > 0 && <small>Stok server sebelum dikurangi {item.reserved} {item.unit} di antrean.</small>}
              <input name="stock" type="number" min="0" max="99999999999.999" step="0.001" defaultValue={item.stock ?? 0} required />
            </label>
          </div>
          {addingUnit && <div className="nota-unit-editor">
            <label>Nama satuan
              <input ref={unitInput} type="text" maxLength={32} placeholder="Misal: pcs atau botol" onChange={() => setUnitError('')}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  submitUnit()
                }} />
            </label>
            {unitError && <p className="nota-backup-error" role="alert">{unitError}</p>}
            <div className="nota-unit-editor-actions">
              <button type="button" onClick={closeUnitEditor}>Batal</button>
              <button className="nota-primary" type="button" onClick={submitUnit}>
                {savingUnit ? 'Menyimpan satuan…' : 'Simpan satuan'}
              </button>
            </div>
          </div>}
          <label>Harga per {unit}
            <span className="nota-product-price">
              <span aria-hidden="true">Rp</span>
              <input name="price" type="number" min="0" max="999999999999.99" step="0.01" defaultValue={item.price} placeholder="56000" aria-describedby="nota-product-price-hint" required />
            </span>
            <span id="nota-product-price-hint" className="nota-muted">Tulis angka tanpa pemisah ribuan.</span>
          </label>
          {error && <p className="nota-backup-error" role="alert">{error}</p>}
        </fieldset>
        <footer>
          <button type="button" disabled={busy} onClick={() => dialog.current.close()}>Batal</button>
          <button className="nota-primary" type="submit" disabled={busy || addingUnit}>{busy && !savingUnit ? 'Menyimpan…' : 'Simpan produk'}</button>
        </footer>
      </form>
    </dialog>
  )
}

function ProductsView({ items, customUnits, addUnit, save, archive, busy, savingUnit }) {
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [editor, setEditor] = useState(null)
  const lowStockCount = items.filter((item) => item.available <= 5).length
  const search = query.trim().toLocaleLowerCase('id-ID')
  const visible = items.filter((item) => item.name.toLocaleLowerCase('id-ID').includes(search) && (!lowOnly || item.available <= 5))
  const productsPage = usePagination(visible, 10, JSON.stringify([search, lowOnly]))

  function openEditor(item) {
    setEditor(item)
  }

  async function saveProduct(values, existing) {
    if (!await save(values, existing)) return false
    setQuery('')
    setLowOnly(false)
    return true
  }

  return (
    <div className="nota-products">
      <div className="nota-heading nota-history-heading">
        <div><h1>Produk dan stok</h1><p>{items.length} produk · {lowStockCount} stok menipis atau habis</p></div>
        <button className="nota-primary nota-export" aria-haspopup="dialog" onClick={() => openEditor({})}><Icon name="plus" /> Tambah produk</button>
      </div>
      <p className="nota-products-info"><Icon name="info" /> Mengubah harga hanya berlaku untuk nota baru. Nota lama tetap memakai harga saat nota dibuat.</p>
      {editor && (
        <ProductDialog item={editor} items={items} customUnits={customUnits} addUnit={addUnit}
          save={saveProduct} close={() => setEditor(null)} busy={busy} savingUnit={savingUnit} />
      )}
      <div className="nota-products-tools">
        <label className="nota-item-search"><Icon name="search" /><input type="search" aria-label="Cari produk" placeholder="Cari produk" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="nota-categories" role="group" aria-label="Filter stok">
          <button aria-pressed={!lowOnly} onClick={() => setLowOnly(false)}>Semua</button>
          <button aria-pressed={lowOnly} onClick={() => setLowOnly(true)}>Stok menipis ({lowStockCount})</button>
        </div>
      </div>
      <div className="nota-order-panel nota-history-table nota-products-table" id="nota-products-list">
        <table aria-label="Produk dan stok">
          <thead><tr>
            <th scope="col">Produk</th><th scope="col">Satuan</th>
            <th scope="col">Harga</th>
            <th scope="col">Stok</th>
            <th scope="col" aria-label="Aksi" />
          </tr></thead>
          <tbody>
            {productsPage.entries.map((item) => (
              <tr key={itemKey(item)}>
                <th scope="row"><span className="nota-product-name"><ItemIcon item={item} />{item.name}</span></th>
                <td>{item.unit}</td>
                <td><strong>{money(item.price)}</strong></td>
                <td><span className={'nota-product-stock' + (item.available <= 5 ? ' nota-sync-pending' : '')}>{item.available} {item.unit}</span>
                  {item.reserved > 0 && <small className="nota-reserved">{item.reserved} {item.unit} di antrean</small>}
                </td>
                <td><div className="nota-product-actions">
                  <button className="nota-text-button" aria-label={'Ubah ' + item.name} aria-haspopup="dialog" onClick={() => openEditor(item)}><Icon name="edit" /> Ubah</button>
                  <button className="nota-text-button nota-delete" disabled={busy} aria-label={'Hapus ' + item.name} onClick={async () => {
                    if (!await archive(item)) return
                    if (editor?.name && itemKey(editor) === itemKey(item)) setEditor(null)
                  }}><Icon name="trash" /> Hapus</button>
                </div></td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={5}>Tidak ada produk yang cocok.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pagination pagination={productsPage} label="daftar produk" listId="nota-products-list" />
    </div>
  )
}

function CustomerForm({ entry, save, close, busy }) {
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const values = Object.fromEntries(Array.from(fields, ([key, value]) => [key, value.trim()]))
    if (await save(values, entry)) close()
  }
  return (
    <dialog className="nota-customer-dialog" aria-labelledby="nota-customer-title"
      ref={(element) => { if (element && !element.open) element.showModal() }}
      onCancel={(event) => { event.preventDefault(); if (!busy) close() }}>
      <form onSubmit={submit}>
        <header><h2 id="nota-customer-title">{entry ? 'Edit pelanggan' : 'Pelanggan baru'}</h2><button type="button" aria-label="Tutup" disabled={busy} onClick={close}>×</button></header>
        <div className="nota-customer-fields">
          <label>Nama toko<input name="name" defaultValue={entry?.name} maxLength={200} placeholder="Misal: Toko Berkah Jaya" required pattern=".*\S.*" /></label>
          <label>Nama pemilik (boleh kosong)<input name="owner" defaultValue={entry?.owner} maxLength={200} /></label>
          <label>Nomor HP (boleh kosong)<input name="phone" type="tel" defaultValue={entry?.phone} maxLength={40} placeholder="0812..." /></label>
          <label>Alamat (boleh kosong)<input name="area" defaultValue={entry?.area ?? entry?.address} maxLength={500} placeholder="Jalan, kelurahan" /></label>
        </div>
        <footer><button type="button" disabled={busy} onClick={close}>Batal</button><button type="submit" disabled={busy} className="nota-primary">{busy ? 'Menyimpan…' : entry ? 'Simpan perubahan' : 'Simpan pelanggan'}</button></footer>
      </form>
    </dialog>
  )
}

function customerKey(customer) {
  return customer.id ?? JSON.stringify([customer.name, customer.owner, customer.area])
}

function customerLastOrder(receipts, customer) {
  const receipt = receipts.find((entry) => customerKey(entry.customer) === customerKey(customer))
  return receipt ? 'Terakhir: ' + receipt.lines.length + ' barang · ' + money(receipt.total) : 'Belum ada nota'
}

function CustomersView({ customers, receipts, items, add, repeat, save, busy }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const [editing, setEditing] = useState(null)
  const search = query.trim().toLocaleLowerCase('id-ID')
  const visible = customers.filter((entry) => (entry.name + ' ' + entry.owner).toLocaleLowerCase('id-ID').includes(search))
  const customersPage = usePagination(visible, 6, search)
  const active = customersPage.entries.find((entry) => customerKey(entry) === selected) ?? customersPage.entries[0]
  const ordersFor = (entry) => receipts.filter((receipt) => customerKey(receipt.customer) === customerKey(entry))
  const orders = active ? ordersFor(active) : []
  const ordersPage = usePagination(orders, 5, active ? customerKey(active) : '')
  const latest = orders.find((receipt) => items.some((item) => !item.archived && readQuantity(receipt.quantities, itemKey(item)) > 0))

  return (
    <>
      <div className="nota-heading nota-history-heading">
        <div><h1>Pelanggan</h1><p>{customers.length} toko pelanggan</p></div>
        <button className="nota-export" onClick={add}><Icon name="person" /> Tambah pelanggan</button>
      </div>
      <div className="nota-customer-layout">
        {editing && <CustomerForm entry={editing} busy={busy} close={() => setEditing(null)} save={async (values, entry) => {
          const saved = await save(values, entry)
          if (saved) {
            setSelected(entry.id)
            if (!(values.name + ' ' + values.owner).toLocaleLowerCase('id-ID').includes(search)) setQuery(values.name)
          }
          return saved
        }} />}
        <div className="nota-customer-list" id="nota-customers-list">
          <input type="search" aria-label="Cari toko atau pemilik" placeholder="Cari toko atau pemilik" value={query} onChange={(event) => setQuery(event.target.value)} />
          {customersPage.entries.map((entry) => (
            <button key={customerKey(entry)} aria-pressed={entry === active} onClick={() => setSelected(customerKey(entry))}>
              <span className="nota-initial">{entry.initial}</span>
              <span><strong>{entry.name}</strong><span className="nota-muted">{[entry.owner, ordersFor(entry).length + ' nota'].filter(Boolean).join(' · ')}</span></span>
            </button>
          ))}
          {!visible.length && <p className="nota-muted">Pelanggan tidak ditemukan.</p>}
          <Pagination pagination={customersPage} label="daftar pelanggan" listId="nota-customers-list" />
        </div>
        {active && <div className="nota-customer-detail">
          <section className="nota-order-panel nota-customer-profile">
            <div className="nota-customer-profile-heading">
              <h2>{active.name}</h2>
              <button type="button" className="nota-text-button" disabled={busy || !active.id} aria-haspopup="dialog" onClick={() => setEditing(active)}><Icon name="edit" /> Edit pelanggan</button>
            </div>
            {active.owner && <p>{active.owner}</p>}
            <div className="nota-customer-contact nota-muted">{active.phone && <span>☎ {active.phone}</span>}{(active.address || active.area) && <span><Icon name="shop" />{active.address || active.area}</span>}</div>
            <dl><div><dt>Jumlah nota</dt><dd>{orders.length}</dd></div><div><dt>Total belanja</dt><dd>{money(orders.reduce((total, receipt) => total + remainingBill(receipt), 0))}</dd></div></dl>
            <button className="nota-primary nota-export" disabled={!latest} onClick={() => repeat(active, latest)}><Icon name="history" /> Ulang pesanan terakhir</button>
          </section>
          <h2 id="nota-customer-orders-list">Riwayat pesanan</h2>
          {ordersPage.entries.map((receipt) => {
            const canRepeat = items.some((item) => !item.archived && readQuantity(receipt.quantities, itemKey(item)) > 0)
            const lines = receipt.lines
            const date = receipt.date === historyDate() ? 'Hari ini' : receipt.date === historyDate(1) ? 'Kemarin' : formatReceiptDate(receipt.date)
            return <article key={receipt.number} className="nota-order-panel nota-customer-order">
              <header><span><code>{receipt.number}</code> <span className={'nota-history-status nota-history-' + receipt.status}>{historyStatuses[receipt.status]}</span></span><strong>{money(receipt.total)}</strong></header>
              <div><div><p className="nota-muted">{date}, {receipt.time}</p>{lines.length > 0 && <p>{lines.map((line) => line.name + ' ' + line.quantity + ' ' + line.unit).join(', ')}</p>}</div>
                <button className="nota-export" disabled={!canRepeat} onClick={() => repeat(active, receipt)}><Icon name="history" /> Ulang pesanan</button>
              </div>
            </article>
          })}
          {!orders.length && <p className="nota-muted">Belum ada pesanan.</p>}
          <Pagination pagination={ordersPage} label="pesanan pelanggan" listId="nota-customer-orders-list" />
        </div>}
      </div>
    </>
  )
}

function receiptText(receipt, lines, { storeName, storeAddress }) {
  const width = 32
  const rule = '='.repeat(width)
  const divider = '-'.repeat(width)
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((width - text.length) / 2))) + text
  function centerHeading(text) {
    let remaining = text.trim().replace(/\s+/g, ' ')
    const heading = []
    while (remaining.length > width) {
      const end = remaining.lastIndexOf(' ', width)
      const splitAt = end > 0 ? end : width
      heading.push(center(remaining.slice(0, splitAt)))
      remaining = remaining.slice(splitAt).trimStart()
    }
    return [...heading, center(remaining)]
  }
  const pair = (left, right) => left + ' '.repeat(Math.max(1, width - left.length - right.length)) + right
  const date = receipt.date.split('-').reverse().join('/')
  return [
    ...centerHeading(storeName), ...centerHeading(storeAddress),
    rule, 'No    : ' + receipt.number, 'Tgl   : ' + date + ' ' + receipt.time,
    'Untuk : ' + receipt.customer.name, divider,
    ...lines.flatMap(({ name, unit, quantity, price, subtotal: savedSubtotal }) => [
      name,
      price === undefined ? '  ' + quantity + ' ' + unit
        : pair('  ' + quantity + ' ' + unit + ' x ' + thousands.format(price), thousands.format(savedSubtotal ?? subtotal({ price, quantity }))),
    ]),
    ...(lines.length ? [divider, lines.length + ' jenis barang'] : ['Rincian barang tidak tersedia', divider]),
    pair('TOTAL', money(receipt.total)),
    ...(receipt.reversals?.length ? [
      'Status: ' + historyStatuses[receipt.status],
      ...receipt.reversals.map(entry => pair(entry.type === 'cancel' ? 'DIBATALKAN' : 'RETUR', money(entry.value))),
      pair('NILAI AKHIR', money(remainingBill(receipt))),
      pair('REFUND TERTUNDA', money(receipt.reversals.filter(entry => !entry.refunded).reduce((sum,entry) => sum + entry.refundDue,0))),
    ] : []), rule,
  ].join('\n')
}

function ReceiptDetail({ receipt, items, profile, back, updateStatus, busy, notify, recordPayment, offline, adjustment }) {
  const [sharing, setSharing] = useState(false)
  const sharingRef = useRef(false)
  const lines = receipt.lines ?? items.flatMap((item) => {
    const quantity = readQuantity(receipt.quantities, itemKey(item))
    return quantity ? [{ name: item.name, unit: item.unit, quantity }] : []
  })
  const text = receiptText(receipt, lines, profile)
  const isAndroid = navigator.userAgentData?.platform === 'Android' || /\bAndroid\b/i.test(navigator.userAgent)
  const status = syncStatus(receipt)
  const draft = receipt.status === 'draft'
  const date = formatReceiptDate(receipt.date)
  const address = receipt.customer.address || receipt.customer.area

  function systemPrint() {
    if (Capacitor.isNativePlatform()) return device.systemPrint().catch(error => notify('error', 'Cetak gagal.', error.message))
    window.print()
  }

  const slip = text + '\nTanda tangan / stempel penerima\n\n\n\n\n____________________________'
  function printFromBrowser() {
    if (!isAndroid) {
      window.print()
      return
    }
    window.location.href = 'intent://print?text=' + encodeURIComponent(slip)
      + '#Intent;scheme=billfinch;package=com.tinyfair.billfinch;end'
  }

  async function shareReceipt() {
    if (sharingRef.current) return
    sharingRef.current = true
    setSharing(true)
    try {
      const filenamePart = (value, fallback) => String(value || fallback)
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || fallback
      const name = [
        filenamePart(receipt.date, 'Tanpa-tanggal'),
        filenamePart(receipt.customer?.name, 'Pelanggan'),
        filenamePart(receipt.number, 'Nota'),
      ].join('-') + '.pdf'
      const blob = createReceiptPdf(slip, receipt.number)
      if (Capacitor.isNativePlatform()) {
        const content = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result.split(',')[1])
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(blob)
        })
        await device.sharePdf({ name, content })
        return
      }
      const file = new File([blob], name, { type: 'application/pdf' })
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ title: 'Nota ' + receipt.number, files: [file] })
          return
        } catch (error) {
          if (error.name === 'AbortError') return
        }
      }
      await downloadFile(name, blob)
      notify('success', 'PDF nota siap diunduh.')
    } catch (error) {
      if (error.code !== 'CANCELLED') notify('error', 'PDF nota gagal dibagikan.', error.message)
    } finally {
      sharingRef.current = false
      setSharing(false)
    }
  }

  const shareButton = <button className="nota-wide-button" disabled={sharing} aria-busy={sharing} onClick={shareReceipt}><ActionIcon name="share" loading={sharing} /> {sharing ? 'Menyiapkan PDF…' : 'Bagikan PDF'}</button>
  return (
    <div className="nota-detail-layout">
      <div className="nota-detail-content">
        {draft && <div className="nota-products-info nota-detail-banner"><Icon name="sync" /><div><strong>Draft {receipt.number} tersimpan</strong><p>Ubah ke "Siap" saat pesanan sudah pasti. Stok baru berkurang saat itu.</p></div></div>}
        <section className="nota-order-panel nota-detail-summary">
          <div className="nota-detail-top">
            <div><p className="nota-muted">{date}, {receipt.time}</p><h1>{receipt.customer.name}</h1>{address && <p className="nota-muted">{address}</p>}</div>
            <div className="nota-detail-badges">
              <span className={'nota-history-status nota-history-' + receipt.status}>{historyStatuses[receipt.status]}</span>
              <span className={'nota-sync-badge nota-sync-' + status}><Icon name={syncStatuses[status][1]} />{syncLabel(receipt)}</span>
            </div>
          </div>
          <dl className="nota-detail-counts">
            <div><dt>Jenis barang</dt><dd>{lines.length || '—'}</dd></div>
            <div><dt>Jumlah satuan</dt><dd>{lines.length ? lines.reduce((sum, line) => sum + line.quantity, 0) : '—'}</dd></div>
          </dl>
          <div className="nota-detail-total"><span>Total</span><strong>{money(receipt.total)}</strong></div>
        </section>
        {Capacitor.getPlatform() === 'android' ?
          <BluetoothPrint text={slip} notify={notify} systemPrint={systemPrint}>{shareButton}</BluetoothPrint> :
          <>
            <div className="nota-detail-actions">
              <button className="nota-primary nota-wide-button" onClick={printFromBrowser}><Icon name="print" /> {isAndroid ? 'Cetak langsung' : 'Cetak'}</button>
              {shareButton}
            </div>
            {isAndroid && <button className="nota-text-button" onClick={systemPrint}>Cetak lewat browser</button>}
          </>}
        <div className="nota-order-panel nota-detail-bar">
          {!receipt.local && receipt.status === 'delivered' && <section className="nota-detail-status">
            <h2>Status</h2>
            <p><strong className="nota-sync-badge nota-sync-success"><Icon name="truck" /> Barang sudah diantar</strong></p>
          </section>}
          {!receipt.local && ['draft','ready'].includes(receipt.status) && <section className="nota-detail-status">
            <h2>Ubah status</h2>
            <div>
              {draft && <button className="nota-export" disabled={busy} onClick={() => updateStatus(receipt, 'ready')}>Tandai siap</button>}
              <button className="nota-export" disabled={busy} onClick={() => updateStatus(receipt, 'delivered')}><Icon name="truck" /> Tandai sudah diantar</button>
            </div>
          </section>}
          <ReceiptPayment receipt={receipt} record={recordPayment} busy={busy} offline={offline} />
          <ReceiptReturns receipt={receipt} busy={busy} save={body => adjustment(receipt, 'reversals', body)} refund={entry => adjustment(receipt, 'refund', { reversalId: entry.id })} />
        </div>
        <button className="nota-text-button" onClick={back}><Icon name="back" /> Kembali ke riwayat</button>
      </div>
      <figure className="nota-slip">
        <div className="nota-slip-paper">
          <pre>{text}</pre>
          <div className="nota-slip-signature">
            <p>Tanda tangan / stempel penerima</p>
            <p className="nota-slip-recipient"></p>
          </div>
        </div>
        <figcaption>Pratinjau Nota</figcaption>
      </figure>
    </div>
  )
}
