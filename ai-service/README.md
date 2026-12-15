# Toko Indo Telur — AI Service (`ai-service/`)

Layanan AI berbasis **FastAPI** untuk proyek capstone **Asah 2026 (Tim A26-CS201 — Toko Indo Telur)** yang menangani klasifikasi maksud pesan pelanggan WhatsApp (*intent classification*), pencocokan katalog produk aktif secara *read-only*, serta penyusunan saran balasan generatif berbasis **Google Gemini API** dengan *factuality guard* dan *fallback* aturan sederhana.

> **Batasan MVP:** Layanan ini dibangun untuk **demonstrasi dan validasi kebutuhan MVP** (bukan klaim siap produksi ataupun klaim capaian penjualan nyata UMKM). Seluruh akses ke data produk bersifat ***read-only*** (`BR-08`) sehingga chatbot tidak pernah mengubah stok maupun transaksi.

---

## 1. Masalah Bisnis & Tujuan Klasifikasi Maksud Pesan

**Toko Indo Telur** (grosir sembako di Bontang) menerima pesanan dari warung dan pelanggan melalui WhatsApp sementara pencatatan dilakukan manual oleh satu orang. Saat pesan masuk meningkat, balasan awal untuk pertanyaan berulang (sapaan, cara pesan, cek stok, dan cek harga) sering tertunda.

Tujuan layanan AI ini adalah menyediakan respons awal yang cepat, sopan, dan terarah dengan mengklasifikasikan setiap pesan pelanggan ke dalam **5 kelas intent**:

| Kelas Intent | Deskripsi | Contoh Pesan |
| --- | --- | --- |
| `sapaan` | Sapaan pembuka percakapan | `"halo"`, `"selamat pagi bu"`, `"assalamualaikum"` |
| `format_pesanan` | Niat memesan atau menanyakan cara/format order | `"mau pesan"`, `"cara order gimana?"`, `"bisa pesan telur 2 rak?"` |
| `cek_stok` | Pertanyaan ketersediaan barang | `"stok telur ada?"`, `"stok telor ready ga?"` |
| `cek_harga` | Pertanyaan harga barang | `"harga gula berapa?"`, `"harga gulaa brp?"` |
| `lainnya` | Pesan di luar cakupan bot (komplain, pembayaran khusus, jadwal antar, atau teks acak) | `"komplain barang kemarin pecah"`, `"asdfghjkl 12345"` |

---

## 2. Sumber Dataset, Status Model & Alur Handoff Data Science

### Dataset Pelatihan Aktif & Riwayat Dataset
1. **Dataset Pelatihan Aktif — Handoff Tim Data Science (`data-science/data/dataset_intent_dummy.csv`):**
   - Model aktif (`artifacts/intent_model.joblib`) telah dilatih ulang menggunakan dataset handoff Data Science berisi **250 baris mentah** yang menghasilkan **238 baris unik** setelah normalisasi teks & deduplikasi (`0` konflik label; `12` duplikat teks ternormalisasi dihapus sebelum pemisahan data).
   - Distribusi kelas setelah deduplikasi: `cek_harga: 50`, `cek_stok: 49`, `format_pesanan: 50`, `lainnya: 49`, `sapaan: 40`.
   - Dibagi secara stratified **80/20** (`random_state = 42`) menjadi **190 sampel latih** dan **48 sampel uji** tanpa irisan data.
2. **Dataset Dummy Awal Pekan 1 (`ai-service/data/intent_dataset_dummy.csv`):**
   - Dataset dummy sintetis internal awal yang digunakan pada Pekan 1 sebelum handoff dataset Data Science (**202 baris mentah** $\rightarrow$ **200 baris unik**, seimbang 40 sampel per kelas). Tetap dipertahankan sebagai data uji lokal tambahan bersama katalog contoh `ai-service/data/sample_products.json`.
3. **Privasi & Batasan Data (`BR-09` & `NFR-05`):**
   - Seluruh dataset bersifat **sintetis/dummy tanpa PII** (tidak memuat nomor telepon, nama pelanggan nyata, maupun isi percakapan WhatsApp asli UMKM). Metrik evaluasi pada data dummy **tidak diklaim** mewakili performa produksi ataupun kinerja penjualan nyata UMKM.

