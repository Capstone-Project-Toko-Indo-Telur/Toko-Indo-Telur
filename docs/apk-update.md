# Pembaruan APK dari aplikasi

Build saat ini: **1.16 (versionCode 17)**, tag **`apk-v1.16`**. Urutan barang mengikuti urutan pilihan kasir termasuk pratinjau dan edit draft. Cetak Bluetooth mengirim struk panjang bertahap agar printer mendapat waktu menerima seluruh data. Memerlukan backend terbaru dengan migration `019_receipt_reversals.sql`. Ikuti [panduan retur](receipt-returns.md) dan [panduan penyimpanan offline](offline-workspace.md). Build lokal tidak otomatis menerbitkan GitHub Release.

Versi 1.9 (versionCode 10) memakai backend `https://toko-indo-telur-production-4d7958a0.up.railway.app` dan sumber pembaruan Organization `Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur`. Untuk berpindah dari APK 1.8 yang masih membaca repo lama, pasang APK 1.9 secara manual di atas instalasi lama, tanpa uninstall. Rilis hasil build ini menggunakan tag `apk-v1.9`. Pastikan variable `FRONTEND_URL` pada service Railway juga diubah ke domain baru; perubahan kode tidak mengubah Variables Railway secara otomatis.

Mulai versi 1.8 (versionCode 9), APK mengecek versi saat dibuka dan saat koneksi kembali online. Jika tersedia versi lebih baru, pemberitahuan dapat dibuka atau ditunda. Pengecekan manual ada di profil → Foto & tampilan toko → Periksa pembaruan aplikasi. Kegagalan pengecekan otomatis tidak menghalangi kasir bekerja offline.

APK lama harus dipasangi versi 1.8 secara manual **satu kali**, tanpa uninstall. Pembaruan berikutnya dapat dimulai dengan tombol **Unduh dan pasang**. Android tetap meminta izin instalasi dari aplikasi ini dan konfirmasi Update. Setelah mengaktifkan izin, kembali dan tekan tombol lagi. Simpan nota yang sedang dikerjakan sebelum memasang pembaruan.

## Menyiapkan setiap rilis

1. Naikkan `versionCode` (bilangan bulat selalu meningkat) dan `versionName` di `frontend/android/app/build.gradle`.
2. Dari root repo jalankan berurutan:

   ```powershell
   npm.cmd --prefix frontend run apk:local
   npm.cmd --prefix frontend run apk:online
   ```

3. Kedua build menghasilkan empat file di `dist/`:
   - `Kasir-Indo-Telur-online.apk`
   - `update-online.json`
   - `Kasir-Indo-Telur-lokal.apk`
   - `update-lokal.json`
4. Buat GitHub Release pada `Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur` dengan tag sesuai output build, misalnya **apk-v1.8**. Unggah keempat file dari build yang sama, lalu publish sebagai **Latest release**, bukan draft/prerelease. File harus dapat diunduh tanpa login. Jangan memasukkan token GitHub ke APK. Jika repo tidak publik, diperlukan lokasi distribusi publik lain dan perubahan URL updater.
5. Uji dari perangkat dengan versi sebelumnya: periksa pembaruan, unduh, izinkan pemasangan, pilih Update, buka kembali aplikasi, pastikan versi baru dan data lokal tetap tersedia. Uji juga pembatalan, koneksi putus, file rusak, serta kedua varian APK.

Sumber metadata: `https://github.com/Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur/releases/latest/download/update-online.json` (atau `update-lokal.json`). URL APK dalam metadata menunjuk tag tertentu agar unduhan tidak berubah ketika rilis terbaru berganti. Jangan mengganti APK tanpa membuat ulang metadata checksum-nya. Release berikutnya yang ditandai Latest juga harus menyertakan kedua pasangan file tersebut.

**Deploy Railway atau git push saja tidak menerbitkan update APK.** Build dan publish GitHub Release tetap diperlukan. Tidak ada rilis yang otomatis diunggah oleh script build.

## Menjaga identitas aplikasi dan data

- Varian lokal dan online mempunyai package ID berbeda. Updater hanya menerima varian yang sama dan versi lebih tinggi.
- Build saat ini menggunakan signing key debug Android, termasuk varian online. Selalu gunakan **key yang sama** dengan APK yang sudah terpasang. Simpan cadangan aman `%USERPROFILE%\.android\debug.keystore` beserta kredensialnya; jangan commit ke Git atau unggah ke release. Build dari komputer kolaborator dengan key berbeda akan ditolak. Untuk distribusi produksi, rencanakan signing key rilis yang dikelola dengan benar; mengganti key tanpa migrasi yang sesuai membuat APK lama tidak bisa diperbarui langsung.
- Updater memverifikasi SHA-256, ukuran, package ID, versi dan sertifikat APK sebelum membuka pemasang Android. Download hanya melalui HTTPS ke GitHub dan host aset release GitHub. Android juga memverifikasi tanda tangan pemasangan.
- Pemasangan berupa upgrade, bukan penghapusan aplikasi/database. Jangan uninstall untuk mengatasi kesalahan tanda tangan karena data offline dapat hilang. Tidak ada migration database tambahan untuk updater ini.
- Versi lokal tetap memakai alamat LAN PC yang ditanam saat build. Fitur update tidak mengganti pengaturan jaringan menjadi backend online.
- Ini mekanisme distribusi APK langsung. Jika nanti diterbitkan lewat Google Play, gunakan mekanisme update Google Play dan tinjau ulang izin `REQUEST_INSTALL_PACKAGES` sesuai aturan distribusinya.

## Pemeriksaan sebelum publish

Pastikan pasangan APK/JSON berasal dari build terbaru dan versi APK benar. Uji pemasangan langsung pada perangkat fisik tetap diperlukan: build sukses belum membuktikan izin instalasi, proses installer, dan upgrade data bekerja pada semua merek HP. Simpan salinan data penting sebelum pengujian upgrade pertama.
