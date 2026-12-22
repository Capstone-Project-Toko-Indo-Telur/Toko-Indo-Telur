import { useState } from 'react'

export default function ConflictRepairDialog({ context: { op, latest }, save, close, busy }) {
  const [error, setError] = useState('')
  const [kind, id, action] = op.path.slice(1).split('/')
  const current = kind === 'products' ? latest.items.find(item => String(item.key) === id)
    : kind === 'customers' ? latest.customers.find(item => String(item.id) === id)
      : kind === 'receipts' ? latest.receipts.find(item => item.number === decodeURIComponent(id)) : null
  const missing = id && ['products', 'customers', 'receipts'].includes(kind) && (!current || current.archived)
  const invalidDraft = kind === 'receipts' && action === 'draft' && current?.status !== 'draft'
  const adjustment = kind === 'receipts' && ['reversals','refund'].includes(action)
  const values = op.body
  const field = (name, label, options = {}) => <label key={name}>{label}<input name={name}
    defaultValue={values[name] ?? ''} required {...options} /></label>
  async function submit(event) {
    event.preventDefault(); setError('')
    const form = new FormData(event.currentTarget)
    const body = { ...values }
    for (const [name, value] of form) {
      if (!name.startsWith('qty:')) body[name] = ['stock', 'price', 'amount'].includes(name) ? Number(value) : value.trim()
    }
    if (kind === 'products' && id) body.expectedStock = current.stock
    if (kind === 'receipts' && action === 'draft') {
      body.items = values.items.map(line => {
        const product = latest.items.find(item => item.key === line.key)
        return { key: line.key, quantity: Number(form.get('qty:' + line.key)), price: product?.price ?? line.price }
      }).filter(line => line.quantity > 0)
      if (!body.items.length) { setError('Pilih minimal satu barang yang tersedia.'); return }
      for (const line of body.items) {
        const product = latest.items.find(item => item.key === line.key)
        if (!product || product.archived || line.quantity > product.stock) {
          setError('Jumlah ' + (product?.name || line.key) + ' melebihi stok server. Kurangi jumlah atau isi 0 untuk menghapusnya.'); return
        }
      }
    }
    await save(body)
  }
  return <dialog className="nota-customer-dialog" aria-labelledby="conflict-title"
    ref={element => { if (element && !element.open) element.showModal() }}
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <form onSubmit={submit}>
      <header><h2 id="conflict-title">Perbaiki perubahan gagal</h2><button type="button" aria-label="Tutup" disabled={busy} onClick={close}>×</button></header>
      <div className="nota-customer-fields">
        <p role="alert">{op.error}</p>
        <p>Data server diperiksa saat dialog dibuka. Jika berubah lagi saat dikirim, perubahan akan diperiksa ulang.</p>
        {current && <p><strong>{current.name || current.number}</strong>{kind === 'products' && <> — Stok server: {current.stock} {current.unit}; harga: Rp {current.price.toLocaleString('id-ID')}. Stok yang akan disimpan di bawah adalah saldo akhir, bukan jumlah tambahan.</>}</p>}
        {missing && <p>Data sudah dihapus atau tidak aktif di server. Tutup dialog lalu batalkan perubahan ini; jangan membuat ulang tanpa memeriksa nota terkait.</p>}
        {invalidDraft && <p>Nota server sudah bukan draft. Perubahan barang tidak dapat dikirim. Tutup dialog dan batalkan perubahan lokal ini untuk memakai nota server.</p>}
        {adjustment && <p>Untuk permintaan pembatalan, retur atau refund yang ditolak, batalkan perubahan gagal ini terlebih dahulu. Periksa riwayat retur pada nota terbaru, lalu ajukan kembali dengan jumlah yang sesuai. Tidak ada stok atau uang yang diproses oleh permintaan yang ditolak.</p>}
        {!missing && !invalidDraft && !adjustment && <fieldset disabled={busy} style={{ border: 0, padding: 0, display: 'grid', gap: 16, minWidth: 0 }}>
          {op.method === 'DELETE' ? <p>Permintaan penghapusan akan dicoba lagi. Data lokal belum dianggap terhapus dari server sampai dikonfirmasi.</p> : <>
            {kind === 'products' && <>
              {field('name', 'Nama produk', { maxLength: 200 })}
              {field('category', 'Kategori', { maxLength: 60 })}
              {field('unit', 'Satuan', { maxLength: 32 })}
              {field('price', 'Harga per satuan', { type: 'number', min: 0, step: '0.01' })}
              {field('stock', 'Stok yang akan disimpan', { type: 'number', min: 0, step: '0.001' })}
            </>}
            {kind === 'customers' && <>{field('name', 'Nama toko', { maxLength: 200 })}{field('owner', 'Nama pemilik', { required: false, maxLength: 200 })}{field('phone', 'Nomor HP', { required: false, maxLength: 40 })}{field('area', 'Alamat', { required: false, maxLength: 500 })}</>}
            {kind === 'income' && <>{field('date', 'Tanggal', { type: 'date' })}{field('description', 'Keterangan', { maxLength: 200 })}{field('category', 'Kategori', { maxLength: 60 })}{field('amount', 'Nominal (Rp)', { type: 'number', min: '0.01', step: '0.01' })}</>}
            {kind === 'product-units' && field('name', 'Nama satuan', { maxLength: 32 })}
            {kind === 'profile' && <>{field('storeName', 'Nama toko', { maxLength: 100 })}{field('storeAddress', 'Alamat toko', { maxLength: 160 })}</>}
            {kind === 'receipts' && action === 'draft' && values.items.map(line => {
              const product = latest.items.find(item => item.key === line.key)
              return <label key={line.key}>{product?.name || 'Produk #' + line.key}<small style={{ display: 'block' }}>Stok server: {product?.archived ? 0 : product?.stock ?? 0}; harga sekarang: Rp {product?.price ?? line.price}. Isi 0 untuk menghapus.</small>
                <input name={'qty:' + line.key} type="number" min="0" step="0.001" defaultValue={line.quantity} required /></label>
            })}
            {kind === 'receipts' && action !== 'payment' && <label>Status<select name="status" defaultValue={values.status}>
              {action === 'draft' && <option value="draft">Draft</option>}<option value="ready">Siap diantar</option>{action === 'status' && <option value="delivered">Sudah diantar</option>}
            </select></label>}
            {kind === 'receipts' && action === 'payment' && <label>Metode pembayaran<select name="paymentMethod" defaultValue={values.paymentMethod}><option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="qris">QRIS</option></select></label>}
          </>}
        </fieldset>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer><button type="button" disabled={busy} onClick={close}>Batal</button><button type="submit" className="nota-primary" disabled={busy || missing || invalidDraft || adjustment}>{busy ? 'Menyimpan…' : 'Simpan dan coba lagi'}</button></footer>
    </form>
  </dialog>
}