> **Catatan Perbandingan dengan Baseline Standalone DS (`data-science/README.md` §6):**
> Jangan membandingkan langsung metrik model aktif `ai-service` dengan angka baseline standalone `data-science/evaluasi_intent.py` (**Accuracy `0.86`**, **Macro-F1 `0.86`**) karena prapemrosesan & deduplikasi teks (238 baris unik vs 250 baris mentah), ukuran split uji (`48` vs `50` sampel), serta ekstraksi fitur dan algoritmanya berbeda.

### Skema CSV & Cara Retrain (`DS-04`)
Untuk melatih ulang model dengan dataset terbaru atau dataset final `DS-04`, siapkan CSV UTF-8 dengan dua kolom header (`text,intent`):
```csv
text,intent
stok telor ada?,cek_stok
harga gulaa brp?,cek_harga
```
Lalu jalankan skrip pelatihan resmi dari folder `ai-service/`:
```bash
python src/train_evaluate.py \
  --dataset ../data-science/data/dataset_intent_dummy.csv \
  --output-model artifacts/intent_model.joblib \
  --output-report artifacts/evaluation_report.json
```
Skrip secara otomatis menormalkan teks, mendeduplikasi data (dan menolak label konflik/tidak sah), membagi train/test (80/20 stratified), membandingkan 3 model pipeline + 5-Fold CV, mengekspor model terbaik baru, dan memperbarui `artifacts/evaluation_report.json`.

---

## 3. Langkah Preprocessing Teks & Normalisasi Typo

Seluruh teks pesan pelanggan (saat pelatihan maupun inferensi) diproses secara identik oleh `normalize_text()` pada `src/preprocessing.py`:

1. **Casefolding & penghapusan apostrof intra-kata**: Mengubah seluruh teks menjadi huruf kecil (*lowercase*) dan menghapus tanda apostrof/petik tunggal di dalam kata (`'`, `'`, `'`, `` ` ``) agar variasi ejaan salam tetap menyatu (contoh: `assalamu'alaikum` $\rightarrow$ `assalamualaikum`).
2. **Pembersihan karakter non-alfanumerik**: Menghapus tanda baca dan simbol berisik (`?`, `!`, `.`, `,`, dll.) sambil mempertahankan huruf, angka, dan spasi.
3. **Pemangkasan huruf berulang ($\ge 3$ kali)**: Mengubah pengulangan huruf berlebihan menjadi satu karakter (contoh: `gulaaaa` $\rightarrow$ `gula`, `haloooo` $\rightarrow$ `halo`).
4. **Normalisasi kamus slang & typo (`TYPO_MAP`) + vokal ganda akhir**: Memetakan singkatan dan salah ketik umum chat grosir sembako Indonesia — termasuk variasi dari dataset Data Science — seperti `telor`/`tlr` $\rightarrow$ `telur`, `gulaa` $\rightarrow$ `gula`, `brp`/`brpa`/`brapa` $\rightarrow$ `berapa`, `hrg`/`hrga` $\rightarrow$ `harga`, `ready`/`redi`/`redy` $\rightarrow$ `ada`, `migor` $\rightarrow$ `minyak goreng`, `trigu` $\rightarrow$ `terigu`, `psn`/`pesen`/`order` $\rightarrow$ `pesan`, `ga`/`gak`/`gk`/`nggak`/`tdk` $\rightarrow$ `tidak`, serta variasi sapaan `hlo`/`hy`/`hai`/`p` $\rightarrow$ `halo` dan `asalamualaikum`/`asslm` $\rightarrow$ `assalamualaikum`. Token yang tidak cocok langsung dipangkas vokal ganda akhirnya lalu dicek ulang ke `TYPO_MAP`. Token `min` sengaja tidak dipetakan global agar frasa seperti `"min order berapa?"` tetap mempertahankan makna minimal pesanan.
5. **Normalisasi spasi**: Menggabungkan spasi ganda dan menghapus spasi di awal/akhir teks.

Untuk pencarian produk (`src/product_matcher.py`), kueri yang sudah dinormalisasi dibersihkan dari *stopword* tanya/sapaan, difilter ketat hanya pada produk aktif (`is_active == True`), lalu dicocokkan dengan **RapidFuzz** (*token-to-token alignment* & skor *tie-breaker* ukuran kemasan) sehingga mampu membedakan status `matched`, `missing_product_name` (mis. `"stok ada?"`), dan `not_found` (mis. `"stok emas batangan ada?"`).

---

## 4. Model yang Dilatih & Pembagian Train/Test Bebas *Data Leakage*

Skrip `src/train_evaluate.py` melatih dan membandingkan **3 kandidat pipeline `scikit-learn`** pada pembagian data dan metrik yang identik:

- **Pencegahan *data leakage*:** Teks dinormalisasi dan dideduplikasi **sebelum** dilakukan pemisahan data (`250` baris mentah $\rightarrow$ `238` baris unik, `0` konflik label). Skrip melakukan asersi eksplisit bahwa irisan `set(x_train).intersection(set(x_test))` wajib kosong.
- **Pembagian data:** Stratified split **80/20** (`train_size = 190`, `test_size = 48`, `random_state = 42`; `10` sampel uji masing-masing untuk `cek_harga`, `cek_stok`, `format_pesanan`, `lainnya`, dan `8` sampel uji untuk `sapaan`). Seluruh *vectorizer* TF-IDF hanya di-`fit` pada `x_train` (termasuk di dalam setiap fold 5-Fold CV).

| ID Model | Konfigurasi Pipeline | Karakteristik |
| --- | --- | --- |
| `tfidf_logreg` | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5, sublinear_tf=True)` + `LogisticRegression(max_iter=1000, random_state=42)` | Probabilitas terkalibrasi, cepat, tahan typo via *char n-gram*. |
| `tfidf_linear_svc` | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5, sublinear_tf=True)` + `CalibratedClassifierCV(LinearSVC(random_state=42), cv=3)` | Margin pemisah kuat untuk teks chat pendek + probabilitas terkalibrasi via `predict_proba`. |
| `tfidf_multinomial_nb` | `TfidfVectorizer(word 1-2, sublinear_tf=True)` + `MultinomialNB()` | Baseline probabilistik klasik yang ringan dan sangat cepat. |

