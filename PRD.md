# Product Requirements Document (PRD)

## Sistem Nota Digital & Chatbot Toko Indo Telur

| Informasi | Keterangan |
| --- | --- |
| Program | Asah 2026 — Capstone Project |
| Tim | A26-CS201 |
| UMKM | Toko Indo Telur, grosir sembako di Bontang |
| Judul use case | Kemudahan Pembuatan Nota Penjualan dan Penanganan Pesanan Pelanggan untuk Toko Indo Telur |
| Jenis produk | MVP aplikasi kasir web (browser Android), layanan data/stok, dan chatbot WhatsApp nomor uji |
| Status dokumen | **Dokumentasi Kebutuhan & Status Sinkronisasi Implementasi Aktual (7 Desember 2026)** |
| Horizon perencanaan | Empat minggu; tanggal kalender resmi belum ditetapkan dalam dokumen sumber |
| Sasaran validasi | Pemilik UMKM mencoba alur nota, printer, pemulihan data, dan chatbot; memberi feedback |

> **Status perubahan scope:** Pengaturan stok otomatis, sinkronisasi data server, chatbot pertanyaan harga/stok, dan ekspor CSV **dipertahankan sebagai fitur rencana tim** karena tercantum dalam Project Plan. Keempatnya merupakan perluasan dari use case awal yang masih harus dikonfirmasi kepada PIC UMKM dan Tim Asah. Tidak ada fitur lama yang dihapus dari PRD ini.

> **Status implementasi per 18 Desember 2026 (pemeriksaan kode dan konfirmasi operator):**
> - **Backend & Database:** Database QA telah menerapkan migration `001_initial_schema.sql` hingga `013_email_recovery.sql`, mencakup 9 tabel foundational yang diperiksa `verify-database.js` (`products`, `transactions`, `transaction_items`, `stock_movements`, `sync_records`, `customers`, `dashboard_settings`, `webhook_deliveries`, `chatbot_settings`) serta 6 tabel tambahan (`product_units`, `users`, `user_sessions`, `password_reset_codes`, `income_entries`, `email_verification_codes`). Dashboard API mendukung pembuatan dan pengeditan nota draft (`PUT /api/dashboard/receipts/:number/draft`), transaksi offline idempoten, pencatatan pemasukan manual (`POST /api/dashboard/income`, `DELETE /api/dashboard/income/:id`), backup/restore JSON v2 (termasuk `incomeEntries`), serta pencatatan pembayaran `cash`/`transfer`/`qris` (migration `014_qris_payment_method.sql` tersedia pada kode terbaru) (`PATCH /api/dashboard/receipts/:number/payment`) pada receipt `delivered`. Seluruh `/api/dashboard/*` dan operasi tulis `/api/products` dilindungi sesi login (`requireAuth`), sedangkan `GET /api/products` tetap publik untuk kebutuhan AI. Endpoint admin chatbot (`settings`, `respond`, dan `deliveries`) memakai `CHATBOT_ADMIN_API_KEY`; webhook Meta tetap publik dengan verifikasi token/signature HMAC, sedangkan simulator hanya dapat diaktifkan eksplisit di non-production.
> - **Autentikasi & Pemulihan Akun:** Login username/password (`scrypt`), sesi HttpOnly (`indo_telur_session`), profil, kata sandi, logout, akun awal melalui CLI dan pemulihan melalui OTP email 6 digit (migration 013). Provider Brevo HTTPS tersedia untuk Railway dan SMTP untuk lokal. Operator mengonfirmasi verifikasi email, reset, login dengan password baru, penolakan password lama, serta pelepasan email pada pengujian Gmail sebelumnya. Penerimaan OTP Brevo di inbox hosting belum diverifikasi secara independen.
> - **Frontend:** Login/pemulihan, pembuatan dan edit nota draft, katalog produk/stok, riwayat/ekspor, pelanggan, catatan pemasukan, akun, backup/restore JSON, cetak struk 58 mm dan berbagi/unduh nota PDF. Detail nota diantar mendukung pencatatan pembayaran offline Tunai, Transfer, dan QRIS melalui API payment; tidak ada payment gateway.
> - **Offline & Sync:** Service Worker untuk app shell, IndexedDB untuk katalog/pelanggan, antrean `localStorage` (`indo-telur-receipt-queue-v1`), auto-sync/manual sync, lock single-flight dan idempotensi server. Alur simpan baru dan sync mempertahankan antrean saat HTTP `401`. APK Android mendukung akses offline setelah login online dengan masa izin offline terbatas 7 hari. Operator mengonfirmasi uji tiga nota offline, restart aplikasi dan sinkronisasi tanpa duplikasi dengan stok konsisten. Edit master dan konflik katalog multi-perangkat tetap di luar cakupan offline.
> - **AI Service:** Telah mengimplementasikan REST API FastAPI (`/ai/health`, `/ai/predict-intent`, `/ai/suggest-reply`, `/ai/chatbot/respond`) dan dideploy publik di Hugging Face Spaces (`https://winsencoded-toko-indo-telur-ai.hf.space`). Model aktif **`tfidf_linear_svc`** telah dilatih ulang menggunakan dataset handoff Data Science (`data-science/data/dataset_intent_dummy.csv`: 250 baris mentah $\rightarrow$ 238 baris unik, 190 latih / 48 uji) dengan Test Accuracy `0.9583` dan Test Macro-F1 `0.9599` (berbeda dari baseline standalone DS `0.86`; bukan klaim performa produksi), pencocokan produk RapidFuzz, serta Google Gemini API dengan *factuality guard* & fallback.
> - **Integrasi WhatsApp & Deployment:** Aplikasi web telah dideploy di Railway menurut operator dan [panduan APK](./docs/apk-lokal.md): <https://toko-indo-telur-production-4d7958a0.up.railway.app/>. AI Service tersedia di Hugging Face Spaces. Chatbot Meta/Baileys sudah diimplementasikan; operator mengonfirmasi bot Baileys mampu menerima dan membalas pesan di lokal serta sempat membalas di Railway. Stabilitas Railway belum selesai karena koneksi terputus dengan `401 device_removed`; pemicu belum diketahui. [Uji regresi lokal](docs/baileys-stability-report.md) memverifikasi penanganan pemutusan, bukan pencegahan pencabutan sesi. URL publik dan kesiapan produksi tidak diverifikasi ulang pada pembaruan dokumentasi.

### Definisi Status Implementasi pada PRD

Untuk memastikan transparansi progres tanpa menghapus kebutuhan awal, setiap kebutuhan dikategorikan ke dalam status berikut:

| Status | Keterangan |
| --- | --- |
| **Implemented** | Fitur telah tersedia di kode sumber dan telah diverifikasi melalui pengujian atau pemeriksaan kode atau konfirmasi manual operator yang dinyatakan sumbernya; bukan sertifikasi produksi. |
| **Partially Implemented** | Fitur baru diimplementasikan sebagian (misalnya antrean lokal tanpa offline-first penuh, atau integrasi AI tanpa webhook WhatsApp langsung). |
| **Planned** | Fitur tetap masuk dalam ruang lingkup komitmen, tetapi belum diimplementasikan pada kode saat ini. |
| **Needs Testing** | Kode/fitur telah tersedia, namun memerlukan verifikasi fisik atau pengujian komprehensif lebih lanjut (misal printer fisik). |
| **Unverified** | Belum ada bukti pengujian atau verifikasi lapangan yang memadai (misal deployment publik atau feedback UMKM). |

## 1. Ringkasan produk

Toko Indo Telur melayani pesanan grosir sembako melalui WhatsApp dan gudang. Pencatatan dan pembuatan nota masih manual oleh satu orang. Ketika volume chat meningkat, ada pesan terlambat dibalas dan nota disiapkan mendekati waktu pengantaran. Produk ini merencanakan kasir web dengan nota digital, pengelolaan produk/stok, offline-first, sinkronisasi, cetak nota thermal, backup/restore, serta chatbot pada nomor WhatsApp uji untuk sapaan, format pemesanan, dan pengecekan stok/harga melalui server.

