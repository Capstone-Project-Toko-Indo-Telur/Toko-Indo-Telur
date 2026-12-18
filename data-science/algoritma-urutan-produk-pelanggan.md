# Aturan Ranking Produk dan Pelanggan

Dokumen ini menjelaskan aturan ranking produk dan pelanggan berdasarkan data nota. Aturan ini dibuat supaya produk dengan total penjualan terbesar dan pelanggan yang paling sering membeli dapat diprioritaskan saat data ditampilkan.

## Prinsip dasar

Skor utama produk adalah total quantity yang terjual selama 90 hari terakhir. Skor utama pelanggan adalah jumlah nota selama 90 hari terakhir. Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung karena belum tentu menjadi penjualan.

Aturan ini bukan model machine learning. Aturan ini adalah perhitungan sederhana yang dapat dijelaskan dan diperiksa ulang dari data nota.

## Ranking produk

Produk dengan total quantity terjual paling besar berada di urutan paling atas. Sebagai contoh, produk yang dipesan 50 dalam satu nota mempunyai skor 50 sehingga berada di atas produk yang dipesan 1 dalam empat nota berbeda. Sisa stok tidak dipakai dalam perhitungan.

Urutan produk ditentukan dengan aturan berikut.

1. Total quantity terjual paling besar berada paling atas.
2. Jika total quantity sama, produk yang muncul di jumlah nota lebih banyak berada lebih atas.
3. Jika masih sama, produk yang terakhir terjual paling baru berada lebih atas.
4. Jika masih sama, produk diurutkan menurut nama dari A sampai Z lalu id.
5. Produk yang belum pernah terjual berada di bawah produk yang pernah terjual dan diurutkan menurut nama lalu id.

## Ranking pelanggan

Pelanggan dengan jumlah nota paling banyak berada di urutan paling atas.

Urutan pelanggan ditentukan dengan aturan berikut.

1. Jumlah nota paling besar berada paling atas.
2. Jika jumlah nota sama, pelanggan yang terakhir membeli berada lebih atas.
3. Jika masih sama, pelanggan diurutkan menurut nama dari A sampai Z lalu id.
4. Pelanggan yang belum pernah membeli berada di bawah pelanggan yang pernah membeli dan diurutkan menurut nama lalu id.

## Pemeriksaan dengan data dummy

Script hitung_ranking.py menghitung aturan yang sama dari file CSV dummy di folder data-science/data. Pada data dummy, tanggal acuan memakai tanggal transaksi terakhir di dalam data agar seluruh periode dummy tetap terhitung walaupun script dijalankan setelah periode tersebut lewat.

Hasil dari data dummy hanya menunjukkan cara kerja aturan ranking. Hasil tersebut bukan temuan tentang produk terlaris atau pelanggan tersering di toko karena pola transaksinya adalah hasil rancangan data dummy.

## Batasan

Rentang 90 hari adalah pilihan awal yang cukup panjang untuk melihat kebiasaan pemesanan grosir dan cukup pendek agar produk yang sudah lama tidak terjual tidak selamanya berada di atas. Rentang ini dapat diubah setelah aplikasi dipakai dengan data nota asli dan pemilik toko memberi masukan.

Aturan ini tidak mempertimbangkan keuntungan, stok, atau musim. Produk yang stoknya habis tetap dapat berada di atas jika total penjualannya besar. Total quantity juga dibandingkan apa adanya walaupun satuan produk berbeda, misalnya karung, dus, pak, ball, dan rak, sesuai kebutuhan urutan penjualan yang diminta tim.

## Hubungan dengan implementasi aplikasi

Dokumen ini hanya menetapkan definisi skor, tie breaker, validasi pada data dummy, dan batasan aturan ranking. Penerapan aturan tersebut pada aplikasi dijelaskan pada README utama.