Model terbaik disimpan ke `artifacts/intent_model.joblib` (terpisah dari fungsi kustom sehingga aman di-load dengan `joblib.load`) dan laporan lengkap disimpan ke `artifacts/evaluation_report.json`.

---

## 5. Penyedia API Generatif Proprietary, Guardrails & Fallback

- **Penyedia & Orkestrasi LangChain:** **Google Gemini API** (`gemini-3.5-flash-lite`) diorkestrasi sepenuhnya melalui pipeline **LCEL LangChain** (`history_trimmer | ChatPromptTemplate | ChatGoogleGenerativeAI | output_parser` memakai `langchain-core` + `langchain-google-genai`, tanpa *direct API calling*). Klien diinisialisasi secara *lazy* di sisi server (`src/generative_service.py`), dengan `GEMINI_API_KEY` hanya dibaca dari variabel lingkungan / `.env` (`NFR-04`).
- **Manajemen *Context Window* Multi-Turn & Perkiraan Subtotal (`src/conversation_memory.py` & `src/product_matcher.py`):**
  - Setiap sesi pelanggan (`session_id` / `sender_id`) menyimpan riwayat pesan `HumanMessage`/`AIMessage` yang dipangkas dengan **`trim_messages(..., strategy="last")`** (termasuk di dalam rantai LCEL) sesuai `CHAT_HISTORY_MAX_MESSAGES` (default `10` pesan / 5 giliran penuh) dan kedaluwarsa otomatis (`CHAT_SESSION_TTL_SECONDS=1800`).
  - Menyimpan referensi produk terakhir yang terverifikasi pada sesi aktif sehingga pertanyaan lanjutan tanpa mengulang nama produk (mis. `"harga gulaa?"` → `"kalau stoknya masih ada?"` atau `"kalau beli 5 kg berapa?"`) tetap menjawab produk tersebut dengan data katalog **live terbaru** (*re-verified*) serta perhitungan perkiraan subtotal secara deterministik di Python (diverifikasi oleh *factuality guard*).
  - Sesi dapat direset kapan saja melalui `DELETE /ai/sessions/{session_id}` atau flag `reset_session: true` pada `POST /ai/chatbot/respond`.
- **Batasan & Pengendalian Operasional (`Risiko #6`):**
  - **Timeout terkontrol:** `GEMINI_TIMEOUT_SECONDS` (default `15` detik).
  - **Batas pemakaian (*rate cap*):** `SlidingWindowRateLimiter` lokal sebesar `GEMINI_MAX_CALLS_PER_MINUTE` (default `30` panggilan/menit).
  - **Minimisasi data (tanpa PII):** Prompt ke Gemini hanya memuat isi pesan, intent terdeteksi, dan metadata produk terverifikasi server (tanpa nomor HP/identitas pelanggan).
  - **Logging & simulasi kegagalan:** Setiap kegagalan (timeout, error API, rate limit, pelanggaran guard) dicatat di log server, dan flag request `simulate_failure=true` disediakan untuk menguji jalur *fallback* (`TC-10`).
