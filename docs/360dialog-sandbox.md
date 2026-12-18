# 360dialog Sandbox — QA lokal dan Railway Staging

Status 19 Desember 2026: pengiriman diuji dengan server tiruan. Sandbox bukan kanal produksi. Rujukan: [dokumentasi resmi Sandbox](https://docs.360dialog.com/docs/get-started/sandbox).

## Akun dan batas

Jika belum punya key, kirim **START** dari WhatsApp sendiri melalui [tautan Sandbox resmi](https://wa.me/551146733492?text=START). Jika sudah punya key, tidak perlu mengulangi START. Gunakan hanya identitas yang ditetapkan untuk key itu. Jangan menyalin pesan berisi key ke chat, Git, screenshot atau log. Jika bocor, ikuti prosedur NEW KEY pada dokumentasi resmi dan periksa kembali callback.

Sandbox menghitung hingga **25 permintaan** API pesan, termasuk yang ditolak. Batas lokal lebih kecil: 1–5 percobaan kumulatif per hash identitas dalam satu DB QA. Gunakan 1 untuk mulai. Setiap slot dicadangkan sebelum fetch; kegagalan dan timeout tetap memakai slot. Batas ini bukan pembacaan kuota resmi. Jangan mengganti database atau identitas untuk mengulang kuota. HTTP 429 mengunci pengiriman di proses dan menandai budget di DB. Hentikan tes dan tinjau penyebab sebelum mencoba lagi.

## Railway Staging

Gunakan jalur ini **sebagai alternatif** QA lokal, tanpa Cloudflared. Belum diuji pada Railway nyata. Jangan menduplikasi referensi database production atau volume Baileys. Satu key Sandbox hanya memiliki satu tujuan webhook; mendaftarkan URL staging menggantikan tujuan Sandbox sebelumnya, bukan URL Meta.

1. Setelah persetujuan deployment, gunakan environment Railway terpisah bernama **staging**, satu replica backend dan PostgreSQL khusus staging. Pastikan PGHOST, PGPORT, PGUSER, PGPASSWORD dan PGDATABASE mengarah ke DB tersebut. Periksa sebelum deploy: [Dockerfile](../Dockerfile) dari root otomatis menjalankan migrasi sebelum HTTP listen, termasuk 016. Jangan gunakan Start Command yang melewati migrasi. Gunakan data contoh.
2. Biarkan Railway mengisi RAILWAY_ENVIRONMENT_NAME dan RAILWAY_ENVIRONMENT_ID. Aplikasi memeriksa keduanya. NODE_ENV=production adalah mode Node di image, **bukan** nama environment Railway. Environment Railway bernama production tetap ditolak.
3. Pasang variabel berikut **hanya di staging**, lewat Variables privat. Jangan memasukkan secret ke image atau log. Ganti placeholder. Gunakan Space milik tim yang diizinkan menerima teks uji serta katalog QA. ID pengirim di-hash, isi teks tetap dikirim ke AI. Matikan logging payload pada Space.

   ```dotenv
   NODE_ENV=production
   WHATSAPP_PROVIDER=360dialog
   D360_STAGING_ENABLED=true
   D360_API_BASE_URL=https://waba-sandbox.360dialog.io
   D360_API_KEY=<key Sandbox>
   D360_RECIPIENT_TYPE=phone
   D360_TEST_RECIPIENT=<identitas terdaftar>
   D360_WEBHOOK_TOKEN=<token acak privat 64 karakter hex>
   D360_OUTBOUND_ENABLED=false
   D360_MAX_TEST_SENDS=1
   AI_SERVICE_URL=https://<nama-space>.hf.space
   AI_SERVICE_API_KEY=<key aplikasi AI jika diperlukan>
   CHATBOT_ADMIN_API_KEY=<key admin acak khusus staging>
   CHATBOT_ALLOW_AI_SAMPLE_FALLBACK=false
   CHATBOT_SIMULATOR_ENABLED=false
   ```

4. Sesuaikan tipe menjadi bsuid bila itu identitas yang diberikan. AI_SERVICE_URL harus origin HTTPS Space langsung tanpa path atau query. Gunakan Space yang dapat dijangkau dari backend; X-API-Key aplikasi bukan token akses repo Hugging Face. Health Railway: /api/health. Periksa juga /api/chatbot/health: provider 360dialog, configured true, ai_service_reachable true dan live_enabled false. Health tidak mengirim pesan.
5. Buat callback **di terminal privat lokal** dari direktori backend. Gunakan D360_WEBHOOK_TOKEN yang sama dengan staging, bukan API key. Berkas lokal .env.360dialog.qa diabaikan Git. Perintah ini hanya membentuk URL dan tidak mendaftarkannya:

   ```powershell
   node --env-file=.env.360dialog.qa scripts/360dialog-callback.js https://nama-service.up.railway.app
   ```

   URL berbentuk `/api/chatbot/webhook/360dialog?expires=...&proof=...` dan berlaku 15 menit sejak dibuat. Jangan gunakan format /<token> di Railway. Proof merupakan tanda tangan waktu dan rute oleh aplikasi, **bukan HMAC payload dari provider**. Token utama tidak masuk URL. URL lengkap tetap merupakan rahasia sementara: jangan kirim ke chat, log atau screenshot. Pastikan proxy tidak merekam query; jika tidak bisa dijamin, jangan aktifkan live. Jangan gunakan redirect, dan verifikasi bahwa Sandbox mempertahankan query saat pengujian. URL yang kedaluwarsa juga menolak status terlambat.
6. Setelah izin registrasi, ikuti langkah GET/POST Sandbox di bawah dengan URL sementara itu. Setelah izin kirim, aktifkan outbound hanya di staging untuk satu pesan. Jangan aktifkan backend lokal bersamaan. Jika konfigurasi berubah, cek ulang health dan masa berlaku URL. Untuk berhenti, nonaktifkan outbound dan D360_STAGING_ENABLED di staging, pulihkan callback lama hanya dengan izin, dan pertahankan catatan QA. Matikan outbound sebelum mengakhiri sesi walaupun URL sudah kedaluwarsa.

## Persiapan terisolasi

1. Gunakan Node 24, PostgreSQL khusus QA dan environment Python proyek. Jangan pakai database toko. Sebelum migrasi, cocokkan hasil SQL berikut dengan direktori cluster QA **yang dibuat khusus untuk tes**, bukan hanya nama/host. Jangan lanjut jika salah satu berbeda.

   ```sql
   SELECT current_database(), current_user, inet_server_addr(), inet_server_port(),
          current_setting('data_directory');
   ```

2. Dari backend, atur PGHOST=127.0.0.1, PGPORT=53510, PGDATABASE=toko_indo_telur_test, PGUSER=toko_qa dan PGPASSWORD melalui environment QA privat. Arahkan DOTENV_CONFIG_PATH ke berkas QA atau NUL pada Windows agar dotenv tidak memuat konfigurasi toko. Jalankan `npm run migrate` dan `npm run db:verify` hanya setelah verifikasi. Migration 016 menambah provider, tabel status dan penghitung. Isi katalog QA dengan data demonstrasi, bukan data pelanggan.
3. Uji mock: `npm run test:chatbot` tanpa --live dan `npm run test:baileys`. Tes 360dialog hanya berjalan dengan PGDATABASE tersedia dan AI tiruan. NODE_ENV=test menolak Sandbox nyata. Server tiruan hanya boleh menggunakan 127.0.0.1. Pastikan muncul baris OK: 360dialog.
4. Pada terminal terpisah dari root, jalankan AI lokal: `python -m uvicorn src.main:app --app-dir ai-service --host 127.0.0.1 --port 53101 --no-access-log`. Set ENVIRONMENT=test, BACKEND_BASE_URL=http://127.0.0.1:53100, USE_SAMPLE_PRODUCTS_FALLBACK=false, tanpa key generatif. Cocokkan konfigurasi API key AI lokal. Periksa GET /ai/health. Jalur Sandbox menggunakan katalog PostgreSQL aktif, toggle stok, dan use_generative=false. Jika settings/katalog tidak dapat dibaca, balasan gangguan tidak mengutip harga atau stok. Jika ledger tidak dapat diklaim, tidak ada pengiriman.
5. Gunakan [template](../backend/.env.example) sebagai referensi, bukan tempat menyimpan rahasia. Isi berkas lokal backend/.env.360dialog.qa (diabaikan Git). Untuk token gunakan 32 byte acak berupa 64 digit heksadesimal; buat dengan generator kriptografis langsung ke berkas privat tanpa mencetak. Jangan menimpa token yang sudah ada.

   | Nama | Nilai |
   |---|---|
   | D360_API_KEY | Key Sandbox, diisi operator |
   | D360_API_BASE_URL | https://waba-sandbox.360dialog.io (hanya origin ini) |
   | D360_RECIPIENT_TYPE | phone atau bsuid |
   | D360_TEST_RECIPIENT | Nomor internasional hanya digit tanpa +, atau BSUID persis dari Sandbox |
   | D360_WEBHOOK_TOKEN | Token gateway acak, berbeda dari API key |
   | D360_OUTBOUND_ENABLED | false sampai disetujui |
   | D360_MAX_TEST_SENDS | 1 untuk percobaan awal, maksimum 5 |

6. Dari backend dengan environment QA di atas, jalankan satu proses terpisah. Variabel proses mengalahkan --env-file. Jangan memuat berkas .env utama. Gunakan key admin QA privat jika perlu diagnostik.

   ```powershell
   $env:NODE_ENV='qa'
   $env:WHATSAPP_PROVIDER='360dialog'
   $env:PORT='53100'
   $env:BIND_HOST='127.0.0.1'
   $env:DOTENV_CONFIG_PATH='NUL'
   $env:AI_SERVICE_URL='http://127.0.0.1:53101'
   $env:CHATBOT_ALLOW_AI_SAMPLE_FALLBACK='false'
   $env:CHATBOT_SIMULATOR_ENABLED='false'
   $env:D360_OUTBOUND_ENABLED='false'
   node --env-file=.env.360dialog.qa src/server.js
   ```

7. GET /api/health dan /api/chatbot/health tidak mengirim pesan. Periksa whatsapp_provider, whatsapp_configured, whatsapp_live_enabled dan ai_service_reachable. Nilai null pada whatsapp_credentials_valid atau whatsapp_provider_reachable berarti belum diketahui. Hasil observasi bertahan 60 detik. Setelah izin akses API, POST /api/chatbot/360dialog/check dengan Bearer admin memanggil GET /v1/configs/webhook, tidak mengungkap URL. Respons tidak dikenal tidak membuktikan key salah. Status enabled hanya guard proses; reservasi DB tetap dapat menolak setelah restart.

## Webhook dan persetujuan

Dua langkah gateway dan Cloudflared berikut khusus QA lokal. Untuk Railway, gunakan URL dari bagian Railway Staging dan lanjut langsung ke persetujuan registrasi.

Kontrak Sandbox mendokumentasikan konfigurasi URL HTTPS, bukan HMAC yang dapat diverifikasi pada callback ini. Token URL hanya membuktikan pengetahuan URL, bukan identitas pengirim. Siapa pun yang memiliki URL dapat memalsukan event. Gunakan QA sementara tanpa data asli, satu penerima dan tanpa access log, debug, tracing atau perekaman URL. Penyedia tunnel dan Sandbox tetap dapat melihat URL; jika kebijakan kerahasiaan tidak memungkinkan, jangan buka tunnel. Putar token setiap sesi.

- Gateway lokal: dari backend dengan NODE_ENV=qa jalankan `node --env-file=.env.360dialog.qa scripts/360dialog-gateway.js`. Gateway berakhir setelah 15 menit. Hanya POST JSON pada satu path diteruskan; path/token tidak dikirim ke logger backend. Maksimum 64 KiB, 50 event valid per payload, 60 request/menit di backend per IP.
- Ketika sesi siap, jalankan `cloudflared tunnel --url http://127.0.0.1:53102 --loglevel info` tanpa debug atau logfile akses. Gunakan hanya host HTTPS sementara, bukan URL admin, port 53100, AI, frontend atau database. Bentuk callback privat: `https://<host-sementara>/api/chatbot/webhook/360dialog/<token>`. Gabungkan bagian rahasia hanya dalam memori alat lokal, jangan menaruh URL lengkap pada command line atau chat. Backend menerima POST /api/chatbot/webhook/360dialog dengan header internal x-d360-webhook-token. Jangan mendaftarkan path tanpa token.
- **Sebelum mengubah webhook**, minta persetujuan. Periksa konfigurasi lama secara privat lewat GET /v1/configs/webhook. POST ke origin Sandbox pada /v1/configs/webhook dengan header D360-API-KEY dan Content-Type application/json serta body `{"url":"<callback HTTPS privat>"}`. Tolak redirect. Bandingkan hasil GET tanpa mencetak URL. Tindakan ini mengalihkan event Sandbox ke QA, bukan mengganti callback Meta di Railway.
- **Sebelum kirim nyata**, minta izin terpisah. Aktifkan D360_OUTBOUND_ENABLED=true hanya di proses QA, restart backend QA dengan batas 1. Kirim sendiri satu pesan ke nomor Sandbox. Tunggu konfirmasi HP. Bila disetujui, naikkan batas kumulatif satu demi satu dan restart proses QA sebelum skenario berikutnya. Urutan: Halo; stok telur; harga telur; ketersediaan beras; cara memesan. Hentikan jika ada error atau balasan tidak jelas. Jangan tes beban.

## Membaca hasil dan menutup sesi

- Inbound: field messages, from untuk phone atau from_user_id untuk BSUID. Status menggunakan recipient_id atau recipient_user_id. Hanya teks nonkosong dengan ID asli dan identitas yang cocok. Status, gambar, pengirim lain, dan duplikat tidak membuat balasan. HMAC Meta tetap hanya pada webhook Meta.
- Korelasikan waktu UTC, correlation dan deliveryId: d360.webhook_received → d360.message_accepted → chatbot.ai_started/completed atau failed → d360.send_started → completed/failed. Lihat juga webhook_rejected, message_ignored, duplicate_message, quota_exhausted dan delivery_status_updated. Jangan membagikan data mentah.
- POST /v1/messages memakai to untuk phone dan recipient untuk BSUID. Status internal sent berarti API mengembalikan ID, bukan bukti diterima. Periksa provider_status dan provider_status_at pada GET /api/chatbot/deliveries dengan autentikasi admin, lalu konfirmasi penerimaan di HP. Prioritas sent < failed < delivered < read mencegah regresi. Timeout, kegagalan jaringan, 5xx atau hasil sukses tak terbaca dianggap unknown; tidak ada retry Sandbox. Saat gagal tinjau 400 payload, 401 key, 403 identitas, 429 kuota.
- Selesai: matikan outbound, hentikan gateway dan tunnel, pulihkan URL Sandbox lama hanya sesuai persetujuan, simpan ledger QA untuk review. Gunakan kembali proses terpisah dengan WHATSAPP_PROVIDER=meta atau baileys dan konfigurasi masing-masing; jangan menjalankan Baileys memakai sesi produksi di QA.
- Jangan gunakan Sandbox pada Railway production. Lihat [variabel bawaan Railway](https://docs.railway.com/variables/reference). Untuk kanal resmi, tinjau kembali kontrak autentikasi, kuota, kebijakan log dan pengelolaan secret.
