# Data Science — Toko Indo Telur

Bagian Data Science untuk Capstone Project Asah 2026 (Tim A26-CS201): dataset intent dummy untuk chatbot WhatsApp, data produk contoh, dataset transaksi dummy, evaluasi baseline, dan alur persiapan data untuk AI Service (`DS-01` s.d. `DS-04`).

> **Batasan Privasi & Data (`BR-09` & `NFR-05`):**
> Seluruh data di folder ini adalah **data sintetis/dummy**. Tidak ada nomor telepon, identitas pelanggan, maupun riwayat percakapan WhatsApp riil milik UMKM.
> **Penting:** Data penjualan riil Toko Indo Telur tidak tersedia. Dataset transaksi dibuat sebagai data dummy (bagian 3), sehingga analisis transaksi (bagian 10) berstatus demonstrasi metode dan bukan temuan tentang kondisi toko.
---

## 1. Masalah UMKM, Peran Data, dan Pertanyaan Bisnis

### 1.1 Masalah UMKM

Toko Indo Telur adalah usaha grosir sembako di Bontang. Pesanan pelanggan (umumnya pemilik toko sembako dan penjual eceran) masuk lewat WhatsApp dan diantar dalam 2 sampai 5 hari. Nota masih ditulis manual oleh satu orang. Saat chat pesanan ramai, sebagian chat terabaikan, dan nota baru dibuat mepet saat pengantaran sehingga pelanggan menunggu.

### 1.2 Peran Data dalam Solusi

| Bagian solusi                      | Peran data                                               | Data yang dipakai                                |
| ---------------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| Balasan otomatis chatbot WhatsApp  | Melatih dan menguji klasifikasi maksud pesan (intent)    | `dataset_intent_dummy.csv`                       |
| Cek stok dan harga lewat chatbot   | Memastikan produk yang disebut pelanggan dikenali sistem | `products_dummy.csv`, `dataset_intent_dummy.csv` |
| Pembuatan nota dan pengaturan stok | Memahami produk dan pola pesanan untuk prioritas fitur   | Dataset transaksi dummy (bagian 3)               |

### 1.3 Pertanyaan Bisnis

**Dijawab dengan data yang sudah ada:**

| No  | Pertanyaan                                                                                            | Masalah yang dituju    | Dijawab di                                 |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------ |
| 1   | Seberapa akurat klasifikasi intent membedakan 5 jenis pesan, dan kelas mana yang paling sering salah? | Chat terabaikan        | Bagian 7 (Hasil Evaluasi Baseline)         |
| 2   | Pola pesan apa yang paling sering salah diklasifikasikan, dan perbaikan dataset apa yang diperlukan?  | Chat terabaikan        | Bagian 7 (Analisis Kesalahan) dan bagian 9 |
| 3   | Apakah produk yang disebut di pesan sudah tercakup di daftar produk?                                  | Chatbot cek stok/harga | [Notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6)                           |

**Dijawab dengan data transaksi dummy (notebook analisis):**