- **Pemeriksaan Pasca-Generasi (*Factuality Guard* — `validate_generated_reply`):**
  Sebelum jawaban Gemini dikirim ke pengguna, guard memverifikasi:
  1. Panjang teks wajar (`10–1500` karakter).
  2. Tidak ada klaim mutasi stok atau pembayaran selesai (mis. *"stok sudah dikurangi"*, `BR-08`).
  3. Untuk `cek_harga` yang cocok: wajib memuat angka harga Rupiah **persis** sama dengan data server dan dilarang menambahkan angka harga Rp lain yang bertentangan.
  4. Untuk `cek_stok` / `cek_harga` yang cocok: wajib memuat status stok deterministik (`tersedia` / `menipis` / `habis`) serta kata **`perkiraan`**.
  5. Untuk produk `not_found`: dilarang mengarang nominal harga `Rp` apa pun.
  6. Jika `auto_reply_stock_enabled=false` pada `cek_stok`: dilarang membocorkan status stok.
- **Fallback Aturan Sederhana (`build_fallback_reply`):** Jika API key belum diisi, timeout, error jaringan/kuota, rate limit tercapai, `simulate_failure=true`, atau output gagal *factuality guard*, sistem otomatis mengembalikan templat jawaban bahasa Indonesia yang deterministik (`source: "fallback_rule"`, `fallback_used: true`).
- **Mitigasi Stok Offline (`Risiko #3`):**
  - Status stok dihitung deterministik di kode (`<= 0` $\rightarrow$ `habis`, `<= LOW_STOCK_THRESHOLD` [default `5`] $\rightarrow$ `menipis`, `> threshold` $\rightarrow$ `tersedia`) disertai catatan wajib bahwa stok bersifat **perkiraan**.
  - Toggle **`AUTO_REPLY_STOCK_ENABLED`** (via `.env` atau override per request) memungkinkan pemilik menonaktifkan jawaban stok otomatis untuk intent `cek_stok`, sehingga bot membalas sopan bahwa pemilik akan mengecek dan membalas secara manual.

---

## 6. Library & Dependensi (`requirements.txt`)

| Paket | Versi (`requirements.txt`) | Fungsi |
| --- | --- | --- |
| `fastapi` | `>=0.115.0,<1.0.0` | Framework REST API & dokumentasi Swagger `/docs` |
| `uvicorn[standard]` | `>=0.32.0,<1.0.0` | ASGI server untuk menjalankan FastAPI |
| `pydantic` | `>=2.9.0,<3.0.0` | Validasi skema request/response yang ketat |
| `pydantic-settings` | `>=2.6.0,<3.0.0` | Manajemen konfigurasi dari environment / `.env` |
| `python-dotenv` | `>=1.0.1,<2.0.0` | Pembacaan file `.env` pada pengembangan lokal |
| `scikit-learn` | `>=1.5.0,<2.0.0` | TF-IDF, `LogisticRegression`, `LinearSVC`, `MultinomialNB`, evaluasi metrik |
| `joblib` | `>=1.4.0,<2.0.0` | Serialisasi dan pemuatan artefak model terlatih |
| `rapidfuzz` | `>=3.10.0,<4.0.0` | Pencocokan nama produk toleran typo |
| `httpx` | `>=0.27.0,<1.0.0` | Klien HTTP *read-only* (`GET /api/products`) ke backend Express |
| `langchain-core` | `>=0.3.0,<2.0.0` | Pipeline LCEL (`RunnablePassthrough`, `ChatPromptTemplate`, `MessagesPlaceholder`, `trim_messages`, `RunnableLambda`) |
| `langchain-google-genai` | `>=2.0.0,<5.0.0` | Integrasi `ChatGoogleGenerativeAI` untuk orkestrasi Gemini |
| `pytest` | `>=8.3.0,<9.0.0` | Pengujian otomatis unit, endpoint API, LangChain context window, subtotal deterministik, dan skenario chatbot |

---

## 7. Hasil Evaluasi Perbandingan 3 Model

