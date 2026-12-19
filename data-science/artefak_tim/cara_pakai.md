# Cara Pakai Artefak Analisis (Toko Indo Telur)

**Penting:** semua angka berasal dari **data dummy** (label_data = DUMMY). Stok adalah hasil simulasi. File ini
adalah demonstrasi metode dan bukan data operasional toko. Tanggal acuan: 2026-12-03.
File tidak memuat data pelanggan.

## 1. produk_urutan_halaman.csv
- **Siapa yang memakai:** tim Full-Stack (halaman Produk, layar pembuatan nota, `getProducts`).
- **Cara pakai:** urutkan produk menurut `peringkat_usulan` (1 paling atas). Aturan satu kalimat:
  "Produk yang paling sering muncul di nota 30 hari terakhir tampil paling atas; bila sama, dilihat jumlah nota seluruh histori."
- Urutan berjenjang: jumlah nota 30 hari terakhir, lalu jumlah nota total histori. Bila masih sama: nilai rupiah
  30 hari, lalu penjualan terakhir, lalu nama A-Z dan id.
- File ini potret satu tanggal. Pada aplikasi, urutan dihitung dari tabel nota; pakai file ini untuk mencocokkan hasil kueri.

## 2. produk_prioritas_restock.csv
- **Pemilik toko:** pakai `urutan_prioritas` sebagai daftar belanja restock mingguan (Prioritas 1 lebih dulu, lalu Pantau).
  `usulan_jumlah_pesan` memakai interval restock 7 hari dan stok pengaman 0 hari;
  ubah kedua nilai itu sesuai keputusan pemilik, lalu jalankan ulang sel artefak.
- **Tim Full-Stack/AI (halaman Produk dan chatbot):** pakai `status_chatbot` (habis, menipis, tersedia) untuk lencana
  dan jawaban cek stok. Chatbot hanya membaca data dan tidak mengubah stok; sampaikan bahwa stok bersifat perkiraan.
- Ambang "menipis" (7 hari) belum dikonfirmasi pemilik. Jumlah produk berisiko bergantung pada ambang
  yang dipilih.
- Status "habis" belum teruji karena stok minimum pada data dummy adalah 5.

## 3. kamus_data.csv
Arti, satuan, dan tipe tiap kolom pada dua file di atas.

## 4. Memperbarui dengan data riil
Ganti kelima CSV dummy dengan ekspor data toko, jalankan ulang seluruh notebook, lalu hitung ulang ambang
dan jendela 30 hari sebelum hasilnya dipakai untuk keputusan.