MVP ditujukan untuk **demonstrasi serta validasi kebutuhan**, bukan janji siap digunakan pada lingkungan produksi. Keputusan adopsi dilakukan terpisah oleh UMKM.

## 2. Masalah dan konteks

### 2.1 Proses saat ini (as-is)

1. Pelanggan memesan melalui WhatsApp atau datang ke gudang.
2. Pemilik membalas satu per satu, mencatat detail, dan menghitung total manual.
3. Nota ditulis menjelang pengantaran; sebagian nota dapat menyusul.
4. Pengantaran umumnya dilakukan sekitar 2–5 hari setelah pemesanan.
5. Pembayaran dilakukan tunai atau transfer setelah pengantaran atau paling lambat satu minggu setelahnya.

### 2.2 Masalah yang ditemukan

- Pembuatan nota dilakukan manual dan bergantung pada satu orang.
- Waktu pemilik tersita untuk pekerjaan berulang.
- Banyak pesan masuk menyebabkan sebagian pelanggan lambat mendapat respons.
- Nota yang terlambat mengganggu pengecekan barang pada pengantaran.

### 2.3 Pernyataan masalah

> Bagaimana membantu pemilik grosir membuat dan menyiapkan nota penjualan sebelum pengantaran, sembari menyediakan respons awal pelanggan yang lebih cepat, dengan MVP web yang tetap dapat mencatat transaksi saat offline?

## 3. Tujuan dan batas keberhasilan

### Tujuan produk

1. Mempercepat alur pembuatan nota dibanding pencatatan manual, tanpa menjanjikan besaran peningkatan tertentu.
2. Menjaga konsistensi produk, harga, stok, dan riwayat nota.
3. Memungkinkan transaksi offline di perangkat pemilik serta sinkronisasi ketika internet tersedia.
4. Menghasilkan nota yang dapat dicetak pada printer toko atau dibagikan secara digital.
5. Mengotomatiskan respons awal dan memberi informasi harga/stok dari data server melalui chatbot nomor uji.
6. Memenuhi pekerjaan Main Quest untuk Full-Stack, Data Science, dan Next Gen AI Engineer.

### Indikator penerimaan MVP (bukan capaian yang sudah terbukti)

- Pemilik dapat membuat, menyimpan, melihat kembali, mencetak/membagikan nota dari HP.
- Proses nota offline berjalan setelah aplikasi disiapkan; data tidak hilang ketika halaman ditutup.
- Backup dapat dipulihkan pada perangkat berbeda tanpa merusak data aktif ketika file invalid.
- Penjualan yang disinkronkan tidak tercatat dua kali.
- Chatbot uji membalas sapaan, format pemesanan, dan permintaan harga/stok sesuai data server, dengan pesan aman bila data tidak tersedia atau usang.
- Website dan REST API AI mempunyai URL yang bisa diakses untuk demonstrasi setelah deployment.
- Hasil analisis DS dan evaluasi dua model/konfigurasi AI terdokumentasi dengan data dan metrik yang dapat diperiksa.
- UMKM memberi feedback setelah mencoba skenario inti.

## 4. Pengguna dan hak interaksi

| Aktor | Kebutuhan | Lingkup interaksi |
| --- | --- | --- |
| Pemilik toko / operator kasir | Masuk dengan akun toko; membuat nota, mengelola produk dan stok, mencatat pemasukan, mencetak, backup, dan melihat riwayat | Pengguna utama web kasir (semua operator login memiliki hak akses dashboard yang sama) |
| Pengantar barang | Mendapat nota yang siap sebelum pengantaran | Penerima nota cetak atau berkas digital (tanpa akun khusus) |
| Pelanggan | Mendapat balasan awal serta informasi harga/ketersediaan | Pesan WhatsApp ke nomor uji pada tahap demo (tanpa akun kasir) |
| Tim pengembang / administrator | Membuat akun awal via CLI, mengakses endpoint admin chatbot dengan API key, menguji fitur, dataset, model, dan API | Akses pengembangan, administrasi CLI, dan data uji yang diizinkan |

**Autentikasi dan pemulihan akun (aktual):**
- Operator masuk memakai username dan password (`scrypt` hash); sesi disimpan sebagai hash SHA-256 di `user_sessions` dengan cookie `HttpOnly` (`indo_telur_session`, `SameSite=Lax`, berlaku 7 hari).
- Seluruh endpoint `/api/dashboard/*` dan operasi tulis `/api/products` (`POST`, `PUT`, `DELETE`) membutuhkan sesi login, sedangkan `GET /api/products` tetap publik untuk pembacaan katalog AI.
- Operator dapat mengubah username, nama tampilan, nomor WhatsApp (`62...`), dan password melalui menu Akun. Penggantian password mengeluarkan sesi perangkat lain; logout mengakhiri sesi perangkat aktif.
- Pemulihan password menggunakan OTP email 6 digit (berlaku 10 menit, maks. 5 percobaan, cooldown 60 detik, maks. 5 penerbitan/jam per akun per tujuan, ditambah limiter IP, di-hash `scrypt`, sekali pakai, dan reset menghapus seluruh sesi aktif). Pemulihan hanya melalui email terverifikasi; uji manual Gmail sebelumnya dikonfirmasi operator; delivery Brevo di hosting belum diverifikasi ulang.
- **Catatan batasan:** sistem **belum** memiliki *role-based access control* (RBAC) maupun registrasi pengguna mandiri; akun awal dibuat lewat CLI (`npm.cmd run user:create -- <username> "<Nama>"`).

### Email pemulihan akun

- Email opsional menjaga kompatibilitas akun lama. Penambahan/perubahan memerlukan sesi dan password saat ini, lalu OTP terpisah yang terikat akun dan alamat baru.
- Email dinormalisasi trim/lowercase dan unik secara case-insensitive. Email lama tetap aktif sampai verifikasi email baru berhasil; perubahan membatalkan OTP reset aktif.
- **Lepas email pemulihan** membutuhkan password saat ini dan konfirmasi. Alamat/status verifikasi dikosongkan, semua OTP reset/verifikasi aktif dibatalkan. Akun/sesi tetap ada; pemulihan via email memerlukan verifikasi ulang.
- Reset meminta email terverifikasi, OTP, dan password baru 8–128 karakter; UI meminta konfirmasi password. Penerbitan/konsumsi kode memakai transaksi dan lock akun. Respons forgot generik bukan bukti pengiriman oleh provider atau penerimaan di inbox.
- Provider Brevo HTTPS untuk Railway dan Nodemailer/Gmail SMTP TLS port 465 untuk lokal; timeout, template HTML/plain text, tanpa OTP di log dan tanpa fallback antar-provider. Mock sender untuk test; pengiriman nyata ditolak pada `NODE_ENV=test`. [Kontrak API dan konfigurasi](./docs/auth-email.md).

## 5. Ruang lingkup, prioritas, dan status sumber

- **Wajib (Proyek):** komitmen fungsi yang ditulis tim dalam Project Plan.
- **Wajib (Use Case):** dibutuhkan untuk memenuhi alur use case awal.
- **Wajib (Main Quest):** hasil kerja pendidikan yang diwajibkan checklist learning path.
- **Tambahan (Proyek):** nilai tambah yang juga tercatat pada Project Plan.

Seluruh butir di bawah merupakan **target**, bukan pernyataan fitur sudah selesai.

### 5.1 Functional requirements (FR)

