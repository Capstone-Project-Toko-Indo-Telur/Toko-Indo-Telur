// ============================================================================
// Urutan produk dan pelanggan sesuai algoritma-urutan-produk-pelanggan.md
// Sudah diuji di PostgreSQL 16 dengan 5 CSV dummy (tanggal acuan 2026-12-03):
// urutan 45 produk dan 12 pelanggan sama dengan perhitungan pembanding terpisah.
//
// Parameter $1 = tanggal acuan (tipe date). Kirim null di produksi (dipakai hari ini,
// zona WITA). Kirim '2026-12-03' hanya untuk mencocokkan dengan data dummy.
// ============================================================================

// Dipakai oleh: backend/src/controllers/products.controller.js dan backend/src/routes/dashboard.routes.js

export const TANGGAL_ACUAN = process.env.RANKING_TANGGAL_ACUAN || null;

export const PRODUCT_RANKING_SQL = `
  WITH ref AS (
    SELECT COALESCE($1::date, (NOW() AT TIME ZONE 'Asia/Makassar')::date) AS tanggal_acuan
  ),
  win AS (
    SELECT
      ((tanggal_acuan - 29)::timestamp) AT TIME ZONE 'Asia/Makassar' AS awal_30_hari,
      ((tanggal_acuan + 1)::timestamp)  AT TIME ZONE 'Asia/Makassar' AS akhir_acuan
    FROM ref
  )
  SELECT
    p.*,
    COALESCE(sales.recent_order_count, 0) AS recent_order_count,
    COALESCE(sales.recent_qty, 0) AS recent_qty,
    COALESCE(sales.recent_order_value, 0) AS recent_order_value,
    COALESCE(sales.total_order_count, 0) AS total_order_count,
    COALESCE(sales.total_qty, 0) AS total_qty,
    sales.last_sold_at
  FROM products p
  LEFT JOIN (
    SELECT
      ti.product_id,
      COUNT(DISTINCT t.id) FILTER (WHERE t.transaction_date >= w.awal_30_hari) AS recent_order_count,
      SUM(ti.quantity)     FILTER (WHERE t.transaction_date >= w.awal_30_hari) AS recent_qty,
      SUM(ti.subtotal)     FILTER (WHERE t.transaction_date >= w.awal_30_hari) AS recent_order_value,
      COUNT(DISTINCT t.id) AS total_order_count,
      SUM(ti.quantity)     AS total_qty,
      MAX(t.transaction_date) AS last_sold_at
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    CROSS JOIN win w
    WHERE t.fulfillment_status IN ('ready', 'delivered')
      AND t.transaction_date < w.akhir_acuan
    GROUP BY ti.product_id
  ) sales ON sales.product_id = p.id
  ORDER BY
    COALESCE(sales.recent_order_count, 0) DESC,   -- 1. nota 30 hari terakhir
    COALESCE(sales.total_order_count, 0) DESC,    -- 2. nota seluruh histori
    COALESCE(sales.recent_order_value, 0) DESC,   -- 3. nilai rupiah 30 hari (pemecah seri)
    sales.last_sold_at DESC NULLS LAST,           -- 4. terakhir terjual paling baru
    p.name ASC,                                   -- 5. nama A-Z
    p.id ASC                                      --    lalu id
`;

export const CUSTOMER_RANKING_SQL = `
  WITH ref AS (
    SELECT COALESCE($1::date, (NOW() AT TIME ZONE 'Asia/Makassar')::date) AS tanggal_acuan
  ),
  win AS (
    SELECT
      ((tanggal_acuan - 89)::timestamp) AT TIME ZONE 'Asia/Makassar' AS awal_90_hari,
      ((tanggal_acuan + 1)::timestamp)  AT TIME ZONE 'Asia/Makassar' AS akhir_acuan
    FROM ref
  )
  SELECT
    c.*,
    COALESCE(cstats.recent_tx_count, 0) AS recent_tx_count,
    COALESCE(cstats.total_tx_count, 0) AS total_tx_count,
    COALESCE(cstats.total_spent, 0) AS total_spent,
    cstats.last_tx_at
  FROM customers c
  LEFT JOIN (
    SELECT
      t.customer_id,
      COUNT(*) FILTER (WHERE t.transaction_date >= w.awal_90_hari) AS recent_tx_count,
      COUNT(*) AS total_tx_count,
      COALESCE(SUM(t.total_amount), 0) AS total_spent,
      MAX(t.transaction_date) AS last_tx_at
    FROM transactions t
    CROSS JOIN win w
    WHERE t.customer_id IS NOT NULL
      AND t.fulfillment_status IN ('ready', 'delivered')
      AND t.transaction_date < w.akhir_acuan
    GROUP BY t.customer_id
  ) cstats ON cstats.customer_id = c.id
  ORDER BY
    COALESCE(cstats.recent_tx_count, 0) DESC,     -- 1. nota 90 hari terakhir
    cstats.last_tx_at DESC NULLS LAST,            -- 2. terakhir membeli paling baru
    c.name ASC,                                   -- 3. nama A-Z
    c.id ASC                                      --    lalu id
`;
