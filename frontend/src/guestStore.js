// All guest operations use this dedicated device database, including while online.
// The read and the corresponding write share one transaction (stock and receipts commit together).
export const guestBackupVersion = 'indo-telur-guest-v1'
export const productIcons = [
  ['egg', 'Telur'], ['grain', 'Beras'], ['oil', 'Minyak'], ['candy', 'Gula'], ['bread', 'Tepung'],
  ['noodles', 'Mi instan'], ['coffee', 'Kopi'], ['bottle', 'Minuman'], ['box', 'Lainnya'],
]
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Makassar' })
const localTime = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function guestRequest(path = '', method = 'GET', body) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('indo-telur-guest', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('cashier')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('cashier', method === 'GET' ? 'readonly' : 'readwrite')
      const store = tx.objectStore('cashier')
      const read = store.get('data')
      let result
      let failure
      read.onsuccess = () => {
        const data = read.result ?? { items: [], customers: [], receipts: [], productUnits: [], incomeEntries: [] }
        try {
          result = applyGuestRequest(data, path, method, body)
          if (method !== 'GET') store.put(data, 'data')
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => {
        db.close()
        resolve(result)
      }
      tx.onabort = () => {
        db.close()
        reject(failure ?? tx.error ?? new Error('Penyimpanan tamu tidak tersedia.'))
      }
    }
  })
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}

function prepareLines(data, items) {
  requireValue(items?.length, 'Pilih barang terlebih dahulu.')
  const seen = new Set()
  return items.map(({ key, quantity, price }) => {
    const item = data.items.find(entry => entry.key === key && !entry.archived)
    requireValue(item && !seen.has(key) && Number.isFinite(quantity) && quantity > 0, 'Barang atau jumlah tidak valid.')
    requireValue(item.price === price, 'Harga berubah. Periksa kembali nota.')
    requireValue(item.stock >= quantity, 'Stok ' + item.name + ' tidak mencukupi.')
    seen.add(key)
    return { key, name: item.name, unit: item.unit, quantity, price, subtotal: Number((quantity * price).toFixed(2)) }
  })
}

function deductStock(data, lines) {
  for (const { key, quantity } of lines) {
    const item = data.items.find(entry => entry.key === key && !entry.archived)
    requireValue(item && item.stock >= quantity, 'Stok barang tidak mencukupi.')
    item.stock = Number((item.stock - quantity).toFixed(3))
  }
}

function saveReceipt(data, body, draft) {
  const previous = data.receipts.find(entry => entry.clientId === body.clientId)
  if (!draft && previous) return previous
  requireValue(['ready', 'draft'].includes(body.status), 'Status nota tidak valid.')
  const buyer = draft?.customer ?? data.customers.find(entry => entry.id === body.customerId)
  requireValue(buyer, 'Pelanggan tidak ditemukan.')
  const lines = prepareLines(data, body.items)
  if (body.status === 'ready') deductStock(data, lines)
  const now = new Date()
  const receipt = draft ?? {
    number: 'TM-' + String(data.receipts.length + 1).padStart(4, '0'),
    clientId: body.clientId, createdAt: now.toISOString(), date: localDate.format(now),
    time: localTime.format(now), customer: { ...buyer }, paymentStatus: 'unpaid', guest: true,
  }
  Object.assign(receipt, {
    lines, status: body.status,
    quantities: Object.fromEntries(lines.map(line => [line.key, line.quantity])),
    total: Number(lines.reduce((sum, line) => sum + line.subtotal, 0).toFixed(2)),
  })
  if (!draft) data.receipts.unshift(receipt)
  return receipt
}