| ID | Fitur / requirement | Prioritas sumber | Status Aktual | Kriteria penerimaan & Catatan Verifikasi |
| --- | --- | --- | :---: | --- |
| FR-01 | Pembuatan nota digital | Wajib (Proyek) | **Implemented** | Pemilik memilih pelanggan, memilih produk & kuantitas, total terhitung otomatis, snapshot nama/satuan/harga tersimpan pada database, input invalid/negatif ditolak. |
| FR-02 | CRUD produk & harga | Wajib (Proyek) | **Implemented** | Produk dapat ditambah, diubah, dinonaktifkan (soft delete). Perubahan harga produk master tidak mengubah nota historis karena menggunakan snapshot `transaction_items`. |
| FR-03 | Manajemen stok otomatis | Wajib (Proyek) | **Implemented** | Stok dipantau melalui trigger audit `stock_movements`. Nota berstatus `ready` langsung mengurangi stok atomik, sedangkan nota `draft` belum memotong stok hingga ditandai `ready`. Penjualan melebihi stok ditolak sistem. |
| FR-04 | Riwayat nota | Wajib (Proyek) | **Implemented** | Riwayat nota menampilkan nomor nota, pelanggan, tanggal/waktu, item, total, serta filter pencarian, rentang waktu (hari ini, 7 hari, 30 hari), dan status nota (`draft`, `ready`, `delivered`). |
| FR-05 | Mode kasir offline/online | Wajib (Proyek) | **Implemented** | Cache app shell (Service Worker), katalog/pelanggan (IndexedDB), antrean nota persisten (`localStorage`), izin offline APK setelah login online, dan antrean tetap pending saat HTTP `401`. Unit test `offlineSync.test.mjs` tersedia; operator mengonfirmasi uji Android: tiga nota offline, restart, reconnect, sinkron tanpa duplikasi dan stok konsisten. Edit master/backup tetap perlu online. |
| FR-06 | Cetak nota thermal Bluetooth 58 mm | Wajib (Proyek) | **Implemented** | Antarmuka cetak nota tersedia via `window.print()` dengan stylesheet `@media print` lebar 58 mm (32 karakter/baris), dan pencetakan langsung pada printer fisik Bluetooth **Iware ZJ-5809** telah diuji coba serta berhasil. |
| FR-07 | Backup dan restore melalui file | Wajib (Proyek) | **Implemented** | Ekspor data cadangan produk, pelanggan, riwayat nota, satuan produk, dan `incomeEntries` ke format JSON v2 (`/api/dashboard/backup`). Pemulihan (`/api/dashboard/restore`) memvalidasi format dan mewajibkan database kosong untuk mencegah kerusakan audit trail stok. |
| FR-08 | Sinkronisasi transaksi dan stok | Wajib (Proyek) | **Implemented** | Antrean `pending` tersinkron otomatis saat koneksi/halaman kembali tersedia serta manual via tombol "Sinkronkan sekarang", memakai lock single-flight dan penghapusan per-item setelah konfirmasi server. Backend `POST /api/dashboard/receipts` menjamin idempotensi atomik via `pg_advisory_xact_lock`, `UNIQUE(client_transaction_id)`, `sync_records`, dan rollback stok. Teruji otomatis di `test:dashboard` (termasuk retry & request paralel) serta `frontend/tests/offlineSync.test.mjs`; kode simpan nota baru kini mempertahankan antrean saat HTTP `401`. Uji Android tiga nota dan konsistensi stok dikonfirmasi operator (pengujian tidak diulang dalam pembaruan ini). |
| FR-09 | Server dan database stok online | Wajib (Proyek) | **Implemented** | Migration `001`–`014` tersedia: data bisnis, akun/sesi, settings chatbot, RLS, OTP email, dan metode QRIS pada 014. Baseline QA terdokumentasi sampai 013; migrasi database utama tidak diperiksa. |
| FR-10 | Balasan WhatsApp dasar | Wajib (Proyek) | **Partially Implemented** | Respons sapaan, panduan format pemesanan, dan fallback sudah tersedia di AI Service dan gateway webhook Express (`GET/POST /api/chatbot/webhook` untuk Meta Cloud API dengan `X-Hub-Signature-256`, simulator, serta outbox `webhook_deliveries`). Baileys juga tersedia. Kemampuan menerima dan membalas pesan telah dikonfirmasi operator di lokal dan sempat berhasil di Railway; status parsial hanya karena stabilitas koneksi Railway (`401 device_removed`) belum tuntas. |
| FR-11 | Chatbot WhatsApp harga & stok | Wajib (Proyek) | **Partially Implemented** | Backend Express membaca produk aktif PostgreSQL secara *read-only* (`BR-08`), menyisipkan toggle `auto_reply_stock_enabled`, memanggil AI Service publik (`https://winsencoded-toko-indo-telur-ai.hf.space`), menyimpan hasil balasan di `webhook_deliveries` agar retry pending tidak memanggil ulang AI, dan memakai lease PostgreSQL untuk mencegah record `processing` macet. AI stale tanpa balasan dilepas untuk redelivery Meta; outbound stale dengan balasan tersimpan menjadi `unknown` tanpa resend otomatis dan wajib konfirmasi operator untuk retry. Endpoint administrasi memakai Admin API Key, sedangkan Meta memakai verifikasi token/HMAC publik; simulator ditolak di production. Bot telah membalas pesan live menurut operator; penerimaan setiap kasus intent/harga/stok belum dicatat terpisah. Status parsial mencerminkan stabilitas Railway yang belum tuntas, bukan ketiadaan fungsi balasan. Timeout outbound tetap ambigu dan tidak boleh otomatis dikirim ulang jika status unknown. |
| FR-12 | Pengujian dan perbaikan | Wajib (Proyek) | **Implemented** | Baseline QA Fase 1.1 lulus, AI 95/95. Suite relevan Fase 2 dan lepas email lulus; frontend 7/7, lint 5 warning lama, build lulus. Uji manual Gmail dan Android kemudian dikonfirmasi operator; regresi menyeluruh pada revisi terbaru belum dijalankan ulang. |
| FR-13 | Demonstrasi dan feedback UMKM | Wajib (Proyek) | **Unverified** | Alur demo lokal kasir dan simulator AI telah siap; pengujian lapangan bersama pemilik UMKM dan feedback formal belum terdokumentasi. |
| FR-14 | UI status aksi & panduan | Wajib (Main Quest, FS) | **Implemented** | Antarmuka kasir dilengkapi banner status sinkronisasi, indikator loading/proses, pesan error validasi yang jelas, serta status online/offline. |
| FR-15 | Website web publik | Wajib (Main Quest, FS) | **Implemented** | URL Railway dilaporkan aktif oleh operator dan tercantum di [panduan APK](./docs/apk-lokal.md): <https://toko-indo-telur-production-4d7958a0.up.railway.app/>. AI Service: https://winsencoded-toko-indo-telur-ai.hf.space. Smoke test hosting independen belum diulang dalam pembaruan ini. |
| FR-16 | Berbagi nota digital gambar/PDF | Wajib (Use Case) | **Implemented** | `receiptPdf.js` menghasilkan PDF nota menggunakan jsPDF; UI mendukung berbagi file melalui Web Share API/Capacitor dengan fallback unduh PDF. PNG/JPG tidak tersedia; PDF memenuhi opsi gambar/PDF. Verifikasi berkas aktual di perangkat untuk TC-14 masih perlu dicatat. |
| FR-17 | Ekspor riwayat nota CSV | Tambahan (Proyek) | **Implemented** | Tombol "Ekspor CSV" pada menu riwayat nota menghasilkan file `riwayat-nota.csv` yang dapat dibuka di Microsoft Excel atau Google Sheets. |
| FR-18 | Pencatatan pembayaran receipt | Tambahan (Proyek) | **Implemented** | `PATCH /api/dashboard/receipts/:number/payment` menerima `cash`, `transfer`, atau `qris` hanya setelah receipt `delivered`. Pembayaran ulang dengan metode sama idempoten; metode berbeda dan status `partial` ditolak. Pencatatan pembayaran manual/offline, bukan pemrosesan pembayaran online. |
| FR-19 | Autentikasi dan pengelolaan akun | Tambahan (Proyek) | **Implemented** | Login username/password, sesi HttpOnly 7 hari, CLI akun awal, tambah/verifikasi/ganti/lepas email pemulihan, serta reset OTP email. Akun lama tetap login tanpa email; tidak ada registrasi mandiri/RBAC. Automated test PASS pada QA sebelumnya; alur Gmail verifikasi/reset/lepas email dikonfirmasi operator. Delivery Brevo hosting belum diverifikasi ulang. |
| FR-20 | Pencatatan dan ringkasan pemasukan | Tambahan (Proyek) | **Implemented** | Menu Catatan keuangan menampilkan pemasukan dari receipt `paid` dan pemasukan manual (`POST /api/dashboard/income`, `DELETE /api/dashboard/income/:id`), filter bulan/tahun, ringkasan total/jumlah/rata-rata, ekspor CSV, serta backup/restore `incomeEntries` (teruji di `test:dashboard`). Terbatas pada pencatatan pemasukan sederhana, bukan akuntansi lengkap atau laba-rugi. |

