# APK kasir lokal

APK memuat tampilan kasir langsung dari perangkat. Pilih **Masuk sebagai tamu** untuk mulai tanpa akun, internet, atau PC. Katalog tamu dimulai kosong. Tambahkan produk dan pelanggan, lalu buat nota. Data tamu tersimpan di HP saat keluar dan dapat dibuka kembali dengan tombol yang sama. Gunakan **Backup** di mode tamu untuk menyalin atau memulihkan data tamu jika berganti perangkat.

Untuk akun kasir toko, backend Express dan PostgreSQL berjalan di PC toko. Untuk login pertama dengan akun toko, sambungkan HP dan PC ke Wi-Fi yang sama dan nyalakan backend dari folder `backend` dengan `npm.cmd start`. Cek dari browser HP dengan membuka `http://IP-PC:3000/api/health`. Jika gagal dibuka, periksa IP Wi-Fi PC, izin firewall untuk Node di jaringan privat, dan apakah Wi-Fi mengizinkan koneksi antarperangkat.

## Pasang dan uji dengan akun toko

1. Salin `dist/Kasir-Indo-Telur-lokal.apk` dari folder utama proyek ke HP, lalu buka untuk memasangnya. Gunakan Android System WebView yang mutakhir.
2. Masuk di aplikasi dengan akun kasir lokal dan tunggu produk serta pelanggan tampil. APK menyimpan salinan katalog di perangkat.
3. Aktifkan mode pesawat, tutup dan buka kembali aplikasi, lalu buat nota memakai produk dan pelanggan yang sudah dimuat. Nota masuk ke antrean perangkat.
4. Sambungkan kembali ke Wi-Fi toko dan buka menu **Sinkron**. Jika masih ada antrean, tekan **Sinkronkan sekarang**. Periksa nomor nota di **Riwayat** setelah berhasil.

Saat offline, data produk dan pelanggan mengikuti salinan terakhir di HP. Perubahan katalog, pemulihan backup, dan sinkronisasi membutuhkan backend. Simpan data aplikasi sampai seluruh nota terkirim. Menghapus data APK juga menghapus antrean lokal.

## Cetak langsung ke printer Bluetooth 58 mm

1. Nyalakan printer POS-58, lalu pasangkan dari pengaturan Bluetooth HP.
2. Buka nota berstatus **Siap** atau **Diantar** di **Riwayat**. Ketuk **Atur printer** dan izinkan akses **Perangkat di sekitar** jika diminta.
3. Pilih printer dari daftar perangkat yang dipasangkan. Gunakan empat digit terakhir alamat Bluetooth jika ada beberapa nama yang sama. Tekan **Tes cetak** dan periksa apakah baris angka tercetak utuh.
4. Tekan **Cetak nota**. Setelah pengiriman berhasil, tombol **Cetak langsung** memakai printer tersebut untuk nota berikutnya. Mode tamu dan akun kasir menyimpan pilihan masing-masing.

Cetak langsung memakai Bluetooth Classic SPP dan format ESC/POS selebar 32 karakter per baris. Setelah koneksi terputus, periksa hasil di kertas sebelum mengirim ulang. Gunakan **Atur printer** untuk mengganti perangkat atau **Cetak lewat sistem Android** untuk memakai layanan cetak HP.

## Build ulang jika IP PC berubah

Siapkan JDK 21, Android SDK Platform 36 dengan Build Tools, dan Node.js yang digunakan frontend. Dari folder `frontend`, jalankan:

```powershell
npm.cmd ci
npm.cmd run apk:local
```

Script memakai IPv4 Wi-Fi PC dan port 3000. Untuk memilih alamat dan port secara manual gunakan `npm.cmd run apk:local -- http://192.168.1.6:3000`. Pasang APK baru sebagai pembaruan dengan kunci debug yang sama agar data lokal tetap tersimpan. Build uji ini mengizinkan HTTP ke alamat PC yang dipilih untuk penggunaan di Wi-Fi tepercaya.
