const empty = () => ({ customers: [], items: [], receipts: [], incomeEntries: [], productUnits: [] })
const clone = value => JSON.parse(JSON.stringify(value))

export function createLocalWorkspace(storage, scope, remote, online = () => true) {
  const key = 'indo-workspace-v1:' + scope
  let running
  let connectionError = ''
  const load = () => {
    if (storage.readWorkspace) return storage.readWorkspace()
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) : { base: empty(), pending: [], ids: {} }
  }
  const save = state => storage.writeWorkspace ? storage.writeWorkspace(state) : storage.setItem(key, JSON.stringify(state)) // failure must reach the UI
  function resolve(value, ids) {
    if (typeof value === 'string') return ids[value] ?? value
    if (Array.isArray(value)) return value.map(v => resolve(v, ids))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [ids[k] || k, resolve(v, ids)]))
    return value
  }
  function apply(data, op, result) {
    const [kind, id] = op.path.slice(1).split('/')
    if (kind === 'profile') { data.profile = result || op.body; return data.profile }
    if (kind === 'product-units') {
      const unit = result?.name || op.body.name
      if (!data.productUnits.includes(unit)) data.productUnits.push(unit)
      return { name: unit }
    }
    const field = { products: 'items', customers: 'customers', income: 'incomeEntries', receipts: 'receipts' }[kind]
    if (!field) throw new Error('Perubahan ini memerlukan koneksi server.')
    const idField = kind === 'products' ? 'key' : kind === 'receipts' ? 'number' : 'id'
    if (op.method === 'DELETE') {
      data[field] = data[field].filter(x => String(x[idField]) !== id)
      return { [idField]: id }
    }
    const old = data[field].find(x => String(x[idField]) === id)
    const adjustment = kind === 'receipts' && /\/(reversals|refund)$/.test(op.path)
    let value = { ...old, ...(adjustment ? {} : op.body), [idField]: id || op.localId, ...result }
    if (kind === 'customers' && !result) {
      value = { owner: '', phone: '', area: '', ...value }
      value.initial = value.name?.[0]?.toUpperCase()
    }
    if (kind === 'products' && !result) value.icon = ({Telur:'egg',Beras:'grain',Minyak:'oil',Gula:'candy',Tepung:'bread','Mi instan':'noodles',Kopi:'coffee',Minuman:'bottle'})[value.category] || 'box'
    if (kind === 'receipts') {
      if (!old) throw new Error('Nota belum tersedia di penyimpanan lokal.')
      if (op.path.endsWith('/draft')) {
        value.lines = op.body.items.map(line => ({ ...data.items.find(p => p.key === line.key), ...line }))
        value.total = value.lines.reduce((sum, line) => sum + line.quantity * line.price, 0)
        value.quantities = Object.fromEntries(value.lines.map(line => [line.key, line.quantity]))
      }
      value.pending = !result
      if (op.path.endsWith('/payment')) value.paymentStatus = 'paid'
      if (old.status === 'draft' && ['ready', 'delivered'].includes(value.status)) {
        for (const line of value.lines || []) {
          const product = data.items.find(p => String(p.key) === String(line.key))
          if (product) product.stock = Math.max(0, product.stock - line.quantity)
        }
      }
    }
    data[field] = old ? data[field].map(x => x === old ? value : x) : [...data[field], value]
    return value
  }
  function view(state = load()) {
    const data = clone(state.base)
    for (const op of state.pending) apply(data, { ...op, body: resolve(op.body, state.ids), path: op.path.split('/').map(x => state.ids[x] || x).join('/') })
    return data
  }
  async function sync() {
    if (running) return running
    running = (async () => {
      if (!online()) return
      while (load().pending.length) {
        const state = load(), op = state.pending[0]
        if (op.error) break
        const path = op.path.split('/').map(x => state.ids[x] || x).join('/')
        const body = resolve(op.body, state.ids)
        let result
        try { result = await remote('/offline-sync', 'POST', { operationId: op.operationId, path, method: op.method, body }, AbortSignal.timeout(15000)) }
        catch (error) {
          if (error.status && error.status !== 401 && error.status !== 403 && error.status < 500) {
            const current = load(); current.pending[0].error = error.message; await save(current)
          }
          throw error
        }
        const current = load()
        if (current.pending[0]?.operationId !== op.operationId) throw new Error('Antrean berubah. Coba sinkron lagi.')
        if (op.localId && (result.key ?? result.id) != null) current.ids[op.localId] = String(result.key ?? result.id)
        apply(current.base, { ...op, path, body }, result)
        current.pending.shift(); await save(current)
      }
    })().finally(() => { running = null })
    return running
  }
  return {
    view, sync,
    connectionError: () => connectionError,
    pending: () => load().pending,
    async inspect(operationId) {
      const state = load(), op = state.pending.find(entry => entry.operationId === operationId)
      if (!op?.error) throw new Error('Perubahan ini tidak lagi berstatus gagal.')
      const latest = await remote('', 'GET', undefined, AbortSignal.timeout(15000))
      return { op: { ...clone(op), path: op.path.split('/').map(part => state.ids[part] || part).join('/'), body: resolve(op.body, state.ids) }, latest }
    },
    async repair(operationId, body) {
      if (running) throw new Error('Tunggu sinkronisasi selesai.')
      const state = load(), op = state.pending.find(entry => entry.operationId === operationId)
      if (!op?.error) throw new Error('Perubahan ini tidak lagi berstatus gagal.')
      // Only definitively rejected requests may be edited. Ambiguous network
      // failures retain their original operation ID and payload for safe replay.
      op.body = clone(body)
      op.operationId = crypto.randomUUID()
      delete op.error
      await save(state)
    },
    resolve: value => resolve(value, load().ids),
    discard: async operationId => {
      if (running) throw new Error('Sinkronisasi sedang berjalan.')
      const state = load(), removed = new Set()
      state.pending = state.pending.filter(op => {
        if (op.operationId !== operationId && ![...removed].some(id => JSON.stringify(op).includes(id))) return true
        if (op.localId) removed.add(op.localId)
        return false
      })
      await save(state)
    },
    async request(path = '', method = 'GET', body, signal) {
      const known = load().ids
      path = path.split('/').map(x => known[x] || x).join('/')
      body = resolve(body, known)
      if (method === 'GET' && !path) {
        if (online()) {
          try {
            await sync()
            const data = await remote('', 'GET', undefined, signal)
            const state = load(); state.base = { ...data, capturedAt: new Date().toISOString() }; await save(state)
            connectionError = ''
          } catch (error) {
            connectionError = error.message || 'Server belum dapat dijangkau.'
            if (error.status===401 || error.status===403) throw error
            if (!storage.readWorkspace && !storage.getItem(key)) throw error
          }
        }
        return view()
      }
      if (path.startsWith('/restore') || path === '/backup' || (path === '/receipts' && method === 'POST')) {
        try { await sync() } catch (error) {
          if (error.status === 401 || error.status === 403) throw error
          throw Object.assign(new Error('Perubahan lokal belum tersinkron. ' + error.message), { offline: true, unsent: true })
        }
        if (load().pending.length) throw Object.assign(new Error('Selesaikan antrean perubahan sebelum melanjutkan.'), { offline: true, unsent: true })
        const result = await remote(path, method, resolve(body, load().ids), signal)
        if (path.startsWith('/restore')) { const state = load(); state.base = result; await save(state) }
        return result
      }
      const state = load()
      const op = { operationId: crypto.randomUUID(), path, method, body: clone(body ?? {}), localId: method === 'POST' ? 'local-' + crypto.randomUUID() : null }
      const result = apply(view(state), op) // validation before committing
      state.pending.push(op); await save(state)
      return result
    },
  }
}
