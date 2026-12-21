# APK kasir Android

## Kasir Indo Telur Online

Pasang `dist/Kasir-Indo-Telur-online.apk` dari folder utama proyek. Akun toko memakai [server Railway](https://toko-indo-telur-production-4d7958a0.up.railway.app/) melalui HTTPS. Untuk login pertama, sambungkan HP ke internet dan tunggu sampai katalog muncul. PC toko boleh dimatikan. Jika server lambat merespons, periksa [status API](https://toko-indo-telur-production-4d7958a0.up.railway.app/api/health) di browser HP.

Versi online dan lokal bisa dipasang berdampingan. Masing-masing menyimpan sesi, antrean nota dan pilihan printernya sendiri. Selesaikan sinkronisasi nota lama di versi lokal sebelum menghapusnya. Di versi online, pilih kembali printer Bluetooth pada cetakan pertama.

Untuk membuat ulang APK uji online dari folder `frontend`, jalankan `npm.cmd run apk:online`. Gunakan kunci debug yang sama untuk pembaruan APK uji. Untuk distribusi resmi, siapkan kunci penandatanganan rilis. Gunakan skrip npm sesuai target setiap kali melakukan build karena Capacitor menyalin tampilan dan alamat server ke aset Android saat sinkronisasi.

## Login akun toko tanpa internet di APK 1.6

Saat password diganti, perangkat lain bisa melanjutkan pekerjaan selama izin offline masih berlaku. Reset lewat OTP mencabut semua sesi. Ketika tersambung kembali, APK memeriksa sesi sebelum mengirim antrean. Jika server menolak sesi, APK menghapus akses offline akun tersebut. Masuk online dengan password terbaru menggunakan akun yang sama agar nota yang tertunda bisa dikirim. Perangkat aktif juga memeriksa sesi saat aplikasi kembali dibuka dan setiap menit saat online.

1. Pasang pembaruan tanpa menghapus aplikasi. Jika sudah masuk dari versi lama, selesaikan sinkronisasi, keluar, lalu masuk lagi dengan username dan password saat server bisa dijangkau. Tunggu hingga produk dan pelanggan tampil.
2. Untuk menguji, keluar, nyalakan mode pesawat, lalu masuk dengan akun tadi. Login offline berlaku 7 hari sejak login online terakhir di HP dan aplikasi yang sama. Membuka kembali aplikasi atau login offline tidak memperpanjang masa berlaku. Lima percobaan salah mengunci login offline akun itu selama 15 menit.
3. Buat nota dari katalog terakhir. Nota **Siap diantar** langsung mengurangi stok tersedia untuk akun tersebut di perangkat ini. Jumlah yang masih menunggu ditampilkan sebagai **di antrean**. Draft tidak mengurangi stok. Untuk membatalkan nota yang belum pernah dikirim, buka **Sinkron → Hapus dari antrean**. Stok tersedia langsung kembali.
4. Saat koneksi kembali, aplikasi memeriksa sesi server. Jika sesi masih valid dan akunnya cocok, sinkronisasi berjalan otomatis. Jika sebelumnya sudah keluar atau sesi berakhir, masuk online dengan akun yang sama. Keranjang yang sedang diedit tetap tersedia selama aplikasi tidak ditutup dan akun yang sama digunakan. Periksa menu **Sinkron** untuk melihat hasilnya.

Stok server berubah ketika server menerima nota siap diantar. Perangkat lain masih bisa memakai stok yang sama saat HP ini offline. Jika server menolak nota, pengurangan sementara dilepas. Buka **Sinkron → Tinjau nota** untuk menyesuaikan pesanan. Jika koneksi terputus saat mengirim, tunggu konfirmasi server sebelum menganggap stok tersedia kembali.

Aplikasi menyimpan data verifikasi password yang dienkripsi menggunakan kunci Android Keystore. Password asli tidak disimpan oleh aplikasi. Keluar menutup sesi, tetapi tetap mengizinkan login offline dengan password selama masa berlaku. Perubahan password dari perangkat lain tidak bisa diketahui selama HP terputus. Pakai fitur ini hanya di HP tepercaya dan gunakan kunci layar.

## Kasir Indo Telur lokal

APK memuat tampilan kasir langsung dari perangkat. Backend Express dan PostgreSQL berjalan di PC toko. Untuk login pertama dengan akun toko, sambungkan HP dan PC ke Wi-Fi yang sama dan nyalakan backend dari folder `backend` dengan `npm.cmd start`. Cek dari browser HP dengan membuka `http://IP-PC:3000/api/health`. Jika gagal dibuka, periksa IP Wi-Fi PC, izin firewall untuk Node di jaringan privat, dan apakah Wi-Fi mengizinkan koneksi antarperangkat.

## Pasang dan uji dengan akun toko

1. Salin `dist/Kasir-Indo-Telur-lokal.apk` dari folder utama proyek ke HP, lalu buka untuk memasangnya. Gunakan Android System WebView yang mutakhir.
2. Masuk di aplikasi dengan akun kasir lokal dan tunggu produk serta pelanggan tampil. APK menyimpan salinan katalog di perangkat.
3. Aktifkan mode pesawat, tutup dan buka kembali aplikasi, lalu buat nota memakai produk dan pelanggan yang sudah dimuat. Nota masuk ke antrean perangkat.
4. Sambungkan kembali ke Wi-Fi toko dan buka menu **Sinkron**. Jika masih ada antrean, tekan **Sinkronkan sekarang**. Periksa nomor nota di **Riwayat** setelah berhasil.

Mulai APK 1.11, produk, pelanggan, satuan, riwayat, pemasukan dan tampilan toko disimpan lokal; perubahan katalog/pelanggan juga bisa dibuat offline dan dikirim saat koneksi kembali. Pemulihan backup dan pengaturan kredensial akun masih membutuhkan backend. Terapkan migration `018_offline_changes.sql` sebelum memakai versi ini. Ikuti [panduan offline lengkap](offline-workspace.md). Simpan data aplikasi sampai seluruh perubahan terkirim; menghapus data APK juga menghapus antrean lokal.

## Cetak langsung ke printer Bluetooth 58 mm

1. Nyalakan printer POS-58, lalu pasangkan dari pengaturan Bluetooth HP.
2. Buka nota berstatus **Siap** atau **Diantar** di **Riwayat**. Ketuk **Atur printer** dan izinkan akses **Perangkat di sekitar** jika diminta.
3. Pilih printer dari daftar perangkat yang dipasangkan. Gunakan empat digit terakhir alamat Bluetooth jika ada beberapa nama yang sama. Tekan **Tes cetak** dan periksa apakah baris angka tercetak utuh.
4. Tekan **Cetak nota**. Setelah pengiriman berhasil, tombol **Cetak langsung** memakai printer tersebut untuk nota berikutnya.

Cetak langsung memakai Bluetooth Classic SPP dan format ESC/POS selebar 32 karakter per baris. Setelah koneksi terputus, periksa hasil di kertas sebelum mengirim ulang. Gunakan **Atur printer** untuk mengganti perangkat atau **Cetak lewat sistem Android** untuk memakai layanan cetak HP.

## Build ulang jika IP PC berubah

Siapkan JDK 21, Android SDK Platform 36 dengan Build Tools, dan Node.js yang digunakan frontend. Dari folder `frontend`, jalankan:

```powershell
npm.cmd ci
npm.cmd run apk:local
```

Script memakai IPv4 Wi-Fi PC dan port 3000. Untuk memilih alamat dan port secara manual gunakan `npm.cmd run apk:local -- http://192.168.1.6:3000`. Pasang APK baru sebagai pembaruan dengan kunci debug yang sama agar data lokal tetap tersimpan. Build uji ini mengizinkan HTTP ke alamat PC yang dipilih untuk penggunaan di Wi-Fi tepercaya.
