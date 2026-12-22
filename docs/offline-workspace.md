# Penyimpanan lokal dan sinkronisasi (APK 1.12)

Produk, satuan, pelanggan, riwayat nota, pemasukan tambahan, serta foto/nama/alamat toko disimpan di perangkat. Tambah, ubah, dan hapus dari formulir yang tersedia masuk ke antrean lokal terlebih dahulu. Notifikasi tersimpan berarti perubahan sudah tersimpan di perangkat; banner antrean menunjukkan perubahan yang belum dikonfirmasi server.

Saat jaringan kembali, aplikasi mengirim antrean otomatis dan memuat data terbaru. Selama aplikasi terlihat, pengecekan diulang setiap 30 detik. Aplikasi yang ditutup tidak menjalankan sinkronisasi latar belakang; sinkronisasi dilanjutkan saat dibuka kembali. Produk dan pelanggan baru mendapat ID lokal, lalu referensi nota dipetakan ke ID server setelah berhasil dikirim. Nomor nota final tetap ditentukan server.

Setiap perubahan memakai ID operasi tetap. Backend mencatat hasil dan perubahan dalam satu transaksi, sehingga pengiriman ulang setelah respons hilang tidak menambahkan data dua kali. Antrean nota baru tetap memakai `clientId` dan mekanisme deduplikasi yang sudah ada.

## Penyimpanan IndexedDB dan migrasi

Mulai 1.12, database `indo-telur-workspace` menjadi penyimpanan utama. Produk, pelanggan, riwayat, pemasukan, operasi tertunda dan antrean nota disimpan per catatan dalam object store `records`; metadata menyimpan urutan, pemetaan ID, profil dan revisi. Perubahan catatan beserta metadata antrean diselesaikan dalam transaksi IndexedDB. UI baru melaporkan berhasil setelah transaksi selesai. Snapshot cache masih dimuat ke memori untuk tampilan, tetapi perubahan kecil tidak menulis ulang seluruh kumpulan data ke disk.

Saat pertama dibuka, workspace v1 dan antrean nota dari `localStorage` dipindahkan otomatis untuk akun terkait. Sumber lama dipertahankan, tetapi setelah penanda migrasi berhasil ditulis aplikasi hanya memakai IndexedDB, sehingga nota lama tidak diimpor ulang. Jangan downgrade ke APK lama setelah menambah data di 1.12: versi lama membaca salinan yang sudah tertinggal. Jika data sumber rusak atau penyimpanan gagal, layar menampilkan kesalahan dan tombol Coba lagi; aplikasi tidak mengganti data dengan database kosong.

Revisi transaksi mencegah tab lama menimpa perubahan dari tab lain. Jika muncul pesan data/antrean berubah di jendela lain, muat ulang sebelum melanjutkan. Penggabungan otomatis perubahan dua tab belum tersedia.

## Memperbaiki konflik

Pada banner perubahan gagal, tekan **Perbaiki dan coba lagi** ketika online. Dialog mengambil data server terbaru dan menjelaskan penolakannya. Untuk produk, periksa stok server dan isi saldo stok akhir yang memang ingin disimpan. Untuk draft, periksa stok/harga tiap produk, kurangi jumlah atau isi 0 untuk menghapus barang yang tidak tersedia. Pelanggan, satuan, pemasukan, profil dan perubahan status/pembayaran juga dapat diperbaiki melalui formulir sesuai jenisnya.

Tekan **Simpan dan coba lagi** untuk menyimpan perbaikan lokal dan mencoba sinkronisasi. Hanya perubahan yang sudah ditolak pasti oleh server yang dapat diedit; perubahan dengan respons jaringan tidak pasti tetap dikirim ulang memakai ID dan isi yang sama. Perbaikan yang ditolak memakai ID baru, tetapi ID lokal produk/pelanggan dipertahankan agar nota yang bergantung padanya tetap dapat dipetakan. Server tetap memeriksa ulang stok ketika menerima perbaikan. Nota baru yang gagal tetap memakai alur **Sinkron → Tinjau nota**. Data server yang sudah dihapus atau nota yang sudah bukan draft tidak ditimpa; batalkan perubahan lokal yang tidak lagi berlaku setelah meninjaunya.

## Menyiapkan backend dan APK

