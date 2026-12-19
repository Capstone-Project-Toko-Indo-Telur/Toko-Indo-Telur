# Railway — backend WhatsApp Baileys

Audit lokal 19 Desember 2026. **NO-GO** hingga bukti staging dan konfigurasi aktual tersedia. Ini panduan persiapan, bukan izin deploy. Lihat [laporan](./baileys-stability-report.md).

## Terverifikasi dari repositori

- Build dari root dengan [Dockerfile](../Dockerfile), bukan dari subfolder backend. [.dockerignore](../.dockerignore) membatasi input; dua folder sesi lokal dan berkas environment tidak ikut image. Node 24 Debian Bookworm slim, npm ci --omit=dev, Baileys 7.2.3, WORKDIR /app/backend, USER node.
- Biarkan Start Command mengikuti CMD: `sh -c "node scripts/run-migrations.js && exec node src/server.js"`. Migrasi harus berhasil sebelum HTTP listen. Jangan menggantinya dengan npm start tanpa tahap migrasi. Setelah exec, Node menerima SIGTERM/SIGINT langsung.
- [Service](../backend/src/services/baileys.service.js) menghitung default /app/.whatsapp-session dari lokasi modul. Path relatif dihitung dari /app/backend, bukan dari root repo. Gunakan path absolut.
- [Server](../backend/src/server.js) membuka HTTP sebelum memulai Baileys. GET /api/health harus memberikan 200 meski whatsapp_connected=false. Pantau GET /api/chatbot/health secara terpisah untuk status WhatsApp. HTTP sehat tidak membuktikan sesi sah.

## Target konfigurasi — belum diverifikasi di Railway

| Nama | Target |
|---|---|
| NODE_ENV, SERVE_FRONTEND, BIND_HOST | production, true, 0.0.0.0 |
| PORT | Ikuti port Railway; jangan hardcode di health check |
| TRUST_PROXY_HOPS | Sesuaikan jumlah proxy tepercaya; 1 hanya jika satu hop |
| WHATSAPP_PROVIDER | baileys |
| WHATSAPP_SESSION_DIR | /app/.whatsapp-session, tepat di root mount |
| WHATSAPP_PAIRING, WHATSAPP_PAIRING_PHONE | true dan nomor internasional saat pairing awal. Setelah terhubung, false dan kosong. Default production tetap false |
| WHATSAPP_RECEIVE_ENABLED | false selama validasi; true hanya saat aktivasi disetujui |
| WHATSAPP_BAILEYS_MAX_MSG_AGE_SEC, WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN | Default 300 dan 10 |
| PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD | Koneksi sesuai environment, bukan DATABASE_URL saja |
| AI_SERVICE_URL, AI_SERVICE_API_KEY, CHATBOT_ADMIN_API_KEY, CHATBOT_AUTO_REPLY_STOCK_ENABLED | Pertahankan konfigurasi layanan dan secret per environment |

