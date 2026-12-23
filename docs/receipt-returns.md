# Pembatalan nota dan retur

Terapkan migration `019_receipt_reversals.sql` dan deploy backend sebelum menggunakan fitur dari APK baru. Data transaksi lama tidak dihapus. Backup tetap manual, tanpa penjadwalan atau pembuatan file berkala.

## Pembatalan

- Buka nota siap antar dari Riwayat, lalu **Batalkan nota**. Isi alasan bila perlu (opsional), lalu konfirmasi. Semua barang dalam nota dibatalkan dan otomatis dikembalikan ke stok. Tidak perlu mengisi jumlah stok satu per satu.
- Untuk draft tersimpan, klik nota di Riwayat, lalu **Lihat nota tersimpan / pembatalan**. Perubahan editor yang belum disimpan akan meminta konfirmasi untuk ditinggalkan. Pembatalan draft tidak mengubah stok, karena draft belum pernah mengurangi stok.
- Nota yang dibatalkan tetap terlihat dengan status **Dibatalkan** dan tidak dapat diaktifkan atau ditagih kembali. Buat nota baru bila pelanggan memesan lagi.
- Draft lokal yang belum pernah terkirim tetap memakai penghapusan antrean di menu Sinkron. Draft yang sudah dikirim memerlukan konfirmasi server sebelum diubah/dibatalkan.

## Retur

Nota yang sudah diantar memakai **Retur seluruh barang**. Dialog hanya berisi alasan opsional dan konfirmasi. Semua barang yang belum pernah diretur otomatis dikembalikan ke stok. Nilai retur memakai harga pada nota, bukan harga katalog terbaru. Rincian retur sebagian dari versi sebelumnya tetap disimpan; dialog baru hanya memproses sisanya.

Nota asli, rincian, alasan dan waktu retur tetap tersimpan. Riwayat dan total belanja memakai nilai setelah pembatalan/retur; cetakan menampilkan nilai awal dan ringkasan pengurangannya. Status diantar tetap menjadi catatan pengiriman, sedangkan daftar retur menunjukkan barang yang kembali.

## Pengembalian uang

Untuk nota yang sudah lunas, pembatalan/retur baru langsung mencatat **pengurangan keuangan** sebagai kas keluar pada tanggal pemrosesan, tanpa konfirmasi pengembalian uang tambahan. Pembayaran asli tetap tercatat, sehingga pemasukan bersih berkurang sebesar nilai pengembalian. Aplikasi hanya mencatat dan tidak mentransfer uang. Catatan lama yang masih menunggu pengembalian uang tidak diubah otomatis; tombol pencatatan tetap tersedia khusus untuk catatan lama tersebut.

Untuk nota belum dibayar, retur mengurangi tagihan. Tidak ada refund karena uang belum diterima. Nota yang seluruh barangnya sudah diretur tidak dapat ditagih lagi. Data pembayaran sebagian dari versi lama perlu direkonsiliasi terlebih dahulu; sistem tidak menebak nominal uang yang sudah diterima.

## Offline dan pengamanan

Permintaan pembatalan/retur/refund dapat disimpan offline untuk nota server yang sudah tersimpan di perangkat. Stok dan pengurangan keuangan otomatis diperbarui setelah server mengonfirmasi permintaannya. Nota ditandai pending dan aksi lanjutan dinonaktifkan sementara. Bila ditolak, periksa pesan konflik, batalkan permintaan lokal yang gagal, lalu ajukan ulang berdasarkan nota terbaru.

Backend mengunci transaksi dan produk ketika memproses retur. ID operasi sinkronisasi serta ID retur mencegah pengiriman ulang menggandakan stok. Batas jumlah diperiksa kembali pada server agar dua permintaan bersamaan tidak melebihi barang yang dijual.

## Backup dan pengujian

Ekspor backup sekarang menghasilkan JSON **versi 3** yang menyertakan pembatalan, retur dan refund. Backup versi 2 tetap dapat dipulihkan. Versi 3 sengaja tidak diterima aplikasi lama agar riwayat retur tidak terbuang diam-diam. Pemulihan memakai saldo stok dalam backup, tanpa menambahkan stok retur untuk kedua kalinya.

`npm.cmd --prefix backend run test:dashboard` memeriksa pembatalan draft/siap antar, alasan opsional, idempotensi, data retur versi lama, pencatatan refund otomatis, tagihan setelah retur, persaingan permintaan dan rollback backup invalid pada schema database uji terpisah. Tes frontend memeriksa antrean offline tidak merusak rincian nota dan tidak menambah stok sebelum konfirmasi. Uji pada HP fisik tetap diperlukan sebelum operasional harian.

Penyederhanaan ini tidak membutuhkan migration baru di luar `019_receipt_reversals.sql`. Dialog baru tersedia mulai APK 1.14; backend juga harus diperbarui agar alasan opsional dan pencatatan pengurangan keuangan otomatis bekerja.