Seluruh angka berikut diambil langsung dari `artifacts/evaluation_report.json` (dataset `data-science/data/dataset_intent_dummy.csv`: **250** baris mentah $\rightarrow$ **238** baris unik dengan `0` konflik label, split stratified **80/20** dengan **190** sampel latih dan **48** sampel uji identik, `random_state = 42`):

| Model | Konfigurasi Pipeline | Accuracy (Test) | Macro-F1 (Test) | 5-Fold CV Accuracy (Train) | 5-Fold CV Macro-F1 (Train) | Latensi (ms/pesan) | Status |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`tfidf_linear_svc`** | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5) + CalibratedClassifierCV(LinearSVC, cv=3)` | **0.9583** | **0.9599** | `0.9211 ± 0.0471` | `0.9203 ± 0.0477` | `7.2205` | **Terpilih** |
| `tfidf_logreg` | `FeatureUnion(TF-IDF word 1-2 + char_wb 3-5) + LogisticRegression(max_iter=1000)` | `0.9375` | `0.9366` | `0.9105 ± 0.0459` | `0.9103 ± 0.0460` | `3.1445` | Pembanding |
| `tfidf_multinomial_nb` | `TfidfVectorizer(word 1-2) + MultinomialNB()` | `0.8542` | `0.8526` | `0.8474 ± 0.0421` | `0.8403 ± 0.0421` | `1.2887` | Baseline |

### Ringkasan Metrik Per Kelas — Model Terpilih (`tfidf_linear_svc`, `test_size = 48`)

| Kelas Intent | Precision | Recall | F1-Score | Support |
| --- | :---: | :---: | :---: | :---: |
| `cek_harga` | `1.0000` | `1.0000` | `1.0000` | `10` |
| `cek_stok` | `1.0000` | `0.9000` | `0.9474` | `10` |
| `format_pesanan` | `0.9091` | `1.0000` | `0.9524` | `10` |
| `lainnya` | `0.9000` | `0.9000` | `0.9000` | `10` |
| `sapaan` | `1.0000` | `1.0000` | `1.0000` | `8` |
| **Macro Avg** | **`0.9618`** | **`0.9600`** | **`0.9599`** | **`48`** |

> **Catatan Evaluasi & Larangan Perbandingan Langsung (`data-science/README.md` §6):**
> - Angka evaluasi di atas **tidak boleh dibandingkan secara langsung** dengan baseline standalone Data Science (`data-science/evaluasi_intent.py`: **Accuracy `0.86`**, **Macro-F1 `0.86`**) karena prapemrosesan/deduplikasi teks (238 baris unik vs 250 baris mentah), pemisahan set uji (`48` vs `50` sampel), serta ekstraksi fitur dan algoritma yang digunakan berbeda.
> - Metrik di atas berasal dari data dummy sintetis tanpa PII dan bukan klaim akurasi produksi maupun capaian bisnis nyata UMKM.

---

## 8. Alasan Pemilihan Model Terbaik

Model **`tfidf_linear_svc`** dipilih sebagai model aktif berdasarkan kriteria seleksi terukur (**Macro-F1 tertinggi**, dengan *tie-breaker* Accuracy lalu latensi terendah):

1. **Macro-F1 dan Accuracy tertinggi pada test set identik & validasi silang:** `tfidf_linear_svc` meraih Test Macro-F1 **`0.9599`** dan Test Accuracy **`0.9583`** (pada `48` sampel uji) serta 5-Fold CV tertinggi pada data latih (`Macro-F1 0.9203 ± 0.0477`, `Accuracy 0.9211 ± 0.0471`), mengungguli `tfidf_logreg` (Test `0.9366` / `0.9375`; CV Macro-F1 `0.9103 ± 0.0460`) dan `tfidf_multinomial_nb` (Test `0.8526` / `0.8542`; CV Macro-F1 `0.8403 ± 0.0421`), terutama pada pemisahan kelas `lainnya` (`F1 = 0.9000` vs `0.8421` pada LogReg dan `0.6250` pada MultinomialNB) serta `sapaan` (`F1 = 1.0000`).
2. **Tahan terhadap typo & pesan singkat:** Penggunaan `FeatureUnion` gabungan *word n-gram* `(1, 2)` dan *character n-gram* `char_wb (3, 5)` bersama normalisasi typo (`assalamu'alaikum`, `hlo`, `hy`, `tlr`, `pesen`, `nggak`) membantu menangani variasi ejaan dan singkatan pelanggan grosir.
3. **Skor probabilitas siap pakai untuk API:** Pembungkus `CalibratedClassifierCV(LinearSVC, cv=3)` menyediakan `predict_proba` sehingga endpoint `/ai/predict-intent` dapat mengembalikan `confidence` dan distribusi `scores` seluruh kelas secara konsisten.
4. **Latensi tetap sangat rendah:** Rata-rata **`7.2205 ms/pesan`** jauh di bawah ambang respons interaktif chat sehingga tidak menjadi hambatan performa pada layanan REST API. *Confusion matrix* dan ringkasan 5-Fold CV tiap kandidat tersimpan lengkap di `artifacts/evaluation_report.json`.