| No  | Pertanyaan                                                                                    | Masalah yang dituju | Dijawab di                                                            |
| --- | --------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------- |
| 4   | Produk apa yang paling sering muncul di nota, dan berapa rata-rata item serta nilai per nota? | Nota manual lambat  | Bagian 10 dan [Notebook Colab](https://colab.research.google.com/drive/1oim21LQzslL2DCcX1A52QzQcu8TUIr1s?usp=sharing)              |
| 5   | Produk mana yang berisiko habis lebih dulu berdasarkan laju penjualan dan stok?               | Stok tidak sinkron  | Bagian 10 dan [Notebook Colab](https://colab.research.google.com/drive/1oim21LQzslL2DCcX1A52QzQcu8TUIr1s?usp=sharing)              |

Karena data penjualan riil tidak tersedia, pertanyaan 4-5 dijawab dengan data transaksi dummy berlabel sebagai demonstrasi metode. Nilai utamanya adalah notebook dan aturan yang dapat dipakai ulang pada data riil toko, bukan angka temuannya. Pertanyaan 5 memakai `stock_movements_dummy.csv`.

---

## 2. Isi Folder & Struktur Data

| File                               | Baris Data                                            | Deskripsi                                                                                             |
| ---------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `data/dataset_intent_dummy.csv`    | 250 pesan dummy (50 baris per kelas intent)           | Dataset intent untuk pengujian dan evaluasi baseline chatbot                                          |
| `data/products_dummy.csv`          | 45 produk                                             | Katalog produk (juga dasar dataset transaksi dummy)                                                   |
| `data/customers_dummy.csv`         | 12 pelanggan fiktif                                   | Pelanggan untuk dataset transaksi dummy                                                               |
| `data/transactions_dummy.csv`      | 150 nota                                              | Nota (satu baris per nota)                                                                            |
| `data/transaction_items_dummy.csv` | 500 item                                              | Barang per nota (satu baris per item)                                                                 |
| `data/stock_movements_dummy.csv`   | 577 pergerakan                                        | Pergerakan stok (restock dan penjualan), dibuat dari transaksi                                        |
| `evaluasi_intent.py`               | Script Python standalone (tanpa dependensi eksternal) | Validasi kualitas dataset (`TC-12`) dan komparasi 2 baseline model (`TC-09`)                          |
| `generate_dataset_dummy.py`      | Script Python standalone (tanpa dependensi eksternal) | Pembuat lima tabel dataset transaksi dummy (termasuk pergerakan stok) beserta pengecekan aturan skema |
| `notebooks/analisis_intent_produk.ipynb` | Notebook Google Colab | Dokumentasi pembuatan dataset intent, analisis pertanyaan bisnis 1-3, dan rekomendasi |
| `notebooks/analisis_transaksi_dummy.ipynb` | Notebook Google Colab | Wrangling (assessing dan cleaning), analisis pertanyaan bisnis 4-5, validasi, dan rekomendasi bersyarat |
| `algoritma-urutan-produk-pelanggan.md` | Dokumen algoritma | Aturan pengurutan produk dari total quantity terjual dan pelanggan dari jumlah nota beserta query yang dipakai |
| `hitung_ranking.py` | Script Python standalone tanpa dependensi eksternal | Menghitung urutan produk dan pelanggan dari data dummy untuk memeriksa aturan algoritma |

---

## 3. Sumber dan Cara Pembuatan Data

> Seluruh data di folder ini adalah **data dummy** buatan tim. Bukan data penjualan nyata Toko Indo Telur.

### 3.1 Dataset yang Dibuat dengan `generate_dataset_dummy.py`

Lima file berikut dihasilkan oleh satu skrip, dan kolomnya mengikuti `docs/database-schema.md`, tanpa kolom tambahan:

| File | Isi |
| --- | --- |
| `data/products_dummy.csv` | Katalog produk (45) |
| `data/customers_dummy.csv` | Pelanggan fiktif (12) |
| `data/transactions_dummy.csv` | Nota (150) |
| `data/transaction_items_dummy.csv` | Barang per nota (500) |
| `data/stock_movements_dummy.csv` | Pergerakan stok (577) |

**Cara menjalankan** (Python 3, tanpa library tambahan, dari root repository):

```bash
python data-science/generate_dataset_dummy.py
```

Seed acak 42, sehingga hasilnya selalu identik. Seluruh parameter ada di bagian `PARAMETER` pada skrip.

**Sumber dan asumsi**

| Aspek | Keterangan |
| --- | --- |
| Daftar produk dan harga acuan | Dari contoh nota **pembelian** toko (nota kulakan, bukan nota penjualan). Pemilik sudah mengizinkan pemakaiannya |
| Harga jual | Harga acuan ditambah margin acak 5-15% (asumsi tim, belum dikonfirmasi pemilik), dibulatkan ke Rp500 |
| Perubahan harga | 2 produk naik 4% pada 26 November 2026 |
| Periode dan jumlah nota | 19 November sampai 3 Desember 2026, 150 nota, jam 07.00-16.59 WITA |
| Item per nota | 1 sampai 8 (rata-rata sekitar 3,3), tanpa produk ganda dalam satu nota |
| Jumlah per item | Acak, rentang bergantung satuan jual (karung 1-5, dus 1-10, pak 3-20, ball 1-3, rak 2-10) |
| Popularitas produk | Acak (sebaran lognormal), dengan dorongan 1,5 kali untuk kategori Beras, Gula, Minyak, Mi instan, dan Telur |
| Pelanggan | 12 pelanggan fiktif (nama, telepon, dan alamat karangan) |
| Status pemenuhan | 85% delivered, 10% ready, 5% draft (peluang acak) |
| Status bayar | Hanya nota delivered yang dibayar (mengikuti alur pembayaran FS). Lainnya unpaid. Status partial hanya sebagai data historis tanpa `paid_at` |
| Stok | `stock_movements_dummy.csv` dibuat dari transaksi: stok awal minimal dua lot per produk pada 19 November 2026, restock kira-kira mingguan (geser acak ±1 hari), jumlah restock = kebutuhan satu interval x faktor pengaman acak 1,1-1,8 dibulatkan ke lot (karung 5, dus 10, pak 10, ball 5, rak 10). Nota draft tidak memotong stok. `stock` pada produk = stok akhir. Jadwal, faktor, dan lot adalah asumsi tim |
| Pembuatan skrip | Dibantu AI |

Pola popularitas, jumlah per nota, komposisi status, dan lintasan stok adalah hasil **rancangan**, bukan temuan tentang toko.

**Pengecekan otomatis.** Skrip berhenti dengan pesan galat bila ada aturan skema yang dilanggar: nomor nota dan SKU unik, `subtotal = quantity x unit_price`, `total_amount` sama dengan jumlah subtotal item, kategori sah, kunci tamu (`product_id`, `customer_id`, `transaction_id`) ada, quantity > 0, serta status bayar konsisten dengan metode bayar dan `paid_at`. Untuk pergerakan stok: stok tidak pernah negatif, `stock_after = stock_before + quantity_change`, `sale` hanya berasal dari nota ready/delivered, total `sale` per produk sama dengan total kuantitas item, dan stok akhir produk sama dengan pergerakan terakhirnya. Dijalankan dua kali menghasilkan berkas identik.

**Keterbatasan**
- Tidak ada data penjualan riil sebagai pembanding, sehingga pola pada data ini mencerminkan asumsi pembuatan dan perlu divalidasi dengan data toko sebelum dipakai untuk keputusan bisnis.
- Data stok dibuat tanpa kejadian stok habis (database melarang stok negatif), sehingga lintasan stok adalah hasil rancangan dan analisis risiko stok berstatus demonstrasi metode.
- Format angka, waktu, dan kunci JSON `customer_snapshot` mengikuti perkiraan dari skema dan perlu dicocokkan dengan ekspor dari FS.

### 3.2 Dataset Intent (`data/dataset_intent_dummy.csv`)

Dataset ini dibuat terpisah dari skrip di atas. Penjelasan lengkap cara pembuatannya ada di [notebook Colab](https://colab.research.google.com/drive/1J9_QmdL4OCjBbZYe-H_RXiq-kUIGftn6), bagian "Dokumentasi pembuatan data".

| Aspek | Keterangan |
| --- | --- |
| Isi | 250 pesan dummy, 5 kelas intent (50 per kelas) |
| Pembuat dan metode | Jovan Bagas Pangestu. Pesan disusun manual dengan bantuan AI, lalu diperiksa satu per satu |
| Terinspirasi chat asli? | Tidak. Semua pesan karangan sendiri, tidak ada chat pelanggan asli yang dilihat atau dipakai |
| Penggunaan AI | Dipakai sebagai asisten pada 25-26 November 2026. Prompt tidak disimpan di repository |
| Penyaringan | Dicek kosong, duplikat persis, dan label sah lewat `evaluasi_intent.py` (bagian 6) |
| Data pribadi | Tidak ada nomor telepon, identitas pelanggan, maupun riwayat chat asli |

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
| `created_at`, `updated_at` | timestamp     | `2026-11-19 08:00:00+08`              | Waktu pembuatan dan pembaruan (WITA).                                     |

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
| `client_transaction_id` | uuid          | `4767d76c-...`                   | Dibuat skrip dengan seed.                       |
| `invoice_number`        | string        | `NT-000000000001`                | `NT-` + 12 digit, unik.                         |
| `transaction_date`      | timestamp     | `2026-11-19 07:15:12+08`         | Waktu nota (WITA).                              |
| `total_amount`          | numeric(14,2) | `4096500.00`                     | Jumlah `subtotal` semua item nota.              |
| `payment_method`        | string        | `cash`, `transfer`               | Kosong bila `unpaid`.                           |
| `payment_status`        | string        | `unpaid`, `paid`, `partial`      | Status pembayaran.                              |
| `notes`                 | string        | (kosong)                         | Catatan.                                        |
| `created_at`            | timestamp     | `2026-11-19 07:15:16+08`         | Waktu pencatatan.                               |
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
| `created_at`      | timestamp     | `2026-11-19 07:15:16+08` | Waktu pencatatan (WITA).                                                  |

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
- **Dataset transaksi:** Lima file transaksi dummy (bagian 3) disiapkan untuk uji aplikasi dan notebook analisis. Penyesuaian format dengan hasil ekspor riwayat nota dari tim FS dilakukan setelah contoh ekspor tersedia.

---

## 9. Batasan & Rekomendasi Pekerjaan Data Science Selanjutnya

1. **Keterbatasan Data Dummy:** Seluruh kalimat intent ditulis secara sintetis dari sumber internal, sehingga ragam bahasa percakapan, slang Bontang, dan variasi singkatan lokal masih terbatas.
2. **Tidak Ada Data Penjualan Riil:** Dataset transaksi (bagian 3) adalah dummy. Pola di dalamnya hasil rancangan dan perlu divalidasi dengan data toko sebelum dipakai untuk keputusan bisnis.
3. **Rekomendasi Pekerjaan Selanjutnya:**
   - Menjalankan ulang notebook analisis (`notebooks/analisis_transaksi_dummy.ipynb`) pada ekspor riwayat nota asli dari tim FS, lalu memperbarui hasilnya.
   - Mengganti ambang risiko stok (7 hari) dan jadwal restock dengan kebiasaan toko yang sebenarnya setelah dikonfirmasi pemilik.
     
---

## 10. Hasil Analisis Transaksi (Pertanyaan Bisnis 4 dan 5)

> Analisis memakai **data dummy** (bagian 3.1). Hasilnya adalah demonstrasi metode, bukan temuan tentang Toko Indo Telur.

**Notebook:** `notebooks/analisis_transaksi_dummy.ipynb` (Google Colab, Python dengan pandas). Notebook membaca lima CSV transaksi langsung dari repository dan dapat dijalankan ulang dari atas ke bawah. Untuk memakai data riil, ganti sumber data pada sel pemuat dengan ekspor riwayat nota dari sistem.

**Tahapan:** gathering, assessing, cleaning, analisis, dan validasi. Assessing memeriksa nilai kosong, duplikat, konsistensi hitungan, kunci antar tabel, dan aturan stok. Hasilnya bersih: tidak ada duplikat atau nilai tidak valid, dan nilai kosong yang ada sah menurut skema. Nota berstatus `draft` (4 nota, 6 item) tidak dihitung sebagai penjualan karena belum memotong stok, sehingga analisis memakai 146 nota (494 item).

### 10.1 Pertanyaan 4: produk dan nota

| Ukuran                       | Hasil                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Produk paling sering di nota | Minyak Goreng Sunco 2 Liter (41 nota, 28,1%), Naraya Soya (29), Beras Ayam Jantan 10 kg (25)       |
| Produk bernilai terbesar     | Apollo Pandan (Rp84,4 juta, 11,8%), Coffeemix, Minyak Goreng Sunco                                 |
| Item per nota                | Rata-rata 3,4 (median 3, rentang 1-8)                                                              |
| Nilai per nota               | Rata-rata Rp4.898.062, median Rp3.955.000 (rentang Rp53.000 sampai Rp21.785.500)                   |

Produk yang sering muncul belum tentu bernilai besar (Naraya Soya: 19,9% nota tetapi 3,3% nilai). Jumlah tidak dijumlahkan lintas satuan, sehingga perbandingan memakai jumlah nota dan nilai rupiah. Rata-rata item per nota 3,4 dihitung pada 146 nota non-draft, sedangkan 3,3 pada bagian 3.1 dihitung pada seluruh 150 nota.

### 10.2 Pertanyaan 5: risiko stok habis

Laju harian = total terjual / 15 hari. Hari cukup = stok akhir / laju harian. Ambang risiko tinggi adalah kurang dari 7 hari (asumsi, sesuai interval restock pada data dummy).

| Status               | Jumlah produk |
| -------------------- | :-----------: |
| Tinggi (< 7 hari)    |      33       |
| Sedang (7-14 hari)   |       6       |
| Aman (>= 14 hari)    |       5       |
| Tanpa penjualan      |       1       |

Paling rawan: Naraya Soya (cukup 0,5 hari), Indomie Soto Lamongan (1,5), dan Orange Water (1,7). Hasil ini **bukan temuan tentang toko**: stok dan restock disimulasikan seperlunya untuk menutup kebutuhan satu interval, sehingga stok akhir periode rendah untuk hampir semua produk. Nilai analisis ada pada rumus dan ambangnya.

### 10.3 Validasi

Lima nota sampel (id 1, 25, 60, 100, 140) dihitung ulang manual baris per baris dan cocok dengan `total_amount` serta notebook. Total terjual per produk dari item nota sama dengan dari pergerakan stok (selisih 0, 44 produk), dan total penjualan dari item sama dengan dari total nota non-draft (Rp715.117.000). Validasi ini memeriksa ketepatan perhitungan dan konsistensi antar tabel, bukan keterwakilan data terhadap toko.

### 10.4 Rekomendasi bersyarat

Berlaku bila pola serupa terlihat pada data riil toko:

1. Layar nota: dukung pemilihan beberapa barang dengan cepat dan tampilkan produk yang sering muncul lebih dulu, karena nota biasa memuat sekitar 3 jenis barang.
2. Chatbot: prioritaskan pengenalan nama dan ejaan variasi untuk produk yang paling sering muncul di nota.
3. Peringatan stok menipis: pakai rumus hari cukup dengan ambang yang disesuaikan interval restock toko.

### 10.5 Keterbatasan

Seluruh data dummy. Periode hanya 15 hari, sehingga pola musiman dan jam ramai tidak dianalisis. Stok disimulasikan tanpa kejadian stok habis. Hasil perlu divalidasi dengan data riil toko sebelum dipakai untuk keputusan bisnis.

---

## 11. Urutan Produk dan Pelanggan

Algoritma ini dibuat supaya produk dengan total penjualan terbesar dan pelanggan yang paling sering membeli tampil lebih dulu dan lebih mudah dicari. Produk diurutkan dari total quantity yang terjual dalam 90 hari terakhir. Pelanggan diurutkan dari jumlah nota dalam 90 hari terakhir.

Hanya nota berstatus `ready` dan `delivered` yang dihitung. Nota `draft` tidak dihitung karena belum menjadi penjualan. Stok yang tersisa juga tidak dipakai untuk menentukan urutan produk. Sebagai contoh, produk yang dipesan 50 dalam satu nota tampil di atas produk yang dipesan 1 dalam empat nota berbeda karena total penjualannya lebih besar.

Kalau total quantity produk sama, produk yang muncul di jumlah nota lebih banyak tampil lebih dulu. Kalau masih sama, urutannya ditentukan dari waktu terakhir terjual lalu nama dan id. Untuk pelanggan, kalau jumlah notanya sama, pelanggan yang terakhir membeli tampil lebih dulu lalu urutannya mengikuti nama dan id. Produk dan pelanggan yang belum pernah muncul di nota tetap ditampilkan di bawah.

Query pengurutan dipasang pada snapshot dashboard di `backend/src/routes/dashboard.routes.js`. Frontend tidak diubah karena urutan dari backend dipertahankan saat pencarian dan pembagian halaman. Pemilih produk dan pelanggan saat membuat nota memakai data yang sama sehingga urutan barang pada tahap 2 Nota baru sama dengan urutan pada halaman produk.

Dokumen lengkapnya ada di `algoritma-urutan-produk-pelanggan.md`. Script `hitung_ranking.py` dipakai untuk memeriksa hitungan yang sama pada data dummy. Algoritma ini sudah dites dengan `npm run test:dashboard` dan tes manual di web lokal dengan membuat nota uji.

Batasan algoritma ini adalah total quantity dibandingkan apa adanya walaupun satuan produk berbeda. Riwayat nota yang masih sedikit juga membuat urutannya mudah berubah. Produk baru akan berada di bawah sampai produk tersebut muncul di nota yang selesai. Rentang 90 hari masih berupa pilihan awal dan dapat disesuaikan setelah data penjualan asli terkumpul.

---

## 12. Panduan Menjalankan Ulang dan Memvalidasi Hasil

Bagian ini merangkum cara memeriksa ulang hasil Data Science dari awal. Semua perintah dijalankan dari folder utama repository kecuali perintah tes dashboard yang dijalankan dari folder backend.

### 12.1 Pemeriksaan yang perlu disiapkan

- Python 3 sudah terpasang
- Node.js dan npm sudah terpasang untuk tes dashboard
- PostgreSQL lokal sudah berjalan untuk tes dashboard
- File `.env` backend sudah dibuat dari contoh yang tersedia dan tidak ikut dipush
- Dataset dummy di folder `data-science/data` tidak diubah sebelum pemeriksaan

### 12.2 Evaluasi dataset intent

Jalankan perintah berikut.

```bash
python data-science/evaluasi_intent.py
```

Hasil yang diharapkan pada dataset saat ini adalah sebagai berikut.

| Pemeriksaan | Hasil |
| --- | --- |
| Jumlah pesan | 250 |
| Jumlah kelas | 5 |
| Pesan per kelas | 50 |
| Baris kosong | 0 |
| Teks duplikat persis | 0 |
| Label di luar kelas sah | 0 |
| Accuracy Konfigurasi A | 0.86 |
| Macro-F1 Konfigurasi A | 0.86 |
| Accuracy Konfigurasi B | 0.86 |
| Macro-F1 Konfigurasi B | 0.86 |

Angka tersebut hanya menunjukkan bahwa dataset dan proses evaluasi berjalan pada data dummy. Angka itu tidak boleh dibaca sebagai kinerja chatbot pada percakapan pelanggan asli.

### 12.3 Pemeriksaan urutan produk dan pelanggan

Jalankan script ranking pada dataset transaksi dummy.

```bash
python data-science/hitung_ranking.py --data-dir data-science/data
```

Pada data dummy saat ini, rentang hitung berakhir pada 3 Desember 2026 dan nota yang dihitung berjumlah 146. Tiga produk teratas adalah Minyak Goreng Sunco 2 Liter dengan total 208 dus, Naraya Soya dengan total 165 dus, dan Apollo Pandan dengan total 131 dus. Tiga pelanggan teratas adalah Toko Dummy 05 dengan 26 nota, Toko Dummy 04 dengan 24 nota, dan Toko Dummy 10 dengan 20 nota.

Hasil tersebut dipakai untuk memeriksa aturan hitung, bukan untuk menyimpulkan produk atau pelanggan terbaik di toko asli. Seluruh nama pelanggan dan pola transaksinya adalah data dummy.

### 12.4 Contoh pemeriksaan tie breaker

Tie breaker perlu diperiksa karena total penjualan dua produk dapat sama. Contoh berikut memakai data uji sederhana.

| Produk | Total quantity | Jumlah nota | Hasil urutan |
| --- | ---: | ---: | --- |
| Produk A | 50 | 1 | Di atas Produk B |
| Produk B | 43 | 2 | Di bawah Produk A |
| Produk C | 20 | 4 | Di atas Produk D |
| Produk D | 20 | 2 | Di bawah Produk C |

Produk A berada di atas Produk B karena total quantity-nya lebih besar walaupun jumlah notanya lebih sedikit. Produk C berada di atas Produk D karena total quantity keduanya sama, tetapi Produk C muncul pada jumlah nota yang lebih banyak.

Kalau total quantity dan jumlah nota sama, produk yang terakhir terjual tampil lebih dulu. Kalau waktu terakhir terjual juga sama, urutan dilanjutkan dengan nama produk lalu id produk. Aturan ini membuat urutan tetap sama setiap kali data yang sama dimuat ulang.

### 12.5 Tes query dashboard

Periksa sintaks file backend terlebih dahulu.

```bash
node --check backend/src/routes/dashboard.routes.js
```

Perintah tersebut tidak menampilkan keluaran apabila sintaks JavaScript tidak bermasalah. Setelah itu jalankan tes dashboard dari folder backend.

```bash
cd backend
npm run test:dashboard
cd ..
```

Tes dinyatakan lolos apabila baris terakhir diawali kata `OK`. Tes ini memakai skema PostgreSQL terpisah untuk pengujian sehingga data pada database lokal yang dipakai membuka web tidak diganti oleh data tes.

### 12.6 Tes manual pada web lokal

Tes manual dilakukan dengan produk dan pelanggan uji, bukan data pelanggan asli. Urutan pemeriksaan yang dipakai adalah sebagai berikut.

1. Buat beberapa produk uji dengan satuan yang sama.
2. Buat beberapa pelanggan uji.
3. Buat nota berstatus siap dengan jumlah barang yang berbeda.
4. Periksa urutan pada halaman Produk dan stok.
5. Periksa urutan barang pada tahap 2 Nota baru.
6. Periksa urutan pada halaman Pelanggan.
7. Muat ulang halaman dan pastikan urutannya tidak berubah tanpa nota baru.

Pada pengujian lokal, produk yang dipesan 50 dalam satu nota tampil di atas produk yang dipesan 1 dalam empat nota berbeda. Hasil itu sesuai dengan aturan total quantity. Pelanggan yang memiliki dua nota juga tampil di atas pelanggan yang masing-masing memiliki satu nota.

### 12.7 Hal yang perlu diperiksa bila urutan terlihat salah

- Pastikan nota yang dibuat sudah berstatus `ready` atau `delivered`, bukan `draft`
- Pastikan tanggal nota berada dalam rentang 90 hari terakhir
- Pastikan backend sudah memakai query terbaru dan proses backend sudah dimuat ulang
- Pastikan halaman web mengambil snapshot dashboard terbaru setelah nota disimpan
- Periksa apakah total quantity dua produk memang sama sebelum menyimpulkan tie breaker salah
- Periksa satuan produk karena total quantity saat ini dibandingkan apa adanya walaupun satuannya berbeda
- Jangan memakai sisa stok sebagai pembanding karena stok memang tidak dipakai dalam algoritma ini

Batas waktu pada query memakai waktu saat ini, bukan tanggal pada tengah malam. Hal ini penting karena nota yang dibuat pada hari yang sama harus tetap masuk hitungan. Apabila batas atas hanya memakai tanggal, nota yang dibuat setelah tengah malam dapat terlewat dari hasil query.

### 12.8 Checklist sebelum memakai data asli

Data dummy tidak boleh langsung diganti dengan data asli tanpa pemeriksaan berikut.

- Pemilik toko sudah memberi izin penggunaan data
- Nomor telepon dan identitas pelanggan sudah dihapus atau disamarkan
- Percakapan pelanggan asli tidak dimasukkan tanpa izin khusus
- Nama kolom ekspor sama dengan data dictionary pada bagian 5
- Status nota dan status pembayaran memakai nilai yang sama dengan skema aplikasi
- Satuan produk sudah disepakati, terutama untuk kg, liter, butir, bungkus, dan botol
- Produk yang belum ada di katalog dicatat sebagai temuan, bukan dibuang diam-diam
- Rentang 90 hari ditinjau lagi berdasarkan jumlah nota asli yang tersedia
- Ambang risiko stok ditinjau lagi berdasarkan jadwal restock toko
- Hasil analisis ditulis sebagai temuan toko hanya setelah datanya benar-benar berasal dari toko

Checklist ini menjaga agar metode yang sudah dibuat pada data dummy dapat dipakai ulang tanpa mencampurkan data pribadi pelanggan ke repository.
```