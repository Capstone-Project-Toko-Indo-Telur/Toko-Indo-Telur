# Algoritma Urutan Produk dan Pelanggan

Dokumen ini menjelaskan cara mengurutkan halaman produk dan halaman pelanggan agar produk dengan total penjualan terbesar dan pelanggan yang paling sering membeli tampil paling atas dan lebih mudah dicari saat membuat nota.

## Prinsip dasar

Urutan produk ditentukan dari total jumlah produk yang terjual selama 90 hari terakhir. Urutan pelanggan ditentukan dari jumlah nota selama 90 hari terakhir. Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung karena belum tentu menjadi penjualan.

Cara ini bukan model machine learning. Cara ini adalah aturan pengurutan sederhana yang dapat dijelaskan dan diuji ulang dari data nota.

## Urutan produk

Skor utama produk adalah total quantity produk yang terjual pada nota ready dan delivered. Sebagai contoh, produk yang dipesan 50 dalam satu nota mempunyai skor 50 sehingga tampil di atas produk yang dipesan 1 dalam empat nota berbeda. Stok yang tersisa tidak dipakai dalam perhitungan.

Urutan produk ditentukan dengan aturan berikut.

1. Total quantity terjual paling besar tampil paling atas.
2. Jika total quantity sama, produk yang muncul di jumlah nota lebih banyak tampil lebih atas.
3. Jika masih sama, produk yang terakhir terjual paling baru tampil lebih atas.
4. Jika masih sama, produk diurutkan menurut nama dari A sampai Z lalu id.
5. Produk yang belum pernah terjual berada di bawah produk yang pernah terjual dan diurutkan menurut nama.
6. Produk yang diarsipkan tetap dikembalikan oleh backend karena masih dibutuhkan halaman stok, lalu disembunyikan dari halaman produk oleh frontend seperti sebelumnya.

Jika pengguna mengetik kata pencarian, daftar produk disaring menurut nama terlebih dahulu. Hasil saringan kemudian diurutkan dengan aturan total penjualan yang sama.

## Urutan pelanggan

Skor utama pelanggan adalah jumlah nota milik pelanggan tersebut selama 90 hari terakhir.

Urutan pelanggan ditentukan dengan aturan berikut.

1. Jumlah nota paling besar tampil paling atas.
2. Jika jumlah nota sama, pelanggan yang terakhir membeli tampil lebih atas.
3. Jika masih sama, pelanggan diurutkan menurut nama dari A sampai Z.
4. Pelanggan yang belum pernah membeli berada di bawah pelanggan yang pernah membeli dan diurutkan menurut nama.

## Query produk

Query berikut dipakai pada snapshot dashboard yang memberi data ke halaman produk dan halaman pelanggan. Frontend mempertahankan urutan dari backend saat menyaring pencarian dan membagi halaman, sehingga urutan penjualan langsung tampil tanpa perubahan frontend. Pemilih produk dan pelanggan saat membuat nota memakai data yang sama, jadi keduanya juga menjadi lebih mudah dicari.

```sql
SELECT
  p.*,
  COALESCE(s.total_terjual, 0) AS total_terjual,
  COALESCE(s.frekuensi_nota, 0) AS frekuensi_nota,
  s.terakhir_terjual
FROM products p
LEFT JOIN (
  SELECT
    ti.product_id,
    SUM(ti.quantity) AS total_terjual,
    COUNT(DISTINCT ti.transaction_id) AS frekuensi_nota,
    MAX(t.transaction_date) AS terakhir_terjual
  FROM transaction_items ti
  JOIN transactions t ON t.id = ti.transaction_id
  WHERE t.fulfillment_status IN ('ready', 'delivered')
    AND t.transaction_date >= CURRENT_TIMESTAMP - INTERVAL '90 days'
    AND t.transaction_date <= CURRENT_TIMESTAMP
  GROUP BY ti.product_id
) s ON s.product_id = p.id
ORDER BY
  total_terjual DESC,
  frekuensi_nota DESC,
  s.terakhir_terjual DESC NULLS LAST,
  p.name ASC,
  p.id ASC;
```

## Query pelanggan

```sql
SELECT
  c.*,
  COALESCE(s.jumlah_nota, 0) AS jumlah_nota,
  s.terakhir_beli
FROM customers c
LEFT JOIN (
  SELECT
    t.customer_id,
    COUNT(*) AS jumlah_nota,
    MAX(t.transaction_date) AS terakhir_beli
  FROM transactions t
  WHERE t.customer_id IS NOT NULL
    AND t.fulfillment_status IN ('ready', 'delivered')
    AND t.transaction_date >= CURRENT_TIMESTAMP - INTERVAL '90 days'
    AND t.transaction_date <= CURRENT_TIMESTAMP
  GROUP BY t.customer_id
) s ON s.customer_id = c.id
ORDER BY
  jumlah_nota DESC,
  s.terakhir_beli DESC NULLS LAST,
  c.name ASC,
  c.id ASC;
```

## Pemeriksaan dengan data dummy

Script `hitung_ranking.py` menghitung urutan yang sama dari file CSV dummy di folder `data-science/data`. Pada data dummy, tanggal acuan memakai tanggal transaksi terakhir di dalam data agar seluruh periode dummy tetap terhitung walaupun script dijalankan setelah periode tersebut lewat. Pada aplikasi, tanggal acuan memakai waktu sekarang.

Hasil dari data dummy hanya menunjukkan cara kerja algoritma. Hasil tersebut bukan temuan tentang produk terlaris atau pelanggan tersering di toko karena pola transaksinya adalah hasil rancangan data dummy.

## Keterbatasan

Rentang 90 hari adalah pilihan awal yang cukup panjang untuk melihat kebiasaan pemesanan grosir dan cukup pendek agar produk yang sudah lama tidak terjual tidak selamanya berada di atas. Rentang ini dapat diubah setelah aplikasi dipakai dengan data nota asli dan pemilik toko memberi masukan.

Algoritma ini tidak mempertimbangkan keuntungan, stok, atau musim. Produk yang stoknya habis tetap dapat tampil di atas jika total penjualannya besar, sehingga status stok tetap perlu ditampilkan dengan jelas pada halaman produk. Total quantity juga dibandingkan apa adanya walaupun satuan produk berbeda, misalnya karung, dus, pak, ball, dan rak, sesuai kebutuhan urutan penjualan yang diminta tim.
