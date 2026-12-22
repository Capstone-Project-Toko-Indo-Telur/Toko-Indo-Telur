const fields = { items: 'key', customers: 'id', receipts: 'number', incomeEntries: 'id' }
const copy = value => structuredClone(value)
const blank = () => ({ base: { items: [], customers: [], receipts: [], incomeEntries: [], productUnits: [] }, pending: [], ids: {}, revision: 0 })

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('indo-telur-workspace', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('metadata')
      const records = request.result.createObjectStore('records', { keyPath: ['scope', 'collection', 'id'] })
      records.createIndex('scope', 'scope')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Tutup tab kasir lain lalu coba lagi.'))
  })
}

function rowsFor(state) {
  const rows = new Map()
  for (const [collection, id] of Object.entries(fields)) {
    for (const value of state.base[collection] || []) rows.set(collection + ':' + value[id], { collection, id: String(value[id]), value })
  }
  for (const value of state.pending) rows.set('pending:' + value.operationId, { collection: 'pending', id: value.operationId, value })
  return rows
}

function metadata(state, queueRevision = 0, queueOrder = []) {
  const base = { ...state.base }
  for (const field of Object.keys(fields)) delete base[field]
  const baseOrder = Object.fromEntries(Object.entries(fields).map(([field, key]) => [field, state.base[field].map(row => String(row[key]))]))
  return { base, baseOrder, ids: state.ids, revision: state.revision, queueRevision, queueOrder, order: state.pending.map(op => op.operationId) }
}

