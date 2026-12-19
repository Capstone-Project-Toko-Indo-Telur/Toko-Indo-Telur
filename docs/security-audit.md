# Audit Keamanan Menyeluruh — Toko Indo Telur

**Tanggal Audit:** 2026-12-10  
**Repository:** `https://github.com/Naufal-oboy/Toko-Indo-Telur`  
**Branch Aktif:** `main` (HEAD `e7e70dd` — *Merge pull request #26 from Naufal-oboy/feat/chatbot-settings-persistence*)  
**Cakupan:** `backend/` (Express.js + PostgreSQL `pg`), `frontend/` (React + Vite), `ai-service/` (FastAPI + scikit-learn + Google Gemini), `backend/src/database/migrations/`, `.gitignore`, konfigurasi `.env.example`, dan riwayat Git.

> **Catatan Status Working Tree (Diperbarui setelah Hardening):**  
> Working tree saat ini telah menerapkan seluruh kontrol keamanan kode yang disarankan pada audit awal: rate limiter per-IP & per-endpoint (`rate-limit.middleware.js`, limiter khusus `/login`, `/forgot`, `/reset`, `/restore`, dan `_PerIpRateLimiter` di FastAPI), `TRUST_PROXY_HOPS`, security headers API, fail-closed `AI_SERVICE_API_KEY` saat `ENVIRONMENT=production` / `REQUIRE_API_KEY=true`, pembatasan CORS header FastAPI (`Content-Type`, `X-API-Key`), penguncian `GET /api/db-check` & `POST /api/chatbot/predict-intent`, penolakan placeholder/key pendek `CHATBOT_ADMIN_API_KEY`, migrasi `012_enable_rls.sql`, panduan role DB non-superuser di `.env.example`, `<meta name="referrer">` di `frontend/index.html`, serta perluasan test keamanan (`test-security.js`, `test-product-api.js`, `test-auth-api.js`, `test-chatbot-api.js`, `test_api_endpoints.py`).

---

## Ringkasan Tabel Temuan Audit

| ID | Area | Status | Risiko | Temuan | Rekomendasi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | API Key & Secret Management | **PASS** | Low | Secret (`GEMINI_API_KEY`, `AI_SERVICE_API_KEY`, `CHATBOT_ADMIN_API_KEY`, `WHATSAPP_*`, `PGPASSWORD`) hanya dibaca server-side; `.env` ter-ignore di `.gitignore` dan bersih di riwayat Git; frontend nihil `VITE_*` secret; error Gemini meredaksi `GEMINI_API_KEY`. | Pertahankan aturan zero client-side secret dan isi seluruh secret production dengan nilai acak kuat. |
| **SEC-02** | AI Service Auth Fail-Open | **PASS** (working tree) / **FAIL** (`main`) | High (pada `main`) | Pada `main` (`e7e70dd`), `AI_SERVICE_API_KEY` bersifat opsional (fail-open). Di working tree (`ai-service/src/config.py`, `ai-service/src/main.py`), `ENVIRONMENT=production` atau `REQUIRE_API_KEY=true` kini mewajibkan `AI_SERVICE_API_KEY` dan mengembalikan `503` jika belum diset. | Pastikan env production (`ENVIRONMENT=production` + `AI_SERVICE_API_KEY`) diset saat deploy AI Service. |
| **SEC-03** | Placeholder Key Admin Chatbot | **PASS** (working tree) / **PARTIAL** (`main`) | High (pada `main`) | Pada `main`, nilai contoh `replace_with_a_strong_random_secret` diterima. Di working tree (`chatbot-security.middleware.js`), placeholder ditolak (`503`) dan key `< 16` karakter ditolak saat `NODE_ENV=production`. | Gunakan secret acak >= 32 byte di environment production. |
| **SEC-04** | Rate Limiting & Penyimpanan Counter | **PARTIAL** | Medium | Rate limiter sudah membedakan endpoint (`/api` `240/60s`, `/chatbot` `120/60s`, `/login` `30/60s`, `/reset` `25/60s`, `/forgot` `15/60s`, `/dashboard/restore` `15/15m`, `/ai/*` `120/60s`) dengan `429` + `Retry-After`, namun counter masih in-memory per-proses (`ponytail:` reset saat restart / tidak sinkron multi-instance). | Pindahkan counter ke PostgreSQL/Redis bila aplikasi dijalankan lebih dari 1 instance backend/AI Service. |
| **SEC-05** | Konfigurasi `trust proxy` | **PASS** (working tree) / **FAIL** (`main`) | Medium (pada `main`) | `backend/src/server.js` kini membaca `TRUST_PROXY_HOPS` (integer hop count, default `0`) agar `req.ip` aman di belakang reverse proxy tanpa membuka spoofing `X-Forwarded-For`. | Set `TRUST_PROXY_HOPS=1` (sesuai jumlah hop proxy) saat deploy di belakang Nginx/Render/Railway. |
| **SEC-06** | Autentikasi & Otorisasi Endpoint | **PASS** (single-tenant) | Low | Working tree mengunci `GET /api/db-check` (`requireAuth`) dan `POST /api/chatbot/predict-intent` (`requireChatbotAdminApiKey`). `GET /api/products` tetap publik by design untuk `ai-service` & katalog UI. Semua user `users` setara (single-tenant toko). | Tambah kolom `role` jika suatu saat dibuat akun kasir terbatas yang tidak boleh akses `/backup` atau `/restore`. |
| **SEC-07** | RLS & Least Privilege Database | **N/A** (RLS) / **PARTIAL** (DB Role) | Medium | Backend memakai PostgreSQL langsung via `pg` (bukan Supabase); `012_enable_rls.sql` mengaktifkan RLS default-deny bila DB di-host di Supabase. `backend/.env.example` sudah diperbarui ke `PGUSER=indo_telur_app` non-superuser. | Buat role PostgreSQL `NOSUPERUSER NOCREATEDB NOCREATEROLE` di database production dan beri grant tabel/sequence seperlunya saja. |
| **SEC-08** | SQL Injection | **PASS** | Low | Seluruh query memakai parameterized queries (`$1..$n`), allowlist kolom (`mutableFields`), validasi tipe/panjang ketat, dan sudah diuji dengan payload SQLi (`test-security.js`, `test-product-api.js`). | Pertahankan parameterized query pada setiap fitur baru. |
| **SEC-09** | XSS, Security Headers & Browser Security | **PARTIAL** | Low | React bebas `dangerouslySetInnerHTML`/`eval`; API Express & FastAPI mengirim `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `CSP default-src 'none'` (API), `x-powered-by` nonaktif; `frontend/index.html` menambah `referrer` policy; CORS FastAPI dibatasi ke `Content-Type, X-API-Key`. Static hosting `frontend/dist` masih perlu CSP HTTP header di reverse proxy. | Pasang `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, dan `Strict-Transport-Security` di web server/reverse proxy untuk static frontend. |
| **SEC-10** | CORS & Pengaturan Cookie / CSRF | **PASS** (same-origin) | Low | Cookie `HttpOnly`, `SameSite=Lax`, `Secure` (prod), `Path=/api`; `CORS` menolak origin asing (teruji di `test-security.js`). | Layani frontend dan `/api` di origin/domain HTTPS yang sama via reverse proxy. |
| **SEC-11** | Cakupan Automated Security Tests | **PARTIAL** | Medium | Seluruh 5 suite backend (termasuk `test-security.js`, uji SQLi/XSS di `test-product-api.js`, cookie flags di `test-auth-api.js`) + `frontend` (`npm test` + `lint` + `build`) lulus; `ai-service` lolos `py_compile`, tetapi `pytest` `ai-service` belum dieksekusi di mesin audit karena `pytest` tidak terpasang pada Python global. | Jalankan `pytest` pada virtualenv `ai-service` sebelum deploy AI Service. |

---

## Detail Audit per Area

### 1. Persiapan & Status Git
- **Branch aktif:** `main` pada commit `e7e70dd` (`Merge pull request #26 from Naufal-oboy/feat/chatbot-settings-persistence`).
- **Instruksi proyek:** `AGENT.md` (tidak ada file bernama `AGENTS.md`, isi `AGENT.md` bertajuk `# AGENTS.md`) dan skill di `.agents/skills/` telah diperiksa.
- **Uncommitted changes yang terdeteksi (tidak ditimpa/dihapus):**
  - Dimodifikasi: `backend/src/server.js`, `backend/src/routes/auth.routes.js`, `backend/src/routes/chatbot.routes.js`, `backend/src/middleware/chatbot-security.middleware.js`, `backend/scripts/test-chatbot-api.js`, `backend/scripts/test-product-api.js`, `ai-service/src/config.py`, `ai-service/src/main.py`, `ai-service/tests/conftest.py`, `ai-service/tests/test_api_endpoints.py`.
  - Baru: `backend/src/middleware/rate-limit.middleware.js`, `backend/src/database/migrations/012_enable_rls.sql`, `backend/scripts/test-security.js`.

---

### 2. Audit API Key dan Secret Management

#### Hasil Pemeriksaan
- **Variabel sensitif yang diaudit:** `GEMINI_API_KEY`, `AI_SERVICE_API_KEY`, `CHATBOT_ADMIN_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `PGPASSWORD`, session token (`indo_telur_session`), dan password user (`scrypt`).
- **`.gitignore` & Riwayat Git:**
  - `.gitignore:23-25` mengecualikan `.env` dan `.env.*` (hanya `!.env.example` yang di-track).
  - `git check-ignore -v backend/.env ai-service/.env` mengonfirmasi kedua file `.env` lokal ter-ignore.
  - `git log --all --full-history --stat -- "**/.env" ".env" "*.pem" "*.key"` dan pencarian pola secret (`AIza...`, `EAA...`, `sk-...`, `postgresql://user:pass@`) di seluruh riwayat commit tidak menemukan kebocoran secret.
- **Frontend & Vite Bundle:**
  - `frontend/` tidak mengandung `VITE_*` secret, tidak memanggil `ai-service` atau Gemini secara langsung, dan tidak menyimpan token sesi di `localStorage` (`localStorage` hanya menyimpan antrean nota offline `indo-telur-receipt-queue-v1`, cache nama/username tampilan `indo-telur-account-v1`, dan profil toko `indo-telur-dashboard-profile-v1`).
- **Logging & Error Response:**
  - `backend/src/controllers/chatbot.controller.js:75-100` (`/api/chatbot/health`) dan `ai-service/src/main.py:150-169` (`/ai/health`) hanya mengembalikan flag boolean (`*_configured`, `api_key_auth_enabled`), tanpa nilai secret.
  - `ai-service/src/generative_service.py:623-624` meredaksi `GEMINI_API_KEY` dengan `[REDACTED]` sebelum log error.
  - `backend/src/auth.js:55-61` dan `009_password_reset_otp.sql` hanya menyimpan hash SHA-256 token sesi dan hash `scrypt` OTP/password di PostgreSQL.
- **Temuan Berisiko:**
  1. **SEC-02 (High):** Di `ai-service/src/main.py:134-146` dan `ai-service/src/config.py:62-64`, `AI_SERVICE_API_KEY` bersifat opsional (`if not settings.api_key_auth_enabled: return`). Jika service dideploy publik ke Hugging Face Spaces / cloud tanpa mengisi `AI_SERVICE_API_KEY`, siapa pun dapat memanggil `/ai/chatbot/respond` dan menguras kuota `GEMINI_API_KEY`.
     - *Skenario uji:* Set `ENV=production` / `REQUIRE_AI_API_KEY=true` dengan `AI_SERVICE_API_KEY=""`, lalu kirim `POST /ai/chatbot/respond` — harus ditolak (`401`/`503`), bukan `200`.
  2. **SEC-03 (High pada `main`, diperbaiki di working tree):** `backend/.env.example:21` mencantumkan `CHATBOT_ADMIN_API_KEY=replace_with_a_strong_random_secret`. Pada `main` (`e7e70dd`), `backend/src/middleware/chatbot-security.middleware.js:12-20` menerima nilai tersebut bila tidak diganti di `.env`. Working tree sudah memblokir literal tersebut dengan `503`.
     - *Skenario uji:* Set `CHATBOT_ADMIN_API_KEY=replace_with_a_strong_random_secret` dan panggil `GET /api/chatbot/settings` dengan Bearer token placeholder tersebut — harus menghasilkan `503`.

---

### 3. Audit Rate Limiting

#### Kondisi Saat Ini
- **Pada `main` (`e7e70dd`):**
  - `backend/src/routes/auth.routes.js:11-28`: hanya ada per-username lockout (`maxFailures = 3`, kunci `10 menit` sejak gagal ketiga) di Map in-memory `failures`, serta pembatasan OTP per-user di DB (`otpResendSeconds = 60`, `otpMaxPerHour = 5`, `otpMaxAttempts = 5`). **Tidak ada** rate limit berbasis IP pada `/login`, `/forgot`, `/reset`, maupun rate limit pada `/api/dashboard/*`, `/api/products/*`, `/api/chatbot/*`, `/api/health`, `/api/db-check`.
  - `ai-service/src/generative_service.py:64-97`: hanya membatasi panggilan keluar ke Gemini (`GEMINI_MAX_CALLS_PER_MINUTE = 30`), **tidak ada** HTTP rate limiter pada endpoint FastAPI.
- **Pada working tree saat ini:**
  - Ditambahkan `createRateLimiter` in-memory (`backend/src/middleware/rate-limit.middleware.js`) pada `/api` (`240/60s`), `/api/auth/login|forgot|reset` (`60/60s`), `/api/chatbot/*` (`120/60s`), dan `_PerIpRateLimiter` di `ai-service/src/main.py` (`120/60s`) dengan header `Retry-After` dan HTTP `429`.

#### Celah yang Masih Ada (SEC-04 High, SEC-05 Medium)
1. **In-memory & Reset saat Restart / Multi-instance:** Counter rate limiter (`rate-limit.middleware.js`, `_PerIpRateLimiter`, dan `failures` Map di `auth.routes.js`) hilang saat proses restart dan tidak sinkron jika backend dijalankan `> 1` instance.
2. **Tanpa `trust proxy` (SEC-05):** `backend/src/server.js` tidak mengatur `trust proxy`. Di belakang reverse proxy, `req.ip` selalu IP proxy (`127.0.0.1`/VPC), sehingga semua user berbagi satu bucket limit.
3. **Batas Endpoint Terlalu Longgar / Seragam:** `60 req/menit` di `/login`, `/forgot`, `/reset` masih memungkinkan banyak percobaan sebelum terkena limit IP; `POST /api/dashboard/restore` (payload hingga `10 MB` + `LOCK TABLE`) berbagi limit `240/60s` dengan request GET ringan.

#### Rekomendasi Rate Limit Berdasarkan Karakteristik Endpoint

| Kategori Endpoint | Risiko Utama | Limit Rekomendasi | Dimensi Key | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| `POST /api/auth/login` | Credential stuffing, brute-force | `10 req / menit` per IP + `3 gagal / kunci 10 menit` per username dan per IP (mana yang lebih dulu) | `IP` + `username` (DB/Redis) | Jaga respons seragam agar tidak jadi enumeration oracle. |
| `POST /api/auth/forgot` & `POST /api/auth/reset` | OTP flooding (biaya WhatsApp), tebak OTP | `5 req / menit` per IP + cooldown `60s` & `5/jam` per akun (DB) | `IP` + `username` | Row lock `FOR UPDATE` di `/reset` tetap dipertahankan. |
| `POST /api/dashboard/restore` | DoS CPU/DB (`10 MB` + `LOCK TABLE`) | `3 req / 15 menit` per user/IP | `user.id` + `IP` | Operasi sangat jarang dan berat. |
| `POST /api/dashboard/backup` & `GET /api/dashboard` | Beban snapshot PostgreSQL | `30 req / menit` per user (`backup`: `10 / 5 menit`) | `user.id` | — |
| Mutasi Dashboard & Produk (`/receipts`, `/products`, `/customers`, `/income`) | Spam transaksi / mutasi stok | `60 req / menit` per user | `user.id` | Selaraskan dengan retry sinkronisasi offline batch. |
| `GET /api/products*` | Scraping / beban baca katalog | `120 req / menit` per IP | `IP` (+ bypass/kuota khusus IP AI Service) | Pastikan panggilan server-to-server `ai-service` tidak terblokir. |
| `POST /api/chatbot/webhook` (Meta) | Webhook flood / DoS AI & DB | `300 req / menit` per IP/provider | `IP` + `external_message_id` dedup | Jangan memblokir burst webhook Meta yang sah; verifikasi HMAC `X-Hub-Signature-256` tetap wajib. |
| `POST /api/chatbot/respond`, `/predict-intent` & AI Service `/ai/*` | Biaya inferensi Gemini & CPU | `30 req / menit` per caller/IP (+ concurrency cap) | `API key` / `IP` | Selaraskan dengan `GEMINI_MAX_CALLS_PER_MINUTE=30`. |
| `GET /api/health`, `/api/chatbot/health` | Probe availability | `60 req / menit` per IP | `IP` | — |

---

### 4. Matriks Authentication & Authorization

#### Backend Express (`backend/src/server.js` & `backend/src/routes/*`)

| Method | Path | Publik / Terlindungi | Auth Middleware | Pemeriksaan Otorisasi | Potensi Akses Tanpa Izin / Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Publik | — | Tidak ada data sensitif | Aman publik (status statis). |
| `GET` | `/api/db-check` | **Publik di `main`** / **Terlindungi di working tree** | Working tree: `requireAuth` | Cek sesi valid di `user_sessions` | **Celah di `main`:** membocorkan `current_database()` & waktu server ke anonim. Working tree sudah mengunci dengan `requireAuth`. |
| `POST` | `/api/auth/login` | Publik | — | Verifikasi `scrypt` + `timingSafeEqual` + lockout 5x | Aman; cookie `HttpOnly`, `SameSite=Lax`, `Secure` (prod). |
| `POST` | `/api/auth/logout` | Publik (idempotent) | — | Hapus `token_hash` sesi jika ada | Aman. |
| `POST` | `/api/auth/forgot` | Publik | — | Respons identik untuk user ada/tidak | Aman dari enumerasi username. |
| `POST` | `/api/auth/reset/verify` | Publik | — | Cek OTP tanpa memakainya; salah menambah `attempts` (batas 5 sama), limiter reset yang sama | Aman. |
| `POST` | `/api/auth/reset` | Publik | — | OTP 6 digit `scrypt`, TTL 10m, max 5 attempts (`FOR UPDATE`), cabut semua sesi | Aman. |
| `GET` | `/api/auth/me` | Terlindungi | `requireAuth` | Mengembalikan data user pemilik sesi (`req.user`) | Aman. |
| `PUT` | `/api/auth/account` | Terlindungi | `requireAuth` | `WHERE id = $1` menggunakan `req.user.id` | Tidak ada IDOR; user hanya bisa ubah akun sendiri. |
| `PUT` | `/api/auth/password` | Terlindungi | `requireAuth` | Verifikasi `currentPassword`, update `req.user.id`, hapus sesi lain | Aman. |
| `GET` | `/api/products`, `/api/products/:id` | **Publik (by design)** | — | Read-only katalog untuk `ai-service` (`backend_client.py`) & katalog UI | Disengaja publik; tidak membocorkan PII, namun perlu tetap dipantau agar tidak memuat kolom internal sensitif. |
| `POST`, `PUT`, `DELETE` | `/api/products*` | Terlindungi | `requireAuth` (`server.js:44`) | User terautentikasi | Tidak ada pemisahan role (semua user login setara). |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | `/api/dashboard/*` (termasuk `/receipts`, `/backup`, `/restore`, `/income`, `/customers`, `/products`) | Terlindungi | `requireAuth` (`server.js:35`) | User terautentikasi (single-tenant toko); validasi state nota & stok atomik di DB | **Catatan (SEC-06):** Semua user di tabel `users` dapat menjalankan `/backup` dan `/restore`. Aman selama hanya 1 peran owner/kasir tepercaya, namun butuh kolom `role` bila nanti ada akun kasir terbatas. |
| `GET` | `/api/chatbot/health` | Publik | — | Hanya mengembalikan status boolean non-secret & `auto_reply_stock_enabled` | Aman (tidak mengekspos secret), namun membocorkan apakah AI Service sedang down. |
| `GET`, `PUT` | `/api/chatbot/settings` | Terlindungi | `requireChatbotAdminApiKey` | Bearer token konstan (`timingSafeEqual`) | Pada `main`, placeholder key perlu ditolak (sudah ditolak di working tree). |
| `POST` | `/api/chatbot/predict-intent` | **Publik di `main`** / **Terlindungi di working tree** | Working tree: `requireChatbotAdminApiKey` | Tidak dipanggil oleh frontend | **Celah di `main`:** siapa pun bisa spam klasifikasi intent ke AI Service. Working tree sudah mengunci dengan `requireChatbotAdminApiKey`. |
| `POST` | `/api/chatbot/respond` | Terlindungi | `requireChatbotAdminApiKey` | Bearer token | Aman bila key kuat. |
| `GET`, `POST` | `/api/chatbot/deliveries*` (`/`, `/:id`, `/recover-stale`, `/:id/retry`) | Terlindungi | `requireChatbotAdminApiKey` | Bearer token; `sanitizeWebhookDeliveryRecord` menyembunyikan `recipient_ref` & `reply_text` | Aman; tidak membocorkan nomor HP mentah pelanggan. |
| `GET` | `/api/chatbot/webhook` | Publik (Meta verify) | `verifyWhatsappWebhook` | `timingSafeStringEqual(hub.verify_token, WHATSAPP_VERIFY_TOKEN)` | Aman (`503` jika token belum diset, `403` jika salah). |
| `POST` | `/api/chatbot/webhook` | Publik (Meta) / Simulator non-prod | `verifyMetaWebhookSignature` / `requireChatbotSimulator` | HMAC-SHA256 `X-Hub-Signature-256` atas `req.rawBody` untuk Meta; `403` di `production` untuk simulator | **Catatan:** Pastikan `NODE_ENV=production` wajib diset saat deploy agar mode simulator tertutup total (`chatbot-security.middleware.js:46`). |

#### AI Service FastAPI (`ai-service/src/main.py`)

| Method | Path | Publik / Terlindungi | Auth Middleware | Pemeriksaan Otorisasi | Potensi Akses Tanpa Izin / Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/ai/health` | Publik | — | Status model & boolean non-secret | Aman. |
| `POST` | `/ai/predict-intent`, `/ai/suggest-reply`, `/ai/chatbot/respond` | **Kondisional** | `Depends(_verify_optional_api_key)` | `hmac.compare_digest(X-API-Key, AI_SERVICE_API_KEY)` **hanya jika `AI_SERVICE_API_KEY` diisi** | **FAIL (SEC-02):** Fail-open jika `AI_SERVICE_API_KEY` kosong di environment deployment publik. |

---

### 5. Audit RLS dan Arsitektur Database

- **Arsitektur Aktual:** Aplikasi terhubung langsung ke PostgreSQL menggunakan `pg.Pool` (`backend/src/config/database.js`), **bukan** Supabase client (`@supabase/supabase-js` tidak digunakan di backend maupun frontend). Oleh karena itu, mekanisme RLS klien Supabase berstatus **N/A** untuk kode koneksi saat ini.
- **Catatan Migrasi Working Tree (`012_enable_rls.sql`):** Working tree menambahkan `ALTER TABLE IF EXISTS ... ENABLE ROW LEVEL SECURITY;` pada seluruh 15 tabel aplikasi. Langkah ini kompatibel dengan PostgreSQL biasa (owner/service tetap berjalan normal) dan sekaligus mengamankan skema `public` dengan *default-deny* untuk role `anon` dan `authenticated` apabila database di-host di Supabase (PostgREST aktif).
- **Audit Hak Akses User Database (SEC-07 — Medium):**
  - `backend/.env.example:9` mendefinisikan `PGUSER=postgres`. Menggunakan superuser `postgres` untuk runtime API melanggar prinsip *least privilege* karena aplikasi dapat melewati seluruh trigger proteksi (`trg_products_prevent_direct_stock_update`, `trg_stock_movements_immutable`) atau melakukan DDL/akses skema lain jika terjadi kompromi.
  - **Rekomendasi:** Gunakan user database khusus aplikasi (mis. `indo_telur_app` dengan `NOSUPERUSER NOCREATEDB NOCREATEROLE`) yang hanya diberi `SELECT, INSERT, UPDATE, DELETE` pada tabel aplikasi dan `USAGE, SELECT` pada sequence, terpisah dari akun migrasi.

---

### 6. Audit SQL Injection

- **Status: PASS (Low Risk).**
- **Bukti Pemeriksaan Seluruh File:**
  - `backend/src/auth.js`: seluruh query menggunakan placeholder `$1..$3`.
  - `backend/src/routes/auth.routes.js`: seluruh query menggunakan `$1..$5`.
  - `backend/src/controllers/products.controller.js`: `updateProduct` (`lines 213-223`) membangun clause `SET` secara dinamis, namun seluruh nama field berasal dari `Object.keys(data)` yang sudah divalidasi ketat terhadap `mutableFields = new Set(["sku", "name", "description", "price", "unit", "is_active"])` (`lines 18-25`) dan nilai tetap diparameterkan (`$1..$n`). Parameter `:id` divalidasi `/^\d+$/` + `Number.isSafeInteger`.
  - `backend/src/routes/dashboard.routes.js`: seluruh query (`snapshot`, `saveProduct`, `receipts`, `income`, `backup`, `restore`) memakai `$1..$10`. ID divalidasi `/^[1-9]\d{0,17}$/`, UUID divalidasi regex, angka lewat `decimal()` (`Number.isFinite` + range + scale), dan panjang string dibatasi fungsi `text()`.
  - `backend/src/services/chatbot.service.js`: `limit` pada `listWebhookDeliveries` dibatasi `1..200` lalu tetap dikirim sebagai parameter SQL `$1`/`$2`. Interval lease menggunakan parameter numerik `$n * INTERVAL '1 millisecond'`.
  - Satu-satunya interpolasi identifier SQL (`CREATE SCHEMA "${schema}"`) hanya ada di harness uji lokal (`test-auth-api.js`, `test-chatbot-api.js`, `test-dashboard-api.js`) dengan `crypto.randomUUID()`.

---

### 7. Audit XSS dan Browser Security

- **Rendering React Frontend (`PASS` untuk DOM XSS):**
  - Pencarian di seluruh `frontend/src/` mengonfirmasi **nol** penggunaan `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval()`, atau `new Function()`.
  - Seluruh input bisnis (nama produk, SKU, deskripsi, nama pelanggan, alamat, catatan transaksi, nama tampilan, username) dirender melalui JSX text binding (`{...}`) yang di-escape otomatis oleh React 19.
  - Link `<a href=...>` hanya mengarah ke fragment statis (`#produk` di `App.jsx:108`, `#nota-cart` di `ReceiptPage.jsx:966`) dan Blob URL unduhan CSV/JSON lokal yang langsung di-revoke (`ReceiptPage.jsx:123-128`).
  - Foto profil (`DashboardProfile.jsx:27, 46-66`) di-re-encode melalui `<canvas>.toDataURL('image/jpeg', 0.85)` dan hanya dirender bila diawali `data:image/jpeg;base64,`.
  - `frontend/index.html` tidak memuat external `<script>` (font `@fontsource-variable/plus-jakarta-sans` dibundel lokal).
- **Security Headers & CORS (`PARTIAL` — SEC-09 Medium):**
  - Pada `main` (`e7e70dd`), Express tidak mengirim `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy`, dan masih mengirim header `X-Powered-By: Express`. (Working tree sudah menambahkan headers tersebut untuk respons API Express dan `nosniff`/`DENY` di FastAPI.)
  - Static frontend (`frontend/index.html` / hosting Vite build) belum memiliki `Content-Security-Policy` atau security headers di konfigurasi deployment.
  - `ai-service/src/main.py:72` mengatur `allow_headers=["*"]` bersama `allow_credentials=True` pada CORS; sebaiknya dipersempit ke `["Content-Type", "X-API-Key"]`.

---

### 8. Audit Automated Tests & Bukti Eksekusi

#### Tes yang Tersedia & Dieksekusi Setelah Hardening
1. **Backend Integration & Security Tests (dieksekusi di `backend/` — SEMUA LULUS):**
   - `node scripts/test-security.js` — **LULUS** (security headers, pembatasan CORS origin asing, `TRUST_PROXY_HOPS=1`, auth gates `/api/db-check` & `/api/chatbot/predict-intent`, penolakan placeholder/short key `503`, boundary SQLi, dan `429` + `Retry-After`).
   - `npm run test:auth` (`backend/scripts/test-auth-api.js`) — **LULUS** (termasuk verifikasi flag cookie `HttpOnly`, `SameSite=Lax`, `Path=/api`).
   - `npm run test:products` (`backend/scripts/test-product-api.js`) — **LULUS** (termasuk `401` pada `/api/db-check` tanpa sesi dan uji simpan-baca literal payload SQLi/XSS `Telur <script>alert(1)</script>'; DROP TABLE products;--`).
   - `npm run test:chatbot` (`backend/scripts/test-chatbot-api.js`) — **LULUS** (termasuk `401` pada `/api/chatbot/predict-intent` tanpa admin key).
   - `npm run test:dashboard` (`backend/scripts/test-dashboard-api.js`) — **LULUS** (termasuk batas `restoreRateLimiter`).
   - `npm audit --omit=dev` (`backend/`) — **0 vulnerabilities**.
2. **Frontend Tests, Lint & Build (dieksekusi di `frontend/` — LULUS):**
   - `npm test` (`frontend/tests/offlineSync.test.mjs`) — **7/7 LULUS**.
   - `npm run lint` (`oxlint`) — **0 errors** (5 warnings pre-existing non-security).
   - `npm run build` (`vite build`) — **LULUS**.
3. **AI Service Tests (`ai-service/tests/`):**
   - `python -m py_compile src/config.py src/main.py tests/conftest.py tests/test_api_endpoints.py` — **LULUS** (sintaks valid).
   - `python -m pytest -q` belum dapat dieksekusi di mesin audit karena `pytest` & dependensi AI Service tidak terpasang pada Python global (`No module named pytest`); wajib dijalankan di virtualenv `ai-service` sebelum deploy.

---

## Ringkasan & Rencana Tindak Lanjut

### 1. Ringkasan Kondisi Keamanan Aplikasi
Fondasi aplikasi sudah cukup baik pada sisi kriptografi sesi (`scrypt` + SHA-256 token hash + `HttpOnly` cookie), anti-SQLi (100% parameterized queries + trigger integritas stok), anti-XSS (React escaping tanpa HTML sink berbahaya), verifikasi webhook Meta (HMAC-SHA256 raw body + `timingSafeEqual`), dan zero secret di frontend. Namun sebelum production, terdapat celah signifikan pada **fail-open auth AI Service (`AI_SERVICE_API_KEY` opsional)**, **rate limiting yang masih in-memory / belum berbeda per sensitivitas endpoint**, **absennya `trust proxy`**, **superuser `postgres` sebagai user runtime di `.env.example`**, serta **belum adanya security headers untuk static frontend**.

### 2. Daftar Risiko Berdasarkan Prioritas
1. **High — `SEC-02`:** `AI_SERVICE_API_KEY` opsional (fail-open) memungkinkan pihak luar menghabiskan kuota `GEMINI_API_KEY` bila AI Service terpapar publik.
2. **High — `SEC-04`:** Rate limiting pada `main` belum ada di seluruh endpoint; implementasi working tree masih in-memory (bisa bypass lewat restart/multi-instance) dan belum memakai limit ketat khusus AI/OTP/login/restore.
3. **High — `SEC-03`:** Placeholder `CHATBOT_ADMIN_API_KEY` diterima di `main` (sudah ditangani di working tree, perlu validasi kekuatan key di startup).
4. **Medium — `SEC-05`:** `trust proxy` belum dikonfigurasi untuk deployment di belakang reverse proxy.
5. **Medium — `SEC-06`:** Pada `main`, `/api/db-check` dan `/api/chatbot/predict-intent` masih publik (sudah dikunci di working tree); belum ada pemisahan role jika ada banyak kasir.
6. **Medium — `SEC-07`:** Contoh konfigurasi `PGUSER=postgres` memakai superuser PostgreSQL, bukan role *least privilege*.
7. **Medium — `SEC-09`:** Security headers & CSP belum diterapkan di hosting static frontend (`frontend/`); CORS FastAPI mengizinkan `allow_headers=["*"]`.
8. **Medium — `SEC-11`:** Belum ada automated test untuk payload SQLi, XSS, CORS cross-origin, dan `pytest` `ai-service` belum terverifikasi di venv lokal.
9. **Low — `SEC-10`:** Cookie `SameSite=Lax` membutuhkan deployment same-origin reverse proxy antara frontend dan `/api`.

### 3. Daftar File yang Perlu Diperbaiki / Disempurnakan
- `ai-service/src/main.py` & `ai-service/src/config.py` — wajibkan `AI_SERVICE_API_KEY` saat mode production/non-lokal dan persempit CORS `allow_headers`.
- `backend/src/server.js` — tambahkan konfigurasi `trust proxy` yang aman berbasis env hop count, serta review kembali perubahan working tree sebelum commit.
- `backend/src/middleware/rate-limit.middleware.js` & `backend/src/routes/auth.routes.js` — pisahkan limit ketat untuk `/login`, `/forgot`, `/reset`, dan `/restore`; siapkan counter PostgreSQL/Redis jika multi-instance.
- `backend/src/middleware/chatbot-security.middleware.js` — pertahankan penolakan placeholder key + tambah cek panjang minimal secret.
- `backend/.env.example` & dokumentasi deployment — ubah panduan `PGUSER` ke role aplikasi non-superuser (*least privilege*).
- Konfigurasi hosting/reverse proxy `frontend/` (mis. Nginx/Vercel/Cloudflare headers) — tambahkan CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.
- `backend/scripts/` & `ai-service/tests/` — tambah test keamanan negatif yang masih kurang.

### 4. Rekomendasi Urutan Implementasi
1. **Review & finalisasi perubahan working tree** (rate limiter, security headers API, penguncian `/api/db-check` & `/api/chatbot/predict-intent`, penolakan placeholder key, `012_enable_rls.sql`).
2. **Kunci `ai-service` fail-closed untuk production** (`AI_SERVICE_API_KEY` wajib jika `ENVIRONMENT=production` atau flag ketat aktif) + persempit `allow_headers` CORS FastAPI.
3. **Konfigurasi `trust proxy` & perketat limit per-endpoint** (`/login`, `/forgot`, `/reset`, `/restore`, `/ai/*`), lalu migrasikan counter ke PostgreSQL/Redis bila menjalankan `> 1` instance.
4. **Siapkan role PostgreSQL non-superuser** untuk runtime backend dan pastikan seluruh secret production dirotasi dengan string acak >= 32 byte.
5. **Pasang security headers/CSP di reverse proxy/static host frontend** dan layani frontend + `/api` pada origin yang sama (HTTPS).
6. **Lengkapi dan jalankan seluruh security test** (Backend + Frontend + AI Service `pytest` di venv).

### 5. Daftar Automated Test Keamanan yang Perlu Ditambahkan
1. **API key tidak valid & fail-closed:** Uji `CHATBOT_ADMIN_API_KEY` kosong/placeholder (`503`), Bearer salah (`401`), dan `AI_SERVICE_API_KEY` wajib saat production mode (`401`/`503`).
2. **Akses tanpa sesi:** Uji seluruh route `/api/dashboard/*`, `/api/db-check`, `/api/auth/me|account|password`, `POST/PUT/DELETE /api/products*` mengembalikan `401`.
3. **Akses dengan sesi tidak berwenang / kedaluwarsa / palsu:** Uji cookie acak, cookie expired, dan user A mencoba memanggil endpoint admin chatbot (`CHATBOT_ADMIN_API_KEY` tetap wajib).
4. **Rate limit terlampaui:** Uji batas exact boundary pada `/api/auth/login`, `/api/auth/forgot`, `/api/dashboard/restore`, `/api/chatbot/predict-intent`, dan `/ai/chatbot/respond` menghasilkan `429` + header `Retry-After` > 0, lalu pulih setelah window berakhir.
5. **Percobaan brute-force:** Uji `5` gagal login mengunci akun sementara (`429`) + uji lockout tetap bertahan bila disimulasikan restart (setelah dipindah ke DB/Redis).
6. **SQL injection payload:** Kirim payload seperti `' OR 1=1--`, `1; DROP TABLE products;--`, `" UNION SELECT ...` ke parameter `:id`, body `products`, `customers`, `receipts`, `income`, `login`, dan query `deliveries?status=&limit=` dan pastikan ditolak `400` atau di-treat sebagai string literal tanpa error SQL `500`.
7. **XSS payload:** Simpan nama produk/pelanggan/catatan berisi `<script>alert(1)</script>` dan `javascript:alert(1)`, pastikan API/UI tidak mengeksekusi script, header `X-Content-Type-Options: nosniff` & `CSP` hadir, dan foto profil non-JPEG data URI ditolak.
8. **Webhook signature tidak valid:** Uji `POST /api/chatbot/webhook` dengan `X-Hub-Signature-256` kosong (`401`), format salah (`401`), HMAC atas body termodifikasi (`401`), dan simulator ditolak saat `NODE_ENV=production` (`403`).
9. **Zero secret leakage:** Pastikan `GEMINI_API_KEY`, `AI_SERVICE_API_KEY`, `CHATBOT_ADMIN_API_KEY`, `WHATSAPP_*`, `PGPASSWORD`, dan `password_hash` tidak muncul di response API mana pun maupun log error.
10. **CORS & Cookie session:** Uji request preflight/fetch dari origin asing (`https://evil.example`) tidak mendapat `Access-Control-Allow-Origin` yang cocok, dan cookie `Set-Cookie` memiliki flag `HttpOnly`, `SameSite=Lax`, serta `Secure` saat `NODE_ENV=production`.

### 6. Kesimpulan Kelayakan Production
- **Kondisi baseline `main` (`e7e70dd`):** **BELUM LAYAK production.** Masih terdapat endpoint terbuka tanpa rate limit, `/api/db-check` & `/api/chatbot/predict-intent` tanpa autentikasi, penerimaan placeholder `CHATBOT_ADMIN_API_KEY`, dan `AI_SERVICE_API_KEY` yang fail-open.
- **Kondisi working tree saat audit (setelah perubahan uncommitted direview & di-commit) + perbaikan tersisa:** **LAYAK production DENGAN SYARAT**, yaitu wajib:
  1. Mengisi seluruh secret kuat (`AI_SERVICE_API_KEY`, `CHATBOT_ADMIN_API_KEY`, `WHATSAPP_APP_SECRET`, `PGPASSWORD`, `GEMINI_API_KEY`) dan `NODE_ENV=production`.
  2. Mengaktifkan mode *fail-closed* untuk `AI_SERVICE_API_KEY` di `ai-service` saat production.
  3. Mengonfigurasi `trust proxy` secara aman jika di belakang reverse proxy, serta memakai role database non-superuser (*least privilege*).
  4. Menjalankan dan meluluskan `pytest` `ai-service` di virtualenv yang sesuai serta menambahkan pengujian SQLi, XSS, dan CORS di atas.
