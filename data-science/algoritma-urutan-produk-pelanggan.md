# Algoritma Urutan Produk dan Pelanggan

Dokumen ini menjelaskan cara mengurutkan halaman produk dan halaman pelanggan agar yang paling sering muncul di nota tampil paling atas dan lebih mudah dicari saat membuat nota.

## Prinsip dasar

Urutan ditentukan dari frekuensi kemunculan di nota selama 90 hari terakhir. Hanya nota berstatus ready dan delivered yang dihitung. Nota draft tidak dihitung karena belum tentu menjadi penjualan.

Cara ini bukan model machine learning. Cara ini adalah aturan pengurutan sederhana yang dapat dijelaskan dan diuji ulang dari data nota.

## Urutan produk

Skor utama produk adalah jumlah nota berbeda yang memuat produk tersebut. Total jumlah barang tidak dipakai sebagai skor utama karena satuan tiap produk berbeda, misalnya karung, dus, pak, ball, dan rak. Produk yang sering dipilih saat membuat nota lebih penting ditampilkan di atas daripada produk yang sekali dibeli dalam jumlah besar.

Urutan produk ditentukan dengan aturan berikut.

1. Frekuensi nota paling besar tampil paling atas.
2. Jika frekuensi sama, produk yang terakhir terjual paling baru tampil lebih atas.
3. Jika masih sama, produk diurutkan menurut nama dari A sampai Z.
4. Produk yang belum pernah terjual berada di bawah produk yang pernah terjual dan diurutkan menurut nama.
5. Produk yang diarsipkan tetap dikembalikan oleh backend karena masih dibutuhkan halaman stok, lalu disembunyikan dari halaman produk oleh frontend seperti sebelumnya.

Jika pengguna mengetik kata pencarian, daftar produk disaring menurut nama terlebih dahulu. Hasil saringan kemudian diurutkan dengan aturan frekuensi yang sama.

## Urutan pelanggan

Skor utama pelanggan adalah jumlah nota milik pelanggan tersebut selama 90 hari terakhir.

Urutan pelanggan ditentukan dengan aturan berikut.

1. Jumlah nota paling besar tampil paling atas.
2. Jika jumlah nota sama, pelanggan yang terakhir membeli tampil lebih atas.
3. Jika masih sama, pelanggan diurutkan menurut nama dari A sampai Z.
4. Pelanggan yang belum pernah membeli berada di bawah pelanggan yang pernah membeli dan diurutkan menurut nama.

## Query produk

Query berikut dipakai pada snapshot dashboard yang memberi data ke halaman produk dan halaman pelanggan. Frontend mempertahankan urutan dari backend saat menyaring pencarian dan membagi halaman, sehingga urutan frekuensi langsung tampil tanpa perubahan frontend. Pemilih produk dan pelanggan saat membuat nota memakai data yang sama, jadi keduanya juga menjadi lebih mudah dicari.

```sql
SELECT
  p.*,
  COALESCE(s.frekuensi_nota, 0) AS frekuensi_nota,
  s.terakhir_terjual
FROM products p
LEFT JOIN (
  SELECT
    ti.product_id,
    COUNT(DISTINCT ti.transaction_id) AS frekuensi_nota,
    MAX(t.transaction_date) AS terakhir_terjual
  FROM transaction_items ti
  JOIN transactions t ON t.id = ti.transaction_id
  WHERE t.fulfillment_status IN ('ready', 'delivered')
    AND t.transaction_date >= CURRENT_DATE - INTERVAL '90 days'
    AND t.transaction_date <= CURRENT_DATE
  GROUP BY ti.product_id
) s ON s.product_id = p.id
ORDER BY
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
    AND t.transaction_date >= CURRENT_DATE - INTERVAL '90 days'
    AND t.transaction_date <= CURRENT_DATE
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

Algoritma ini tidak mempertimbangkan keuntungan, stok, atau musim. Produk yang stoknya habis tetap dapat tampil di atas jika sering terjual, sehingga status stok tetap perlu ditampilkan dengan jelas pada halaman produk.