**Kelengkapan:** FR-01 s.d. FR-20 mencakup seluruh fitur kasir, stok, server, autentikasi, pemasukan sederhana, chatbot, operasional uji/demo, berbagi nota, dan CSV. Persyaratan DS/AI dijabarkan terpisah pada §8 agar tidak tertukar dengan fungsi aplikasi pelanggan.

**Ringkasan status (18 Desember 2026):** 17/20 FR berstatus Implemented, 2/20 Partially Implemented (FR-10/11; bot sudah dapat membalas, stabilitas Railway tertunda), dan 1/20 Unverified (FR-13). Status implementasi tidak sama dengan persentase pengujian atau kesiapan produksi.

### 5.2 Yang tidak dikerjakan

- Sinkronisasi **antar-HP secara real-time** (berbeda dari mengirim transaksi offline ke server saat online).
- Chatbot yang mengubah stok atau melakukan pembayaran.
- Dukungan printer selain printer milik toko atau konfigurasi printer lanjutan.
- Sistem keuangan lengkap (pencatatan pengeluaran, laporan laba-rugi, jurnal akuntansi, neraca, atau rekonsiliasi) — berbeda dari catatan pemasukan sederhana yang sudah tersedia.
- Pemrosesan pembayaran digital melalui payment gateway (Tunai/Transfer/QRIS hanya dicatat manual setelah pembayaran di luar aplikasi).
- Ekspor PNG/JPG terpisah tidak tersedia; format PDF memenuhi opsi gambar/PDF dalam FR-16. Jika UMKM memerlukan keduanya, konfirmasi perubahan requirement terlebih dahulu.
- Penerapan produksi otomatis setelah demonstrasi.

## 6. Alur pengguna

### UF-01 — Pemilik membuat nota

1. Buka aplikasi kasir di HP.
2. Pilih produk dan masukkan kuantitas; aplikasi menampilkan harga, stok lokal, dan total.
3. Validasi bahwa jumlah positif, produk sah, dan stok memadai.
4. Simpan nota; sistem mencatat snapshot item/harga transaksi dan mengurangi stok lokal.
5. Lihat nota pada riwayat.
6. Cetak ke printer thermal toko atau bagikan nota digital.
7. Jika offline, transaksi berstatus menunggu sinkronisasi; ketika online, kirim ke server tanpa mencatat ganda.

**Kondisi gagal:** produk dihapus/invalid, kuantitas nol/huruf, stok tidak mencukupi, penyimpanan gagal, atau printer tak tersambung. Aplikasi harus menampilkan pesan yang jelas dan tidak kehilangan nota yang sudah disimpan.

### UF-02 — Pemulihan setelah perangkat rusak

1. Pemilik membuat file cadangan dari perangkat A.
2. Pemilik membuka aplikasi pada perangkat B.
3. Pilih file cadangan; aplikasi memvalidasi struktur dan versi data.
4. Setelah dikonfirmasi, aplikasi memulihkan produk, stok, dan nota.
5. Verifikasi jumlah entri serta beberapa sampel sebelum melanjutkan transaksi.

**Kondisi gagal:** file rusak, format salah atau impor terputus → data yang ada tetap utuh.

### UF-03 — Chatbot menerima pesan uji

1. Pesan masuk ke **nomor WhatsApp uji** melalui mekanisme integrasi yang diizinkan.
2. Pesan diteruskan ke backend dan API AI untuk mendeteksi maksud (sapaan, format pemesanan, pertanyaan stok/harga, lain-lain).
3. Untuk harga/stok, backend mengambil data **server**, bukan mengandalkan angka stok di HP yang belum sinkron.
4. Fitur generatif dapat menyusun saran jawaban dari API proprietary; aturan validasi memastikan harga/stok tetap berdasarkan database.
5. Bot mengirim respons atau pesan fallback yang aman jika input tidak dikenal, data tak mutakhir, atau layanan gagal.

**Aturan penting:** chatbot bersifat **read-only** terhadap stok dan transaksi; bila data server mungkin tertinggal, jelaskan bahwa ketersediaan merupakan perkiraan dan perlu konfirmasi pemilik.

## 7. Aturan bisnis (BR)

| ID | Aturan | Rasional / uji |
| --- | --- | --- |
| BR-01 | Jumlah item harus bilangan positif; harga tidak boleh negatif | Hindari nota tidak valid |
| BR-02 | Nilai item pada nota memakai snapshot nama/harga saat transaksi | Perubahan harga produk tidak mengubah nota historis |
| BR-03 | Stok lokal berkurang setelah penyimpanan transaksi yang berhasil | Hindari stok terpotong jika nota gagal disimpan |
| BR-04 | Penjualan melebihi stok terpantau memunculkan peringatan dan tidak disimpan sebagai transaksi normal | Hindari stok negatif tak disengaja |
| BR-05 | Setiap nota memiliki pengenal unik yang stabil untuk retry | Menjamin idempotensi sinkronisasi |
| BR-06 | Server menurunkan pergerakan stok dari transaksi diterima; jangan menimpa angka stok tanpa aturan konflik | Hindari selisih antara kasir dan chatbot |
| BR-07 | Nota offline disimpan dan diberi status sinkronisasi | Pemilik memahami data belum terkirim ke server |
| BR-08 | Bot membaca harga/stok hanya melalui backend dan tidak mengubah keduanya | Pembatasan peran chatbot |
| BR-09 | Data pelanggan nyata dan isi chat asli tidak digunakan dalam pengembangan tanpa izin eksplisit | Privasi UMKM dan pelanggan |
| BR-10 | Fallback cetak berupa aplikasi pendamping atau berkas gambar/PDF | Kompatibilitas Bluetooth Android tidak dijamin |
| BR-11 | Pembayaran hanya dapat dicatat untuk receipt `delivered` dan `unpaid`; metode yang didukung adalah `cash`, `transfer`, dan `qris` | Mencegah perubahan state pembayaran sebelum barang diantar |
| BR-12 | Retry pembayaran dengan metode yang sama mengembalikan hasil yang sudah tercatat tanpa mengubah metode atau `paid_at`; metode berbeda ditolak | Menjamin retry jaringan tidak mengubah catatan pembayaran |

## 8. Persyaratan Data Science dan Gen AI (Main Quest)

### 8.1 Data Science — DS-01 s.d. DS-04

| ID | Deliverable | Kriteria penerimaan |
| --- | --- | --- |
| DS-01 | Business questions | Rumuskan pertanyaan terkait proses pesanan, produk, dan penjualan serta peran data pada solusi. |
| DS-02 | Data wrangling dan validasi | Bersihkan format, nilai hilang/invalid, dan duplikasi; catat sumber, asumsi, dan batasan data dummy. |
| DS-03 | Analisis dan rekomendasi | Hasil analisis menjawab pertanyaan bisnis, perhitungannya diperiksa, dan rekomendasinya bisa dipahami UMKM. |
| DS-04 | Dataset untuk FS/AE | Sediakan tabel produk/harga/stok contoh, transaksi/pesan uji tanpa identitas, serta data dictionary; bagi data latih dan uji bila model membutuhkan pelatihan. |

