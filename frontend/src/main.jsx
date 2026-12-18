import { StrictMode } from 'react'
import { Capacitor } from '@capacitor/core'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App.jsx'
import ReceiptPage from './ReceiptPage.jsx'
import AuthGate from './AuthGate.jsx'
import ApkUpdater from './ApkUpdater.jsx'

const path = window.location.pathname.replace(/\/$/, '')
const isProductsPage = path === '' || path === '/produk'
const isReceiptPage = isProductsPage || path === '/nota-baru'

if (isReceiptPage) document.title = (isProductsPage ? 'Produk dan Stok' : 'Buat Nota') + ' | Toko Indo Telur'
if (isReceiptPage && import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'service-worker.js').catch((error) => {
    console.warn('Halaman belum bisa disiapkan untuk penggunaan offline.', error)
  })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ApkUpdater />
    <AuthGate>
      {(session) => isReceiptPage ? <ReceiptPage initialView={isProductsPage ? 'products' : 'new'} {...session} /> : <App />}
    </AuthGate>
  </StrictMode>,
)