---

## 9. Kontrak Endpoint REST API

Port default: **`8000`** (Swagger interaktif tersedia di `GET /docs`). Seluruh respons sukses maupun error (`400`/`422`/`500`/`503`) mengikuti envelope konsisten dengan backend Express:
```json
{ "success": true, "message": "...", "data": { ... } }
```

### 1) `GET /ai/health`
Memeriksa kesehatan layanan, status pemuatan model, dan konfigurasi non-rahasia (tanpa membocorkan API key).
```bash
curl http://localhost:8000/ai/health
```
Contoh respons (`200 OK`):
```json
{
  "success": true,
  "message": "Toko Indo Telur AI Service berjalan",
  "data": {
    "status": "ok",
    "service": "toko-indo-telur-ai-service",
    "model_loaded": true,
    "model_name": "tfidf_linear_svc",
    "gemini_configured": false,
    "gemini_model": "gemini-3.5-flash-lite",
    "auto_reply_stock_enabled": true,
    "low_stock_threshold": 5.0,
    "backend_configured": true,
    "api_key_auth_enabled": false
  }
}
```

### 2) `POST /ai/predict-intent`
Mengklasifikasikan intent pesan pelanggan dan mengembalikan teks ternormalisasi beserta probabilitas tiap kelas.
```bash
curl -X POST http://localhost:8000/ai/predict-intent \
  -H "Content-Type: application/json" \
  -d '{"message": "stok telor ada?"}'
```
Contoh respons (`200 OK`):
```json
{
  "success": true,
  "message": "Prediksi intent berhasil",
  "data": {
    "original_message": "stok telor ada?",
    "normalized_message": "stok telur ada",
    "intent": "cek_stok",
    "confidence": 0.9611,
    "scores": {
      "cek_stok": 0.9611,
      "format_pesanan": 0.0196,
      "sapaan": 0.0114,
      "cek_harga": 0.0045,
      "lainnya": 0.0034
    }
  }
}
```
Contoh respons input tidak valid (`422 Unprocessable Entity` untuk pesan kosong/non-string):
```json
{
  "success": false,
  "message": "message: Pesan tidak boleh kosong atau hanya spasi.",
  "data": null
}
```

### 3) `POST /ai/suggest-reply`
Menghasilkan saran balasan berbasis Gemini dengan *factuality guard*, atau jatuh ke *fallback* aturan sederhana (`simulate_failure=true` dapat dipakai untuk menguji *fallback*).
```bash
curl -X POST http://localhost:8000/ai/suggest-reply \
  -H "Content-Type: application/json" \
  -d '{
    "message": "harga gulaa berapa?",
    "intent": "cek_harga",
    "products": [
      {
        "id": 2,
        "sku": "GUL-1KG",
        "name": "Gula Pasir 1 kg",
        "price": "17500.00",
        "stock": "40.000",
        "unit": "kg",
        "is_active": true
      }
    ],
    "use_generative": true,
    "auto_reply_stock_enabled": true,
    "simulate_failure": false
  }'
```

### 4) `POST /ai/chatbot/respond`
Endpoint orkestrator respons chatbot end-to-end. Endpoint ini menerima input pesan, memprediksi intent, mengambil data produk (dari payload / *read-only* backend `GET /api/products` / sampel fallback), dan menyusun jawaban.