**Sumber data:** daftar produk dan contoh nota yang diizinkan pemilik; selebihnya data sintetis/dummy. Tanpa akses ke chat dan nomor telepon pelanggan asli. Temuan dari data dummy tidak boleh diklaim mewakili kinerja bisnis nyata.

### 8.2 Gen AI — AI-01 s.d. AI-04

| ID | Deliverable | Kriteria penerimaan |
| --- | --- | --- |
| AI-01 | Model klasifikasi maksud pesan | Definisi kelas jelas; preprocessing terdokumentasi; pelatihan hanya memakai train set dan evaluasi pada test set terpisah. |
| AI-02 | Saran balasan generatif | Memanggil API proprietary dari server; hasil relevan dan tidak digunakan untuk mengarang harga/stok. |
| AI-03 | Perbandingan model/konfigurasi | Bandingkan minimal dua model/konfigurasi dengan **data evaluasi dan metrik yang sama**; tulis alasan pemilihan. |
| AI-04 | REST API model online | Model dapat diakses backend melalui **FastAPI atau Flask** di endpoint daring; validasi input/error diuji. |

**Dokumentasi wajib di README proyek:** rumusan masalah, sumber dan hak penggunaan dataset, preprocessing, model yang digunakan/dilatih, penyedia API proprietary, library/dependensi, konfigurasi percobaan, tabel hasil evaluasi dan keputusan pemilihan kini terdokumentasi di `README.md` dan `ai-service/README.md` berdasarkan `ai-service/artifacts/evaluation_report.json` (`tfidf_linear_svc`, Accuracy `0.9583`, Macro-F1 `0.9599` pada 48 sampel uji dataset dummy handoff DS; tidak dibandingkan langsung dengan baseline DS `0.86` dan bukan klaim performa produksi).

**Metrik yang diusulkan (perlu disepakati sebelum uji):** accuracy dan macro-F1 untuk intent classifier; penilaian relevansi/ketepatan fakta untuk saran jawaban. Ini merupakan **usulan teknis**, bukan hasil atau syarat metrik numerik dari dokumen sumber.

## 9. Non-functional requirements (NFR)

| ID | Persyaratan | Kriteria uji |
| --- | --- | --- |
| NFR-01 | Responsif di browser Android | Layar kasir dan nota dapat digunakan pada HP saat uji demo. |
| NFR-02 | Persistensi offline | Nota dan stok lokal tetap ada setelah browser ditutup lalu dibuka kembali. |
| NFR-03 | Ketahanan sinkronisasi | Retry/putus koneksi tidak menghilangkan atau menggandakan transaksi. |
| NFR-04 | Keamanan data & kunci | Kunci API dan webhook berada di server, tidak masuk GitHub atau bundle frontend. |
| NFR-05 | Privasi dan minimisasi data | Pengujian memakai data dummy/diizinkan; tidak menyalin nomor dan percakapan pelanggan asli. |
| NFR-06 | Ketahanan impor | File backup yang invalid gagal aman tanpa merusak data eksisting. |
| NFR-07 | Keterbacaan cetak | Nota 58 mm untuk 1 dan 10 item terbaca pada printer toko yang diuji. |
| NFR-08 | Transparansi status | Loading/sukses/gagal serta status sinkronisasi tampil jelas. |
| NFR-09 | Dokumentasi | README, panduan, skema data, hasil evaluasi model dan hasil pengujian tersedia setelah pengembangan. |
| NFR-10 | Deployment demo | Website publik dan REST API AI dapat diakses untuk uji; URL ditambahkan setelah aktif. |

**Belum disepakati:** SLA/uptime, angka batas latensi, target throughput, kebijakan retensi data produksi, dan dukungan lintas versi Android. Tidak ditetapkan angka spekulatif di PRD ini.

## 10. Rancangan teknis dan baseline implementasi

### 10.1 Komponen

- **Frontend:** React (`AuthGate.jsx`, `ReceiptPage.jsx`, `DashboardProfile.jsx`, `dashboardApi.js`, `offlineCatalog.js`, `service-worker.js`) untuk login/pemulihan akun, kasir, produk, riwayat, stok, catatan pemasukan sederhana, cetak 58 mm, ekspor CSV, backup/restore, dan status sinkronisasi.
- **Penyimpanan lokal:** Service Worker untuk app shell, IndexedDB untuk katalog produk/pelanggan/satuan terakhir, serta `localStorage` untuk antrean transaksi offline dan cache akun lokal.
- **Backend aplikasi:** Node.js + Express. Menyediakan modul autentikasi (`auth.js`, `auth.routes.js`), Product API (`/api/products`), Dashboard API (`/api/dashboard` termasuk pemasukan manual, pembayaran, & backup/restore), serta integrasi Chatbot & Webhook WhatsApp (`/api/chatbot/*`).
- **Database server:** PostgreSQL melalui driver `pg`. Migration `001`–`014` dan mekanisme pencatatan migration (`schema_migrations`) tersedia untuk penyimpanan produk, satuan, pelanggan, stok, transaksi, pembayaran, sinkronisasi online, akun pengguna, sesi, kode OTP reset password/verifikasi email, settings chatbot, pemasukan manual, serta outbox delivery webhook (`webhook_deliveries`) dengan lease recovery.
- **Layanan AI:** FastAPI (`ai-service/`) dengan model klasifikasi `tfidf_linear_svc` dan Google Gemini API (`gemini-3.5-flash-lite`), telah dideploy publik di `https://winsencoded-toko-indo-telur-ai.hf.space`.
- **WhatsApp:** Gateway webhook Meta WhatsApp Cloud API (`X-Hub-Signature-256`) tersedia di Backend Express dengan outbox persisten `webhook_deliveries` (`pending`, `processing`, `sent`, `failed`, `unknown`), outbound Meta Graph API, serta mode simulator cadangan; pengujian nomor uji live bergantung kredensial Meta dan ketentuan platform.
- **Data Science:** Python/Pandas untuk olah data, analisis, validasi, dan dataset contoh.

### 10.2 Baseline skema database (sudah diimplementasikan)

| Entitas | Field utama | Catatan |
| --- | --- | --- |
| `products` | id, sku, name, description, price, stock, unit, is_active | Harga saat ini; soft delete memakai `is_active`. |
| `transactions` | id, client_transaction_id, invoice_number, transaction_date, total_amount, payment_method, payment_status, paid_at | UUID perangkat dan nomor nota unik; payment method nullable untuk receipt `unpaid`. |
| `transaction_items` | transaction_id, product_id, product_name_snapshot, unit_snapshot, quantity, unit_price, subtotal | Snapshot memastikan nota lama tidak berubah. |
| `stock_movements` | product_id, transaction_id, movement_type, quantity_change, stock_before, stock_after | Audit immutable; trigger mengubah stok secara atomik dan mencegah nilai negatif. |
| `sync_records` | client_transaction_id, device_id, server_transaction_id, status, error_message | Gate idempotency untuk retry transaksi offline. |
| `webhook_deliveries` | provider, external_message_id, recipient_hash, reply_text, processing_status, delivery_status, failure_kind, outbound_message_id, attempt_count | Outbox & deduplikasi persisten (`UNIQUE(provider, external_message_id)`): mencegah AI dipanggil ulang saat retry dan menjaga status `sent` / `unknown` dari pengiriman ulang otomatis. |
| `product_units` | name | Master satuan produk tambahan (unik secara *case-insensitive*) untuk dropdown dashboard. |
| `users` | id, username, display_name, password_hash, phone, email, email_verified_at | Email nullable, trim/lowercase, indeks unik lower(email); hanya email terverifikasi dipakai reset. Telepon dipertahankan. |
| `user_sessions` | token_hash, user_id, expires_at | Hash SHA-256 token sesi cookie `HttpOnly` untuk autentikasi dashboard dan operasi tulis produk. |
| `password_reset_codes` | user_id, code_hash, attempts, expires_at, used_at | Kode OTP 6 digit yang di-hash (`scrypt`), sekali pakai, dengan batas 5 percobaan salah. |
| `email_verification_codes` | user_id, email, code_hash, attempts, created_at, expires_at, used_at | Alamat pending dan OTP scrypt verifikasi terpisah dari reset; RLS aktif. |
| `chatbot_settings` | auto_reply_stock_enabled | Pengaturan balasan stok persisten. |
| `income_entries` | id, entry_date, description, category, amount, created_by | Pemasukan manual di luar nota (mis. penjualan kardus bekas) untuk catatan pemasukan sederhana. |

