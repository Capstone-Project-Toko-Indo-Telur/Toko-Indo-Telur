# Penyimpanan lokal dan sinkronisasi (APK 1.11)

Produk, satuan, pelanggan, riwayat nota, pemasukan tambahan, serta foto/nama/alamat toko disimpan di perangkat. Tambah, ubah, dan hapus dari formulir yang tersedia masuk ke antrean lokal terlebih dahulu. Notifikasi tersimpan berarti perubahan sudah tersimpan di perangkat; banner antrean menunjukkan perubahan yang belum dikonfirmasi server.

Saat jaringan kembali, aplikasi mengirim antrean otomatis dan memuat data terbaru. Selama aplikasi terlihat, pengecekan diulang setiap 30 detik. Aplikasi yang ditutup tidak menjalankan sinkronisasi latar belakang; sinkronisasi dilanjutkan saat dibuka kembali. Produk dan pelanggan baru mendapat ID lokal, lalu referensi nota dipetakan ke ID server setelah berhasil dikirim. Nomor nota final tetap ditentukan server.

Setiap perubahan memakai ID operasi tetap. Backend mencatat hasil dan perubahan dalam satu transaksi, sehingga pengiriman ulang setelah respons hilang tidak menambahkan data dua kali. Antrean nota baru tetap memakai `clientId` dan mekanisme deduplikasi yang sudah ada.

## Menyiapkan backend dan APK

1. Perbarui backend dengan kode ini lalu jalankan `npm.cmd --prefix backend run migrate`. Migration baru `018_offline_changes.sql` menambah tabel `offline_changes` dan `device_profiles`, tanpa mengosongkan data lama. Jika perintah startup deployment sudah menjalankan migrasi, pastikan migration 018 berhasil di log.
2. Pasang `dist/Kasir-Indo-Telur-online.apk` versi **1.11** di atas APK online lama, tanpa uninstall. Untuk backend PC LAN gunakan APK lokal. Versi ini perlu endpoint backend baru `/api/dashboard/offline-sync` dan `/api/dashboard/profile`.
3. Masuk online dan tunggu katalog serta riwayat dimuat sekali sebelum mencoba mode pesawat. Login pertama tetap perlu server. Upgrade dari cache versi lama memerlukan pemuatan online sekali karena cache lama belum menyimpan seluruh data.
4. Untuk rilis pembaruan gunakan tag `apk-v1.11`, APK dan metadata `dist/update-online.json` / `dist/update-lokal.json` sesuai kanal. Build lokal tidak memublikasikan rilis atau melakukan deploy.

## Konflik, sesi, dan batasan

- Stok lokal adalah perkiraan terakhir. Draft tidak mengurangi stok; nota siap antar membuat reservasi lokal. Server memeriksa stok/harga saat sinkronisasi. Penolakan tidak menimpa stok server dan tetap ditampilkan untuk ditinjau. Perubahan umum yang gagal menghentikan antrean berikutnya agar dependensi tetap aman. Tombol pembatalan menghapus perubahan gagal beserta perubahan lokal yang bergantung padanya, setelah konfirmasi; nota yang memakai produk/pelanggan tersebut harus ditangani dahulu lewat menu Sinkron.
- Cache dan antrean perubahan umum dipisahkan menurut server dan akun. Data bisnis online tetap mengikuti database bersama yang sudah digunakan aplikasi; ini bukan penambahan isolasi toko antaruser pada server.
- Putus/sambung jaringan tidak membuat pengguna keluar. Sesi server yang masih valid diperpanjang selama digunakan. Jika server menjawab sesi dicabut/kedaluwarsa (termasuk setelah penggantian password), pengguna perlu login ulang. Data lokal dan antrean tetap ada. Izin login offline APK tetap mengikuti masa berlaku yang sudah ada; bukan akses tanpa batas.
- Nama/alamat toko dan foto profil mendukung antrean offline. Username, password, serta email pemulihan tetap membutuhkan verifikasi server. Pemulihan backup juga memerlukan server dan antrean yang telah selesai.
- Penyimpanan lokal memakai ruang aplikasi/browser. Jangan menghapus data aplikasi, membersihkan storage situs, atau uninstall sebelum antrean selesai. Jika ruang penyimpanan habis, aplikasi menampilkan kegagalan simpan. Gunakan satu jendela kasir per akun/perangkat untuk menghindari penulisan lokal serentak.

## Pengujian

- `npm.cmd --prefix frontend test`: cache penuh setelah buka ulang, pemisahan akun, ID lokal, retry respons hilang, konflik stok, kegagalan storage, draft dan reservasi stok.
- `npm.cmd --prefix backend run test:dashboard`: database schema pengujian terpisah; replay operasi, validasi konflik, profil, dan pembatasan rute sinkronisasi.
- `npm.cmd --prefix backend run test:auth`: login, sesi, perubahan akun/password, kedaluwarsa, logout, OTP.
- Uji perangkat: masuk online → mode pesawat → tambah produk, pelanggan, pemasukan dan nota → tutup/buka APK → pastikan data tetap ada → aktifkan internet → tunggu antrean selesai → periksa data dari browser lain. Uji password baru dari perangkat lain saat APK offline, kemudian pastikan APK meminta login saat tersambung lagi.