// Keep the v1 source untouched. The IDB metadata marker is committed together
// with every migrated row, so a failed/interrupted import is safe to retry.
export async function openWorkspaceDatabase(scope, accountId, legacy = localStorage) {
  const db = await openDatabase()
  let state, queue = [], queueRevision = 0
  try {
    const existing = await new Promise((resolve, reject) => {
      const tx = db.transaction(['metadata', 'records'], 'readonly')
      const meta = tx.objectStore('metadata').get(scope)
      const rows = tx.objectStore('records').index('scope').getAll(scope)
      tx.oncomplete = () => resolve({ meta: meta.result, rows: rows.result })
      tx.onabort = () => reject(tx.error)
    })
    if (existing.meta) {
      state = blank()
      Object.assign(state, { base: { ...state.base, ...existing.meta.base }, ids: existing.meta.ids, revision: existing.meta.revision })
      const pending = new Map()
      for (const row of existing.rows) {
        if (row.collection === 'pending') pending.set(row.id, row.value)
        else if (row.collection === 'queue') queue.push(row.value)
        else if (fields[row.collection]) state.base[row.collection].push(row.value)
      }
      state.pending = existing.meta.order.map(id => pending.get(id))
      for (const [field, key] of Object.entries(fields)) {
        const order = new Map((existing.meta.baseOrder?.[field] || []).map((id, i) => [id, i]))
        state.base[field].sort((a, b) => (order.get(String(a[key])) ?? 0) - (order.get(String(b[key])) ?? 0))
      }
      const order = new Map((existing.meta.queueOrder || []).map((id, i) => [id, i]))
      queue.sort((a, b) => (order.get(a.payload.clientId) ?? 0) - (order.get(b.payload.clientId) ?? 0))
      if (state.pending.some(op => !op)) throw new Error('Antrean lokal tidak lengkap. Jangan hapus data aplikasi.')
      queueRevision = existing.meta.queueRevision || 0
    } else {
      const raw = legacy.getItem('indo-workspace-v1:' + scope)
      state = raw ? JSON.parse(raw) : blank()
      if (!state.base || !Array.isArray(state.pending) || !state.ids ||
          Array.isArray(state.ids) || typeof state.ids !== 'object' ||
          state.pending.some(op => !op || typeof op.operationId !== 'string' || typeof op.path !== 'string') ||
          Object.entries(fields).some(([field, key]) => !Array.isArray(state.base[field]) || state.base[field].some(row => !row || row[key] == null))) {
        throw new Error('Data lokal lama tidak valid. Data asli dipertahankan; jangan hapus penyimpanan aplikasi.')
      }
      state.revision = 0
      const oldQueue = JSON.parse(legacy.getItem('indo-telur-receipt-queue-v1') || '[]')
      if (!Array.isArray(oldQueue)) throw new Error('Antrean nota lama tidak valid.')
      queue = oldQueue.filter(entry => entry?.ownerId == null || String(entry.ownerId) === String(accountId))
      if (queue.some(entry => !entry?.payload?.clientId || !entry.receipt)) throw new Error('Antrean nota lama tidak lengkap.')
      if (!state.base.profile) {
        const profile = legacy.getItem('indo-telur-dashboard-profile-v1:' + scope)
        if (profile) state.base.profile = JSON.parse(profile)
      }
      let importedElsewhere = false
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['metadata', 'records'], 'readwrite')
        const meta = tx.objectStore('metadata')
        const check = meta.get(scope)
        check.onsuccess = () => {
          if (check.result) { importedElsewhere = true; return }
          for (const row of rowsFor(state).values()) tx.objectStore('records').put({ scope, ...row })
          for (const entry of queue) tx.objectStore('records').put({ scope, collection: 'queue', id: entry.payload.clientId, value: entry })
          meta.put(metadata(state, 0, queue.map(entry => entry.payload.clientId)), scope)
        }
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error || new Error('Data sedang dibuka di tab lain. Coba lagi.'))
      })
      if (importedElsewhere) { db.close(); return openWorkspaceDatabase(scope, accountId, legacy) }
    }
  } catch (error) { db.close(); throw error }

  return {
    close: () => db.close(),
    readWorkspace: () => copy(state),
    readQueue: () => copy(queue),
    async writeWorkspace(next) {
      const before = rowsFor(state), after = rowsFor(next)
      let failure
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['metadata', 'records'], 'readwrite')
        const meta = tx.objectStore('metadata'), records = tx.objectStore('records')
        const read = meta.get(scope)
        read.onsuccess = () => {
          try {
          if (read.result.revision !== next.revision) {
            failure = new Error('Data berubah di jendela lain. Muat ulang aplikasi sebelum melanjutkan.'); tx.abort(); return
          }
          for (const [key, row] of before) if (!after.has(key)) records.delete([scope, row.collection, row.id])
          for (const [key, row] of after) {
            if (JSON.stringify(row.value) !== JSON.stringify(before.get(key)?.value)) records.put({ scope, ...row })
          }
          meta.put(metadata({ ...next, revision: next.revision + 1 }, read.result.queueRevision, read.result.queueOrder), scope)
          } catch (error) { failure = error; try { tx.abort() } catch { /* already aborted */ } }
        }
        tx.oncomplete = resolve
        tx.onabort = () => reject(failure || tx.error || new Error('Penyimpanan lokal gagal.'))
      })
      state = copy({ ...next, revision: next.revision + 1 })
    },
    async writeQueue(next) {
      const expected = queueRevision
      let failure
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['metadata', 'records'], 'readwrite')
        const meta = tx.objectStore('metadata'), records = tx.objectStore('records')
        const read = meta.get(scope)
        read.onsuccess = () => {
          try {
          if (read.result.queueRevision !== expected) {
            failure = new Error('Antrean berubah di jendela lain. Muat ulang aplikasi.'); tx.abort(); return
          }
          const remaining = new Set(next.map(entry => entry.payload.clientId))
          for (const entry of queue) if (!remaining.has(entry.payload.clientId)) records.delete([scope, 'queue', entry.payload.clientId])
          for (const entry of next) records.put({ scope, collection: 'queue', id: entry.payload.clientId, value: entry })
          meta.put({ ...read.result, queueRevision: expected + 1, queueOrder: next.map(entry => entry.payload.clientId) }, scope)
          } catch (error) { failure = error; try { tx.abort() } catch { /* already aborted */ } }
        }
        tx.oncomplete = resolve
        tx.onabort = () => reject(failure || tx.error || new Error('Antrean gagal disimpan.'))
      })
      queue = copy(next); queueRevision = expected + 1
    },
  }
}
