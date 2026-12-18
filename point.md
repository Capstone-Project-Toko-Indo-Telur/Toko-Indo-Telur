# Investigasi Baileys 401 — Local, 18 Desember 2026

**Penyebab 401 pertama belum terkonfirmasi.** Urutan scan QR → terhubung → 401 berasal dari laporan pengguna. Tidak tersedia rekaman event insiden untuk memastikan ada 515, restart proses, kegagalan tulis, atau pencabutan perangkat. Tidak ada percobaan login langsung.

## Temuan dan perbaikan

- **Penyebab hilangnya sesi dan risiko loop setelah 401:** sebelumnya [service](backend/src/services/baileys.service.js) menjalankan clearSessionFiles (JSON, tmp, bak), lalu scheduleReconnect jika pairing aktif (default non-production). Ini terjadi **sesudah** 401, bukan penyebab 401 pertama. Kini 401 terminal dalam proses, tanpa penghapusan atau timer baru. Restart eksternal tetap memulai proses baru. Tidak ditemukan pemanggilan socket.logout() di backend; end() menutup transport, bukan mencabut perangkat.
- **Celah saat close:** sebelumnya referensi socket dikosongkan sebelum flush selesai sehingga start lain dapat membaca state lama. Status closing kini menahan start selama flush untuk restart; flush juga menunggu penulisan yang masuk selama menunggu. Event credential socket lama diabaikan. Gagal simpan menghentikan restart 515. Tidak ada bukti race terjadi pada insiden.
- [Manifest](backend/package.json) meminta ^7.2.3; [lockfile](backend/package-lock.json) dan instalasi lokal sama-sama 7.2.3. Tidak ada upgrade. Di lib/Socket/socket.js, pair-success menerbitkan creds.update (listener internal menggabungkan perubahan) lalu isNewLogin. Jika close 515, aplikasi menunggu flush lalu menjadwalkan satu socket setelah 1 detik. Pada login sukses library menerbitkan update identitas sebelum open; status open aplikasi menunggu save dan flush. Mode autoConnect bawaan memakai end, bukan policy reconnect internal.
- Di lib/Utils/generics.js, conflict/replaced menjadi 440 (berhenti), konflik lain seperti device_removed atau kode 516 dapat menjadi 401. CB:failure juga dapat membawa reason 401. device_removed mendukung pencabutan perangkat, bukan bukti pemblokiran akun. Jangan ulangi percobaan jika akun dibatasi.
- Adapter multi-file membaca primary atau backup dan memakai temp + rename. Startup menulis kembali state yang dimuat sebagai uji tulis, sehingga backup dapat berotasi. Tidak ditemukan reset eksplisit selain jalur pembersihan lama. Dua lokasi lokal berisi creds.json (hanya metadata diperiksa): default di root repo, sedangkan nilai relatif .whatsapp-session dihitung dari backend. Ini bukan bukti identitas sama atau dua koneksi aktif.

## Operasi dan bukti yang masih diperlukan

[Server](backend/src/server.js) memulai client saat startup dan menangani SIGINT/SIGTERM. Snapshot lokal: satu proses Node cocok dengan server.js/nodemon; tidak membuktikan riwayat restart atau provider aktif. Guard socket hanya berlaku per proses. [Dockerfile](Dockerfile) memakai /app/backend dan USER node; default efektif /app/.whatsapp-session. [Panduan Railway](docs/railway-baileys.md) mensyaratkan mount persisten di sana, izin tulis dan satu replica. Konfigurasi aktual, overlap lokal/Railway, restart dan log deployment belum terverifikasi; Railway tidak diubah atau diakses.

Untuk log yang sudah tersedia, kelompokkan berdasarkan boot, pid, socket dan waktu. Bandingkan startup, auth.ready, connection.update, creds.update, disconnect, auth.flushed/auth.write_failed dan reconnect.scheduled. Boot berubah menunjukkan inisialisasi baru; socket berubah saja bukan restart proses. railway_mount_match hanya membandingkan path. source bisa unknown karena end bawaan tidak meneruskan initiatedBy. Diagnostik menggunakan daftar nilai aman, tanpa payload, nomor, QR atau kunci. Output pairing eksplisit terpisah tetap sensitif; jangan bagikan.

## Verifikasi lokal

- **npm run test:baileys — lulus.** [Regresi](backend/scripts/test-baileys.js): socket tiruan dan adapter file asli di direktori sementara; penulisan ditahan saat 515, start bersamaan ditolak, identitas terbaca di socket kedua, open lalu 401 saat pairing aktif tanpa retry atau kehilangan file, event lama diabaikan, kegagalan tulis menghentikan 515, token tiruan tidak muncul di log JSON. Handler QR/kode diuji terpisah.
- **npm run test:chatbot — lulus.** AI tiruan dan PostgreSQL loopback dengan schema uji terisolasi. Error tabel hilang, timeout dan HTTP gagal merupakan simulasi yang diharapkan.

Hasil ini memverifikasi perbaikan lokal, bukan penerimaan sesi oleh WhatsApp. Tidak ada perubahan sesi asli, pairing ulang, database produksi, commit, push, merge atau deploy.
