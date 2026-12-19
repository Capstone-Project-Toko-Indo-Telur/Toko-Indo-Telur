# Data Science — Toko Indo Telur

Bagian Data Science untuk Capstone Project Asah 2026 (Tim A26-CS201): dataset intent dummy untuk chatbot WhatsApp, data produk contoh, dataset transaksi dummy (90 hari), evaluasi baseline, analisis transaksi dengan artefak untuk tim, dan alur persiapan data untuk AI Service (`DS-01` s.d. `DS-04`).

> **Batasan Privasi & Data (`BR-09` & `NFR-05`):**
> Seluruh data di folder ini adalah **data sintetis/dummy**. Tidak ada nomor telepon, identitas pelanggan, maupun riwayat percakapan WhatsApp riil milik UMKM.
> **Penting:** Data penjualan riil Toko Indo Telur tidak tersedia. Dataset transaksi dibuat sebagai data dummy (bagian 3), sehingga analisis transaksi (bagian 10) berstatus demonstrasi metode dan bukan temuan tentang kondisi toko.

---

## 1. Masalah UMKM, Peran Data, dan Pertanyaan Bisnis

### 1.1 Masalah UMKM

Toko Indo Telur adalah usaha grosir sembako di Bontang. Pesanan pelanggan (umumnya pemilik toko sembako dan penjual eceran) masuk lewat WhatsApp dan diantar dalam 2 sampai 5 hari. Nota masih ditulis manual oleh satu orang. Saat chat pesanan ramai, sebagian chat terabaikan, dan nota baru dibuat mepet saat pengantaran sehingga pelanggan menunggu.

### 1.2 Peran Data dalam Solusi

| Bagian solusi                          | Peran data                                                               | Data yang dipakai                                 |
| -------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- |
| Balasan otomatis chatbot WhatsApp      | Melatih dan menguji klasifikasi maksud pesan (intent)                    | `dataset_intent_dummy.csv`                        |
| Cek stok dan harga lewat chatbot       | Memastikan produk yang disebut pelanggan dikenali sistem                 | `products_dummy.csv`, `dataset_intent_dummy.csv`  |
| Pembuatan nota dan pengaturan stok     | Memahami produk dan pola pesanan untuk prioritas fitur dan urutan produk | Dataset transaksi dummy (bagian 3)                |
| Status stok chatbot dan daftar restock | Menentukan produk yang menipis dan urutan belanja restock                | Dataset transaksi dummy dan artefak (bagian 10.6) |

### 1.3 Pertanyaan Bisnis

**Dijawab dengan data yang sudah ada:**

| No  | Pertanyaan                                                                                            | Masalah yang dituju    | Dijawab di                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Seberapa akurat klasifikasi intent membedakan 5 jenis pesan, dan kelas mana yang paling sering salah? | Chat terabaikan        | Bagian 7 (Hasil Evaluasi Baseline) [Notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6)         |
| 2   | Pola pesan apa yang paling sering salah diklasifikasikan, dan perbaikan dataset apa yang diperlukan?  | Chat terabaikan        | Bagian 7 (Analisis Kesalahan) dan bagian 9 [Notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6) |
| 3   | Apakah produk yang disebut di pesan sudah tercakup di daftar produk?                                  | Chatbot cek stok/harga | [Notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6)                                            |

**Dijawab dengan data transaksi dummy (notebook analisis):**

