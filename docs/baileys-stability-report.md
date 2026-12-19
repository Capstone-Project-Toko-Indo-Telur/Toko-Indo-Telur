# Stabilitas Baileys — 19 Desember 2026

**NO-GO produksi; GO untuk QA lokal.** Staging perlu persetujuan dan pemeriksaan prasyarat. Basis main 57d8cde, worktree awal bersih, origin Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur, branch fix/baileys-stability-hardening. Node 24.18.0; instalasi dan lockfile sama-sama Baileys 7.2.3. Tidak ada perubahan versi, volume, region atau deployment.

## Diagnosis dan bukti

- Operator melaporkan open, flush, pembaruan kredensial lalu 401 device_removed setelah sekitar 34 detik dan 47 menit. Boot, PID dan socket tetap pada insiden yang diamati. Ini menunjukkan penolakan sesi, **bukan penyebab pencabutan**. Tidak ada reproduksi WhatsApp nyata di sini.
- Bug direproduksi sebelum perubahan: injeksi kegagalan claim PostgreSQL dengan mock AI dan transport menghasilkan satu send tanpa ledger. Penyebabnya fallback deduplikasi RAM. Kini nol AI dan nol send saat claim gagal. Ini risiko duplikasi, bukan bukti sebab logout.
- Temuan kode lama: start paralel dapat mengembalikan null kepada pemanggil kedua; flush hanya menunggu kredensial; retry tanpa batas; event upsert berbeda dapat berlomba; send tanpa tenggat aplikasi. Pemeriksaan lama sudah menangkal sebagian callback usang dan menghentikan reconnect 401. Tidak ada bukti bahwa beberapa socket aktif saat insiden.
- Belum terbukti: gangguan volume, kehilangan Signal Keys, konflik perangkat, kebijakan eksternal, pengaruh IP, pemicu pesan anggota tim, dua akun pada HP yang sama. Korelasikan timeline dengan perangkat tertaut dan peristiwa platform tanpa mengubah banyak variabel sekaligus.
- Pembanding upstream: [401 serupa #2248](https://github.com/WhiskeySockets/Baileys/issues/2248), [upsert setelah restart #2271](https://github.com/WhiskeySockets/Baileys/issues/2271), [sesi Signal dan multi-device pada RC #2901](https://github.com/WhiskeySockets/Baileys/issues/2901), [catatan rilis termasuk LID dan libsignal](https://github.com/WhiskeySockets/Baileys/releases). Laporan versi lain tidak membuktikan bug pada instalasi ini.

## Kontrak implementasi

- [Auth](../backend/src/services/baileys-auth.js): audit lib/Utils/use-multi-file-auth-state.js dan auth-utils.js terpasang menemukan BufferJSON, mutex per path dalam proses, tmp/rotasi bak/rename, pemulihan cadangan, dan cache setelah write sukses. File atomik per record, bukan transaksi lintas file atau jaminan tahan kehilangan daya. Wrapper mengurutkan get/set/clear serta saveCreds, menunggu operasi saat close/shutdown dan menghentikan socket jika gagal. Tidak menghapus sesi atau memakai logout. Flush tidak menjamin event yang belum diserahkan pustaka.
- [Pool](../backend/src/config/database.js): pool khusus Baileys (maks. 6, koneksi 5 s, statement 30 s, query 35 s), terpisah dari kasir. Advisory lock satu pemilik file per database atau per ID postgres, koneksi khusus, heartbeat 15 s. Error pemilik menghentikan client, bukan HTTP. Lock bukan fencing lintas database/partisi jaringan. Jangan jalankan dua pemilik, pool transaksi, atau aplikasi lama bersamaan. Setelah 401 hentikan pemilik lama secara terkontrol sebelum pemulihan.
- [Lifecycle](../backend/src/services/baileys.service.js): inisialisasi single-flight, cek pemilik saat kirim, close menunggu end dan flush. 401 logged_out, 440 conflict, 403/411/500 berhenti untuk pemeriksaan; 408/428/503/putus jaringan menggunakan backoff dan jitter, 515 pertama 750–1000 ms. Maks. 8 retry beruntun, reset setelah koneksi stabil 60 s. Shutdown menolak pekerjaan baru dan menunggu antrean. Timeout tidak membatalkan efek jaringan yang mungkin sudah terjadi.
- [Antrean](../backend/src/services/baileys-queue.js): maksimal 64 pekerjaan masuk termasuk aktif, 4 jalur pelanggan, FIFO per JID, maksimum 16 keluar dengan satu pengirim aktif. Kelebihan kapasitas masuk dibuang dan dihitung, bukan antrean persisten. Tenggat kirim 30 detik dari penerimaan, tanpa pengiriman ulang terjadwal. Kuota dihitung per JID dan global. PN dan LID tidak disatukan lewat tebakan; alias berbeda bisa memiliki konteks berbeda.
- [Ledger dan AI](../backend/src/services/chatbot.service.js): kunci unik provider + ID, cek hash penerima sebelum memakai ulang balasan, konteks AI terpisah dengan prefix dan hash, katalog read-only. Gangguan katalog/setting menghentikan proses, timeout AI memakai fallback tanpa klaim stok/harga. Timeout send → unknown. Jika pencatatan hasil gagal, jangan ulangi; lease processing pengiriman menjadi unknown saat rekonsiliasi setelah kedaluwarsa melalui replay atau endpoint admin recover-stale. Periksa perangkat sebelum retry manual.
- [HTTP](../backend/src/server.js) dan [rute admin](../backend/src/routes/chatbot.routes.js): health lokal dan diagnostik Bearer. Log internal hanya severity, bukan isi objek. Korelasi per pesan, durasi claim, respons termasuk akses data, kirim dan koneksi. Jangan aktifkan pairing saat observasi; keluaran QR/kode lama khusus operator.
- [Migrasi 017](../backend/src/database/migrations/017_baileys_auth.sql) melalui npm run migrate, aditif tanpa backfill. PostgreSQL opsional: satu snapshot per sesi, satu UPSERT atomik per mutasi, AES-256-GCM dengan nonce acak dan AAD sesi, RLS default-deny untuk non-owner. Gunakan role pemilik terbatas dan simpan secret di luar DB/Git. Tidak ada migrasi sesi otomatis. Seluruh snapshot ditulis ulang, batas plaintext 16 MiB. Belum diuji beban sesi nyata, rotasi kunci atau failover. Jangan gunakan sebagai pengganti file produksi.

## Konfigurasi

Lihat [contoh](../backend/.env.example). Lama: WHATSAPP_PROVIDER (meta/baileys/360dialog), WHATSAPP_SESSION_DIR, WHATSAPP_PAIRING, WHATSAPP_PAIRING_PHONE, WHATSAPP_RECEIVE_ENABLED, WHATSAPP_BAILEYS_MAX_MSG_AGE_SEC (300), WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN (10), PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD, AI_SERVICE_URL, AI_SERVICE_API_KEY, AI_SERVICE_TIMEOUT_MS, CHATBOT_ADMIN_API_KEY. Pertahankan secret provider lain.

| Nama baru | Default / penggunaan |
|---|---|
| WHATSAPP_BAILEYS_AUTH_STORE | file; postgres hanya QA terpisah |
| WHATSAPP_BAILEYS_SESSION_ID | default; ID postgres unik 1–64 karakter alfanumerik, minus atau garis bawah |
| WHATSAPP_BAILEYS_AUTH_KEY | kosong; postgres memerlukan 32 byte acak dalam base64 standar |
| WHATSAPP_BAILEYS_LOG_LEVEL | warn; silent, error, warn, info, debug, trace |
| WHATSAPP_BAILEYS_PER_RECIPIENT | 6 percobaan per menit |
| WHATSAPP_BAILEYS_SEND_TIMEOUT_MS | 15000, maksimum 25000 |

## Uji lokal

Database PostgreSQL baru hanya loopback dengan role QA, bukan DB aplikasi; AI dan socket untuk tes integrasi dimock. Baseline backend dijalankan sebelum edit; frontend dan AI dijalankan terpisah dan diulang. Hitungan backend per perintah, bukan jumlah assertion.

| Area | Baseline | Akhir |
|---|---|---|
| Backend npm run migrate, db:verify, test:baileys, test:chatbot, test:auth, test:products, test:dashboard, test:security | 8 PASS | 8 PASS |
| npm run test:baileys:stability | belum ada | 1 PASS (1.200 putaran) |
| Frontend npm test, npm run lint, npm run build | 19 tes, lint dan build lulus | 19 PASS, lint 5 warning React, build 1 peringatan chunk >500 kB |
| AI python -m pytest -q | 102 PASS | 102 PASS, 357 warning termasuk scikit-learn 1.9.1 vs 1.10.0 |

Akhir: 0 FAIL, 0 SKIPPED yang dilaporkan, 0 BLOCKED untuk perintah lokal. Pesan error simulasi 440 dan kegagalan tulis memang diharapkan. Run antara sempat gagal pada penghitung retry 401; diperbaiki dengan reset saat terminal, bukan melonggarkan assertion. Uji live dan deploy tidak dijalankan karena memerlukan izin.

[Suite stabilitas](../backend/scripts/test-baileys-stability.js) via [package.json](../backend/package.json): gunakan cluster sementara kosong, migrasi lengkap di public, NODE_ENV=test, PGHOST=127.0.0.1, role khusus mengandung qa, DOTENV_CONFIG_PATH ke path kosong yang tidak ada, SOAK_ROUNDS=1200. Jalankan dari backend. Jangan gunakan database bersama. Uji lock proses anak, SQL timeout dan recovery, reload pada koneksi baru, app-state protobuf, Signal Keys, salah kunci, perubahan ciphertext, error tulis dan antrean penuh. [Suite lifecycle](../backend/scripts/test-baileys.js) menguji file, flush, callback lama dan AI tertunda. [Integrasi ledger](../backend/scripts/test-baileys-messages.js) dalam test:chatbot menguji PN/LID, konflik penerima, duplikat, AI lambat, timeout, kegagalan pencatatan setelah kirim, 401 serta isolasi dari Meta dan 360dialog.

Soak mock: 112,865 detik, 2/5/10 pengirim bergantian, 6.802 panggilan AI tiruan termasuk satu kegagalan, 6.801 balasan sukses sesuai tujuan, tanpa kirim saat claim gagal. Timeout outbound diuji terpisah. 1.242 save kredensial mock dan 21 socket berurutan termasuk skenario disconnect dan restart. Kedalaman masuk maksimum 10, nol setiap akhir putaran. CPU proses user 360 ms/system 47 ms, delta RSS +25.022.464 byte selama jendela simulasi. Bukan profil steady-state; belum menyingkirkan kebocoran memori. Kuota dinaikkan hanya di proses mock. Gangguan dan 401 disuntikkan, bukan sesi WA nyata.

## Gerbang produksi dan rollback

Ikuti [runbook staging](./railway-baileys.md). [Dockerfile](../Dockerfile) tidak berubah: Node 24, npm ci, USER node, migrasi lalu exec satu server. Belum ada verifikasi image berjalan atau izin volume Railway.

- [ ] Satu pemilik, mount absolut dan writable, lock sesi langsung, kapasitas DB serta jendela shutdown cukup.
- [ ] Sesi valid tanpa pairing ulang; 1 jam idle, satu dan beberapa pelanggan, restart terkontrol, observasi 24 jam dengan persetujuan.
- [ ] Tidak ada 401/440, kebocoran data, duplikasi, salah tujuan, antrean tumbuh atau unknown yang belum diperiksa. Verifikasi kasir dan kedua provider lainnya.
- [ ] Operator menyetujui promosi dan rollback. Jika gagal, hentikan uji, simpan hanya bukti tersanitasi, hentikan pemilik, pulihkan image/config kompatibel dengan store yang sama. Tinggalkan tabel 017 dan volume utuh. Jangan mengubah store pada sesi aktif; bila tidak kompatibel biarkan bot nonaktif. Periksa health dan ledger sebelum aktivasi.
