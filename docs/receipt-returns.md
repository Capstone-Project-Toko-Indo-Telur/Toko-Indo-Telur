# Pembatalan nota dan retur (APK 1.13)

Terapkan migration `019_receipt_reversals.sql` dan deploy backend sebelum menggunakan fitur dari APK baru. Data transaksi lama tidak dihapus. Backup tetap manual, tanpa penjadwalan atau pembuatan file berkala.

## Pembatalan

- Buka nota siap antar dari Riwayat, lalu **Batalkan nota**. Isi alasan dan jumlah barang layak jual yang benar-benar kembali masuk stok. Semua barang dalam nota dibatalkan; barang rusak tidak perlu dimasukkan kembali ke stok.
- Untuk draft tersimpan, klik nota di Riwayat, lalu **Lihat nota tersimpan / pembatalan**. Perubahan editor yang belum disimpan akan meminta konfirmasi untuk ditinggalkan. Pembatalan draft tidak mengubah stok, karena draft belum pernah mengurangi stok.
- Nota yang dibatalkan tetap terlihat dengan status **Dibatalkan** dan tidak dapat diaktifkan atau ditagih kembali. Buat nota baru bila pelanggan memesan lagi.
- Draft lokal yang belum pernah terkirim tetap memakai penghapusan antrean di menu Sinkron. Draft yang sudah dikirim memerlukan konfirmasi server sebelum diubah/dibatalkan.

## Retur

Nota yang sudah diantar memakai **Retur barang**, bukan pembatalan. Isi jumlah yang dikembalikan per produk dan jumlah yang masih layak dijual. Jumlah retur kumulatif tidak boleh melebihi jumlah pada nota; jumlah masuk stok tidak boleh melebihi jumlah retur. Nilai retur dihitung dari harga saat nota dibuat, bukan harga katalog terbaru. Retur sebagian atau seluruh barang dapat dilakukan beberapa kali selama masih ada sisa barang.

Nota asli, rincian, alasan dan waktu retur tetap tersimpan. Riwayat dan total belanja memakai nilai setelah pembatalan/retur; cetakan menampilkan nilai awal dan ringkasan pengurangannya. Status diantar tetap menjadi catatan pengiriman, sedangkan daftar retur menunjukkan barang yang kembali.

## Pengembalian uang

Untuk nota yang sudah lunas, retur membuat catatan **Uang perlu dikembalikan**. Setelah uang benar-benar diberikan kepada pelanggan, tekan **Catat pengembalian uang** dan konfirmasikan. Aplikasi hanya mencatat; tidak melakukan transfer. Pengembalian uang dicatat sebagai kas keluar pada tanggal konfirmasi, mengurangi pemasukan bersih. Pembayaran asli tetap dicatat sebesar uang yang benar-benar diterima.

Untuk nota belum dibayar, retur mengurangi tagihan. Tidak ada refund karena uang belum diterima. Nota yang seluruh barangnya sudah diretur tidak dapat ditagih lagi. Data pembayaran sebagian dari versi lama perlu direkonsiliasi terlebih dahulu; sistem tidak menebak nominal uang yang sudah diterima.

## Offline dan pengamanan

Permintaan pembatalan/retur/refund dapat disimpan offline untuk nota server yang sudah tersimpan di perangkat. Stok tidak ditambah dan uang tidak dianggap dikembalikan sampai server mengonfirmasi permintaannya. Nota ditandai pending dan aksi lanjutan dinonaktifkan sementara. Bila ditolak, periksa pesan konflik, batalkan permintaan lokal yang gagal, lalu ajukan ulang berdasarkan nota terbaru.

Backend mengunci transaksi dan produk ketika memproses retur. ID operasi sinkronisasi serta ID retur mencegah pengiriman ulang menggandakan stok. Batas jumlah diperiksa kembali pada server agar dua permintaan bersamaan tidak melebihi barang yang dijual.

## Backup dan pengujian

Ekspor backup sekarang menghasilkan JSON **versi 3** yang menyertakan pembatalan, retur dan refund. Backup versi 2 tetap dapat dipulihkan. Versi 3 sengaja tidak diterima aplikasi lama agar riwayat retur tidak terbuang diam-diam. Pemulihan memakai saldo stok dalam backup, tanpa menambahkan stok retur untuk kedua kalinya.

`npm.cmd --prefix backend run test:dashboard` memeriksa pembatalan draft/siap antar, idempotensi, barang rusak, refund, tagihan setelah retur, persaingan permintaan dan rollback backup invalid pada schema database uji terpisah. Tes frontend memeriksa antrean offline tidak merusak rincian nota dan tidak menambah stok sebelum konfirmasi. Uji pada HP fisik tetap diperlukan sebelum operasional harian.