| No  | Pertanyaan                                                                                                                                                                                                                                    | Masalah yang dituju | Dijawab di                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 4   | Produk apa yang paling sering muncul di nota, dan apakah urutannya berubah jika dibandingkan antara transaksi 30 hari terakhir (non-draft) dengan total histori serta jumlah item per nota, lengkap dengan rata-rata item dan nilai per nota? | Nota manual lambat  | Bagian 10 dan [Notebook Colab](https://colab.research.google.com/drive/1uQjZY1bLC9DLVw-OhmIJXjpO8XYczkn9?usp=sharing) |
| 5   | Produk mana yang berisiko habis lebih dulu berdasarkan laju penjualan (sale dari nota valid) dan stok akhir, serta bagaimana prioritas restock-nya jika dikaitkan dengan frekuensi kemunculan di nota dan ambang interval restock toko?       | Stok tidak sinkron  | Bagian 10 dan [Notebook Colab](https://colab.research.google.com/drive/1uQjZY1bLC9DLVw-OhmIJXjpO8XYczkn9?usp=sharing) |

Karena data penjualan riil tidak tersedia, pertanyaan 4-5 dijawab dengan data transaksi dummy berlabel sebagai demonstrasi metode. Nilai utamanya adalah notebook, aturan, dan artefak yang dapat dipakai ulang pada data riil toko, bukan angka temuannya. Redaksi di atas adalah teks asli pertanyaan. Versi SMART lengkap (periode, metrik, dan keputusan operasional) ada di notebook. Pertanyaan 5 memakai `stock_movements_dummy.csv`.

---

## 2. Isi Folder & Struktur Data

| File                                       | Baris Data                                            | Deskripsi                                                                                                                             |
| ------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `data/dataset_intent_dummy.csv`            | 250 pesan dummy (50 baris per kelas intent)           | Dataset intent untuk pengujian dan evaluasi baseline chatbot                                                                          |
| `data/products_dummy.csv`                  | 45 produk                                             | Katalog produk (juga dasar dataset transaksi dummy)                                                                                   |
| `data/customers_dummy.csv`                 | 12 pelanggan fiktif                                   | Pelanggan untuk dataset transaksi dummy                                                                                               |
| `data/transactions_dummy.csv`              | 900 nota (849 non-draft)                              | Nota (satu baris per nota), 5 September sampai 3 Desember 2026                                                                        |
| `data/transaction_items_dummy.csv`         | 2.879 item                                            | Barang per nota (satu baris per item)                                                                                                 |
| `data/stock_movements_dummy.csv`           | 3.120 pergerakan (sale 2.710, restock 410)            | Pergerakan stok (restock dan penjualan), dibuat dari transaksi                                                                        |
| `evaluasi_intent.py`                       | Script Python standalone (tanpa dependensi eksternal) | Validasi kualitas dataset (`TC-12`) dan komparasi 2 baseline model (`TC-09`)                                                          |
| `generate_dataset_dummy.py`                | Script Python standalone (tanpa dependensi eksternal) | Pembuat lima tabel dataset transaksi dummy (90 hari) beserta pengecekan aturan skema                                                  |
| `notebooks/analisis_intent_produk.ipynb`   | Notebook Google Colab                                 | Dokumentasi pembuatan dataset intent, analisis pertanyaan bisnis 1-3, dan rekomendasi                                                 |
| `notebooks/analisis_toko_indo_telur.ipynb` | Notebook Google Colab                                 | Pertanyaan bisnis 4-5: wrangling (assessing dan cleaning), EDA, visualisasi, kesimpulan, rekomendasi bersyarat, dan artefak untuk tim |
| `artefak_tim/produk_urutan_halaman.csv`    | 45 produk                                             | Urutan produk yang diusulkan (bagian 10.6)                                                                                            |
| `artefak_tim/produk_prioritas_restock.csv` | 45 produk                                             | Prioritas restock, status stok chatbot, dan usulan jumlah pesan (bagian 10.6)                                                         |
| `artefak_tim/kamus_data.csv`               | 24 kolom                                              | Arti, satuan, dan tipe tiap kolom pada dua file artefak                                                                               |
| `artefak_tim/cara_pakai.md`                | Panduan singkat                                       | Siapa memakai file apa, di fitur mana, dan batasannya                                                                                 |
| `algoritma-urutan-produk-pelanggan.md`     | Dokumen aturan ranking                                | Aturan urutan produk dan pelanggan, pemecah seri, pemeriksaan pada data dummy, dan batasan aturan (mengikuti bagian 11)               |
| `hitung_ranking.py`                        | Script Python standalone tanpa dependensi eksternal   | Menghitung urutan produk dan pelanggan dari data dummy, dan mencocokkan urutan produk dengan artefak notebook (`--periksa-artefak`)   |

---

## 3. Sumber dan Cara Pembuatan Data

> Seluruh data di folder ini adalah **data dummy** buatan tim. Bukan data penjualan nyata Toko Indo Telur.

### 3.1 Dataset Transaksi yang Dibuat dengan `generate_dataset_dummy.py`

Lima file berikut dihasilkan oleh satu skrip, dan kolomnya mengikuti `docs/database-schema.md`, tanpa kolom tambahan:

| File                               | Isi                                              |
| ---------------------------------- | ------------------------------------------------ |
| `data/products_dummy.csv`          | Katalog produk (45)                              |
| `data/customers_dummy.csv`         | Pelanggan fiktif (12)                            |
| `data/transactions_dummy.csv`      | Nota (900: delivered 756, ready 93, draft 51)    |
| `data/transaction_items_dummy.csv` | Barang per nota (2.879)                          |
| `data/stock_movements_dummy.csv`   | Pergerakan stok (3.120: sale 2.710, restock 410) |

**Cara menjalankan** (Python 3, tanpa library tambahan, dari folder `data-science`):

```bash
python generate_dataset_dummy.py data
```

Seed acak 42, sehingga hasilnya selalu identik. Seluruh parameter ada di bagian `PARAMETER` pada skrip. Untuk memastikan berkas sama, cocokkan 16 karakter pertama hash SHA-256 (dengan versi Python yang sama):

| File                          | Ukuran (byte) | Hash SHA-256 (16 awal) |
| ----------------------------- | ------------: | ---------------------- |
| `customers_dummy.csv`         |           776 | `37844a303f7949b9`     |
| `products_dummy.csv`          |         5.973 | `9dd3256bd18e917c`     |
| `transactions_dummy.csv`      |       249.768 | `a76d443da766ec4a`     |
| `transaction_items_dummy.csv` |       176.191 | `70cda416dee8c968`     |
| `stock_movements_dummy.csv`   |       201.808 | `879b171ab238a169`     |

**Sumber dan asumsi**

| Aspek                         | Keterangan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daftar produk dan harga acuan | Dari contoh nota **pembelian** toko (nota kulakan, bukan nota penjualan). Pemilik sudah mengizinkan pemakaiannya                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Harga jual                    | Harga acuan ditambah margin acak 5-15% (asumsi tim, belum dikonfirmasi pemilik), dibulatkan ke Rp500                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Perubahan harga               | 2 produk naik 4% pada 20 Oktober 2026 08.00 WITA (memengaruhi 70 item)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Periode dan jumlah nota       | 5 September sampai 3 Desember 2026 (90 hari), 900 nota, jam 07.00-16.59 WITA                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Item per nota                 | 1 sampai 8 (rata-rata 3,20 pada seluruh 900 nota; 3,19 pada nota valid), tanpa produk ganda dalam satu nota                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Jumlah per item               | Acak, rentang bergantung satuan jual (karung 1-5, dus 1-10, pak 3-20, ball 1-3, rak 2-10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Popularitas produk            | Acak (sebaran lognormal), dengan dorongan 1,5 kali untuk kategori Beras, Gula, Minyak, Mi instan, dan Telur, ditambah tren per produk: bobot dikali `exp(tren x (posisi waktu - 0,5))` dengan tren acak Normal(0; 0,8), simetris dan tanpa produk atau kategori pilihan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Pelanggan                     | 12 pelanggan fiktif (nama, telepon, dan alamat karangan)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Status pemenuhan              | 756 delivered, 93 ready, 51 draft (peluang acak sekitar 85%, 10%, 5%)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Status bayar                  | Hanya nota delivered yang dibayar (483 paid, 40 partial, 233 unpaid), mengikuti alur pembayaran FS. Nota ready dan draft semuanya unpaid. Status partial hanya sebagai data historis tanpa `paid_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Stok                          | `stock_movements_dummy.csv` dibuat dari transaksi: stok awal minimal dua lot per produk pada 5 September 2026. Restock tiap produk berselang sekitar 7 hari (geser acak 1 hari) dengan fase awal acak 1-7 hari per produk, sehingga tidak serempak. Karena restock yang dilewati tidak dicatat, interval antar restock non-awal pada data bervariasi: median 8 hari, kuartil 7 sampai 14, minimum 5, maksimum 34 (bagian 10.3). Jumlah restock = kebutuhan satu interval x faktor pengaman acak 1,1-2,5, dikurangi stok yang masih ada, dibulatkan ke lot (karung 5, dus 10, pak 10, ball 5, rak 10); bila stok yang ada sudah cukup, restock pada jadwal itu dilewati dan tidak dicatat; restock terakhir juga dimensikan untuk satu interval penuh. Nota draft tidak memotong stok. `stock` pada produk = stok akhir. Jadwal, faktor, dan lot adalah asumsi tim |
| Pembuatan skrip               | Dibantu AI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Pola popularitas, jumlah per nota, komposisi status, dan lintasan stok adalah hasil **rancangan**, bukan temuan tentang toko.

**Keputusan rancangan generator dan alasannya.** Rancangan berikut dicatat pada bagian ini sebelum analisis atas dataset ini dijalankan, dipilih dengan alasan kewajaran data, dan tidak disetel ulang setelah melihat hasil analisis. Semuanya adalah asumsi tim, bukan temuan tentang toko. Parameter lain (seed, pelanggan, katalog, margin, item per nota, rentang jumlah, bobot status, pengecekan skema) ditetapkan tetap.

| Aspek rancangan                      | Keputusan                                                                                                                      | Alasan                                                                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rentang dan jumlah nota              | 90 hari (5 September sampai 3 Desember 2026), 900 nota; tanggal perubahan harga dan batas `paid_at` disesuaikan dengan rentang | Perbandingan "30 hari terakhir" dengan total histori hanya bermakna bila histori lebih panjang dari 30 hari                                                                                         |
| `products.created_at`                | Satu hari sebelum `START_DATE` pukul 08.00, dengan pengecekan bahwa transaksi pertama terjadi sesudahnya                       | Produk tidak boleh "dibuat" setelah terjual                                                                                                                                                         |
| Fase restock                         | Acak 1-7 hari per produk                                                                                                       | Restock tiap produk di toko nyata tidak serempak                                                                                                                                                    |
| Restock terakhir dan faktor pengaman | Restock terakhir untuk satu interval penuh; faktor pengaman acak 1,1-2,5                                                       | Stok pengaman beragam antar produk, sehingga status risiko tidak hanya ditentukan oleh fase siklus restock                                                                                          |
| Tren popularitas                     | Tren acak per produk (`TREND_SIGMA` = 0,8), simetris dan tanpa produk atau kategori pilihan                                    | Popularitas nyata naik dan turun seiring waktu; tren ini juga memungkinkan perbandingan 30 hari terhadap total histori menunjukkan pergeseran peringkat. Tren adalah asumsi rancangan, bukan temuan |

**Pengecekan otomatis.** Skrip berhenti dengan pesan galat bila ada aturan skema yang dilanggar: nomor nota dan SKU unik, `subtotal = quantity x unit_price`, `total_amount` sama dengan jumlah subtotal item, kategori sah, kunci tamu (`product_id`, `customer_id`, `transaction_id`) ada, quantity > 0, serta status bayar konsisten dengan metode bayar dan `paid_at`. Untuk pergerakan stok: stok tidak pernah negatif, `stock_after = stock_before + quantity_change`, `sale` hanya berasal dari nota ready/delivered, total `sale` per produk sama dengan total kuantitas item, dan stok akhir produk sama dengan pergerakan terakhirnya. Dijalankan dua kali menghasilkan berkas identik.

**Keterbatasan**

- Tidak ada data penjualan riil sebagai pembanding, sehingga pola pada data ini mencerminkan asumsi pembuatan dan perlu divalidasi dengan data toko sebelum dipakai untuk keputusan bisnis.
- Data stok dibuat tanpa kejadian stok habis (database melarang stok negatif; stok akhir produk minimal 5), sehingga lintasan stok adalah hasil rancangan dan analisis risiko stok berstatus demonstrasi metode. Status "habis" pada chatbot tidak teramati pada data ini.
- Restock dimensikan dengan mengetahui penjualan pada periodenya (pandangan ke depan), sehingga stok tidak pernah kurang dari penjualan.
- Tren popularitas adalah asumsi acak, bukan temuan tentang toko.
- Format angka, waktu, dan kunci JSON `customer_snapshot` mengikuti perkiraan dari skema dan perlu dicocokkan dengan ekspor dari FS.

### 3.2 Dataset Intent (`data/dataset_intent_dummy.csv`)

Dataset ini dibuat terpisah dari skrip di atas. Penjelasan lengkap cara pembuatannya ada di [notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6), bagian "Dokumentasi pembuatan data".

| Aspek                   | Keterangan                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| Isi                     | 250 pesan dummy, 5 kelas intent (50 per kelas)                                               |
| Pembuat dan metode      | Jovan Bagas Pangestu. Pesan disusun manual dengan bantuan AI, lalu diperiksa satu per satu   |
| Terinspirasi chat asli? | Tidak. Semua pesan karangan sendiri, tidak ada chat pelanggan asli yang dilihat atau dipakai |
| Penggunaan AI           | Dipakai sebagai asisten pada 25-26 November 2026. Prompt tidak disimpan di repository        |
| Penyaringan             | Dicek kosong, duplikat persis, dan label sah lewat `evaluasi_intent.py` (bagian 6)           |
| Data pribadi            | Tidak ada nomor telepon, identitas pelanggan, maupun riwayat chat asli                       |

---

## 4. Kelas Intent & Aturan Pelabelan

Dataset intent dikelompokkan ke dalam **5 kelas intent**:

| Kelas            | Definisi                                                                 | Contoh Pesan Dummy                                           |
| ---------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `sapaan`         | Salam pembuka saja tanpa isi pesanan/pertanyaan                          | `"halo"`, `"assalamualaikum kak"`, `"selamat pagi"`          |
| `format_pesanan` | Pesan berisi niat pesan atau rincian order (produk + jumlah)             | `"mau pesan telur 5 rak"`, `"cara order gimana?"`            |
| `cek_harga`      | Pertanyaan harga produk sembako                                          | `"harga gula 1 kg berapa"`, `"minyak 2 liter harganya brp"`  |
| `cek_stok`       | Pertanyaan ketersediaan stok barang                                      | `"stok telur ada kak"`, `"telur ayam ready gak?"`            |
| `lainnya`        | Di luar 4 kelas di atas (komplain, lokasi toko, lowongan, obrolan bebas) | `"lokasi toko di mana ya"`, `"ada lowongan kerja nggak kak"` |

**Aturan Pelabelan Intent:**
Pesan yang diawali salam tetapi memuat pesan inti dilabeli menurut intinya. Contoh:

- _"halo kak mau pesan telur 4 rak"_ → `format_pesanan` (bukan `sapaan`).
- _"halo kak toko buka jam berapa?"_ → `lainnya` (bukan `sapaan`).

---

## 5. Data Dictionary

### A. `data/dataset_intent_dummy.csv`

| Kolom    | Tipe   | Contoh Nilai         | Keterangan                                            |
| -------- | ------ | -------------------- | ----------------------------------------------------- |
| `text`   | string | `stok telur ada kak` | Teks pesan pelanggan dummy (huruf kecil).             |
| `intent` | string | `cek_stok`           | Label kelas intent, salah satu dari 5 kelas yang sah. |

### B. `data/products_dummy.csv` (mengikuti tabel `products` pada `docs/database-schema.md`)

| Kolom                      | Tipe          | Contoh Nilai                          | Keterangan                                                                |
| -------------------------- | ------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `id`                       | bigint        | `1`                                   | Kunci unik produk.                                                        |
| `sku`                      | string        | `GULA-KTM-25-KG-01`                   | Kode SKU unik.                                                            |
| `name`                     | string        | `Gula KTM 25 kg`                      | Nama produk.                                                              |
| `description`              | string        | `Data dummy`                          | Deskripsi.                                                                |
| `category`                 | string        | `Gula`                                | Salah satu: Telur, Beras, Minyak, Gula, Tepung, Mi instan, Kopi, Lainnya. |
| `price`                    | numeric(14,2) | `1041500.00`                          | Harga jual dummy terkini (Rupiah penuh).                                  |
| `stock`                    | numeric(14,3) | `11.000`                              | Stok akhir hasil `stock_movements_dummy.csv`.                             |
| `unit`                     | string        | `karung`, `dus`, `pak`, `ball`, `rak` | Satuan jual.                                                              |
| `is_active`                | boolean       | `true`                                | Status produk aktif.                                                      |
| `created_at`, `updated_at` | timestamp     | `2026-09-04 08:00:00+08`              | Waktu pembuatan dan pembaruan (WITA).                                     |

### C. `data/customers_dummy.csv`

| Kolom     | Tipe   | Contoh Nilai       | Keterangan            |
| --------- | ------ | ------------------ | --------------------- |
| `id`      | bigint | `1`                | Kunci unik pelanggan. |
| `name`    | string | `Toko Dummy 01`    | Nama fiktif.          |
| `owner`   | string | `Pemilik Dummy 01` | Nama pemilik fiktif.  |
| `phone`   | string | `0800-0000-0001`   | Nomor jelas palsu.    |
| `address` | string | `Area Dummy A`     | Alamat fiktif.        |

### D. `data/transactions_dummy.csv`

| Kolom                   | Tipe          | Contoh Nilai                     | Keterangan                                      |
| ----------------------- | ------------- | -------------------------------- | ----------------------------------------------- |
| `id`                    | bigint        | `1`                              | Kunci unik nota.                                |
| `client_transaction_id` | uuid          | `d038e153-...`                   | Dibuat skrip dengan seed.                       |
| `invoice_number`        | string        | `NT-000000000001`                | `NT-` + 12 digit, unik.                         |
| `transaction_date`      | timestamp     | `2026-09-05 08:49:27+08`         | Waktu nota (WITA).                              |
| `total_amount`          | numeric(14,2) | `1060000.00`                     | Jumlah `subtotal` semua item nota.              |
| `payment_method`        | string        | `cash`, `transfer`               | Kosong bila `unpaid`.                           |
| `payment_status`        | string        | `unpaid`, `paid`, `partial`      | Status pembayaran.                              |
| `notes`                 | string        | (kosong)                         | Catatan.                                        |
| `created_at`            | timestamp     | `2026-09-05 08:49:29+08`         | Waktu pencatatan.                               |
| `customer_id`           | bigint        | `11`                             | Menunjuk `customers.id`.                        |
| `customer_snapshot`     | JSON          | `{"name": "Toko Dummy 11", ...}` | Salinan data pelanggan fiktif saat nota dibuat. |
| `fulfillment_status`    | string        | `draft`, `ready`, `delivered`    | Status pemenuhan.                               |
| `paid_at`               | timestamp     | (kosong atau waktu)              | Terisi hanya untuk nota `paid`.                 |

### E. `data/transaction_items_dummy.csv`

| Kolom                   | Tipe          | Contoh Nilai                | Keterangan                                    |
| ----------------------- | ------------- | --------------------------- | --------------------------------------------- |
| `id`                    | bigint        | `1`                         | Kunci unik item.                              |
| `transaction_id`        | bigint        | `1`                         | Menunjuk `transactions.id`.                   |
| `product_id`            | bigint        | `18`                        | Menunjuk `products_dummy.id`.                 |
| `product_name_snapshot` | string        | `Kanji Rose Brand (karung)` | Nama produk saat nota dibuat.                 |
| `unit_snapshot`         | string        | `karung`                    | Satuan saat nota dibuat.                      |
| `quantity`              | numeric(14,3) | `3.000`                     | Jumlah, > 0.                                  |
| `unit_price`            | numeric(14,2) | `260500.00`                 | Harga satuan saat nota dibuat (Rupiah penuh). |
| `subtotal`              | numeric(14,2) | `781500.00`                 | `quantity x unit_price`.                      |

### F. `data/stock_movements_dummy.csv`

| Kolom             | Tipe          | Contoh Nilai             | Keterangan                                                                |
| ----------------- | ------------- | ------------------------ | ------------------------------------------------------------------------- |
| `id`              | bigint        | `46`                     | Kunci unik, berurutan menurut waktu.                                      |
| `product_id`      | bigint        | `16`                     | Menunjuk `products_dummy.id`.                                             |
| `transaction_id`  | bigint        | `1`                      | Wajib untuk `sale`, kosong untuk `restock`.                               |
| `movement_type`   | string        | `sale`, `restock`        | Jenis pergerakan (`adjustment` dan `return` tidak dipakai pada data ini). |
| `quantity_change` | numeric(14,3) | `-6.000`                 | Negatif untuk `sale`, positif untuk `restock`, tidak pernah 0.            |
| `stock_before`    | numeric(14,3) | `20.000`                 | Stok sebelum perubahan, >= 0.                                             |
| `stock_after`     | numeric(14,3) | `14.000`                 | Stok sesudah perubahan, = `stock_before + quantity_change`, >= 0.         |
| `notes`           | string        | `Stok awal (dummy)`      | Keterangan; kosong untuk `sale`.                                          |
| `created_at`      | timestamp     | `2026-09-05 08:49:29+08` | Waktu pencatatan (WITA).                                                  |

---

## 6. Proses Validasi Dataset & Cara Menjalankan

Script `evaluasi_intent.py` dirancang tanpa dependensi eksternal (hanya membutuhkan Python 3 standar):

```bash
python data-science/evaluasi_intent.py
```

### Pemeriksaan Kualitas Data (`TC-12` PRD)

Sebelum melatih model, script menjalankan **3 asersi** integritas data (program berhenti bila gagal):

1. **Pengecekan Nilai Kosong:** Memastikan kolom `text` dan `intent` tidak kosong.
2. **Pengecekan Duplikasi:** Memastikan tidak ada teks pesan yang sama persis (case-insensitive).
3. **Pengecekan Label Sah:** Memastikan tidak ada label intent di luar 5 kelas yang ditentukan.

Selain itu, script **menampilkan** (tanpa asersi) distribusi kelas, yaitu jumlah baris per kelas (pada dataset saat ini seimbang, 50 sampel per kelas).

### Hasil Assessing Dataset Intent

| Pemeriksaan               | Hasil        |
| ------------------------- | ------------ |
| Jumlah baris              | 250          |
| Baris kosong              | 0            |
| Teks duplikat persis      | 0            |
| Label di luar 5 kelas sah | 0            |
| Distribusi kelas          | 50 per kelas |

---

## 7. Hasil Evaluasi Baseline Model (`TC-09` PRD)

Evaluasi dijalankan pada tanggal 26 November 2026 dengan konfigurasi:

- Total data: **250 baris** (tanpa data kosong, tanpa duplikat, label terverifikasi).
- Pembagian data: Stratified split seed 42 (80% train = 200 baris, 20% test = 50 baris, masing-masing 10 sampel uji per kelas).

| Konfigurasi Baseline | Fitur Ekstraksi | Classifier            | Test Accuracy | Test Macro-F1 |
| -------------------- | --------------- | --------------------- | :-----------: | :-----------: |
| **Konfigurasi A**    | TF-IDF 1-gram   | Naive Bayes (α = 1.0) |   **0.86**    |   **0.86**    |
| **Konfigurasi B**    | TF-IDF 1-2 gram | Naive Bayes (α = 0.1) |   **0.86**    |   **0.86**    |

### Nilai per Kelas (P = precision, R = recall)

| Kelas            | A: P / R / F1      | B: P / R / F1      |
| ---------------- | ------------------ | ------------------ |
| `sapaan`         | 0.89 / 0.80 / 0.84 | 0.89 / 0.80 / 0.84 |
| `format_pesanan` | 1.00 / 0.90 / 0.95 | 1.00 / 0.90 / 0.95 |
| `cek_harga`      | 0.83 / 1.00 / 0.91 | 0.91 / 1.00 / 0.95 |
| `cek_stok`       | 0.69 / 0.90 / 0.78 | 0.69 / 0.90 / 0.78 |
| `lainnya`        | 1.00 / 0.70 / 0.82 | 0.88 / 0.70 / 0.78 |

### Pesan yang Salah Diprediksi (7 dari 50)

| Pesan                          | Seharusnya     | Prediksi A | Prediksi B |
| ------------------------------ | -------------- | ---------- | ---------- |
| "p"                            | sapaan         | cek_stok   | cek_stok   |
| "assalamu'alaikum"             | sapaan         | cek_stok   | cek_stok   |
| "minta telur 8 rak ya kak"     | format_pesanan | cek_harga  | cek_harga  |
| "telur baru datang belum"      | cek_stok       | cek_harga  | lainnya    |
| "baik kak ditunggu"            | lainnya        | sapaan     | sapaan     |
| "nerima pegawai nggak"         | lainnya        | cek_stok   | cek_stok   |
| "ada lowongan kerja nggak kak" | lainnya        | cek_stok   | cek_stok   |

### Analisis Kesalahan Prediksi (Misklasifikasi)

Jumlah kesalahan kedua konfigurasi sama (7 pesan), tetapi satu pesan salah dengan jenis yang berbeda ("telur baru datang belum").

1. **Penarikan kata umum pada `cek_stok` (Precision terendah: 0.69):** Kata seperti _"ada"_ dan _"nggak"_ menarik pesan luar cakupan ke kelas `cek_stok` (mis. pesan _"ada lowongan kerja nggak kak"_ dan _"nerima pegawai nggak"_ dari kelas `lainnya` salah diklasifikasi sebagai `cek_stok`).
2. **Pesan order tanpa kata kunci eksplisit:** Pesan _"minta telur 8 rak ya kak"_ (`format_pesanan`) salah diprediksi sebagai `cek_harga` karena tidak memuat kata _"pesan"_ atau _"order"_.
3. **Pesan terlalu singkat / ejaan unik:** Pesan _"p"_ dan _"assalamu'alaikum"_ (`sapaan`) salah diprediksi sebagai `cek_stok`.
4. **Pesan penutup chat:** Pesan _"baik kak ditunggu"_ (`lainnya`) salah diprediksi sebagai `sapaan`.
5. **Pesan cek stok bergaya tidak langsung:** Pesan _"telur baru datang belum"_ (`cek_stok`) tidak memuat kata _"stok"_ atau _"ada"_, sehingga salah di kedua konfigurasi (A: `cek_harga`, B: `lainnya`).

### Pemilihan Konfigurasi

Accuracy dan macro-F1 kedua konfigurasi sama pada split ini. Konfigurasi B lebih baik pada `cek_harga` tetapi lebih buruk pada `lainnya`. Script menandai Konfigurasi A sebagai "dipilih" hanya karena urutan pertama saat nilai seri, bukan karena lebih unggul.

Keputusan tim: memilih Konfigurasi A sebagai baseline. Nilai kedua konfigurasi sama, dan Konfigurasi A lebih sederhana serta tidak pernah salah memasukkan pesan ke kelas `lainnya` pada data uji ini. Baseline ini hanya dipakai sebagai pembanding, sedangkan model yang dipakai chatbot adalah `tfidf_linear_svc` di `ai-service` (bagian 8).

### Keterbatasan Evaluasi

- Test set hanya 50 pesan, sehingga satu kesalahan setara 2 poin persentase dan hasil dapat berubah pada split lain.
- Data sintetis, sehingga akurasi di sini **tidak boleh** diklaim sebagai kinerja pada chat pelanggan asli.
- Belum ada confusion matrix dan cross-validation.

---

## 8. Hubungan dengan Folder `ai-service/` & Alur Handoff

- **Perbedaan Dataset:** Pada pekan 1 folder `ai-service/` memakai dataset dummy internal sebanyak **202 baris mentah (200 setelah deduplikasi)** dengan hasil accuracy 0.9250 dan macro-F1 0.9229. Dataset itu sekarang hanya disimpan sebagai data uji lokal tambahan.
- **Status Retraining:** Model aktif di `ai-service` **sudah di-retrain** memakai `dataset_intent_dummy.csv` dari folder ini. Dari 250 baris mentah tersisa 238 baris unik setelah normalisasi teks dan deduplikasi, lalu dibagi menjadi 190 data latih dan 48 data uji. Model terpilih `tfidf_linear_svc` mendapat accuracy 0.9583 dan macro-F1 0.9599. Rinciannya ada di `ai-service/README.md` bagian 7.
- **Larangan Perbandingan Langsung:** Angka **0.86** (baseline DS) dan **0.9583** (model AI) **tidak boleh dibandingkan langsung** karena jumlah baris setelah deduplikasi, jumlah data uji, fitur, serta algoritmanya berbeda. Semua angka berasal dari data dummy sehingga bukan kinerja pada chat pelanggan asli.
- **Alur Handoff Dataset:** File `dataset_intent_dummy.csv` sudah dipakai tim AI Service sebagai masukan argumen `--dataset` pada script retraining:
  ```bash
  cd ai-service
  python src/train_evaluate.py --dataset ../data-science/data/dataset_intent_dummy.csv
  ```
- **Dataset transaksi:** Lima file transaksi dummy (bagian 3) disiapkan untuk uji aplikasi dan notebook analisis. Hasil analisis diserahkan ke tim FS dan AE dalam bentuk dua file CSV beserta kamus data dan cara pakai (bagian 10.6). Penyesuaian format dengan hasil ekspor riwayat nota dari tim FS dilakukan setelah contoh ekspor tersedia.

---

## 9. Batasan & Rekomendasi Pekerjaan Data Science Selanjutnya

1. **Keterbatasan Data Dummy:** Seluruh kalimat intent ditulis secara sintetis dari sumber internal, sehingga ragam bahasa percakapan, slang Bontang, dan variasi singkatan lokal masih terbatas.
2. **Tidak Ada Data Penjualan Riil:** Dataset transaksi (bagian 3) adalah dummy. Pola di dalamnya hasil rancangan dan perlu divalidasi dengan data toko sebelum dipakai untuk keputusan bisnis.
3. **Rekomendasi Pekerjaan Selanjutnya:**
   - Menjalankan ulang notebook analisis (`notebooks/analisis_toko_indo_telur.ipynb`) pada ekspor riwayat nota asli dari tim FS, lalu memperbarui hasil dan kedua file artefak.
   - Mengonfirmasi ambang risiko stok (7 hari), jadwal restock, dan stok pengaman dengan pemilik toko, lalu menjadikannya parameter.
   - Menghitung ulang jendela 30 hari dan urutan berjenjang pada data riil, karena prioritas 30 hari terhadap total histori belum diuji pada data dummy.
   - Menyelaraskan `getProducts` pada aplikasi dengan aturan bagian 11.1 (keputusan akhir ada pada tim Full-Stack).

---

## 10. Hasil Analisis Transaksi (Pertanyaan Bisnis 4 dan 5)

> Analisis memakai **data dummy** (bagian 3.1). Hasilnya adalah demonstrasi metode, bukan temuan tentang Toko Indo Telur.

**Notebook:** `notebooks/analisis_toko_indo_telur.ipynb` (Google Colab, Python dengan pandas). Pada sel Gathering Data, notebook meminta unggahan `data.zip` atau kelima CSV transaksi, lalu dapat dijalankan ulang dari atas ke bawah. Untuk memakai data riil, ganti kelima CSV dengan ekspor riwayat nota dari sistem.

**Tahapan:** menentukan pertanyaan bisnis (kerangka SMART), gathering, assessing, cleaning, EDA, visualisasi, kesimpulan dan rekomendasi, artefak untuk tim, dan validasi.

**Definisi operasional** (ditetapkan sebelum data dianalisis):

| Istilah               | Definisi                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| Nota valid            | Nota berstatus `ready` atau `delivered`; nota `draft` belum memotong stok sehingga tidak dihitung      |
| Tanggal acuan         | Tanggal transaksi terakhir di data, 3 Desember 2026 (bukan tanggal hari ini), agar hasil dapat diulang |
| 30 hari terakhir      | 4 November sampai 3 Desember 2026                                                                      |
| Total histori         | Seluruh nota valid, 5 September sampai 3 Desember 2026                                                 |
| Frekuensi muncul      | Jumlah nota berbeda yang memuat produk                                                                 |
| Laju penjualan harian | Kuantitas terjual dibagi jumlah hari pada jendela (30 hari terakhir; total histori sebagai pembanding) |
| Hari cukup            | Stok akhir dibagi laju penjualan harian                                                                |
| Ambang restock        | 7 hari (asumsi sesuai jadwal restock mingguan; konfirmasi pemilik diperlukan)                          |

### 10.1 Kualitas data (Assessing dan Cleaning)

Lima tabel dimuat sesuai skema: 12 pelanggan, 45 produk, 900 nota, 2.879 item, dan 3.120 pergerakan stok. Tidak ada baris atau `id` duplikat, semua relasi antar tabel valid, dan 25 dari 26 pemeriksaan aturan skema lolos. Satu sisanya (40 nota `partial` tanpa `paid_at`) sah menurut skema.

| No  | Masalah                                | Bukti                                                                                                                                           | Keputusan                                                                                              |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | Kolom waktu bertipe teks               | 6 kolom di 3 tabel                                                                                                                              | **Diperbaiki:** diubah ke datetime zona Asia/Makassar                                                  |
| 2   | Kolom tanpa informasi                  | `notes` kosong 900 dari 900; `description` dan `is_active` satu nilai                                                                           | Dibiarkan: bagian skema dan tidak dipakai pertanyaan 4-5                                               |
| 3   | Nilai kosong bersyarat                 | `payment_method` kosong 377 (= unpaid); `paid_at` kosong 417 (= 377 unpaid + 40 partial); `transaction_id` pada movement kosong 410 (= restock) | Dibiarkan: sesuai aturan skema                                                                         |
| 4   | Nota draft tercampur                   | 51 nota (5,7%) dan 169 item (5,9%)                                                                                                              | **Diperbaiki:** dibuat data valid tanpa draft; data asli tidak dihapus                                 |
| 5   | Harga item berbeda dari harga sekarang | 70 item pada 2 produk (perubahan harga 20 Oktober 2026)                                                                                         | Dibiarkan: kejadian sah; nilai memakai `subtotal` historis                                             |
| 6   | Satuan beragam                         | Rata-rata kuantitas per item 2,08 (ball) sampai 11,18 (pak)                                                                                     | Dibiarkan: kuantitas tidak dijumlahkan lintas satuan                                                   |
| 7   | Outlier nilai dan kuantitas            | 34 dari 900 nota (semua status) di atas Rp14.490.438; 39 item dengan kuantitas di atas 13                                                       | Dibiarkan: nota grosir besar sah dan konsisten dengan subtotal; dilaporkan dengan median dan persentil |
| 8   | Kategori dan nama                      | 24 dari 45 produk berkategori "Lainnya"; dua "Kanji Rose Brand" adalah produk berbeda                                                           | Dibiarkan: analisis per `product_id`                                                                   |
| 9   | Cakupan stok terbatas                  | Stok akhir minimum 5, tidak ada stok 0, hanya `sale` dan `restock`                                                                              | Dibiarkan: dicatat sebagai keterbatasan                                                                |

Setelah cleaning: 849 nota valid dan 2.710 item valid; jumlahnya sama dengan pergerakan `sale`. Total nota valid sama dengan jumlah subtotal item valid (Rp4.091.166.000). Jendela 30 hari berisi 297 nota (966 item) dan total histori 849 nota (2.710 item).

### 10.2 Pertanyaan 4: produk, nota, dan urutan produk

**4a. Frekuensi dan perubahan urutan**

| Produk                      | Nota (total) | % nota | Nota (30 hari) | % nota (30 hari) |
| --------------------------- | -----------: | -----: | -------------: | ---------------: |
| Minyak Goreng Sunco 2 Liter |          209 |   24,6 |             82 |             27,6 |
| Apollo Pandan               |          154 |   18,1 |             42 |             14,1 |
| Nipis Madu 330 ml           |          152 |   17,9 |             45 |             15,2 |
| Beras Ayam Jantan 10 kg     |          137 |   16,1 |             55 |             18,5 |
| Gula KTM 25 kg              |          114 |   13,4 |             36 |             12,1 |

- Top-5 menutup 28,3% baris item (30 hari: 28,7%), top-10 45,8% (48,4%), top-15 60,4% (62,6%).
- Urutan 30 hari dan total mirip tetapi tidak sama: korelasi peringkat 0,92, irisan top-10 7 dari 10, dan 16 dari 45 produk bergeser 5 peringkat atau lebih. Masuk top-10 pada 30 hari: Indomie Soto Lamongan (13 menjadi 3), Tepung Ketan Rose Brand (11 menjadi 6), Apollo Blueberry (14 menjadi 8). Keluar: Orange Water (6 menjadi 14), Indomie Seblak (7 menjadi 13), Le Minerale 1500 ml (9 menjadi 11).
- Tren popularitas pada data adalah asumsi acak generator (bagian 3.1), sehingga pergeseran ini mencerminkan rancangan data dan bukan temuan tentang toko.

**Urutan produk usulan (10 teratas)**, hasil aturan bagian 11.1 pada `artefak_tim/produk_urutan_halaman.csv`:

| Peringkat | Produk                      | Nota (30 hari) | Nota (total) |
| --------: | --------------------------- | -------------: | -----------: |
|         1 | Minyak Goreng Sunco 2 Liter |             82 |          209 |
|         2 | Beras Ayam Jantan 10 kg     |             55 |          137 |
|         3 | Indomie Soto Lamongan       |             48 |           80 |
|         4 | Beras Berlian 10 kg         |             47 |           94 |
|         5 | Nipis Madu 330 ml           |             45 |          152 |
|         6 | Tepung Ketan Rose Brand     |             44 |           83 |
|         7 | Apollo Pandan               |             42 |          154 |
|         8 | Apollo Blueberry            |             39 |           77 |
|         9 | Gula KTM 25 kg              |             36 |          114 |
|        10 | Indomie Kari Ayam           |             30 |           85 |

**4b. Ukuran nota**

| Ukuran             | Hasil                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Item per nota      | Rata-rata 3,19 (median 3, rentang 1-8); 45,0% nota hanya 1-2 item                                                        |
| Nilai per nota     | Rata-rata Rp4.818.806, median Rp3.731.000, persentil 90 Rp10.489.200, maksimum Rp24.198.500                              |
| Sebaran nilai      | 85 nota di atas persentil 90 menyumbang 28,7% total nilai                                                                |
| Frekuensi vs nilai | Korelasi peringkat 0,70. Apollo Pandan nilai terbesar (13,1% nilai, 18,1% nota); Nipis Madu 17,9% nota tetapi 1,1% nilai |

Kuantitas tidak dijumlahkan lintas satuan, sehingga perbandingan memakai jumlah nota dan nilai rupiah.

### 10.3 Pertanyaan 5: risiko stok habis dan prioritas restock

Hari cukup dihitung per produk dalam satuannya sendiri. Ambang risiko tinggi adalah kurang dari 7 hari.

| Status                      | Laju 30 hari | Laju total histori |
| --------------------------- | :----------: | :----------------: |
| Tinggi (< 7 hari)           |   5 produk   |      4 produk      |
| Sedang (7 sampai < 14 hari) |      21      |         25         |
| Aman (14 hari atau lebih)   |      19      |         16         |

Paling rawan (laju 30 hari): Bubuk Vanili Bulat 3,4 hari (stok 34 pak), Indomie Cabe Ijo 4,1, Tepung Ketan Rose Brand 5,1, Ketan Cap Udang 5,5, dan Indomie Kari Ayam 5,7. Stok besar tidak menjamin aman: Tepung Ketan Rose Brand punya 43 dus tetapi laju 8,4 dus per hari.

**Prioritas restock** (produk disebut sering muncul bila nota 30 harinya mencapai median 17 nota, lalu digabung dengan hari cukup):

| Kelompok     | Syarat                                     | Jumlah | Produk                                                         |
| ------------ | ------------------------------------------ | :----: | -------------------------------------------------------------- |
| Prioritas 1  | Sering muncul dan hari cukup < 7           |   3    | Bubuk Vanili Bulat, Tepung Ketan Rose Brand, Indomie Kari Ayam |
| Pantau       | Jarang muncul tetapi hari cukup < 7        |   2    | Indomie Cabe Ijo, Ketan Cap Udang                              |
| Stok longgar | Jarang muncul dan hari cukup 14 atau lebih |   13   | Terlonggar: Krupuk Unyil (50 hari)                             |
| Aman         | Selain di atas                             |   27   | -                                                              |

- Produk paling sering muncul bukan yang paling mendesak: Minyak Goreng Sunco berada di 10,6 hari. Frekuensi saja tidak cukup untuk menentukan prioritas restock.
- Interval restock teramati: median 8 hari (kuartil 7 sampai 14), 33,4% interval 7 hari atau kurang. Restock terakhir menutup median 11,5 hari kebutuhan, tetapi 11 dari 45 produk kurang dari 7 hari.

Tepung Ketan Rose Brand hanya berstatus Tinggi pada laju 30 hari (7,8 hari pada laju total histori); empat produk lainnya berisiko pada kedua laju.

### 10.4 Validasi

Pemeriksaan dilakukan dengan menghitung ulang dari CSV sumber:

| Pemeriksaan                                                                                                                                                  | Hasil                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Total terjual per produk: item nota valid vs pergerakan `sale`                                                                                               | Selisih 0 pada 45 produk                                                                                              |
| Stok akhir `products.stock` vs `stock_after` pergerakan terakhir                                                                                             | Cocok pada 45 produk                                                                                                  |
| Total penjualan: jumlah subtotal item valid vs jumlah `total_amount` nota non-draft                                                                          | Sama, Rp4.091.166.000                                                                                                 |
| Lima nota sampel (id 2, 25, 60, 100, 140), dihitung ulang `quantity x unit_price` per baris                                                                  | Cocok dengan `total_amount`: Rp8.241.500 (3 item), Rp5.887.500 (2), Rp9.631.000 (6), Rp7.247.000 (6), Rp3.424.500 (3) |
| Artefak: 45 baris per file, peringkat usulan tanpa nilai kembar, kolom sama dengan kamus data, jumlah kelompok prioritas sama dengan notebook (3, 2, 27, 13) | Lolos                                                                                                                 |

Validasi ini memeriksa ketepatan perhitungan dan konsistensi antar tabel, bukan keterwakilan data terhadap toko.

### 10.5 Rekomendasi bersyarat

Berlaku bila pola serupa terlihat pada data riil toko. Cakupan mengikuti rencana tim: halaman Produk/Pengaturan stok, layar nota kasir, chatbot WhatsApp, dan file CSV.

**Urutan produk dan nota (Pertanyaan 4)**

1. Urutkan produk dengan **frekuensi nota** secara berjenjang (jumlah nota 30 hari terakhir, lalu jumlah nota total histori), bukan kuantitas mentah. Nilai rupiah hanya pemecah seri. Alasannya: kuantitas tidak sebanding lintas satuan (Masalah 6) dan produk yang sering muncul belum tentu bernilai besar (4b). Analisis ini tidak menguji seberapa cepat kasir menemukan produk dengan urutan ini, dan prioritas 30 hari terhadap total histori adalah kebijakan tim (`getProducts`, halaman Produk).
2. Tampilkan produk teratas sebagai pintasan di layar nota (top-5 menutup 28,3% item, top-10 menutup 45,8%).
3. Dukung memilih beberapa barang dengan cepat, karena nota biasa memuat sekitar 3 jenis barang.
4. Chatbot mengenali nama dan ejaan variasi produk teratas lebih dulu (top-15 menutup 60,4% item).

**Stok dan restock (Pertanyaan 5)**

5. Status chatbot: **menipis** = hari cukup di bawah ambang (parameter, awalnya 7 hari), **habis** = stok 0, **tersedia** = selainnya. Aturan "habis" belum teruji karena stok minimum pada data adalah 5.
6. Tampilkan lencana "menipis" dan urutkan daftar "perlu restock" menurut prioritas di halaman Produk/Pengaturan stok.
7. Susun daftar belanja restock mingguan: Prioritas 1 lebih dulu, lalu Pantau. Usulan jumlah pesan = laju harian x (interval restock + stok pengaman) - stok; stok pengaman ditetapkan pemilik dan rumus ini belum diuji pada data.
8. Cek fisik stok lebih dulu untuk produk Prioritas 1 dan produk paling sering muncul, karena salah stok pada produk ini paling berdampak pada jawaban chatbot.
9. Tinjau pesanan 13 produk stok longgar setelah dicek fisik, karena stok pada data ini hasil simulasi.

**Seluruh analisis**

10. Konfirmasi ambang restock dan jadwal restock dengan pemilik toko. Ambang 7 hari adalah asumsi dari jadwal restock mingguan (interval restock teramati: median 8 hari), dan daftar produk berisiko bergantung pada ambang yang dipilih.
11. Hitung ulang ambang dan jendela 30 hari memakai data nota riil dengan menjalankan ulang notebook.

### 10.6 Artefak untuk tim

Dibuat oleh notebook (bagian "Artefak untuk Tim") dan diunduh sebagai `artefak_tim.zip`. Semua baris berlabel `label_data = DUMMY`, dan file tidak memuat data pelanggan.

| File                           | Pengguna                            | Isi dan cara pakai                                                                                                                                                                                                                           |
| ------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `produk_urutan_halaman.csv`    | Tim Full-Stack                      | 45 produk dengan `peringkat_usulan` (1 paling atas), nota 30 hari dan total, serta nilai rupiah 30 hari. Urutkan menurut `peringkat_usulan`. Urutan berjenjang: nota 30 hari, nota total, nilai rupiah 30 hari, penjualan terakhir, nama, id |
| `produk_prioritas_restock.csv` | Pemilik toko; tim Full-Stack dan AI | Urutan prioritas, stok akhir, laju harian, hari cukup, kelompok prioritas, `status_chatbot` (habis, menipis, tersedia), dan `usulan_jumlah_pesan`                                                                                            |
| `kamus_data.csv`               | Semua anggota tim                   | Arti, satuan, dan tipe 24 kolom pada dua file di atas                                                                                                                                                                                        |
| `cara_pakai.md`                | Semua anggota tim                   | Panduan pemakaian dan batasan                                                                                                                                                                                                                |

Parameter artefak (`INTERVAL_RESTOCK_HARI` = 7, `STOK_PENGAMAN_HARI` = 0, ambang 7 hari) adalah usulan tim, belum dikonfirmasi pemilik. `STOK_PENGAMAN_HARI` = 0 hanya nilai awal; ubah sesuai keputusan pemilik lalu jalankan ulang sel artefak.

### 10.7 Keterbatasan

Seluruh data dummy. Stok disimulasikan tanpa kejadian stok habis, sehingga status "habis" belum teruji. Popularitas dan tren produk adalah asumsi generator, sehingga manfaat mekanisme 30 hari tidak dapat dibuktikan. Prioritas 30 hari terhadap total histori pada urutan produk adalah kebijakan tim dan belum diuji. Periode hanya 90 hari, sehingga pola musiman dan jam ramai tidak dianalisis. Hasil perlu divalidasi dengan data riil toko sebelum dipakai untuk keputusan bisnis.

---

## 11. Aturan Ranking Produk dan Pelanggan

Aturan ranking dibuat sebagai tindak lanjut analisis transaksi dummy dan kebutuhan pencarian produk serta pelanggan yang lebih cepat. Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung dan sisa stok tidak dipakai untuk menentukan urutan produk.

### 11.1 Aturan urutan produk

Urutan produk memakai frekuensi nota (bukan kuantitas mentah), secara berjenjang:

```text
1. jumlah nota 30 hari terakhir     (menurun)
2. jumlah nota total histori        (menurun)
3. nilai rupiah 30 hari             (menurun, hanya pemecah seri)
4. penjualan terakhir               (terbaru lebih dulu)
5. nama A-Z, lalu id
```

Dalam bahasa sehari-hari: produk yang paling sering muncul di nota 30 hari terakhir tampil paling atas; bila sama, dilihat jumlah nota seluruh histori. Dasar aturan: frekuensi nota adalah ukuran yang ditanyakan pada Pertanyaan 4 (bagian 10.2), kuantitas lintas satuan tidak sebanding (Masalah 6, bagian 10.1), dan nilai rupiah hanya dipakai sebagai pemecah seri. Analisis ini tidak menguji seberapa cepat kasir menemukan produk dengan urutan ini; prioritas 30 hari terhadap total histori adalah kebijakan tim dan perlu ditinjau pada data riil. Hasil aturan untuk seluruh produk ada di `artefak_tim/produk_urutan_halaman.csv`.

### 11.2 Pelanggan dan ketentuan umum

- **Pelanggan:** urutan memakai jumlah nota non-draft dalam 90 hari terakhir; seri dipecah menurut tanggal beli terakhir, lalu nama dan id (dijelaskan di `algoritma-urutan-produk-pelanggan.md`). Aturan pelanggan tidak diuji pada analisis pertanyaan 4-5.
- Produk dan pelanggan yang belum pernah muncul di nota tetap berada di bawah data yang sudah mempunyai riwayat.

### 11.3 Status

Aturan urutan produk di atas adalah usulan Data Science untuk halaman produk; keputusan akhir dan penerapannya ada pada tim Full-Stack dan AE. `algoritma-urutan-produk-pelanggan.md` dan `hitung_ranking.py` mengikuti bagian 11.1, sedangkan `getProducts` pada aplikasi perlu disesuaikan oleh tim Full-Stack. Hasil script hanya menunjukkan cara kerja aturan dan bukan temuan tentang produk terlaris atau pelanggan tersering di toko asli. Penerapan aturan pada aplikasi dijelaskan pada README utama.

---

## 12. Panduan Menjalankan Ulang dan Memvalidasi Hasil

Bagian ini merangkum cara memeriksa ulang dataset, evaluasi baseline, dan aturan ranking dari data dummy. Semua perintah pada bagian ini dijalankan dari folder utama repository.

### 12.1 Pemeriksaan yang perlu disiapkan

- Python 3 sudah terpasang
- Dataset dummy di folder data-science/data tidak diubah sebelum pemeriksaan
- Perintah dijalankan dari folder utama repository

### 12.2 Evaluasi dataset intent

Jalankan perintah berikut.

```bash
python data-science/evaluasi_intent.py
```

Hasil yang diharapkan pada dataset saat ini adalah sebagai berikut.

| Pemeriksaan             | Hasil |
| ----------------------- | ----- |
| Jumlah pesan            | 250   |
| Jumlah kelas            | 5     |
| Pesan per kelas         | 50    |
| Baris kosong            | 0     |
| Teks duplikat persis    | 0     |
| Label di luar kelas sah | 0     |
| Accuracy Konfigurasi A  | 0.86  |
| Macro-F1 Konfigurasi A  | 0.86  |
| Accuracy Konfigurasi B  | 0.86  |
| Macro-F1 Konfigurasi B  | 0.86  |

Angka tersebut hanya menunjukkan bahwa dataset dan proses evaluasi berjalan pada data dummy. Angka itu tidak boleh dibaca sebagai kinerja chatbot pada percakapan pelanggan asli.

### 12.3 Pemeriksaan urutan produk

Urutan produk usulan dibuat oleh notebook dan tersimpan di `artefak_tim/produk_urutan_halaman.csv`. Tiga produk teratas pada data dummy adalah Minyak Goreng Sunco 2 Liter (82 nota pada 30 hari), Beras Ayam Jantan 10 kg (55), dan Indomie Soto Lamongan (48).

`hitung_ranking.py` menghitung urutan yang sama langsung dari CSV (tanpa pandas) dan dapat mencocokkannya dengan artefak. Jalankan dari folder utama repository:

```bash
python data-science/hitung_ranking.py --periksa-artefak data-science/artefak_tim/produk_urutan_halaman.csv
```

Baris terakhir output harus berbunyi `Pemeriksaan artefak: urutan sama untuk 45 dari 45 produk.` Pemeriksaan ini hanya memeriksa cara hitung aturan, bukan menyimpulkan produk atau pelanggan terbaik di toko asli. Seluruh nama pelanggan dan pola transaksinya adalah data dummy.

### 12.4 Contoh pemeriksaan urutan dan pemecah seri

Contoh berikut memakai angka sederhana.

| Produk   | Nota 30 hari | Nota total | Nilai 30 hari | Posisi |
| -------- | -----------: | ---------: | ------------: | -----: |
| Produk A |           10 |         20 |   Rp2.000.000 |      4 |
| Produk B |           12 |         15 |   Rp1.500.000 |      1 |
| Produk C |           10 |         30 |   Rp1.000.000 |      2 |
| Produk D |           10 |         20 |   Rp3.000.000 |      3 |

Produk B berada paling atas karena nota 30 harinya paling banyak, walaupun nota totalnya lebih sedikit. Produk C, A, dan D sama-sama 10 nota pada 30 hari, sehingga dilihat nota total: Produk C lebih banyak dan berada di atas. Produk A dan D sama pada kedua ukuran itu, sehingga nilai rupiah 30 hari yang lebih besar (Produk D) tampil lebih dulu. Kalau nilai itu juga sama, urutan dilanjutkan dengan waktu terakhir terjual, nama produk, lalu id produk. Aturan ini membuat urutan tetap sama setiap kali data yang sama dimuat ulang.

### 12.5 Menjalankan ulang notebook dan artefak

1. Buka `notebooks/analisis_toko_indo_telur.ipynb` di Google Colab.
2. Pilih Run all. Pada sel Gathering Data, unggah `data.zip` (atau kelima CSV transaksi).
3. Setelah sel artefak selesai, `artefak_tim.zip` terunduh otomatis. Isinya dua CSV, kamus data, dan `cara_pakai.md`.
4. Untuk mengubah ambang risiko (`AMBANG_HARI`), ubah sel Parameter Analisis lalu jalankan ulang dari atas. Untuk mengubah interval restock dan stok pengaman usulan, ubah sel parameter pada bagian Artefak untuk Tim lalu jalankan ulang sel artefak.

### 12.6 Checklist sebelum memakai data asli

Data dummy tidak boleh langsung diganti dengan data asli tanpa pemeriksaan berikut.

- Pemilik toko sudah memberi izin penggunaan data
- Nomor telepon dan identitas pelanggan sudah dihapus atau disamarkan
- Percakapan pelanggan asli tidak dimasukkan tanpa izin khusus
- Nama kolom ekspor sama dengan data dictionary pada bagian 5
- Status nota dan status pembayaran memakai nilai yang sama dengan skema aplikasi
- Satuan produk sudah disepakati, terutama untuk kg, liter, butir, bungkus, dan botol
- Produk yang belum ada di katalog dicatat sebagai temuan, bukan dibuang diam-diam
- Jendela 30 hari dan rentang histori ditinjau lagi berdasarkan jumlah nota asli yang tersedia
- Ambang risiko stok, stok pengaman, dan prioritas 30 hari terhadap total histori ditinjau lagi berdasarkan jadwal restock dan pola penjualan toko
- Kedua file artefak dibuat ulang dari data asli, dan label `DUMMY` dihapus hanya setelah datanya benar-benar berasal dari toko
- Hasil analisis ditulis sebagai temuan toko hanya setelah datanya benar-benar berasal dari toko

Checklist ini menjaga agar metode yang sudah dibuat pada data dummy dapat dipakai ulang tanpa mencampurkan data pribadi pelanggan ke repository.

---

## 13. Kesesuaian dengan Tugas Wajib Data Science

### 13.1 Tugas wajib dan letak pemenuhannya

| Tugas wajib                                                                                   | Dipenuhi oleh                                                                      |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Mengidentifikasi dan menganalisis bersama tim masalah UMKM dan peran data                     | Bagian 1.1 dan 1.2                                                                 |
| Merumuskan pertanyaan bisnis yang dapat dijawab lewat analisis data                           | Bagian 1.3 dan bagian pertanyaan bisnis (kerangka SMART) di notebook               |
| Pengumpulan data (gathering)                                                                  | Bagian 3 (sumber dan cara pembuatan) dan sel Gathering Data di notebook            |
| Penilaian data (assessing)                                                                    | Bagian 10.1: 9 masalah dengan bukti dan keputusan                                  |
| Pembersihan data (cleaning)                                                                   | Bagian 10.1: 2 diperbaiki, 7 dibiarkan dengan alasan, hasil diverifikasi           |
| Mengolah dan menganalisis data, disertai penjelasan proses dan hasil                          | Bagian 10.2 dan 10.3 serta sel EDA dan visualisasi di notebook                     |
| Menyajikan temuan dan rekomendasi yang mudah dipahami serta relevan dengan solusi tim         | Bagian 10.5 (rekomendasi dikaitkan dengan halaman Produk, layar nota, dan chatbot) |
| Menyediakan data atau hasil analisis yang dapat dipakai anggota tim lain, disertai cara pakai | Bagian 10.6 (`artefak_tim`)                                                        |
| Memeriksa ketepatan data dan hasil analisis sebelum dipakai dalam solusi akhir                | Bagian 10.4                                                                        |

### 13.2 Pemeriksaan terhadap tindakan yang dilarang

| Tindakan yang dilarang                                             | Penanganan                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menggunakan data tanpa menjelaskan sumber atau cara pembuatannya   | Sumber, asumsi, parameter, dan hash berkas dicatat pada bagian 3                                                                                                                      |
| Menyajikan data dummy seolah-olah data operasional nyata           | Label dummy pada setiap bagian hasil, setiap baris artefak (`label_data`), dan bagian keterbatasan                                                                                    |
| Mengubah atau menghilangkan data untuk mengarahkan hasil           | Rancangan generator dicatat sebelum analisis (bagian 3.1) dan tidak disetel ulang setelah melihat hasil; hanya nota draft yang disaring (dengan alasan); outlier dibiarkan karena sah |
| Menyajikan hasil tanpa makna dan hubungannya dengan masalah bisnis | Tiap tahap ditutup Insight; rekomendasi dikaitkan dengan masalah nota manual lambat dan stok tidak sinkron                                                                            |
| Memberi kesimpulan atau klaim manfaat yang tidak didukung hasil    | Seluruh rekomendasi bersyarat; urutan produk usulan dinyatakan sebagai kebijakan tim yang belum diuji kinerjanya                                                                      |
| Mempublikasikan data pribadi atau informasi bisnis sensitif        | Pelanggan, telepon, dan alamat fiktif; artefak tidak memuat data pelanggan                                                                                                            |