Skema ini adalah baseline implementasi untuk MVP (9 tabel foundational yang dicek oleh `verify-database.js`, ditambah `product_units`, `users`, `user_sessions`, `password_reset_codes`, `income_entries`, dan `email_verification_codes`). Perubahan kompatibel ditambahkan melalui migration baru; jangan mengubah migration yang telah dijalankan. ERD, tipe data, constraint, indeks, dan kontrak idempotency dirinci dalam [Database Schema](./docs/database-schema.md).

### 10.3 Endpoint API Terverifikasi vs Rencana

#### A. Backend Express (Port 3000) — Terverifikasi di Kode

| Operasi | Endpoint Aktual | Status | Keterangan |
| --- | --- | :---: | --- |
| Health check | `GET /api/health` | **Implemented** | Memeriksa ketersediaan backend Express. |
| Database check | `GET /api/db-check` | **Implemented** | Memeriksa koneksi langsung ke PostgreSQL dan waktu server. |
| Login operator | `POST /api/auth/login` | **Implemented** | Publik; memvalidasi username & password, menerapkan batas 3 percobaan gagal (dihitung per username dan per perangkat/IP) lalu dikunci 10 menit, lalu mengatur cookie sesi `HttpOnly`. |
| Logout operator | `POST /api/auth/logout` | **Implemented** | Publik; menghapus hash sesi di `user_sessions` dan membersihkan cookie. |
| Minta OTP lupa password | `POST /api/auth/forgot` | **Implemented** | Publik; menerima email, memberi respons generik sebelum pencarian akun, lalu mencoba mengirim OTP hanya ke email terverifikasi. |
| Cek OTP lupa password | `POST /api/auth/reset/verify` | **Implemented** | Publik; memeriksa OTP tanpa menandainya terpakai agar form password baru baru muncul setelah kode benar; tebakan salah ikut batas 5 percobaan. |
| Reset password via OTP | `POST /api/auth/reset` | **Implemented** | Publik; memverifikasi OTP (maks. 5 percobaan, TTL 10 menit), mengganti password, dan mengakhiri semua sesi aktif. |
| Minta verifikasi email | `POST /api/auth/email/request` | **Implemented** | Sesi dan password saat ini; kirim OTP ke email baru. |
| Verifikasi email | `POST /api/auth/email/verify` | **Implemented** | Sesi dan OTP terikat akun/alamat; aktifkan email baru dan batalkan kode reset aktif. |
| Lepas email pemulihan | `DELETE /api/auth/email` | **Implemented** | Sesi dan currentPassword; kosongkan email/status verifikasi, batalkan OTP aktif, pertahankan akun/sesi. |
| Profil akun aktif | `GET /api/auth/me` | **Implemented** | Memerlukan sesi login; mengembalikan informasi akun operator aktif. |
| Ubah akun operator | `PUT /api/auth/account` | **Implemented** | Memerlukan sesi login; mengubah username, nama tampilan, dan nomor WhatsApp. |
| Ganti password | `PUT /api/auth/password` | **Implemented** | Memerlukan sesi login; memverifikasi password lama, mengganti hash, dan mengeluarkan sesi perangkat lain. |
| Daftar produk | `GET /api/products` | **Implemented** | Publik (*read-only* untuk katalog dan AI Service); mengambil seluruh produk master terurut nama dan ID. |
| Detail produk | `GET /api/products/:id` | **Implemented** | Publik; mengambil satu produk berdasarkan ID; validasi ID numerik. |
| Tambah produk | `POST /api/products` | **Implemented** | Memerlukan sesi login; menambah produk baru ke tabel `products` (stok default 0). |
| Ubah produk | `PUT /api/products/:id` | **Implemented** | Memerlukan sesi login; mengubah nama, harga, unit, sku, deskripsi, is_active. Stok tidak bisa diubah via endpoint ini. |
| Hapus produk | `DELETE /api/products/:id` | **Implemented** | Memerlukan sesi login; menghapus produk (ditolak 409 jika berelasi dengan transaksi/stok). |
| Dashboard snapshot | `GET /api/dashboard/` | **Implemented** | Memerlukan sesi login; mengambil agregat items, customers, receipts, productUnits, `incomeEntries`, dan settings. |
| Tambah pelanggan | `POST /api/dashboard/customers` | **Implemented** | Memerlukan sesi login; menambah pelanggan baru ke tabel `customers`. |
| Tambah produk dashboard | `POST /api/dashboard/products` | **Implemented** | Memerlukan sesi login; menambah produk dashboard sekaligus mencatat stok awal via `stock_movements`. |
| Ubah produk dashboard | `PUT /api/dashboard/products/:id` | **Implemented** | Memerlukan sesi login; mengubah produk & menyesuaikan stok via `stock_movements` (cek optimistic concurrency `expectedStock`). |
| Nonaktifkan produk | `DELETE /api/dashboard/products/:id` | **Implemented** | Memerlukan sesi login; soft delete produk dashboard (`is_active = false`). |
| Tambah satuan produk | `POST /api/dashboard/product-units` | **Implemented** | Memerlukan sesi login; menyimpan satuan tambahan pada `product_units`. |
| Simpan nota | `POST /api/dashboard/receipts` | **Implemented** | Memerlukan sesi login; menyimpan nota (`draft`/`ready`), snapshot item, potong stok jika `ready`, dan catat `sync_records`. |
| Edit nota draft | `PUT /api/dashboard/receipts/:number/draft` | **Implemented** | Memerlukan sesi login; memperbarui item dan status (`draft`/`ready`) hanya untuk nota berstatus `draft`; memotong stok satu kali jika diubah menjadi `ready`. |
| Ubah status nota | `PATCH /api/dashboard/receipts/:number/status` | **Implemented** | Memerlukan sesi login; mengubah status nota (`ready`, `delivered`); memotong stok jika beralih dari `draft` ke `ready`. |
| Catat pembayaran | `PATCH /api/dashboard/receipts/:number/payment` | **Implemented** | Memerlukan sesi login; mencatat `cash`, `transfer`, atau `qris` untuk nota `delivered` dan `unpaid` secara idempoten. |
| Catat pemasukan manual | `POST /api/dashboard/income` | **Implemented** | Memerlukan sesi login; mencatat pemasukan manual di luar nota ke `income_entries`. |
| Hapus pemasukan manual | `DELETE /api/dashboard/income/:id` | **Implemented** | Memerlukan sesi login; menghapus entri pemasukan manual berdasarkan ID. |
| Backup database | `POST /api/dashboard/backup` | **Implemented** | Memerlukan sesi login; mengunduh cadangan JSON v2 (`items`, `customers`, `receipts`, `productUnits`, `incomeEntries`, `settings`). |
| Restore database | `POST /api/dashboard/restore` | **Implemented** | Memerlukan sesi login; memulihkan data cadangan JSON v2 ke database kosong yang sudah dimigrasi. |
| Chatbot health | `GET /api/chatbot/health` | **Implemented** | Publik; memeriksa koneksi ke AI Service dan status konfigurasi non-rahasia. |
| Chatbot settings | `GET` & `PUT /api/chatbot/settings` | **Partially Implemented** | Dilindungi `CHATBOT_ADMIN_API_KEY`; mengatur toggle `auto_reply_stock_enabled` (persisten di PostgreSQL melalui migration 011). |
| Prediksi intent chatbot | `POST /api/chatbot/predict-intent` | **Implemented** | Publik; validasi input dan meneruskan klasifikasi intent ke AI Service. |
| Respons chatbot | `POST /api/chatbot/respond` | **Implemented** | Dilindungi `CHATBOT_ADMIN_API_KEY`; membaca produk aktif PostgreSQL secara *read-only*, memanggil AI Service, serta menyediakan fallback darurat backend. |
| Daftar & detail delivery | `GET /api/chatbot/deliveries` & `/:id` | **Implemented** | Dilindungi `CHATBOT_ADMIN_API_KEY`; menginspeksi status delivery webhook persisten (`pending`, `processing`, `sent`, `failed`, `unknown`) tanpa nomor HP mentah. |
| Recovery lease delivery | `POST /api/chatbot/deliveries/recover-stale` | **Implemented** | Dilindungi `CHATBOT_ADMIN_API_KEY`; memeriksa maks. 200 lease stale tanpa resend otomatis. |
| Retry delivery terkontrol | `POST /api/chatbot/deliveries/:id/retry` | **Implemented** | Dilindungi `CHATBOT_ADMIN_API_KEY`; mengirim ulang balasan tersimpan tanpa memanggil AI; menolak `sent` (`409`) dan mewajibkan konfirmasi untuk `unknown`. |
| Webhook WhatsApp | `GET` & `POST /api/chatbot/webhook` | **Partially Implemented** | Verifikasi Meta (`hub.verify_token`), validasi `X-Hub-Signature-256`, outbox persisten `webhook_deliveries`, outbound Meta Graph API, serta simulator; hasil live Meta pada revisi ini belum diverifikasi ulang; provider Baileys terpisah sudah membalas menurut operator, tetapi stabilitas Railway tertunda. |