> **Catatan Integrasi WhatsApp:**
> Endpoint AI Service ini berfungsi sebagai **antarmuka simulator / siap-webhook**. Gateway webhook WhatsApp (`GET/POST /api/chatbot/webhook` termasuk validasi signature `X-Hub-Signature-256` Meta dan deduplikasi pesan) diimplementasikan pada **Backend Express (`backend/`)** (lihat `docs/chatbot-integration.md`) dan telah diuji menggunakan mock/simulator serta AI Service publik; pengiriman pesan live ke nomor WhatsApp uji nyata belum dijalankan karena kredensial WhatsApp bisnis/sandbox live belum dikonfigurasi.

```bash
curl -X POST http://localhost:8000/ai/chatbot/respond \
  -H "Content-Type: application/json" \
  -d '{
    "message": "stok telor ada?",
    "sender_id": "test-user-01",
    "channel": "simulator",
    "use_generative": true,
    "auto_reply_stock_enabled": true,
    "simulate_failure": false
  }'
```

---

## 10. Konfigurasi Autentikasi & Keamanan Sebelum Deployment Publik

Layanan AI Service dilengkapi dengan proteksi opsional berbasis API Key:
- Variabel lingkungan: `AI_SERVICE_API_KEY` pada file `.env`.
- Jika `AI_SERVICE_API_KEY` dibiarkan kosong (kondisi default untuk pengembangan lokal), seluruh endpoint POST dapat diakses secara publik tanpa token.
- **Wajib Sebelum Deployment Publik:** Sebelum mengekspos endpoint AI ke internet publik, setel `AI_SERVICE_API_KEY=<token-rahasia-panjang>` di environment hosting (Render/Railway/Docker). Setiap request ke endpoint POST (`/ai/predict-intent`, `/ai/suggest-reply`, `/ai/chatbot/respond`) wajib menyertakan header:
  ```http
  X-API-Key: <token-rahasia-panjang>
  ```
  Permintaan tanpa header yang valid akan otomatis ditolak dengan status HTTP `401 Unauthorized`.

---

## 11. Cara Menjalankan Lokal

Pastikan Python **3.11+** (dikembangkan pada Python **3.13**) tersedia, lalu jalankan dari folder `ai-service/`:

```bash
cd ai-service

# 1. Buat dan aktifkan virtual environment
python -m venv .venv
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

# 2. Instal dependensi
pip install -r requirements.txt

# 3. Salin template konfigurasi (isi GEMINI_API_KEY secara lokal; jangan commit .env)
cp .env.example .env

# 4. (Opsional) Latih ulang model & perbarui artefak evaluasi
python src/train_evaluate.py

# 5. Jalankan REST API FastAPI (port default 8000)
uvicorn src.main:app --host 0.0.0.0 --port 8000 --reload

# 6. Jalankan seluruh suite pengujian otomatis (TC-07 s.d. TC-10)
pytest -v
```

---

## 12. Cara Deploy Online (`Dockerfile` / Render / Railway)

Folder `ai-service/` sudah menyertakan `Dockerfile` berbasis `python:3.13-slim` yang otomatis membaca variabel `PORT` dari platform cloud (`uvicorn src.main:app --host 0.0.0.0 --port ${PORT:-8000}`).

### Opsi A — Docker Lokal / Container Registry
```bash
cd ai-service
docker build -t toko-indo-telur-ai-service .
docker run --rm -p 8000:8000 --env-file .env toko-indo-telur-ai-service
```

### Opsi B — Render / Railway (Web Service)
1. Hubungkan repositori GitHub dan atur **Root Directory** ke `ai-service`.
2. Pilih runtime **Docker** (otomatis memakai `ai-service/Dockerfile`) atau **Python** dengan:
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn src.main:app --host 0.0.0.0 --port $PORT`
3. Atur **Environment Variables** pada dashboard (jangan pernah commit key ke Git):
   - `BACKEND_BASE_URL` (URL publik backend Express, mis. `https://<backend-domain>`)
   - `GEMINI_API_KEY` (opsional; jika kosong layanan tetap aman berjalan memakai *fallback* aturan sederhana)
   - `GEMINI_MODEL=gemini-3.5-flash-lite`
   - `GEMINI_TIMEOUT_SECONDS=15`
   - `GEMINI_MAX_CALLS_PER_MINUTE=30`
   - `AUTO_REPLY_STOCK_ENABLED=true`
   - `USE_SAMPLE_PRODUCTS_FALLBACK=true` *(set `false` jika ingin ketat hanya memakai backend live)*
   - `CORS_ORIGINS` (domain frontend & backend yang diizinkan, dipisahkan koma)
