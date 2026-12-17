# Rancangan Konfigurasi Railway — WhatsApp Baileys (`Toko Indo Telur`)

Dokumen ini adalah rancangan konfigurasi deployment Railway untuk provider `WHATSAPP_PROVIDER=baileys` (Tahap 5 — belum dideploy).

## 1. Persistent Volume untuk Session
- Tambahkan **1 Railway Volume** pada service `backend`.
- **Mount path:** `/app/.whatsapp-session`
- Pastikan `Dockerfile` tetap berjalan dengan user non-root atau memiliki izin tulis pada mount path (jika Railway mount sebagai root, jalankan `chown` atau gunakan direktori milik user `node` di `/app/.whatsapp-session`).
- Jangan simpan session di filesystem container ephemeral karena restart/redeploy akan menghapus session dan memaksa scan QR ulang.

## 2. Penyimpanan Auth State
- Default lokal dan staging tunggal memakai `useMultiFileAuthState` ke `WHATSAPP_SESSION_DIR=/app/.whatsapp-session` di atas Persistent Volume dengan `makeCacheableSignalKeyStore` untuk menekan I/O disk.
- Untuk skala production jangka panjang (sesuai rekomendasi resmi `WhiskeySockets/Baileys`), ganti adapter auth ke PostgreSQL (`AuthenticationState` + `SignalKeyStore` menggunakan `BufferJSON.replacer`/`BufferJSON.reviver`) apabila membutuhkan ketahanan lebih tinggi terhadap corruption file.

## 3. Satu Instance Koneksi WhatsApp
- **Replicas = 1** (wajib). Baileys adalah koneksi stateful WhatsApp Web per device; menjalankan lebih dari 1 replica memicu `DisconnectReason.connectionReplaced` (`440`) dan putus-nyambung terus-menerus.
- Gunakan `WHATSAPP_PROVIDER=baileys` saja (nonaktifkan/abaikan jalur outbound Meta agar tidak membalas ganda).

## 4. Environment Variables (Production Railway)
| Variabel | Nilai Production | Keterangan |
| --- | --- | --- |
| `NODE_ENV` | `production` | Mode production |
| `PORT` | *(diset Railway)* | Port HTTP Express |
| `BIND_HOST` | `0.0.0.0` | Listen untuk proxy Railway |
| `TRUST_PROXY_HOPS` | `1` | Trust header reverse proxy Railway |
| `WHATSAPP_PROVIDER` | `baileys` | Provider aktif (`meta` atau `baileys`) |
| `WHATSAPP_SESSION_DIR` | `/app/.whatsapp-session` | Path ke Railway Persistent Volume |
| `WHATSAPP_PAIRING` | `false` | Default `false` agar QR tidak tercetak terus di log publik setelah paired |
| `WHATSAPP_RECEIVE_ENABLED` | `true` | Aktifkan pemrosesan pesan masuk |
| `WHATSAPP_BAILEYS_MAX_MSG_AGE_SEC` | `300` | Tolak pesan lama / sync riwayat |
| `WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN` | `10` | Batas aman anti-spam outbound per menit |
| `CHATBOT_AUTO_REPLY_STOCK_ENABLED` | `true` | Fallback default jika row `chatbot_settings` belum diubah |
| `AI_SERVICE_URL` | *(URL AI Service production)* | FastAPI AI Service |
| `AI_SERVICE_API_KEY` | *(secret)* | Header `X-API-Key` ke AI Service |
| `CHATBOT_ADMIN_API_KEY` | *(secret >= 16 char)* | Proteksi endpoint admin chatbot |

## 5. Health Check
- **Path:** `/api/health` (untuk liveness HTTP Railway — mengembalikan `200 OK` meski WhatsApp masih `reconnecting` atau `awaiting_qr` agar container tidak di-kill loop saat proses reconnect/pairing).
- **Status detail:** `GET /api/chatbot/health` melaporkan `whatsapp_provider`, `whatsapp_outbound_configured`, dan `whatsapp_baileys` (`status`, `connected`, `qr_pending`, `reconnect_attempts`, `last_disconnect_code`) tanpa membocorkan credential atau QR.

## 6. Reconnect Setelah Restart
- Pada startup container, `server.js` otomatis memanggil `startBaileysClient()` jika `WHATSAPP_PROVIDER=baileys` dan memulihkan session dari `WHATSAPP_SESSION_DIR`.
- Putus koneksi non-logout di-handle dengan exponential backoff (`3s -> 6s -> 12s -> 24s -> 48s -> max 60s`), `515 restartRequired` reconnect dalam `1s`.
- `440 connectionReplaced` menghentikan reconnect otomatis untuk mencegah konflik dengan instance lain.
- `401 loggedOut` menghapus folder session agar siap pairing ulang.
- `SIGINT`/`SIGTERM` memicu graceful shutdown: membersihkan timer reconnect, menutup socket Baileys, menutup HTTP server, lalu menutup pool PostgreSQL.

## 7. Prosedur Pairing yang Aman
1. Jangan pernah membuat endpoint HTTP publik untuk QR Code atau file session.
2. **Opsi A (Direkomendasikan — Pairing Lokal lalu Unggah Session):**
   - Jalankan pairing di mesin lokal terisolasi (`WHATSAPP_PROVIDER=baileys`, `WHATSAPP_PAIRING=true`, `WHATSAPP_RECEIVE_ENABLED=false`) dengan `WHATSAPP_SESSION_DIR` mengarah ke folder terenkripsi/privat, lalu scan QR dari terminal lokal.
   - Setelah muncul `[Baileys] Terhubung ke WhatsApp`, hentikan backend lokal dan salin isi folder session ke Railway Volume `/app/.whatsapp-session` (via Railway CLI / SFTP volume mount), pastikan `WHATSAPP_PAIRING=false`.
3. **Opsi B (Pairing Sementara di Railway):**
   - Set sementara `WHATSAPP_PAIRING=true` dan `WHATSAPP_RECEIVE_ENABLED=false`, buka **private service logs** Railway, scan QR langsung dari log, lalu **segera** kembalikan `WHATSAPP_PAIRING=false` dan set `WHATSAPP_RECEIVE_ENABLED=true`.
