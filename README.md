# Sistem Nota Digital & Chatbot Toko Indo Telur

> Capstone Project Asah 2026 · Tim **A26-CS201** · **Status: MVP Pengembangan & Pengujian Lokal**

[Panduan APK kasir Android untuk Wi-Fi lokal dan penggunaan offline](./docs/apk-lokal.md)

[Penyimpanan offline lengkap dan migrasi untuk APK 1.12](./docs/offline-workspace.md)

[Pembatalan nota, retur dan pencatatan refund (APK 1.13)](./docs/receipt-returns.md). Membutuhkan migration `019_receipt_reversals.sql`; backup manual memakai JSON v3 dan tetap menerima backup v2.

**WhatsApp QA:** [360dialog Sandbox](./docs/360dialog-sandbox.md) mendukung QA lokal atau [Railway Staging dengan Hugging Face](./docs/360dialog-sandbox.md#railway-staging) untuk satu identitas uji. Outbound nonaktif secara default. Default aplikasi tetap Meta; Baileys dan HMAC Meta tetap tersedia. Jangan arahkan tunnel langsung ke backend.

Sistem Nota Digital & Chatbot Toko Indo Telur adalah aplikasi kasir berbasis web dan layanan AI untuk membantu usaha grosir sembako Toko Indo Telur di Kota Bontang membuat nota lebih cepat, mengelola produk dan pelanggan, mencatat pergerakan stok, serta memberikan respons awal terhadap pesan pelanggan via simulator chatbot.

**Dokumentasi:** [Product Requirements Document (PRD)](./PRD.md) · [Autentikasi & Email Pemulihan](./docs/auth-email.md) · [Database Schema](./docs/database-schema.md) · [Chatbot Integration](./docs/chatbot-integration.md) · [AI Testing Log & Demo Checklist](./docs/testing-log-ai.md) · [AI Service README](./ai-service/README.md) · [Data Science README](./data-science/README.md)

> **Catatan Status & Batasan Verifikasi (18 Desember 2026):**
> - Proyek merupakan MVP capstone untuk demonstrasi dan validasi. Website dan backend telah dideploy ke Railway menurut operator: <https://toko-indo-telur-production-4d7958a0.up.railway.app/> (lihat [panduan APK](docs/apk-lokal.md)). AI Service tersedia di https://winsencoded-toko-indo-telur-ai.hf.space. Deployment bukan bukti kesiapan produksi; smoke test URL tidak diulang pada pembaruan ini.
> - **Offline:** Service Worker, workspace dan antrean nota persisten di IndexedDB (migrasi otomatis dari `localStorage` pada 1.12) mendukung auto-sync/manual sync dan single-flight lock. HTTP `401` pada simpan nota baru maupun sync mempertahankan antrean hingga login kembali. APK Android dapat bekerja offline setelah login online dengan masa izin offline 7 hari. Operator mengonfirmasi tiga nota offline, restart aplikasi, reconnect, tanpa duplikasi dan stok konsisten.
> - **Integrasi AI:** Menggunakan **Google Gemini API** (`gemini-3.5-flash-lite`) dengan *factuality guard* dan *fallback* aturan sederhana berbasis kata kunci.
> - **WhatsApp:** Gateway Meta WhatsApp Cloud API dan Baileys tersedia, dengan outbox PostgreSQL, lease pemrosesan, dan status `unknown` untuk timeout outbound ambigu. **Bot sudah bisa menerima dan membalas pesan** di lokal serta sempat membalas di Railway menurut operator. Kendala yang tersisa adalah stabilitas Railway (`401 device_removed` setelah terhubung); pemicunya belum diketahui; [hardening dan uji mock](docs/baileys-stability-report.md) tidak membuktikan stabilitas produksi. Lihat [panduan Railway Baileys](docs/railway-baileys.md).
> - **Cetak Nota:** Menggunakan fungsi browser `window.print()` dengan layout struk 58 mm (`@media print`); pencetakan pada printer fisik Bluetooth **Iware ZJ-5809** telah diuji coba dan berhasil.
> - **Berbagi Nota:** PDF melalui jsPDF (`receiptPdf.js`), Web Share API/Capacitor, fallback unduh PDF. Ekspor PNG/JPG belum tersedia; uji file PDF aktual di perangkat belum dicatat.

## Status Implementasi Proyek

| Status | Fitur & Komponen | Keterangan Verifikasi |
| --- | --- | --- |
| **Implemented** | API Produk (`/api/products`) | `GET` katalog tetap publik untuk kebutuhan AI; `POST`, `PUT`, dan `DELETE` memerlukan sesi login. CRUD memvalidasi SKU, nama, dan harga non-negatif. |
| **Implemented** | API Dashboard (`/api/dashboard`) | Semua endpoint memerlukan sesi: snapshot, pelanggan, produk/stok, satuan, nota, pembayaran, pemasukan manual (`POST /income`, `DELETE /income/:id`), serta backup/restore. Snapshot juga memuat `incomeEntries`. |
| **Implemented** | Database & Migration PostgreSQL | Migration `001`–`014`: skema inti, dashboard, pembayaran (Tunai/Transfer/QRIS), webhook/outbox, satuan produk, recovery webhook, akun/sesi, OTP reset password/verifikasi email, settings chatbot, RLS, serta pemasukan manual. Constraint stok, trigger audit movement, dan idempotensi receipt tersedia. |
| **Implemented** | Frontend Dashboard Kasir | Antarmuka React 19 + Vite: pembuatan nota 3-langkah, riwayat/CSV, produk, pelanggan, backup/restore, akun, pemulihan password, dan catatan pemasukan. Pencatatan pembayaran manual Tunai/Transfer/QRIS tersedia pada detail nota diantar dan memakai endpoint payment. |
| **Implemented** | Ekspor riwayat nota dan pemasukan | Mengunduh seluruh hasil filter sebagai laporan Excel berformat atau CSV. Nama file memuat tanggal ekspor. |
| **Implemented** | AI Intent Classification & Product Matcher | Layanan FastAPI (publik di `https://winsencoded-toko-indo-telur-ai.hf.space`): klasifikasi 5 kelas intent (`sapaan`, `format_pesanan`, `cek_stok`, `cek_harga`, `lainnya`) dengan model `tfidf_linear_svc` hasil retraining dataset handoff Data Science (`Accuracy 0.9583`, `Macro-F1 0.9599` pada 48 sampel uji terdeduplikasi; data dummy sintetis, bukan performa produksi), pencocokan produk toleran typo via RapidFuzz, dan saran balasan Gemini dengan *factuality guard*. |
| **Partially Implemented** | Integrasi Chatbot Backend & Webhook WhatsApp (`/api/chatbot/*`) | Express terhubung ke AI Service publik, membaca katalog aktif PostgreSQL secara *read-only* (`BR-08`), memvalidasi signature Meta (`X-Hub-Signature-256`), melacak status pengiriman (`pending`, `processing`, `sent`, `failed`, `unknown`) di PostgreSQL `webhook_deliveries`, mendukung retry menggunakan balasan tersimpan tanpa memanggil ulang AI, serta menyediakan outbound Meta Graph API. Endpoint administrasi memakai `CHATBOT_ADMIN_API_KEY`; webhook Meta tetap publik dengan validasi khususnya; simulator nonaktif secara default dan ditolak di production. Provider Baileys berhasil membalas di lokal dan sempat membalas di Railway menurut operator; status parsial hanya karena stabilitas Railway belum selesai. |
| **Implemented** | Nota Offline & Sinkronisasi | Setelah dibuka online, versi build dapat dibuka ulang untuk membuat nota dengan katalog dan pelanggan terakhir. Antrean `pending` tersinkron otomatis saat koneksi kembali (single-flight lock), atau lewat menu Sinkron untuk mencoba ulang / meninjau nota `failed`. Uji Android tiga nota offline dan sinkron tanpa duplikasi dikonfirmasi operator. |
| **Implemented** | Berbagi Nota Digital | PDF via jsPDF, Web Share API/Capacitor dan fallback unduh PDF; PNG/JPG belum tersedia. Uji file aktual di perangkat belum dicatat. |
| **Implemented** | Cetak Struk 58 mm | CSS print layout 58 mm tersedia dan pencetakan langsung ke printer fisik Bluetooth Iware ZJ-5809 telah dicoba serta berhasil. |
| **Implemented** | Autentikasi & Akun | Login username/password, sesi cookie HttpOnly, password hash `scrypt`, logout, perubahan username/nama/nomor WhatsApp/password, serta akun awal via CLI tersedia. Tidak ada registrasi mandiri atau RBAC. |
| **Implemented** | Pemulihan Password OTP Email | OTP 6 digit berlaku 10 menit, maksimal 5 verifikasi, cooldown kirim ulang 60 detik, dan batas 5 penerbitan/jam per akun per tujuan, ditambah limiter IP. OTP di-hash dan sekali pakai; reset mengakhiri sesi aktif. Hanya email terverifikasi dapat memulihkan akun; tidak ada fallback terminal. Brevo HTTPS tersedia untuk Railway dan SMTP untuk lokal. Verifikasi/reset/lepas email melalui Gmail dikonfirmasi operator; delivery Brevo hosting belum diverifikasi ulang. |
| **Implemented** | Catatan Pemasukan Sederhana | Menampilkan pemasukan receipt yang sudah dibayar dan entri manual, filter bulan/tahun, total/jumlah/rata-rata, ekspor CSV, hapus entri manual, serta backup/restore `incomeEntries`. Ini bukan laporan laba-rugi atau sistem akuntansi lengkap. |
| Partially Implemented | Analisis Data Science Transaksi | Analisis transaksi dummy dan aturan ranking produk serta pelanggan sudah tersedia dan diterapkan pada aplikasi. Analisis pola transaksi riil UMKM, EDA mendalam, dan rekomendasi bisnis masih menunggu ketersediaan data penjualan riil dari toko. |
| **Implemented** | Deployment Publik | Website/backend Railway dilaporkan aktif oleh operator: <https://toko-indo-telur-production-4d7958a0.up.railway.app/> dan AI Service Hugging Face Spaces: https://winsencoded-toko-indo-telur-ai.hf.space. Smoke test independen belum diulang. |

## Teknologi yang Digunakan

| Komponen | Teknologi | Deskripsi |
| --- | --- | --- |
| Frontend | React 19, Vite | UI kasir responsif, routing internal (`/produk`, `/nota-baru`, `/katalog-api`), CSS modular. |
| Backend | Node.js, Express 5, `pg` | REST API produk, dashboard, PostgreSQL connection pool, script migrasi & pengujian. |
| Database | PostgreSQL | Skema aplikasi mencakup produk, transaksi, stok, pelanggan, outbox, satuan, akun/sesi, OTP, pemasukan, dan settings chatbot; `verify-database.js` secara eksplisit memeriksa 9 tabel foundational. |
| AI Service | Python 3.11+, FastAPI, scikit-learn | REST API port 8000, model intent classifier, RapidFuzz matcher, Pydantic v2 schemas. |
| Generative AI | LangChain + Google Gemini API (`langchain-google-genai`) | Orkestrasi `ChatGoogleGenerativeAI` (`gemini-3.5-flash-lite`) dengan *sliding context window* (`trim_messages`), *factuality guard*, & *rate limiting*. |
| Data Science | Python 3 | Dataset intent dummy 250 baris, evaluasi baseline TF-IDF + Naive Bayes tanpa library luar. |

## Struktur Folder Repository

```text
.
├── ai-service/             # Layanan AI FastAPI (klasifikasi intent & chatbot)
│   ├── artifacts/          # Model terlatih (intent_model.joblib) & laporan evaluasi
│   ├── data/               # Dataset intent dummy (202 raw) & katalog produk sampel
│   ├── src/                # Kode sumber API (main.py, orchestrator, matcher, schemas)
│   ├── tests/              # Test suite pytest komprehensif
│   ├── Dockerfile          # Kontainerisasi layanan AI
│   └── requirements.txt    # Dependensi Python AI service
├── backend/                # API Express & Database PostgreSQL
│   ├── scripts/            # run-migrations, verify-database, create-user, dan test API
│   ├── src/
│   │   ├── auth.js         # Password scrypt, cookie sesi, dan middleware autentikasi
│   │   ├── config/         # Konfigurasi pool PostgreSQL
│   │   ├── controllers/    # Controller produk & chatbot
│   │   ├── database/       # File migrasi SQL (001 hingga 014)
│   │   ├── routes/         # Router auth, products, dashboard, dan chatbot
│   │   ├── services/       # Service chatbot (AI client, read-only catalog, webhook Meta)
│   │   └── server.js       # Entry point Express backend (port 3000)
│   └── package.json        # Dependensi dan script backend
├── data-science/           # Eksperimen data dummy & baseline evaluasi
│   ├── data/               # dataset_intent_dummy.csv (250 baris, dataset latih aktif AI) & products_dummy.csv
│   ├── evaluasi_intent.py  # Script validasi dataset & baseline TF-IDF + Naive Bayes
│   └── README.md           # Dokumentasi data science
├── docs/                   # Dokumentasi teknis pendukung
│   ├── chatbot-integration.md # Kontrak integrasi Express <-> AI Service & webhook WhatsApp
│   ├── database-schema.md  # Dokumentasi skema database, ERD, dan aturan audit stok
│   └── testing-log-ai.md   # Catatan pengujian aktual TC-07 s.d. TC-10 & checklist demo UMKM
├── frontend/               # Aplikasi web React + Vite
│   ├── src/                # AuthGate, DashboardProfile, ReceiptPage, dashboardApi, offlineCatalog, service-worker
│   ├── tests/              # offlineSync.test.mjs
│   ├── package.json        # Dependensi React 19 & Oxlint
│   └── vite.config.js      # Konfigurasi proxy Vite ke backend (/api -> port 3000)
├── PRD.md                  # Product Requirements Document & status requirement
└── README.md               # Dokumentasi utama proyek
```

Di terminal lain, dari folder `frontend`:

```powershell
npm.cmd ci
npm.cmd run dev
```

Buka [Produk dan stok](http://localhost:5173/produk) atau [Nota baru](http://localhost:5173/nota-baru). Database baru dimulai kosong. Tambahkan produk beserta stok awal, lalu tambahkan pelanggan dari Nota baru.

- Jika server terputus setelah halaman terbuka, nota dapat masuk antrean browser. Gunakan **Sinkronkan sekarang** untuk mengirim ulang. Server memeriksa stok dan harga saat menerima nota, serta mencegah nota ganda berdasarkan ID pengiriman.
- Backup JSON v2 mencakup produk, stok saat ini, satuan, pelanggan, nota beserta pembayaran, dan pemasukan manual. Setelah memilih file, tekan **Yes** untuk mengganti data toko atau **No** untuk membatalkan. Stok dipulihkan dari saldo dalam file. Riwayat pergerakan stok sebelumnya terhapus saat penggantian berhasil. Akun pengguna tetap dapat digunakan. Jika isi backup gagal divalidasi, transaksi pemulihan dibatalkan.
- Untuk pengujian API dashboard, jalankan `npm.cmd run test:dashboard` dari `backend`. Uji memakai skema PostgreSQL terpisah dan menghapus skema uji setelah selesai.

### Menguji mode offline

Dengan backend masih berjalan, jalankan perintah berikut dari `frontend`:

```powershell
npm.cmd run build
npm.cmd run preview
```

Buka alamat preview yang ditampilkan Vite, biasanya [http://localhost:4173/nota-baru](http://localhost:4173/nota-baru). Buka halaman sekali selagi online dan tunggu katalog muncul agar halaman dan data toko dapat disimpan. Kemudian putuskan koneksi, muat ulang halaman, dan buat nota. Setelah koneksi kembali, pilih **Sinkron → Sinkronkan sekarang**. Jika stok atau harga berubah, pilih **Tinjau nota** pada baris yang gagal.

Service Worker tersedia pada versi build melalui HTTPS atau localhost. Produk, pelanggan, riwayat, pemasukan, satuan dan tampilan toko tersimpan lokal menurut server dan akun. Perubahan dari formulir yang tersedia masuk antrean persisten dan tersinkron otomatis saat terhubung. Stok/harga tetap diperiksa ulang server; konflik ditampilkan untuk ditinjau. Pemulihan backup serta pengaturan kredensial akun memerlukan server. APK 1.11 membutuhkan migration `018_offline_changes.sql`; lihat [panduan offline lengkap](docs/offline-workspace.md). Login online diperlukan sebelum menggunakan izin offline APK.

## Latar belakang

Toko Indo Telur menjual sembako secara grosir kepada pemilik toko dan pedagang eceran. Pesanan diterima melalui WhatsApp maupun langsung di gudang. Selama ini pemilik menghitung pesanan dan menulis nota secara manual; ketika chat ramai, respons dapat terlambat dan nota terkadang baru siap menjelang pengantaran.

Proyek ini berfokus pada digitalisasi nota sekaligus mempertahankan rencana tim untuk manajemen stok, sinkronisasi data, dan chatbot WhatsApp. Perluasan tersebut tetap memerlukan konfirmasi kesesuaian dengan UMKM dan Tim Asah.

## Tujuan

- Memudahkan pemilik membuat nota penjualan yang akurat, tersimpan, dan siap sebelum pengantaran.
- Menyediakan pengelolaan produk, harga, stok, dan riwayat transaksi.
- Memungkinkan kasir bekerja secara lokal saat offline, kemudian menyinkronkan transaksi ketika online.
- Mendukung cetak nota di printer Bluetooth milik toko dan berbagi nota digital.
- Membantu membalas sapaan/format pemesanan serta pertanyaan harga dan ketersediaan produk melalui WhatsApp **nomor uji**.
- Mengintegrasikan pekerjaan Full-Stack, Data Science, dan Gen AI sesuai Main Quest Asah 2026.

## Fitur yang direncanakan

| Area | Fitur | Keterangan |
| --- | --- | --- |
| Kasir | Pembuatan nota digital | Pilih produk & jumlah, hitung total otomatis, simpan nota. |
| Produk | Kelola daftar produk dan harga | Tambah, ubah, hapus; perubahan harga tidak mengubah nota lama. |
| Inventori | Pengaturan stok otomatis | Stok diperbarui saat transaksi tersimpan; cegah jumlah melebihi stok. |
| Transaksi | Riwayat nota | Lihat kembali tanggal, item, dan total transaksi. |
| Offline | Kasir offline & online | Nota, produk, dan stok lokal tetap berjalan tanpa internet setelah aplikasi siap digunakan. |
| Cetak | Nota thermal Bluetooth 58 mm | Uji pada printer toko **Iware ZJ-5809**; tersedia opsi cetak pendamping bila dibutuhkan. |
| Pemulihan | Backup & restore file | Ekspor data dan pulihkan ke perangkat lain; file tidak valid ditolak. |
| Sinkronisasi | Stok & penjualan ke server | Kirim data ketika online, hindari pengiriman nota ganda. |
| Backend | Database stok online | Sumber data produk/harga/stok untuk aplikasi dan chatbot. |
| WhatsApp | Balasan otomatis dasar | Sapaan dan petunjuk format pemesanan melalui nomor uji. |
| WhatsApp + AI | Tanya harga dan stok | Bot membaca data server; tidak mengubah stok atau memproses pembayaran. |
| Berbagi | Nota digital gambar/PDF | Bagikan ke pengantar atau pelanggan sebagai alternatif cetak. |
| Ekspor | Riwayat transaksi CSV | Unduh riwayat untuk dibuka di aplikasi spreadsheet. |

**Pekerjaan lintas learning path:** antarmuka responsif dengan status proses/sukses/gagal, URL web publik, pengolahan dan analisis dataset, penyiapan data untuk AI, klasifikasi maksud pesan, fitur saran balasan generatif, evaluasi minimal dua model/konfigurasi, serta REST API AI online.

## Alur utama

1. Pemilik membuka aplikasi kasir melalui browser HP Android.
2. Pemilik memilih produk dan jumlah; sistem menampilkan total dan memeriksa stok.
3. Transaksi disimpan, stok lokal diperbarui, dan nota masuk riwayat.
4. Nota dicetak di printer toko atau dibagikan dalam format gambar/PDF.
5. Jika sedang offline, transaksi tetap disimpan di perangkat dan dijadwalkan untuk sinkronisasi ketika internet tersedia.
6. Pelanggan menghubungi **nomor WhatsApp uji**; chatbot menangani sapaan, format pesanan, atau pertanyaan stok/harga menggunakan data server.

> **Perhatian:** stok yang dibacakan chatbot saat transaksi offline belum tersinkron dapat berbeda dari kondisi toko. Bot harus menyatakan informasi sebagai perkiraan bila data belum mutakhir.

## Rencana teknologi

Pilihan di bawah mengikuti Project Plan; komponen yang belum diputuskan **tidak dianggap sudah terpasang**.

| Lapisan | Teknologi / pendekatan | Status keputusan |
| --- | --- | --- |
| Frontend web | React | Pilihan tim |
| Data Science | Python, Pandas | Pilihan tim |
| Model AI | Model klasifikasi maksud pesan yang dilatih dari data dummy handoff DS | `tfidf_linear_svc` (scikit-learn) terlatih dari `dataset_intent_dummy.csv` |
| Gen AI | API model proprietary untuk menyusun saran balasan | Google Gemini API (`gemini-3.5-flash-lite`) dengan *factuality guard* & fallback aturan |
| REST API AI | **FastAPI** | Diimplementasikan di `ai-service/` dan terdeploy publik di Hugging Face Spaces |
| Backend aplikasi | Node.js + Express | API produk, pelanggan, nota, pembayaran, backup, sinkronisasi, dan chatbot/webhook tersedia |
| Database online | PostgreSQL + `pg` untuk produk, stok, transaksi, dan sinkronisasi | Migration `001`–`014` tersedia; baseline QA historis sampai 013 |
| Penyimpanan offline | Catatan workspace dan antrean di IndexedDB, migrasi dari `localStorage`, backup JSON v2 | Produk, pelanggan, nota, pemasukan, satuan dan tampilan toko disimpan lokal; sinkronisasi dengan ID operasi tetap dan penanganan konflik |
| Deployment | Hosting publik untuk web dan API | Railway: <https://toko-indo-telur-production-4d7958a0.up.railway.app/> (dilaporkan operator), [Health API](https://toko-indo-telur-production-4d7958a0.up.railway.app/api/health); database: PostgreSQL melalui Neon; AI Service di Hugging Face Spaces: https://winsencoded-toko-indo-telur-ai.hf.space |
| Integrasi chat | WhatsApp dan simulator | Meta webhook dan Baileys tersedia; balasan live berhasil menurut operator, stabilitas Railway belum tuntas |
| Printer | Iware ZJ-5809, kertas 58 mm | Pencetakan 58 mm via browser telah dicoba dan berhasil pada printer fisik |

### Rancangan arsitektur

```mermaid
flowchart LR
    A[Kasir web React di HP] --> B[Penyimpanan lokal / antrean sinkronisasi]
    A <-->|Saat online| C[Backend aplikasi / REST API]
    B -->|Sinkronisasi ketika online| C
    C <--> D[(Database produk, stok, transaksi)]
    E[WhatsApp nomor uji] <--> F[Gateway / webhook pesan]
    F <--> C
    C <--> G[REST API model AI - FastAPI/Flask]
    G --> H[Model klasifikasi intent]
    G --> I[API proprietary untuk saran balasan]
    J[Data Science: data olahan & analisis] --> H
```

Diagram ini menunjukkan **rancangan arsitektur target**. Web kasir lokal memakai Express dan PostgreSQL. Nota yang dibuat saat koneksi ke backend terputus dapat dikirim ulang dari antrean browser ketika server kembali tersedia. Integrasi WhatsApp dan sinkronisasi lintas perangkat berada di luar dashboard lokal ini.

## Dokumentasi pengembangan

Dokumen saat ini:

- [`README.md`](./README.md) — pengantar proyek, fitur, dan rencana implementasi.
- [`PRD.md`](./PRD.md) — requirement, alur, aturan bisnis, acceptance criteria, arsitektur, dan pengujian.
- [`docs/testing-log-ai.md`](./docs/testing-log-ai.md) — tabel hasil pengujian aktual `TC-07` s.d. `TC-10` sesuai format Project Plan serta checklist demo chatbot UMKM (Ibu Nasikah).
- [data-science/README.md](data-science/README.md) berisi dataset dummy, data dictionary, evaluasi baseline, analisis transaksi dummy, dan validasi aturan ranking.
- [data-science/algoritma-urutan-produk-pelanggan.md](data-science/algoritma-urutan-produk-pelanggan.md) berisi definisi skor produk dan pelanggan, tie breaker, validasi pada data dummy, dan batasan aturan.

## Panduan Menjalankan Layanan Lokal

### 1. Backend & Database Migration (Node.js & PostgreSQL)

Pastikan service PostgreSQL berjalan lokal. Salin `backend/.env.example` menjadi `backend/.env`, lalu isi konfigurasi lokal tanpa memasukkan secret nyata ke Git:

```env
PORT=3000
FRONTEND_URL=http://localhost:5173

PGHOST=localhost
PGPORT=5432
PGDATABASE=toko_indo_telur
PGUSER=postgres
PGPASSWORD=

AI_SERVICE_URL=https://winsencoded-toko-indo-telur-ai.hf.space
AI_SERVICE_API_KEY=
AI_SERVICE_TIMEOUT_MS=20000

CHATBOT_AUTO_REPLY_STOCK_ENABLED=true
CHATBOT_ALLOW_AI_SAMPLE_FALLBACK=true
CHATBOT_ADMIN_API_KEY=replace_with_a_strong_random_secret
CHATBOT_SIMULATOR_ENABLED=false

WHATSAPP_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_GRAPH_API_VERSION=v21.0
```

Jalankan perintah berikut dari folder `backend/`:

```powershell
cd backend
npm.cmd install
npm.cmd run migrate       # Menjalankan semua migrasi secara idempoten
npm.cmd run db:verify     # Memverifikasi 9 tabel foundational & constraint (rollback aman)
npm.cmd run user:create -- kasir "Nama Kasir"
npm.cmd run dev           # Menjalankan backend di http://localhost:3000
```

Perintah `user:create` membuat akun kasir awal melalui CLI; password diminta secara interaktif oleh terminal dan minimal 8 karakter. Tidak ada registrasi mandiri. Setelah masuk, verifikasi email pemulihan di menu **Akun** agar pemulihan password dapat menggunakan OTP.

### 2. Frontend Dashboard (React + Vite)

Jalankan perintah berikut di terminal terpisah dari folder `frontend/`:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Buka URL aplikasi di browser:
- **Nota Baru:** [http://localhost:5173/nota-baru](http://localhost:5173/nota-baru) (Alur kasir 3 langkah: pilih pelanggan, isi barang, simpan draft/siap).
- **Produk & Stok:** [http://localhost:5173/produk](http://localhost:5173/produk) (Katalog, status stok, form tambah/edit).
- **Katalog API Alternatif:** [http://localhost:5173/katalog-api](http://localhost:5173/katalog-api) (Halaman antarmuka Product API langsung).

> **Alur Antrean Offline:** Jika backend tidak dapat dijangkau saat menyimpan nota, transaksi otomatis disimpan ke antrean persisten IndexedDB. Saat koneksi/aplikasi tersambung kembali, transaksi `pending` otomatis disinkronkan satu per satu dengan `clientId` yang stabil, atau dapat dipicu manual lewat menu **Sinkron → Sinkronkan sekarang** (nota yang ditolak validasi/stok ditandai `failed` untuk ditinjau).

### 3. AI Service (FastAPI)

Jalankan di terminal terpisah dari folder `ai-service/`:

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn src.main:app --host 0.0.0.0 --port 8000 --reload
```

Dokumentasi Swagger OpenAPI interaktif tersedia di [http://localhost:8000/docs](http://localhost:8000/docs).
Untuk mengaktifkan balasan Gemini, isi variabel `GEMINI_API_KEY` di `ai-service/.env`. Jika kosong, layanan secara otomatis menggunakan *fallback* aturan sederhana yang deterministik dan aman.

---

### Konfigurasi pemulihan email

Lihat [kontrak API dan panduan email Brevo/SMTP](docs/auth-email.md). Login tetap memakai username; pemulihan email terpisah dari chatbot WhatsApp.

- **Tambah/ganti email:** buka **Akun → Email pemulihan**, masukkan email dan password akun, lalu verifikasi OTP. Email lama tetap aktif sampai verifikasi berhasil.
- **Lepas email:** pilih **Lepas email pemulihan**, masukkan password akun dan konfirmasi. Email/status verifikasi dikosongkan dan seluruh OTP reset/verifikasi aktif dibatalkan. Akun dan sesi tetap ada, tetapi lupa password tidak tersedia sampai email diverifikasi lagi.
- **Reset password:** dari halaman masuk, masukkan email terverifikasi, OTP, password baru dan konfirmasinya. Seluruh sesi lama dicabut; masuk kembali dengan username dan password baru.

Konfigurasi Railway backend (jangan commit kredensial):

```dotenv
EMAIL_PROVIDER=brevo
BREVO_API_KEY=
BREVO_FROM_EMAIL=
BREVO_FROM_NAME=
```

Gunakan alamat pengirim yang telah dikonfigurasi di Brevo. Respons penerimaan provider bukan jaminan email sampai inbox. Untuk pengujian lokal menggunakan Gmail SMTP, gunakan konfigurasi berikut:
```dotenv
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
```

Gunakan Gmail App Password untuk `SMTP_PASS`, bukan password akun kasir. Isi `SMTP_USER` dan `SMTP_FROM` dengan alamat Gmail pengirim. `SMTP_FROM` harus alamat email saja, bukan nama tampilan atau format `Nama <alamat>`. Restart backend setelah perubahan. Konfigurasi tidak valid menyebabkan pengiriman ditolak tanpa fallback terminal atau antar-provider. `NODE_ENV=test` memblokir pengiriman nyata; automated test memakai mock sender. Uji manual menggunakan proses nonproduction dengan override database QA dan hanya variabel SMTP yang diperlukan, bukan koneksi database aplikasi utama.

Migration 013 mempertahankan akun lama/kolom telepon, menambah email nullable dan indeks unik case-insensitive, menyimpan alamat pending pada tabel verifikasi terpisah dengan RLS, serta membatalkan kode reset kanal lama. Test sebagai owner QA bukan bukti least privilege role production.

## Verifikasi & Pengujian yang Tersedia

Catatan: `npm.cmd run db:verify` saat ini juga memverifikasi tabel singleton PostgreSQL `chatbot_settings` dari migration `011_chatbot_settings.sql`.

Pengujian yang sudah dapat dijalankan dan diverifikasi di repository ini:

1. **Database Schema & Constraints (`backend/`):**
   ```powershell
   cd backend
   npm.cmd run db:verify
   ```
   *Memverifikasi 9 tabel foundational (`chatbot_settings`, `customers`, `dashboard_settings`, `products`, `transactions`, `transaction_items`, `stock_movements`, `sync_records`, `webhook_deliveries`), sequence `dashboard_invoice_seq`, foreign key, validasi harga/stok non-negatif, pencegahan stok minus pada penjualan, constraint status pembayaran, constraint unik & status `webhook_deliveries`, serta trigger audit movement (data uji selalu di-rollback). Ini bukan jumlah total tabel skema keseluruhan; migration `006`, `008`–`011`, dan `013` juga menambahkan tabel pendukung lain.*

2. **Integration Test Autentikasi & OTP (`backend/`):**
   ```powershell
   cd backend
   npm.cmd run test:auth
   ```
   *Menguji skema terisolasi untuk login valid/tidak valid, proteksi dashboard dan operasi tulis produk (sementara `GET /api/products` tetap publik), sesi cookie HttpOnly, kedaluwarsa & logout, perubahan akun, penggantian password, serta pemulihan OTP email dengan sender mock (termasuk normalisasi/duplikat, verifikasi/perubahan/pelepasan email, kegagalan provider email, batas per akun, kedaluwarsa, serta request/reset/tebakan paralel).*

3. **Integration Test Product API (`backend/`):**
   ```powershell
   cd backend
   npm.cmd run test:products
   ```
   *Menguji penolakan tulis tanpa login (`401`), endpoint CRUD produk, validasi SKU duplikat, larangan perubahan stok langsung via Product API, dan konflik relasi pada database (jalankan seluruh migration pada database QA sebelum suite).*

4. **Integration Test Dashboard API (`backend/`):**
   ```powershell
   cd backend
   npm.cmd run test:dashboard
   ```
   *Menguji skema terisolasi untuk pembuatan pelanggan, produk dashboard, stok atomik, idempotensi nota draft/ready, sinkronisasi transaksi offline berulang maupun bersamaan (`Promise.all`) tanpa duplikasi stok/transaksi, status delivered, pembayaran cash/transfer/QRIS, pemasukan manual (`POST /income`, `DELETE /income/:id`), serta backup/restore termasuk `incomeEntries`.*

5. **Integration Test Chatbot, Delivery Retry & Webhook Security (`backend/`):**
   ```powershell
   cd backend
   npm.cmd run test:chatbot
   node scripts/test-chatbot-api.js --live
   ```
   *`test:chatbot` menguji endpoint `/api/chatbot/*` dengan mock AI server, mock Meta Graph API, dan skema PostgreSQL terisolasi (read-only catalog `BR-08`, validasi input, toggle `auto_reply_stock_enabled`, fallback darurat backend, verifikasi `GET /webhook`, validasi signature Meta `X-Hub-Signature-256`, status delivery `200/400/401/429/500/timeout/unreachable`, retry tanpa memanggil ulang AI, perlindungan anti-retry pada status `sent` & `unknown`, serta persistensi outbox `webhook_deliveries`). `--live` menjalankan integrasi terhadap AI Service publik di Hugging Face Spaces bersama skema PostgreSQL terisolasi serta validasi signature Meta.*

6. **Unit Test Antrean Offline, Linting & Build Frontend (`frontend/`):**
   ```powershell
   cd frontend
   npm.cmd test          # node --test tests/*.test.mjs (persistensi antrean, auto/manual sync, 401 saat sync, single-flight lock)
   npm.cmd run lint      # Oxlint
   npm.cmd run build     # Vite production build
   ```

7. **AI Service Test Suite (`ai-service/`):**
   ```powershell
   cd ai-service
   pytest -v
   ```
   *Terverifikasi **102/102 test lulus** (15 Desember 2026, 0 gagal/warning) mencakup seluruh endpoint (`/ai/health`, `/ai/predict-intent`, `/ai/suggest-reply`, `/ai/chatbot/respond`, `DELETE /ai/sessions/{session_id}`), pipeline LCEL penuh & *sliding context window* LangChain (`history_trimmer | prompt | llm | output_parser`, isolasi sesi, reset sesi), perhitungan perkiraan subtotal deterministik & *factuality guard* (termasuk handoff manual `lainnya`), normalisasi teks & pencegahan data leakage, simulasi fallback & timeout (`api_timeout`), proteksi `X-API-Key`, read-only client (`BR-08`), dan product matcher.*

8. **Evaluasi Baseline Intent Data Science (`data-science/`):**
   ```powershell
   python data-science/evaluasi_intent.py
   ```
   *Memvalidasi 250 data dummy (0 baris kosong, 0 duplikat, 0 label tak dikenal) dan mengevaluasi baseline TF-IDF + Naive Bayes dengan akurasi dan Macro-F1 sekitar 0.86.*

---

### Checkpoint QA historis — 13 Desember 2026

| Lingkup | Status | Bukti eksekusi |
|---|---|---|
| Fase 1.1 backend | PASS | migrate, db:verify, auth, products, dashboard, chatbot, security pada PostgreSQL QA terpisah. |
| Fase 2 dan tambahan lepas email | PASS | Migration 013, db:verify, auth mock email, dashboard, chatbot, security; auth diuji ulang setelah lepas email. |
| Frontend | PASS | 7/7 test, lint 0 error dan 5 warning lama tanpa warning baru, production build termasuk perubahan gaya tombol. |
| AI (Fase 1.1) | PASS | 95/95, 0 gagal/skipped/error, 309 warning. Tidak diubah atau diuji ulang pada Fase 2. |
| TLS/autentikasi Gmail | PASS | Koneksi dan autentikasi berhasil; bukan bukti email sampai inbox. |
| Email live/browser | PARTIAL | Percobaan UI sempat gagal karena format SMTP_FROM. Override proses QA memakai alamat pengirim valid; penerimaan OTP dan reset sampai login ulang belum terkonfirmasi. |

Warning AI terdiri dari 308 InconsistentVersionWarning (estimator 1.9.1 dimuat pada scikit-learn 1.10.0) dan satu StarletteDeprecationWarning. Tidak dilakukan perubahan versi atau retraining. Test menggunakan owner QA tidak membuktikan least privilege runtime production; audit RLS/role tetap Fase 4. Regresi menyeluruh Fase 3 belum dinyatakan selesai.

Ini catatan eksekusi sebelumnya, bukan suite yang dijalankan ulang saat pembaruan dokumentasi.

**Pembaruan 18 Desember 2026:** FR-05/08 uji Android tiga nota offline, restart, reconnect, tanpa duplikasi dan stok konsisten dikonfirmasi operator. FR-15 URL publik dilaporkan aktif melalui Railway; FR-16 PDF tersedia di kode (uji perangkat belum dicatat). FR-19 alur Gmail verifikasi/reset/lepas email dikonfirmasi operator; Brevo HTTP 201 lokal bukan bukti inbox. FR-10/11 bot berhasil membalas, tetapi koneksi Railway terputus `401 device_removed`; stabilitas ditunda. FR-13 demo/feedback UMKM belum terverifikasi. Detail status dan bukti ada di [PRD](PRD.md#51-functional-requirements-fr). Tidak ada suite yang dijalankan ulang atau deployment pada pembaruan dokumentasi.

## Daftar Endpoint API Aktual

### Backend Express (Port 3000)

| Method | Endpoint | Akses | Fungsi |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Publik | Cek status server Express backend |
| `GET` | `/api/db-check` | Publik | Cek koneksi live ke PostgreSQL dan waktu server |
| `POST` | `/api/auth/login` | Publik | Login username & password; set cookie sesi `HttpOnly` |
| `POST` | `/api/auth/logout` | Publik | Menghapus sesi aktif dan membersihkan cookie |
| `POST` | `/api/auth/forgot` | Publik | Meminta OTP 6 digit ke email terverifikasi; respons generik |
| `POST` | `/api/auth/reset/verify` | Publik | Cek OTP tanpa memakainya (tebakan salah tetap dihitung) sebelum langkah password baru |
| `POST` | `/api/auth/reset` | Publik | Verifikasi OTP 6 digit, ganti password, dan akhiri semua sesi aktif |
| `POST` | `/api/auth/email/request` | Sesi + password saat ini | Kirim kode verifikasi email baru; email lama tetap aktif |
| `POST` | `/api/auth/email/verify` | Sesi + OTP | Aktifkan email baru dan batalkan OTP reset aktif |
| `DELETE` | `/api/auth/email` | Sesi + password saat ini | Lepas email dan batalkan seluruh OTP reset/verifikasi aktif |
| `GET` | `/api/auth/me` | Sesi | Mengambil profil akun yang sedang login |
| `PUT` | `/api/auth/account` | Sesi | Mengubah username, nama tampilan, dan nomor WhatsApp akun |
| `PUT` | `/api/auth/password` | Sesi | Mengganti password dan mengeluarkan sesi perangkat lain |
| `GET` | `/api/products` | Publik | Mengambil seluruh daftar produk terurut nama (dipakai juga oleh AI Service) |
| `GET` | `/api/products/:id` | Publik | Detail produk berdasarkan ID |
| `POST` | `/api/products` | Sesi | Tambah produk baru (stok awal selalu 0) |
| `PUT` | `/api/products/:id` | Sesi | Ubah data produk (stok tidak dapat diubah di sini) |
| `DELETE` | `/api/products/:id` | Sesi | Hapus produk (ditolak jika memiliki relasi transaksi/stok) |
| `GET` | `/api/dashboard/` | Sesi | Mengambil snapshot lengkap produk, pelanggan, riwayat nota, `productUnits`, `incomeEntries`, & pengaturan |
| `POST` | `/api/dashboard/customers` | Sesi | Tambah data pelanggan baru |
| `PUT` | `/api/dashboard/customers/:id` | Sesi | Edit nama toko, pemilik, nomor HP, dan alamat pelanggan |
| `POST` | `/api/dashboard/products` | Sesi | Tambah produk dashboard beserta stok awal |
| `POST` | `/api/dashboard/product-units` | Sesi | Simpan satuan tambahan untuk dropdown produk |
| `PUT` | `/api/dashboard/products/:id` | Sesi | Ubah produk dashboard & sesuaikan stok via stock_movements |
| `DELETE` | `/api/dashboard/products/:id` | Sesi | Nonaktifkan produk dashboard (soft delete `is_active=false`) |
| `POST` | `/api/dashboard/receipts` | Sesi | Buat nota baru (status `draft` / `ready`; potong stok jika `ready`) |
| `PUT` | `/api/dashboard/receipts/:number/draft` | Sesi | Ubah item dan status (`draft` / `ready`) pada nota berstatus `draft`; ditolak `409` jika bukan draft, potong stok sekali saat beralih menjadi `ready` |
| `PATCH` | `/api/dashboard/receipts/:number/status` | Sesi | Ubah status nota (`ready`, `delivered`) |
| `PATCH` | `/api/dashboard/receipts/:number/payment` | Sesi | Catat pembayaran `cash`, `transfer`, atau `qris` untuk nota `delivered` yang `unpaid`; retry dengan metode sama mengembalikan pembayaran yang sama tanpa mengubah `paid_at`, sedangkan metode berbeda ditolak. |
| `POST` | `/api/dashboard/income` | Sesi | Catat pemasukan manual di luar nota |
| `DELETE` | `/api/dashboard/income/:id` | Sesi | Hapus entri pemasukan manual |
| `POST` | `/api/dashboard/backup` | Sesi | Unduh cadangan JSON v2 produk, pelanggan, nota, satuan, `incomeEntries`, dan stok terkini |
| `POST` | `/api/dashboard/restore` | Sesi | Pulihkan cadangan JSON v2. Gunakan `?replace=true` setelah konfirmasi untuk mengganti data toko yang sudah ada. |
| `GET` | `/api/chatbot/health` | Publik | Memeriksa koneksi Express ke AI Service dan status konfigurasi non-rahasia |
| `GET` | `/api/chatbot/settings` | Admin API Key | Membaca status toggle `auto_reply_stock_enabled` |
| `PUT` | `/api/chatbot/settings` | Admin API Key | Mengubah toggle jawaban stok otomatis |
| `POST` | `/api/chatbot/predict-intent` | Publik | Validasi pesan dan meneruskan prediksi intent ke AI Service |
| `POST` | `/api/chatbot/respond` | Admin API Key | Membaca katalog *read-only*, memanggil AI/fallback |
| `GET` | `/api/chatbot/deliveries` | Admin API Key | Daftar status delivery tanpa nomor HP mentah |
| `GET` | `/api/chatbot/deliveries/:id` | Admin API Key | Detail delivery dan percobaan |
| `POST` | `/api/chatbot/deliveries/recover-stale` | Admin API Key | Memeriksa maksimal 200 lease stale tanpa mengirim pesan otomatis |
| `POST` | `/api/chatbot/deliveries/:id/retry` | Admin API Key | Retry terkontrol untuk delivery gagal/tertunda |
| `GET` | `/api/chatbot/webhook` | Verifikasi Meta | Verifikasi webhook Meta WhatsApp Cloud API (`hub.verify_token` & `hub.challenge`) |
| `POST` | `/api/chatbot/webhook` | HMAC Meta / Simulator | Menerima webhook Meta publik dengan `X-Hub-Signature-256`; simulator hanya saat `CHATBOT_SIMULATOR_ENABLED=true` di non-production |

### AI Service FastAPI (Port 8000 / Publik: `https://winsencoded-toko-indo-telur-ai.hf.space`)

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| `GET` | `/ai/health` | Cek kesehatan layanan AI, status model aktif, konfigurasi LangChain/*context window*, dan status API key |
| `POST` | `/ai/predict-intent` | Klasifikasi 5 intent pesan dengan output skor probabilitas |
| `POST` | `/ai/suggest-reply` | Saran balasan generatif berbasis LangChain + Gemini atau fallback aturan deterministik |
| `POST` | `/ai/chatbot/respond` | Respons chatbot multi-turn *end-to-end* (intent + *read-only* catalog + LangChain context window + reply) |
| `DELETE` | `/ai/sessions/:session_id` | Reset riwayat percakapan LangChain dan konteks produk pada sesi tertentu |

---

## Status Dataset & Model AI

1. **Model Aktif AI Service (`ai-service/artifacts/evaluation_report.json`) — Retrained dengan Dataset Handoff Data Science:**
   - Dilatih dari `data-science/data/dataset_intent_dummy.csv`: **250 baris mentah** menghasilkan **238 baris unik** setelah normalisasi teks & deduplikasi (`0` konflik label, **0 PII pelanggan**), lalu dibagi stratified **80/20** (`random_state = 42`) menjadi **190 sampel latih** dan **48 sampel uji** tanpa *data leakage*.
   - Perbandingan 3 kandidat pipeline pada test set dan metrik identik (48 sampel uji):

| Model | Konfigurasi Pipeline | Accuracy (Test) | Macro-F1 (Test) | 5-Fold CV Accuracy (Train) | 5-Fold CV Macro-F1 (Train) | Latensi (ms/pesan) | Status |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`tfidf_linear_svc`** | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5) + CalibratedClassifierCV(LinearSVC, cv=3)` | **0.9583** | **0.9599** | `0.9211 ± 0.0471` | `0.9203 ± 0.0477` | `7.2205` | **Terpilih** |
| `tfidf_logreg` | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5) + LogisticRegression(max_iter=1000)` | `0.9375` | `0.9366` | `0.9105 ± 0.0459` | `0.9103 ± 0.0460` | `3.1445` | Pembanding |
| `tfidf_multinomial_nb` | `TfidfVectorizer(word 1-2) + MultinomialNB()` | `0.8542` | `0.8526` | `0.8474 ± 0.0421` | `0.8403 ± 0.0421` | `1.2887` | Baseline |

   - **Preprocessing & Retrain (`AI-01`, `DS-04`):** Seluruh teks diproses identik oleh `normalize_text()` (`ai-service/src/preprocessing.py`: *casefolding*, normalisasi apostrof/tanda baca, pangkas huruf berulang, kamus typo/slang sembako seperti `telor` → `telur` & `gulaa` → `gula`, deduplikasi sebelum split). Retrain ulang: `python src/train_evaluate.py --dataset ../data-science/data/dataset_intent_dummy.csv` dari folder `ai-service/`.
   - **Generative AI Proprietary, LangChain Context Window & Guardrails (`AI-02`):** **Google Gemini API** (`gemini-3.5-flash-lite`) diorkestrasi lewat **LangChain** (`ChatGoogleGenerativeAI`, `ChatPromptTemplate`, `MessagesPlaceholder`, `trim_messages`) dengan *sliding context window* per sesi (`CHAT_HISTORY_MAX_MESSAGES=10`, TTL 30 menit, serta dukungan rujukan produk lanjutan *re-verified* ke katalog live), timeout (`15s`), rate cap (`30 req/menit`), *factuality guard* pasca-generasi (anti halusinasi harga/mutasi stok, wajib disclaimer `perkiraan`, wajib handoff manual pemilik pada `lainnya`), serta *fallback* aturan deterministik bila API gagal/lambat/kuota habis.
   - **Referensi Evaluasi & Pengujian (`AI-03`):** Tabel metrik per kelas tersedia di [`ai-service/README.md`](./ai-service/README.md), *confusion matrix* & laporan lengkap tersimpan di [`ai-service/artifacts/evaluation_report.json`](./ai-service/artifacts/evaluation_report.json), dan tabel hasil pengujian aktual `TC-07` s.d. `TC-10` beserta checklist demo UMKM tersedia di [`docs/testing-log-ai.md`](./docs/testing-log-ai.md).
   - Dataset dummy internal Pekan 1 (`ai-service/data/intent_dataset_dummy.csv`, **202 baris mentah** / **200 unik**) tetap disimpan sebagai data uji lokal tambahan.
2. **Evaluasi Baseline Standalone Data Science (`data-science/evaluasi_intent.py`):**
   - Mengevaluasi **250 baris** `data-science/data/dataset_intent_dummy.csv` (split 80/20 menjadi 200 latih / 50 uji) dengan baseline TF-IDF + Naive Bayes, memperoleh Accuracy **`0.86`** dan Macro-F1 **`0.86`**.
   - **Catatan Perbandingan & Batasan:** Angka AI Service (`0.9583` / `0.9599`) dan baseline Data Science (`0.86`) **tidak boleh dibandingkan langsung** karena prapemrosesan/deduplikasi (238 vs 250 baris), ukuran split uji (48 vs 50 sampel), ekstraksi fitur, dan algoritmanya berbeda. Seluruh evaluasi memakai dataset dummy sintetis tanpa PII dan **bukan klaim performa produksi** maupun kinerja bisnis nyata UMKM.

---

## Urutan Produk dan Pelanggan

Fitur urutan produk dan pelanggan dibuat supaya produk yang paling banyak terjual dan pelanggan yang paling sering membeli tampil lebih dulu dan lebih mudah dicari. Produk diurutkan dari total quantity yang terjual dalam 90 hari terakhir. Pelanggan diurutkan dari jumlah nota dalam rentang yang sama.

Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung karena belum menjadi penjualan. Sisa stok juga tidak dipakai untuk menentukan urutan produk. Produk dan pelanggan yang belum pernah muncul di nota tetap ditampilkan di bawah data yang sudah mempunyai riwayat.

### Tie breaker

Tie breaker dipakai apabila nilai utama dua produk atau dua pelanggan sama. Urutan lengkapnya adalah sebagai berikut.

| Data | Urutan penentu |
| --- | --- |
| Produk | Total quantity terjual, jumlah nota, waktu terakhir terjual, nama produk, lalu id produk |
| Pelanggan | Jumlah nota, waktu terakhir membeli, nama pelanggan, lalu id pelanggan |

Contoh pemeriksaan tie breaker produk adalah sebagai berikut.

| Produk | Total quantity | Jumlah nota | Hasil urutan |
| --- | ---: | ---: | --- |
| Produk A | 50 | 1 | Di atas Produk B |
| Produk B | 43 | 2 | Di bawah Produk A |
| Produk C | 20 | 4 | Di atas Produk D |
| Produk D | 20 | 2 | Di bawah Produk C |

Produk A berada di atas Produk B karena total quantity-nya lebih besar walaupun jumlah notanya lebih sedikit. Produk C berada di atas Produk D karena total quantity keduanya sama, tetapi Produk C muncul pada jumlah nota yang lebih banyak. Apabila total quantity dan jumlah nota sama, produk yang terakhir terjual tampil lebih dulu. Apabila waktu terakhir terjual juga sama, urutan dilanjutkan dengan nama produk lalu id produk.

Untuk pelanggan, apabila jumlah notanya sama, pelanggan yang terakhir membeli tampil lebih dulu. Apabila waktu terakhir membeli juga sama, urutan dilanjutkan dengan nama pelanggan lalu id pelanggan. Aturan ini membuat urutan tetap sama setiap kali data yang sama dimuat ulang.

### Penerapan dan pemeriksaan

Query pengurutan dipasang pada snapshot dashboard di backend/src/routes/dashboard.routes.js. Urutan produk yang sama dipakai pada halaman Produk dan stok serta tahap pemilihan barang saat membuat nota baru. Frontend mempertahankan urutan dari backend saat pencarian dan pembagian halaman.

Aturan ranking diperiksa pada dataset transaksi dummy dengan script berikut.

```bash
python data-science/hitung_ranking.py --data-dir data-science/data
```

Sintaks file route dashboard diperiksa dengan perintah berikut.

```bash
node --check backend/src/routes/dashboard.routes.js
```

Tes dashboard dijalankan dari folder backend.

```bash
cd backend
npm run test:dashboard
cd ..
```

Fitur ini juga sudah dites manual pada web lokal dengan produk, pelanggan, dan nota uji. Produk yang dipesan 50 dalam satu nota tampil di atas produk yang dipesan 1 dalam empat nota berbeda. Pelanggan dengan dua nota tampil di atas pelanggan yang masing-masing memiliki satu nota.

Batasan fitur ini adalah total quantity dibandingkan apa adanya walaupun satuan produk berbeda. Rentang 90 hari masih berupa pilihan awal dan dapat disesuaikan setelah data penjualan asli terkumpul. Definisi skor dan tie breaker yang divalidasi pada data dummy ada di [dokumen aturan ranking](data-science/algoritma-urutan-produk-pelanggan.md).

---

## Roadmap Pengembangan Berikutnya

1. **Regresi dan bug fixing:** Uji alur utama kasir, stok, sinkronisasi, catatan keuangan dan pencatatan pembayaran manual Tunai/Transfer/QRIS; pertahankan hasil QA terdahulu.
2. **Smoke test Railway dan PDF:** Verifikasi akses URL publik dari perangkat, login, dan unduh/bagikan PDF nota aktual.
3. **Demo dan feedback UMKM:** Catat skenario, hasil dan masukan pemilik toko, serta selesaikan dokumentasi penggunaan.
4. **Analisis Data Transaksi UMKM:** EDA dan evaluasi model jika data riil berizin tersedia; tinjau kompatibilitas runtime AI dengan artefak model.
5. **Chatbot dan keamanan:** Investigasi stabilitas Railway ditunda (bot sudah dapat membalas); jangan menganggap penyebab `401 device_removed` telah diketahui. Audit keamanan menyeluruh dilakukan pada tahap akhir.

## Tim

| Anggota | Learning path | Fokus sesuai Project Plan |
| --- | --- | --- |
| M. Naufal Adi Brata Putra Suharizman Poerwo | AI Full-Stack Developer | Kasir, nota, backend, integrasi dan koordinasi |
| Ikhwan Hariyanto | AI Full-Stack Developer | UI/UX, produk, pencetakan dan panduan |
| Ridwan Nur Rahman | AI Full-Stack Developer | Offline, stok, sinkronisasi, backup dan API |
| Muhammad Ridwanansyah Rahman | Data Science Specialist | Analisis bisnis, validasi, rekomendasi dan dokumentasi data |
| Jovan Bagas Pangestu | Data Science Specialist | Data wrangling, kualitas data, dataset/model testing |
| Winsen | Next Gen AI Engineer | Model klasifikasi, evaluasi, generative AI, REST API dan chatbot |

## Batasan dan catatan penting

- **MVP sudah dideploy menurut operator, belum dinyatakan production-ready.** Pengujian akhir dan penilaian UMKM masih diperlukan.
- Fitur stok otomatis, sinkronisasi, chatbot cek stok/harga, dan ekspor CSV merupakan **perluasan dari use case awal**. Fitur-fitur ini tetap menjadi ruang lingkup rencana tim, tetapi persetujuan formal UMKM/Tim Asah masih perlu dikonfirmasi.
- Fitur **Catatan keuangan** saat ini hanya berupa pencatatan pemasukan sederhana (nota `paid` + entri manual), belum mencakup pengeluaran, laporan laba-rugi, atau akuntansi lengkap.
- HTTP `401` pada penyimpanan nota baru kini mempertahankan antrean untuk sinkronisasi setelah login kembali; data master offline/multi-perangkat belum didukung.
- Chatbot sudah dapat membalas menurut operator; stabilitas koneksi Railway belum selesai. Uji Gmail OTP manual dikonfirmasi, tetapi delivery Brevo di hosting belum diverifikasi ulang.
- Kasir offline tidak berarti WhatsApp, AI generatif, atau sinkronisasi bisa berjalan tanpa internet.
- Integrasi printer Bluetooth pada browser Android perlu uji kompatibilitas perangkat; PDF nota tersedia sebagai alternatif berbagi/unduh.
- Tidak ada klaim pengurangan waktu kerja atau peningkatan penjualan sebelum hasil uji nyata tersedia.
- **Lisensi publik belum ditetapkan.** Jangan menganggap repository otomatis berlisensi open source sebelum pemilik repository memilih lisensinya.

---

Dibuat sebagai dokumentasi rencana **Capstone Asah 2026 – A26-CS201**, berdasarkan Project Plan revisi dan hasil wawancara/use case UMKM.

### Provider email pada Railway
Untuk koneksi HTTPS gunakan EMAIL_PROVIDER=brevo dan BREVO_API_KEY, BREVO_FROM_EMAIL, BREVO_FROM_NAME pada Railway Variables backend. Gmail SMTP tetap tersedia melalui EMAIL_PROVIDER=smtp untuk lokal. Tidak ada fallback otomatis. Lihat [panduan email](docs/auth-email.md); respons diterima provider bukan jaminan masuk inbox.