1. Perbarui backend dengan kode ini lalu jalankan `npm.cmd --prefix backend run migrate`. Migration baru `018_offline_changes.sql` menambah tabel `offline_changes` dan `device_profiles`, tanpa mengosongkan data lama. Jika perintah startup deployment sudah menjalankan migrasi, pastikan migration 018 berhasil di log.
2. Pasang `dist/Kasir-Indo-Telur-online.apk` versi **1.12** di atas APK online lama, tanpa uninstall. Untuk backend PC LAN gunakan APK lokal. Endpoint `/api/dashboard/offline-sync` dan `/api/dashboard/profile` dari 1.11 masih digunakan; tidak ada migration PostgreSQL tambahan untuk 1.12.
3. Masuk online dan tunggu katalog serta riwayat dimuat sekali sebelum mencoba mode pesawat. Login pertama tetap perlu server. Upgrade dari cache versi lama memerlukan pemuatan online sekali karena cache lama belum menyimpan seluruh data.
4. Untuk rilis pembaruan gunakan tag `apk-v1.12`, APK dan metadata `dist/update-online.json` / `dist/update-lokal.json` sesuai kanal. Build lokal tidak memublikasikan rilis atau melakukan deploy.

## Konflik, sesi, dan batasan

- Stok lokal adalah perkiraan terakhir. Draft tidak mengurangi stok; nota siap antar membuat reservasi lokal. Server memeriksa stok/harga saat sinkronisasi. Penolakan tidak menimpa stok server dan tetap ditampilkan untuk ditinjau. Perubahan umum yang gagal menghentikan antrean berikutnya agar dependensi tetap aman. Tombol pembatalan menghapus perubahan gagal beserta perubahan lokal yang bergantung padanya, setelah konfirmasi; nota yang memakai produk/pelanggan tersebut harus ditangani dahulu lewat menu Sinkron.
- Cache dan antrean perubahan umum dipisahkan menurut server dan akun. Data bisnis online tetap mengikuti database bersama yang sudah digunakan aplikasi; ini bukan penambahan isolasi toko antaruser pada server.
- Putus/sambung jaringan tidak membuat pengguna keluar. Sesi server yang masih valid diperpanjang selama digunakan. Jika server menjawab sesi dicabut/kedaluwarsa (termasuk setelah penggantian password), pengguna perlu login ulang. Data lokal dan antrean tetap ada. Izin login offline APK tetap mengikuti masa berlaku yang sudah ada; bukan akses tanpa batas.
- Nama/alamat toko dan foto profil mendukung antrean offline. Username, password, serta email pemulihan tetap membutuhkan verifikasi server. Pemulihan backup juga memerlukan server dan antrean yang telah selesai.
- Penyimpanan lokal memakai ruang aplikasi/browser. Jangan menghapus data aplikasi, membersihkan storage situs, atau uninstall sebelum antrean selesai. Jika ruang penyimpanan habis, aplikasi menampilkan kegagalan simpan. Gunakan satu jendela kasir per akun/perangkat untuk menghindari penulisan lokal serentak.

## Pengujian

- `npm.cmd --prefix frontend test`: cache penuh setelah buka ulang, pemisahan akun, ID lokal, retry respons hilang, konflik stok, kegagalan storage, draft dan reservasi stok.
- Dari root repo: `node frontend/tests/browser-workspace.mjs` menguji IndexedDB asli: migrasi, abort transaksi, urutan, restart, pemisahan akun dan konflik revisi tab. `node frontend/tests/browser-workspace-ui.mjs` menguji UI offline, edit draft dan perbaikan konflik dengan API mock. Kedua pengujian membutuhkan dependensi frontend/backend dan Chrome pada Windows; tidak mengakses data toko.
- `npm.cmd --prefix backend run test:dashboard`: database schema pengujian terpisah; replay operasi, validasi konflik, profil, dan pembatasan rute sinkronisasi.
- `npm.cmd --prefix backend run test:auth`: login, sesi, perubahan akun/password, kedaluwarsa, logout, OTP.
- Uji perangkat: masuk online → mode pesawat → tambah produk, pelanggan, pemasukan dan nota → tutup/buka APK → pastikan data tetap ada → aktifkan internet → tunggu antrean selesai → periksa data dari browser lain. Uji password baru dari perangkat lain saat APK offline, kemudian pastikan APK meminta login saat tersambung lagi.
