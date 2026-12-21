const databaseName = 'indo-telur-offline'
const catalogStore = 'catalog'

// Derive availability from the original catalog. Never persist a reduced stock
// as the next catalog or send it back as a manual change to server stock.
export function availableCatalog(items, queue, editingId) {
  const reserved = new Map()
  const counted = new Set()
  for (const { payload, receipt } of queue) {
    if (payload.status !== 'ready' || receipt.failed || payload.clientId === editingId || counted.has(payload.clientId)) continue
    counted.add(payload.clientId)
    for (const { key, quantity } of payload.items) {
      // Stock and quantities use three decimal places in PostgreSQL.
      const id = String(key)
      reserved.set(id, (reserved.get(id) ?? 0) + Math.round(quantity * 1000))
    }
  }
  return items.map(item => {
    const held = reserved.get(String(item.key)) ?? 0
    return {
      ...item,
      reserved: held / 1000,
      available: Math.max(0, Math.round(item.stock * 1000) - held) / 1000,
    }
  })
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(catalogStore)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function readOfflineCatalog(scope = 'latest') {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(catalogStore).objectStore(catalogStore).get(scope)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function saveOfflineCatalog(data, scope = 'latest') {
  const db = await openDatabase()
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(catalogStore, 'readwrite')
      transaction.oncomplete = resolve
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore(catalogStore).put(data, scope)
    })
  } finally {
    db.close()
  }
}