[Railway menyediakan metadata volume](https://docs.railway.com/volumes) saat runtime. Jangan memalsukan RAILWAY_VOLUME_MOUNT_PATH. Identifikasi Railway memakai RAILWAY_SERVICE_ID, RAILWAY_ENVIRONMENT_ID, RAILWAY_DEPLOYMENT_ID atau RAILWAY_VOLUME_MOUNT_PATH. Bila semuanya absen, guard Railway tidak aktif. Pastikan metadata tersedia.

## Prasyarat tambahan

- Terapkan migrasi 017. Tetap gunakan WHATSAPP_BAILEYS_AUTH_STORE=file. Jangan menyalin sesi ke PostgreSQL. Lihat [kontrak variabel dan risiko](./baileys-stability-report.md).
- Satu replica, satu proses dan satu database langsung atau pool **session mode**, bukan transaction pooling. Semua pemilik wajib memakai database yang sama. Pool Baileys memerlukan hingga enam koneksi termasuk satu untuk advisory lock. Hindari overlap dua deployment. Bila pemilik baru mendapat conflict, hentikan pemilik lama dan verifikasi sebelum start manual.
- Gunakan USER node. Verifikasi akses mount dengan UID efektif dan data tiruan. RAILWAY_RUN_UID=0 bukan perbaikan logout; jangan ubah UID aktif tanpa uji izin dan rollback.
- GET /api/health bersifat lokal. GET /api/chatbot/baileys/diagnostics membutuhkan Bearer CHATBOT_ADMIN_API_KEY. Jangan tempel header ke tiket. WHATSAPP_BAILEYS_LOG_LEVEL=warn hanya mencatat tingkat event internal; log pairing lama tetap sensitif.

## Uji staging manual, hanya dengan persetujuan operator

1. Gunakan nomor dan volume staging terpisah, sesi valid, pairing=false. Catat boot, PID, deployment, socket, status dan waktu mulai. Biarkan 1 jam tanpa pesan.
2. Aktifkan penerimaan dengan persetujuan. Dari satu pelanggan uji sapaan dan pertanyaan stok. Cocokkan jawaban dengan katalog QA dan satu pengiriman per ID.
3. Ulangi dengan 2, 5, 10 pelanggan, variasikan produk dan pertanyaan lanjutan. Patuhi kuota per menit. Periksa penerima, antrean, ledger dan isolasi konteks.
4. Restart terkontrol: tunggu SIGTERM, flush, penghentian pemilik lama, lalu boot baru dengan mount sama. Pastikan open tanpa QR, tanpa pengiriman ulang. Periksa kasir tetap sehat.
5. Pantau 24 jam: uptime, disconnect, RSS/CPU, antrean, error penyimpanan, kuota, latency dan unknown. Bandingkan periode idle dan aktif. Tidak ada restart otomatis karena status bot.

**Stop segera saat 401**: hentikan uji kirim, jangan pairing atau hapus volume. Simpan hanya waktu, durasi, kode, reason, versi, ID teknis, metrik dan urutan event. Untuk 440 cek pemilik. Untuk unknown jangan retry sebelum verifikasi manual di perangkat.

## Checklist sebelum persetujuan

- [ ] Cocokkan revision, Dockerfile root, CMD, versi Node aktual dan jumlah proses. Satu replica dan satu pemilik sesi; cek juga worker, service lain, deployment lama dan lokal. Jangan menjalankan salinan sesi yang sama bersamaan.
- [ ] Pastikan volume backend terpasang di /app/.whatsapp-session, terlihat pada field mount point /proc/self/mountinfo. Pastikan UID/GID efektif bisa traverse, baca, buat, tulis dan rename di direktori tersebut. USER node tidak menjamin akses ke mount. Jangan menaikkan privilege sebagai jalan pintas.
- [ ] Di staging terisolasi dengan auth tiruan dan mock socket, uji tulis .tmp, rotasi .bak, rename, pembacaan ulang dan restart container dengan volume yang sama. Verifikasi isi tiruan, bukan sekadar keberadaan file. Jangan menguji tulis pada sesi produksi.
- [ ] Verifikasi sesi yang sudah disediakan sah dan lengkap melalui indikator saja. Volume kosong atau identitas/account tidak lengkap menghentikan client bila pairing dimatikan. WHATSAPP_PAIRING=true mengizinkan pairing awal melalui log service. Jangan menyalin, menghapus, atau membuat sesi baru tanpa persetujuan.
- [ ] Periksa [health check](https://docs.railway.com/deployments/healthchecks), timeout migrasi, restart policy dan batas retry aktual, riwayat deploy, exit code, memori/OOM serta waktu antara SIGTERM dan penghentian paksa. Izinkan shutdown selesai. Jangan jadikan 401 pemicu restart proses.
- [ ] Konfirmasi rollback kompatibel dengan migrasi dan format sesi. Minta persetujuan sebelum perubahan apa pun.

## Membaca log JSON

Urutkan time per boot, pid dan socket. Boot UUID berubah saat modul dimuat ulang; PID dapat berulang antar-container. Socket baru dalam boot sama bukan restart proses. Cocokkan dengan identitas deployment di Railway. Jangan ekspor log pairing lama, payload, nomor atau berkas sesi.

- startup → auth.ready berarti state termuat dan save awal berhasil, bukan bukti persistensi antar-container. auth.mount_unverified, auth.incomplete, auth.read_failed atau auth.write_failed: hentikan aktivasi dan periksa storage. HTTP tetap hidup.
- creds.update → disconnect code=515 → auth.flushed phase=close → reconnect.scheduled delayMs=750–1000 → socket baru → connection.update open → auth.flushed phase=open. Ini contoh alur, bukan log insiden. Putus sementara lain: 3, 6, 12, 24, 48, maksimum 60 detik, dengan jitter 75–100%, maksimal 8 retry berturut-turut. Anggaran pulih setelah 60 detik terhubung.
- 401 terminal dalam proses; 440 menandakan penggantian koneksi dan menghentikan retry otomatis. Periksa reason, source dan location; unknown bukan bukti penyebab. Jika sesi dicabut atau akun dibatasi, hentikan percobaan.
- shutdown signal=SIGTERM/SIGINT → auth.flushed phase=shutdown bila writer tersedia. Tidak ada shutdown tidak membuktikan OOM; cocokkan dengan metrik dan event platform.

## Rollback setelah persetujuan

Hentikan aktivasi bila mount gagal, penulisan gagal, terjadi konflik, 401, atau restart berulang. Simpan bukti tersanitasi. Hentikan pemilik socket lama sebelum menjalankan pengganti. Pilih image sehat yang kompatibel dan tidak menghapus sesi pada 401; bila tidak ada, biarkan integrasi nonaktif. Pertahankan volume dan konfigurasi tervalidasi. Jangan rollback database atau restore auth otomatis. Verifikasi HTTP, status client dan tidak adanya retry tak diinginkan.

## Pairing awal lewat kode di Railway

Gunakan WHATSAPP_PROVIDER=baileys, WHATSAPP_PAIRING=true, WHATSAPP_PAIRING_PHONE berisi nomor internasional tanpa + atau spasi, dan WHATSAPP_RECEIVE_ENABLED=false. WHATSAPP_SESSION_DIR harus menunjuk ke mount Volume yang dapat ditulis.

Salin kode dari log service. Di WhatsApp atau WhatsApp Business, buka Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon. Setelah terhubung, ubah WHATSAPP_PAIRING=false, kosongkan WHATSAPP_PAIRING_PHONE, dan aktifkan WHATSAPP_RECEIVE_ENABLED=true. Batasi akses log yang memuat kode pairing.

Log startup sekarang berupa JSON dengan service=baileys. Jika hanya log Server berjalan yang muncul, periksa WHATSAPP_PROVIDER pada service yang menjalankan backend dan tampilkan log lanjutan tanpa filter.
