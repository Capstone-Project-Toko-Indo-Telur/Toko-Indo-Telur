// Actual request results determine connectivity; navigator.onLine is only a hint.
export async function loginAttempt({ onlineLogin, offlineAuth, username, password }) {
  try {
    return { account: await onlineLogin() }
  } catch (error) {
    if (offlineAuth && error.status === 401) await offlineAuth.rejected(username, password)
    // Never bypass an explicit server denial (including rate limits and server errors).
    if (!offlineAuth || !error.offline || error.status) throw error
    try {
      const grant = await offlineAuth.unlock(username, password)
      return { account: grant.account, grant }
    } catch (offlineError) {
      throw new Error('APK tidak berhasil menghubungi server kasir. Periksa koneksi dan alamat server. '
        + 'Login offline juga tidak tersedia: ' + offlineError.message)
    }
  }
}
