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
- `401 loggedOut` menghentikan reconnect otomatis tanpa menghapus sesi, termasuk saat pairing aktif. Jangan mengulang pairing jika akun dibatasi.
- `SIGINT`/`SIGTERM` memicu graceful shutdown: membersihkan timer reconnect, menutup socket Baileys, menutup HTTP server, lalu menutup pool PostgreSQL.

## 7. Pairing code di Railway

Pasang Volume pada service backend dengan mount path /app/.whatsapp-session. WHATSAPP_SESSION_DIR harus menunjuk ke Volume tersebut supaya sesi tetap tersimpan setelah redeploy. Pastikan backend memiliki izin tulis.

Untuk pairing awal, atur Variables berikut.

    WHATSAPP_PROVIDER=baileys
    WHATSAPP_SESSION_DIR=/app/.whatsapp-session
    WHATSAPP_PAIRING=true
    WHATSAPP_PAIRING_PHONE=6281234567890
    WHATSAPP_RECEIVE_ENABLED=false

Ganti nomor contoh dengan nomor akun yang akan ditautkan. Formatnya 7–15 angka internasional tanpa tanda plus, spasi, atau awalan 0. Terapkan perubahan dan buka Deploy Logs service. Salin kode dari satu baris log yang diawali [Baileys] Kode pairing WhatsApp.

Di WhatsApp HP, buka **Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon**, lalu masukkan kode. Setelah log menunjukkan koneksi berhasil, ubah WHATSAPP_PAIRING=false, kosongkan WHATSAPP_PAIRING_PHONE, dan aktifkan WHATSAPP_RECEIVE_ENABLED=true. Terapkan perubahan. Sesi terdaftar akan tersambung kembali dari Volume tanpa pairing ulang.

Jika nomor kosong, mode pairing tetap menampilkan QR terminal untuk penggunaan lokal. Jika WHATSAPP_PAIRING=false, QR dan kode tidak dicetak atau diminta. Kode hanya tersedia di log service, tanpa endpoint HTTP. Batasi akses log dan jangan membagikan kode maupun file sesi.

Baileys 7.2.3 dalam lockfile menerbitkan event connection.update dengan qr setelah handshake pair-device dari server. Event tersebut memicu permintaan kode. Permintaan yang gagal bisa dicoba lagi pada event berikutnya tanpa request paralel. Setelah permintaan berhasil, socket yang sama tidak meminta ulang. Jika kode kedaluwarsa, restart service saat pairing masih aktif untuk memperoleh kode baru.

## Diagnosis logout setelah redeploy

Pastikan WHATSAPP_SESSION_DIR menunjuk tepat ke mount path Volume service backend. Jika container memakai USER node dan Volume menolak akses, pengaturan Railway RAILWAY_RUN_UID=0 menjalankan container sebagai root agar Volume bisa ditulis.

Log startup menampilkan `auth.ready` dengan identity, account, dan storage_writable tanpa nomor maupun kunci sesi. Setelah pairing sukses, tunggu pesan Terhubung ke WhatsApp. Kredensial tersimpan. Sesudah redeploy, identity=true dan account=true menunjukkan identitas sesi masih terbaca. Jika keduanya false, periksa mount Volume dan path yang dipakai service.

Log `disconnect` menampilkan code serta reason/location yang dikenali. Status 401 berarti sesi ditolak, tetapi kode tersebut sendiri belum membuktikan penyebabnya. Catat log startup dan disconnect untuk diagnosis. Jangan mengulang pairing berkali-kali tanpa memeriksa hasil ini.

Service menunggu penyimpanan kredensial sebelum reconnect dan shutdown. Saat 401, file sesi dipertahankan. Periksa `auth.write_failed`, `auth.flushed`, dan `reconnect.scheduled` berdasarkan `boot` dan `socket`. Nilai `railway_mount_match` hanya membandingkan path, bukan bukti Volume terpasang.

## 8. Alternatif pairing QR lokal
1. Jangan pernah membuat endpoint HTTP publik untuk QR Code atau file session.
2. **Opsi A (Direkomendasikan — Pairing Lokal lalu Unggah Session):**
   - Jalankan pairing di mesin lokal terisolasi (`WHATSAPP_PROVIDER=baileys`, `WHATSAPP_PAIRING=true`, `WHATSAPP_RECEIVE_ENABLED=false`) dengan `WHATSAPP_SESSION_DIR` mengarah ke folder terenkripsi/privat, lalu scan QR dari terminal lokal.
   - Setelah muncul `[Baileys] Terhubung ke WhatsApp`, hentikan backend lokal dan salin isi folder session ke Railway Volume `/app/.whatsapp-session` (via Railway CLI / SFTP volume mount), pastikan `WHATSAPP_PAIRING=false`.
3. Untuk Railway, gunakan pairing code pada bagian 7 agar QR multiline tidak terpotong di log.