function restore(data, body) {
  const invalid = 'Pilih file cadangan tamu yang valid.'
  const isText = value => typeof value === 'string'
  const isAmount = value => Number.isFinite(value) && value >= 0
  const isDate = value => isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  const isCustomer = customer => customer && [customer.id, customer.name, customer.owner, customer.area,
    customer.phone, customer.initial].every(isText)
  const fields = ['items', 'customers', 'productUnits', 'incomeEntries', 'receipts']
  requireValue(body?.version === guestBackupVersion && fields.every(key => Array.isArray(body[key])), invalid)
  requireValue(body.customers.every(isCustomer) && body.productUnits.every(isText), invalid)
  for (const item of body.items) {
    requireValue(item && [item.key, item.name, item.unit, item.category, item.icon].every(isText) &&
      isAmount(item.price) && isAmount(item.stock), invalid)
  }
  for (const entry of body.incomeEntries) {
    requireValue(entry && [entry.id, entry.description, entry.category].every(isText) &&
      isDate(entry.date) && isAmount(entry.amount), invalid)
  }
  for (const [index, receipt] of body.receipts.entries()) {
    requireValue(receipt?.guest === true && isCustomer(receipt.customer) && isDate(receipt.date) &&
      isText(receipt.time) && isAmount(receipt.total) && isText(receipt.clientId) &&
      ['draft', 'ready', 'delivered'].includes(receipt.status), invalid)
    const expectedNumber = 'TM-' + String(body.receipts.length - index).padStart(4, '0')
    requireValue(receipt.number === expectedNumber &&
      Array.isArray(receipt.lines) && receipt.lines.length, invalid)
    for (const line of receipt.lines) {
      requireValue(line && [line.key, line.name, line.unit].every(isText) && isAmount(line.price) &&
        isAmount(line.quantity) && line.quantity > 0 && receipt.quantities?.[line.key] === line.quantity, invalid)
    }
  }
  for (const key of fields) data[key] = body[key]
  data.lastBackup = new Date(body.createdAt).toISOString()
  return data
}

function applyGuestRequest(data, path, method, body) {
  const [, resource, id, action] = path.split('?')[0].split('/')
  if (!resource && method === 'GET') return data
  if (resource === 'backup' && method === 'GET') {
    return { ...data, version: guestBackupVersion, createdAt: new Date().toISOString() }
  }
  if (resource === 'backup' && method === 'POST') {
    data.lastBackup = body.createdAt
    return
  }
  if (resource === 'restore' && method === 'POST') return restore(data, body)
  if (resource === 'product-units' && method === 'POST') {
    const name = data.productUnits.find(unit => unit.toLowerCase() === body.name.toLowerCase()) ?? body.name.trim()
    if (!data.productUnits.includes(name)) data.productUnits.push(name)
    return { name }
  }
  if (resource === 'products') {
    const item = id ? data.items.find(entry => entry.key === id && !entry.archived) : { key: crypto.randomUUID() }
    requireValue(item, 'Produk tidak ditemukan.')
    if (method === 'DELETE') {
      item.archived = true
      return item
    }
    requireValue(method === 'POST' || method === 'PUT', 'Aksi produk tidak tersedia.')
    requireValue(!id || item.stock === body.expectedStock, 'Stok berubah. Muat ulang produk.')
    const { name, unit, category, price, stock } = body
    requireValue(name && unit && Number.isFinite(price) && price >= 0 && Number.isFinite(stock) && stock >= 0, 'Data produk tidak valid.')
    Object.assign(item, { name, unit, category, price, stock, icon: productIcons.find(([, label]) => label === category)?.[0] ?? 'box' })
    if (!id) data.items.push(item)
    return item
  }
  if (resource === 'customers' && ['POST', 'PUT'].includes(method)) {
    const customer = id ? data.customers.find(entry => entry.id === id) : { id: crypto.randomUUID() }
    requireValue(customer && body.name?.trim(), 'Data pelanggan tidak valid.')
    const { name, owner = '', phone = '', area = '' } = body
    Object.assign(customer, { name, owner, phone, area, initial: Array.from(name)[0].toUpperCase() })
    if (!id) data.customers.push(customer)
    return customer
  }
  if (resource === 'receipts') {
    if (method === 'POST' && !id) return saveReceipt(data, body)
    const receipt = data.receipts.find(entry => entry.number === id)
    requireValue(receipt, 'Nota tidak ditemukan.')
    if (action === 'draft' && method === 'PUT' && receipt.status === 'draft') return saveReceipt(data, body, receipt)
    if (action === 'status' && method === 'PATCH') {
      requireValue(['ready','delivered'].includes(body.status) && (receipt.status !== 'delivered' || body.status === 'delivered'), 'Status nota tidak valid.')
      if (receipt.status === 'draft') deductStock(data, receipt.lines)
      receipt.status = body.status
      return receipt
    }
  }
  if (resource === 'income' && method === 'POST') {
    const entry = { ...body, id: crypto.randomUUID() }
    data.incomeEntries.unshift(entry)
    return entry
  }
  if (resource === 'income' && method === 'DELETE') {
    data.incomeEntries = data.incomeEntries.filter(entry => entry.id !== id)
    return
  }
  throw new Error('Aksi ini tidak tersedia di mode tamu.')
}