#### B. AI Service FastAPI (Port 8000 / Publik: `https://winsencoded-toko-indo-telur-ai.hf.space`) — Terverifikasi di Kode & Publik

| Operasi | Endpoint Aktual | Status | Keterangan |
| --- | --- | :---: | --- |
| Health check AI | `GET /ai/health` | **Implemented** | Status layanan, model loaded, status konfigurasi Gemini & auth. |
| Klasifikasi intent | `POST /ai/predict-intent` | **Implemented** | Memprediksi intent pesan (`sapaan`, `format_pesanan`, `cek_stok`, `cek_harga`, `lainnya`). |
| Saran balasan | `POST /ai/suggest-reply` | **Implemented** | Menghasilkan balasan generatif berbasis Gemini atau fallback aturan. |
| Simulator respons chatbot | `POST /ai/chatbot/respond` | **Implemented** | Alur lengkap respons chat (klasifikasi + katalog produk + balasan). |

#### C. Integrasi Eksternal

| Operasi | Jalur Integrasi | Status | Keterangan |
| --- | --- | :---: | --- |
| Webhook pesan WhatsApp | `GET/POST /api/chatbot/webhook` | **Partially Implemented** | Gateway webhook Meta Cloud API (`X-Hub-Signature-256`) beserta outbox `webhook_deliveries` dan outbound Meta Graph API sudah diimplementasikan dan teruji mock/simulator; kemampuan balas live melalui Baileys dilaporkan berhasil, tetapi stabilitas Railway belum tuntas; bukti live Meta terpisah belum diperiksa ulang, dan pada timeout outbound provider tidak menjamin idempotensi penuh (`unknown`). |

## 11. Rencana pengujian dan acceptance scenarios

| ID | Skenario | Hasil yang diharapkan |
| --- | --- | --- |
| TC-01 | Harga Rp20.000 × 3 item, lalu input kosong/nol/huruf | Total Rp60.000 tersimpan; input invalid ditolak. |
| TC-02 | Ubah harga produk lalu cek nota historis | Nota baru memakai harga terbaru; nota lama tetap sama. |
| TC-03 | Stok 10, jual 3, lalu coba jual 20 | Stok menjadi 7; permintaan berlebih mendapat peringatan. |
| TC-04 | Buat tiga nota offline lalu sambungkan internet; putus koneksi saat retry | Ketiganya muncul tepat sekali di server dan stok konsisten. |
| TC-05 | Cetak nota 1 dan 10 item; matikan printer | Cetak terbaca di 58 mm; kegagalan menampilkan pesan dan nota tidak hilang. |
| TC-06 | Backup di HP A, restore di HP B; ulangi dengan berkas rusak | Data pulih setara; file invalid ditolak tanpa kerusakan. |
| TC-07 | Pesan “halo”, “mau pesan”, pesan tak dikenali | Sapaan, format pemesanan, dan fallback sesuai kebutuhan. |
| TC-08 | Pesan “stok telur ada?”, “harga gula berapa?”, salah ketik dan produk tidak ada | Jawaban sesuai data server; kesalahan/produk tak dikenal ditangani sopan. |
| TC-09 | Evaluasi dua model/config menggunakan data dan metrik sama | Tabel perbandingan dan alasan pilihan model terdokumentasi. |
| TC-10 | Panggil REST API AI dengan input valid/invalid dan saat layanan generatif gagal | Respons terstruktur; kesalahan ditangani aman dan dapat ditelusuri. |
| TC-11 | Akses URL web melalui browser HP; coba loading, error, success | Website dapat dibuka dan status antarmuka mudah dipahami. |
| TC-12 | Periksa dataset DS untuk kosong, duplikat, tipe/format, dan perhitungan sampel | Data bersih, sumber/asumsi tercatat, temuan dapat diverifikasi. |
| TC-13 | Unduh CSV transaksi | Berkas terbuka dengan tanggal, item/nominal sesuai riwayat. |
| TC-14 | Bagikan gambar/PDF nota | Isi sama dengan nota yang tersimpan. |
| TC-15 | Minta pemilik mencoba alur lengkap saat demo | Feedback, kendala, dan tindakan lanjut dicatat. |

**Pelacakan:** catat input, expected, actual, pass/fail, bug, PIC, tanggal retest melalui GitHub Issues/project board dan lembar hasil uji. Hasil historis dan konfirmasi operator tercatat di bawah; status yang belum diverifikasi tetap memerlukan bukti uji.

**Hasil pengujian database awal (21 November 2026):** migration diterapkan dan dapat dijalankan ulang tanpa duplikasi; lima tabel aplikasi dan lima foreign key terdeteksi; harga negatif, stok negatif, kuantitas nol, dan penjualan yang menghasilkan stok negatif ditolak. Pengujian menggunakan transaksi yang di-rollback sehingga tidak meninggalkan data dummy. Skenario lain pada tabel ini masih merupakan rencana pengujian.

**Hasil pengujian Product API awal (21 November 2026):** endpoint daftar/detail, produk tidak ditemukan, ID tidak valid, pembuatan valid, harga negatif, SKU duplikat, pembaruan, larangan perubahan stok langsung, penghapusan aman, dan konflik penghapusan produk berelasi telah diuji dengan hasil sesuai status HTTP yang diharapkan. Data uji dibersihkan setelah pengujian.

**Hasil pengujian integrasi lanjutan (2 Desember 2026):** `npm run migrate`, `npm run db:verify`, `npm run test:products`, `npm run test:dashboard` (termasuk pembayaran `cash`/`transfer` & backup/restore), `npm run test:chatbot` (mock AI, mock Meta Graph API, skema PostgreSQL terisolasi, verifikasi `X-Hub-Signature-256`, serta delivery status/retry/timeout `unknown`), dan `node scripts/test-chatbot-api.js --live` (terhadap AI Service publik di Hugging Face Spaces) telah lulus. Pengujian WhatsApp outbound live ke nomor uji nyata, printer fisik Bluetooth Iware ZJ-5809, dan antarmuka pembayaran di frontend masih belum dijalankan/terintegrasi.

