# Aturan Urutan Produk dan Pelanggan

Dokumen ini menjelaskan aturan urutan produk dan pelanggan berdasarkan data nota. Aturan produk adalah hasil analisis transaksi (Pertanyaan 4, lihat README bagian 10 dan 11.1). Aturan pelanggan ditulis terpisah dan tidak diuji pada analisis tersebut.

## Prinsip dasar

Ukuran utama produk adalah jumlah nota berbeda yang memuat produk (frekuensi nota), bukan total quantity. Satuan produk berbeda-beda (dus, karung, pak, ball, rak), sehingga quantity tidak sebanding antar produk. Ukuran utama pelanggan adalah jumlah nota. Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung karena belum tentu menjadi penjualan.

Aturan ini bukan model machine learning. Aturan ini adalah perhitungan sederhana yang dapat dijelaskan dan diperiksa ulang dari data nota.

## Urutan produk

Produk yang muncul di nota paling banyak pada 30 hari terakhir berada di urutan paling atas. Yang dimaksud 30 hari terakhir adalah 30 hari kalender sampai dan termasuk tanggal acuan. Riwayat dihitung sampai akhir tanggal acuan. Sisa stok tidak dipakai dalam perhitungan.

Urutan produk ditentukan dengan aturan berikut.

1. Jumlah nota 30 hari terakhir paling banyak berada paling atas.
2. Jika sama, produk dengan jumlah nota seluruh histori lebih banyak berada lebih atas.
3. Jika masih sama, produk dengan nilai rupiah 30 hari lebih besar (jumlah subtotal item) berada lebih atas. Nilai rupiah hanya pemecah seri.
4. Jika masih sama, produk yang terakhir terjual paling baru berada lebih atas.
5. Jika masih sama, produk diurutkan menurut nama dari A sampai Z lalu id.
6. Produk yang belum pernah terjual bernilai 0 pada semua ukuran di atas, sehingga berada di bawah produk yang pernah terjual dan diurutkan menurut nama lalu id.

Contoh dengan angka sederhana:

| Produk   | Nota 30 hari | Nota total | Nilai 30 hari | Posisi |
| -------- | -----------: | ---------: | ------------: | -----: |
| Produk A |           10 |         20 |   Rp2.000.000 |      4 |
| Produk B |           12 |         15 |   Rp1.500.000 |      1 |
| Produk C |           10 |         30 |   Rp1.000.000 |      2 |
| Produk D |           10 |         20 |   Rp3.000.000 |      3 |

Produk B paling atas karena nota 30 harinya paling banyak. Produk C, D, dan A sama-sama 10 nota, sehingga dilihat nota total: Produk C lebih banyak. Produk D dan A sama pada kedua ukuran itu, sehingga nilai rupiah 30 hari yang lebih besar (Produk D) tampil lebih dulu.

## Urutan pelanggan

Pelanggan dengan jumlah nota paling banyak dalam 90 hari terakhir dari tanggal acuan berada di urutan paling atas.

Urutan pelanggan ditentukan dengan aturan berikut.

1. Jumlah nota paling besar berada paling atas.
2. Jika jumlah nota sama, pelanggan yang terakhir membeli berada lebih atas.
3. Jika masih sama, pelanggan diurutkan menurut nama dari A sampai Z lalu id.
4. Pelanggan yang belum pernah membeli berada di bawah pelanggan yang pernah membeli dan diurutkan menurut nama lalu id.

## Pemeriksaan dengan data dummy

Script hitung_ranking.py menghitung aturan yang sama dari file CSV dummy di folder data-science/data, hanya dengan library standar Python. Pada data dummy, tanggal acuan memakai tanggal transaksi terakhir di dalam data agar seluruh periode dummy tetap terhitung walaupun script dijalankan setelah periode tersebut lewat.

Script dapat mencocokkan urutan produk hasil hitungnya dengan kolom peringkat_usulan pada artefak notebook:

```bash
python data-science/hitung_ranking.py --periksa-artefak data-science/artefak_tim/produk_urutan_halaman.csv
```

Pada data dummy, urutan kedua cara sama untuk 45 dari 45 produk. Hasil dari data dummy hanya menunjukkan cara kerja aturan. Hasil tersebut bukan temuan tentang produk terlaris atau pelanggan tersering di toko karena pola transaksinya adalah hasil rancangan data dummy.

## Batasan

Aturan produk tidak diuji kinerjanya, misalnya seberapa cepat kasir menemukan produk dengan urutan ini. Prioritas 30 hari terhadap total histori adalah kebijakan tim. Rentang 30 hari untuk produk dan 90 hari untuk pelanggan adalah pilihan awal yang dapat diubah setelah aplikasi dipakai dengan data nota asli dan pemilik toko memberi masukan.

Aturan ini tidak mempertimbangkan keuntungan, stok, atau musim. Produk yang stoknya habis tetap dapat berada di atas jika sering muncul di nota. Jumlah nota juga tidak membedakan nota kecil dan nota besar. Nilai rupiah hanya dipakai sebagai pemecah seri.

## Hubungan dengan implementasi aplikasi

Dokumen ini hanya menetapkan definisi ukuran, tie breaker, pemeriksaan pada data dummy, dan batasan aturan urutan. Penerapan aturan tersebut pada aplikasi dijelaskan pada README utama.
