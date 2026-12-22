import { apiFetch } from './apiFetch.js'

const queueKey = 'indo-telur-receipt-queue-v1'
export const unauthorizedEvent = 'indo-telur:unauthorized'
const defaultSyncLock = { activePromise: null }

export function dashboardRequest(path = '', method = 'GET', body, signal) {
  return apiRequest('/api/dashboard' + path, method, body, signal)
}

export async function apiRequest(url, method = 'GET', body, signal) {
  let response
  try {
    response = await apiFetch(url, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw Object.assign(new Error('Server tidak dapat dijangkau.'), { offline: true })
  }
  const content = await response.json().catch(() => null)
  // Auth routes answer 401 for a wrong password; everywhere else it means the session ended.
  if (response.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event(unauthorizedEvent))
  if (!response.ok || !content?.success) {
    throw Object.assign(new Error(content?.message || 'Server belum siap. Coba lagi.'), {
      status: response.status,
      offline: response.status >= 500,
      data: content?.data,
    })
  }
  return content.data
}

export function readReceiptQueue(storage = localStorage, accountId) {
  try {
    const entries = JSON.parse(storage.getItem(queueKey) || '[]')
    if (!Array.isArray(entries)) return []
    // Entries from versions before per-account queues have no owner.
    return accountId == null ? entries : entries.filter(e => e?.ownerId == null || e.ownerId === accountId)
  } catch {
    return []
  }
}

export function saveReceiptQueue(entries, storage = localStorage, accountId) {
  try {
    const next = accountId == null ? entries : [
      ...readReceiptQueue(storage).filter(e => e?.ownerId != null && e.ownerId !== accountId),
      ...entries.map(entry => ({ ...entry, ownerId: accountId })),
    ]
    storage.setItem(queueKey, JSON.stringify(next))
  } catch {
    throw new Error('Penyimpanan browser tidak tersedia untuk antrean nota.')
  }
}

export function upsertReceiptQueueEntry(entries, entry) {
  const clientId = entry?.payload?.clientId
  if (!clientId) return [...entries, entry]
  const index = entries.findIndex((queued) => queued?.payload?.clientId === clientId)
  if (index === -1) return [...entries, entry]
  return entries.map((queued, idx) => (idx === index ? entry : queued))
}

export function removeReceiptQueueEntry(entries, clientId) {
  return entries.filter((queued) => queued?.payload?.clientId !== clientId)
}

export async function syncQueuedReceipts({
  readQueue = readReceiptQueue,
  writeQueue = saveReceiptQueue,
  sendReceipt = (payload, signal) => dashboardRequest('/receipts', 'POST', payload, signal),
  includeFailed = true,
  deferRemoval = false,
  timeoutMs = 10000,
  lock = defaultSyncLock,
  onQueueChange,
} = {}) {
  if (lock.activePromise) {
    return lock.activePromise
  }

  const run = (async () => {
    const initialQueue = readQueue()
    const candidates = initialQueue.filter(
      (entry) => entry?.payload?.clientId && (includeFailed || !entry?.receipt?.failed),
    )

    const synced = new Set()
    let stoppedOffline = false

    for (const entry of candidates) {
      const clientId = entry.payload.clientId
      // Once a request starts, a timeout cannot tell us whether it was accepted.
      if (entry.receipt.unsent || entry.receipt.failed) {
        const sending = { ...entry, receipt: { ...entry.receipt, unsent: false, failed: false, syncError: '' } }
        await writeQueue(upsertReceiptQueueEntry(readQueue(), sending))
      }
      try {
        const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
        await sendReceipt(entry.payload, signal)
        synced.add(clientId)
        // The dashboard reconciles by clientId when it receives fresh stock.
        // If the connection drops before then, keep the local reservation.
        if (deferRemoval) continue
        const nextQueue = removeReceiptQueueEntry(readQueue(), clientId)
        await writeQueue(nextQueue)
        onQueueChange?.(nextQueue)
      } catch (error) {
        // An expired session is not the receipt's fault: keep it pending so it syncs after signing in again.
        const isOffline = Boolean(error?.offline) || error?.status === 401
        const nextQueue = readQueue().map((queued) =>
          queued?.payload?.clientId === clientId
            ? {
                ...queued,
                receipt: {
                  ...queued.receipt,
                  pending: true,
                  local: true,
                  failed: !isOffline,
                  syncError: error?.message || 'Sinkronisasi gagal.',
                },
              }
            : queued,
        )
        await writeQueue(nextQueue)
        onQueueChange?.(nextQueue)
        if (isOffline) {
          stoppedOffline = true
          break
        }
      }
    }

    const remaining = readQueue().filter(entry => !synced.has(entry.payload.clientId))
    const failedCount = remaining.filter((entry) => entry?.receipt?.failed).length
    const pendingCount = remaining.length - failedCount

    return {
      totalAttempted: candidates.length,
      syncedCount: synced.size,
      failedCount,
      pendingCount,
      remaining,
      stoppedOffline,
    }
  })()

  lock.activePromise = run
  try {
    return await run
  } finally {
    if (lock.activePromise === run) {
      lock.activePromise = null
    }
  }
}