**Hasil pengujian offline & sinkronisasi (7 Desember 2026):** `npm.cmd run test:dashboard` pada skema PostgreSQL terisolasi memverifikasi transaksi online, penolakan/rollback stok kurang tanpa sisa `sync_records`, retry `clientId` yang sama, dua request sinkronisasi `ready` bersamaan (`Promise.all`) tanpa duplikasi transaksi/stok, konsistensi snapshot setelah muat ulang, serta pemasukan manual (`POST /income`, `DELETE /income/:id`, dan backup/restore `incomeEntries`). Di `frontend/`, `npm.cmd test` (`tests/offlineSync.test.mjs`) memverifikasi persistensi antrean `localStorage` lintas reopen, konsistensi `clientId`, penyimpanan aman saat error jaringan/timeout/`5xx`, penanganan HTTP `401` pada `syncQueuedReceipts` agar tetap `pending`, penandaan status `failed` pada konflik bisnis (`409`), pemisahan auto-sync (`pending`) vs manual sync (`pending` + `failed`), lock single-flight untuk mencegah pengiriman ganda bersamaan, dan tidak mengirim ulang nota yang sudah tersinkron. Uji cetak fisik nota 58 mm pada printer Bluetooth **Iware ZJ-5809** telah dicoba langsung dan berhasil; pengujian manual E2E mode offline pada browser HP Android dengan jaringan putus-nyambung masih perlu dijalankan.

**Hasil pengujian selama sinkronisasi dokumentasi (8 Desember 2026):**
- **Dijalankan & lulus pada 8 Desember 2026:**
  - `backend/`: `npm.cmd run db:verify` (8 tabel foundational, 6 FK, constraint & rollback), `npm.cmd run test:auth` (login valid/tidak valid, proteksi dashboard & tulis produk, sesi/kedaluwarsa/logout, ubah akun, ganti password, OTP WhatsApp (kanal sebelum Fase 2) dengan sender mock, batas 5 percobaan salah, & kode kedaluwarsa), `npm.cmd run test:dashboard` (termasuk pemasukan manual & backup/restore `incomeEntries`), dan `npm.cmd run test:chatbot` (mock AI/Meta, HMAC signature, lease recovery, retry/outbox).
  - `frontend/`: `npm.cmd test` (7/7 lulus), `npm.cmd run lint` (0 error, 4 warning), dan `npm.cmd run build` (berhasil).
- **Gagal pada environment 8 Desember 2026; terselesaikan pada QA Fase 1.1:** `backend/` `npm.cmd run test:products` gagal karena database PostgreSQL lokal belum menerapkan migration `008` (`relation "users" does not exist`); perlu menjalankan `npm.cmd run migrate` pada database lokal sebelum menjalankan ulang suite tersebut.
- **Tercatat di dokumentasi sebelumnya (belum dijalankan ulang pada 8 Desember 2026):** `ai-service/` `pytest -v` tercatat **93/93 test lulus** pada 7 Desember 2026 (`pytest` / `.venv` tidak tersedia pada environment laporan 8 Desember 2026), serta `node scripts/test-chatbot-api.js --live` tercatat lulus pada 2 Desember 2026.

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

**Pembaruan status — 18 Desember 2026:** Temuan historis antrean nota hilang saat HTTP `401` sudah diperbaiki di `ReceiptPage.jsx`: penyimpanan mengembalikan kontrol tanpa menghapus antrean. Bukti pemeriksaan kode bukan pengujian ulang.

| Lingkup | Status | Sumber bukti / batasan |
|---|---|---|
| FR-05/08, TC-04 | PASS dilaporkan operator | Login online, mode offline, buat tiga nota, restart aplikasi, reconnect, tanpa duplikasi dan stok konsisten. Tidak ada eksekusi ulang oleh penyusun dokumentasi. |
| FR-15, TC-11 | Implementasi dilaporkan; smoke test belum diulang | URL Railway pada panduan APK dan konfirmasi operator. |
| FR-16, TC-14 | Implemented; uji perangkat belum dicatat | Pemeriksaan kode jsPDF, Web Share/Capacitor, fallback unduh. |
| FR-18 | Implemented | Migration 014 dan API mendukung pencatatan QRIS, Tunai, Transfer; tidak ada gateway. |
| FR-19 | PASS manual dilaporkan (Gmail) | Verifikasi OTP, reset, login password baru, password lama ditolak, lepas email dan reset dengan email lama ditolak. Brevo live lokal pernah memperoleh HTTP 201; itu bukan bukti inbox. |
| FR-10/11 | Balasan berhasil dilaporkan; stabilitas PARTIAL | Lokal membalas; Railway sempat membalas lalu `401 device_removed`. Pemicu tidak diketahui; investigasi dan perbaikan deployment ditunda. |
| FR-13 | NOT VERIFIED | Demo/feedback formal UMKM belum tercatat. |

Tidak ada suite, akses production, pairing atau deployment baru dalam pembaruan dokumen ini.

## 12. Roadmap dan pembagian pekerjaan

| Pekan | Full-Stack (Naufal, Ikhwan, Ridwan) | Data Science (Ridwanansyah, Jovan) | Gen AI (Winsen) |
| --- | --- | --- | --- |
| 1 | Wireframe, React dasar, CRUD produk, nota/riwayat, uji awal printer | Pertanyaan bisnis, data contoh, data dictionary, validasi awal | Rumusan intent, format dataset, preprocessing awal |
| 2 | Stok, kasir offline, backup, backend/database, uji fitur | Data wrangling, analisis, rekomendasi awal, dataset bagi AI | Latih dua model/config, integrasi API generatif, rancangan REST API |
| 3 | Sinkronisasi, cetak/bagikan nota, status aksi, integrasi chatbot | Validasi hasil, serahkan data/artefak final | Bandingkan model, REST API online, chatbot nomor uji |
| 4 | E2E testing, bug fixing, URL publik, panduan dan demo | Pemeriksaan ulang kualitas analisis, dokumentasi | Pengujian layanan AI, laporan evaluasi, README AI |

Target alur utama terintegrasi adalah **akhir pekan ketiga**. Pekan keempat dipakai untuk hardening, pengujian, perbaikan, dokumentasi dan feedback. Tanggal pelaksanaan resmi **belum dilengkapi** dalam Project Plan.

Prioritas lanjutan: regresi fitur inti dan bug fixing, smoke test URL Railway, verifikasi berbagi PDF, demo dan feedback UMKM, kemudian audit keamanan akhir. Investigasi stabilitas chatbot Railway ditunda sesuai keputusan operator; kemampuan balasan sudah tersedia.

## 13. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi / fallback |
| --- | --- | --- |
| Web–printer Bluetooth tidak kompatibel | Cetak terhambat | Uji pada pekan 1; aplikasi cetak pendamping atau bagikan PDF/gambar. |
| Data browser terhapus/perangkat rusak | Kehilangan nota dan stok | Backup/restore file, gunakan salinan server yang sudah sinkron. |
| Server stok tertinggal transaksi offline | Jawaban chatbot tidak akurat | Tandai stok perkiraan; pemilik dapat menonaktifkan auto-reply stok. |
| Retry sinkronisasi menggandakan transaksi | Nota dan stok ganda | ID unik nota dan proses idempoten, uji putus koneksi. |
| Dataset terbatas/dummy | Analisis/model tidak representatif | Dokumentasikan keterbatasan dan validasi hasil dengan pemilik. |
| Kuota/error proprietary AI | Balasan tidak tersedia | Timeout, penanganan error, template balasan aturan sederhana. |
| Koneksi WhatsApp Railway tidak stabil (`401 device_removed`) | Demo live Railway dapat terputus | Demo lokal/mock tersedia; kumpulkan bukti stabilitas sebelum menyatakan siap operasional. Pemicu pencabutan belum diketahui. |
| Cakupan terlalu besar untuk empat minggu | MVP terlambat | Uji per pekan, prioritaskan demo E2E, dokumentasikan status dan eskalasi. |
| Perluasan scope belum mendapat persetujuan | Ketidaksesuaian persyaratan use case | Konfirmasi tertulis ke PIC UMKM dan Tim Asah; jangan klaim sudah disetujui. |


