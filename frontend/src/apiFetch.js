import { Capacitor, CapacitorHttp } from '@capacitor/core'

// The web app uses its same-origin proxy. The APK keeps its bundled, secure
// WebView origin and lets Android send API requests and manage session cookies.
export async function apiFetch(path, options = {}) {
  if (!Capacitor.isNativePlatform()) return fetch(path, options)
  if (!path.startsWith('/api/') || path.includes('\\')) throw new Error('Alamat API tidak valid.')
  const origin = import.meta.env.VITE_ANDROID_API_ORIGIN
  if (!origin) throw new Error('Alamat backend lokal belum diatur saat membuat APK.')
  const { signal, method = 'GET', headers, body } = options
  signal?.throwIfAborted()
  const request = CapacitorHttp.request({
    url: origin + path, method, headers, data: body === undefined ? undefined : JSON.parse(body),
    connectTimeout: 6000, readTimeout: 15000, disableRedirects: true,
  })
  let abort
  try {
    const result = signal ? await Promise.race([request, new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })]) : await request
    return {
      ok: result.status >= 200 && result.status < 300, status: result.status,
      json: async () => typeof result.data === 'string' ? JSON.parse(result.data) : result.data,
    }
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
  }
}