4. Atur **Health Check Path** ke `/ai/health` lalu verifikasi respons `200 OK` dengan `model_loaded: true`.

---

## 13. Deployment Publik & Hasil Verifikasi Online (`AI-04` & `NFR-10`)

Layanan REST API AI dan simulator chatbot demo telah di-deploy secara publik (gratis tanpa kartu kredit) di **Hugging Face Spaces**:

- **URL Publik & UI Simulator Demo:** `https://winsencoded-toko-indo-telur-ai.hf.space`
- **Swagger UI Publik:** `https://winsencoded-toko-indo-telur-ai.hf.space/docs`
- **Health Check Endpoint:** `https://winsencoded-toko-indo-telur-ai.hf.space/ai/health`
- **Space Repository:** `https://huggingface.co/spaces/WinsenCoded/toko-indo-telur-ai`

### Hasil Verifikasi Endpoint Publik (1 Desember 2026)

Seluruh skenario berikut diuji langsung terhadap URL publik di atas (`model_name: tfidf_linear_svc`, `gemini_model: gemini-3.5-flash-lite`, tanpa membocorkan kredensial/API key):

| Endpoint | Skenario / Input | Status HTTP | Hasil Aktual | Status |
| --- | --- | :---: | --- | :---: |
| `GET /ai/health` | Pemeriksaan kesiapan & keamanan config | `200` | `model_loaded: true`, `gemini_configured: true`, `backend_configured: true`, nol secret bocor | **LULUS** |
| `GET /docs` | Akses dokumentasi interaktif Swagger UI | `200` | Halaman Swagger UI terbuka normal | **LULUS** |
| `POST /ai/predict-intent` | Input valid + typo (`"stok telor ada?"`) | `200` | `normalized_message: "stok telur ada"`, `intent: "cek_stok"` (`confidence: 0.9714`) | **LULUS** |
| `POST /ai/predict-intent` | Input invalid kosong (`""`) | `422` | Ditolak dengan pesan validasi jelas (`Pesan tidak boleh kosong atau hanya spasi.`) | **LULUS** |
| `POST /ai/chatbot/respond` | `"halo"` (`TC-07`) | `200` | `intent: "sapaan"`, `source: "gemini"`, `fallback_used: false`, balasan ramah Toko Indo Telur | **LULUS** |
| `POST /ai/chatbot/respond` | `"mau pesan"` (`TC-07`) | `200` | `intent: "format_pesanan"`, `source: "gemini"`, memuat format resmi (Nama/Toko, Barang & Jumlah, Alamat) | **LULUS** |
| `POST /ai/chatbot/respond` | `"harga gulaa berapa?"` (`TC-08`) | `200` | `intent: "cek_harga"`, `source: "gemini"`, cocok ke `Gula Pasir 1 kg` (`Rp17.500/kg`, status `tersedia` + catatan `perkiraan`) | **LULUS** |
| `POST /ai/chatbot/respond` | `"stok telur ada?"` normal (`TC-08`) | `200` | `intent: "cek_stok"`, `source: "gemini"`, cocok ke `Telur Ayam Ras 1 Rak` (`tersedia`, `perkiraan 24 rak` + disclaimer offline) | **LULUS** |
| `POST /ai/chatbot/respond` | `"stok telur ada?"` + `auto_reply_stock_enabled: false` (`Risiko #3`) | `200` | `fallback_reason: "auto_reply_stock_disabled"`, tidak membocorkan stok dan mengarahkan ke balasan manual pemilik | **LULUS** |
| `POST /ai/chatbot/respond` | `"stok emas batangan ada?"` (`TC-08`) | `200` | `query_status: "not_found"`, `source: "gemini"`, balasan sopan tanpa mengarang harga | **LULUS** |
| `POST /ai/chatbot/respond` | `"harga gula berapa?"` + `simulate_failure: true` (`TC-10`) | `200` | `source: "fallback_rule"`, `fallback_used: true`, `fallback_reason: "simulated_failure"`, balasan akurat (`Rp17.500/kg` + catatan perkiraan) | **LULUS** |

*(Catatan: Saat ini `BACKEND_BASE_URL` belum diarahkan ke backend Express publik sehingga simulator publik memakai katalog contoh `sample_products.json` (`data_source: "sample_catalog"`). Setelah backend Express online tersedia, cukup atur variable `BACKEND_BASE_URL` di Hugging Face Space Settings untuk membaca data PostgreSQL secara read-only.)*
