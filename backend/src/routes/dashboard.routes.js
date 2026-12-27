import { Router } from "express";
import { pool as databasePool } from "../config/database.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { reverseReceipt, recordRefund, validateReversals } from '../services/receipt-reversals.js';
const syncTransaction = new AsyncLocalStorage();
const pool = {
  query: (...args) => (syncTransaction.getStore() || databasePool).query(...args),
  connect: () => databasePool.connect(),
};
import { PRODUCT_RANKING_SQL, CUSTOMER_RANKING_SQL, TANGGAL_ACUAN } from "../utils/ranking.sql.js";

const router = Router();
const statuses = ["draft", "ready", "delivered", "cancelled"];
const paymentMethods = ["cash", "transfer", "qris"];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Makassar" });
const timeFormat = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function restorePaymentState(receipt) {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    fail("Nota backup tidak valid.");
  }
  const paymentStatus = receipt.paymentStatus ?? "unpaid";
  const suppliedPaymentMethod = receipt.paymentMethod;
  const paidAt = receipt.paidAt ?? null;

  if (!['unpaid', 'paid', 'partial'].includes(paymentStatus)) {
    fail("Status pembayaran pada backup tidak valid.");
  }
  if (suppliedPaymentMethod !== undefined && suppliedPaymentMethod !== null &&
      !paymentMethods.includes(suppliedPaymentMethod)) {
    fail("Metode pembayaran pada backup tidak valid.");
  }
  if (receipt.paidAt !== undefined && paidAt !== null &&
      (typeof paidAt !== "string" || !Number.isFinite(Date.parse(paidAt)))) {
    fail("Waktu pembayaran pada backup tidak valid.");
  }

  if (paymentStatus === "unpaid") {
    if (paidAt !== null) fail("Nota unpaid pada backup tidak boleh memiliki waktu pembayaran.");
    // Backup sebelum migration 003 can contain the old database default cash.
    if (suppliedPaymentMethod === undefined || suppliedPaymentMethod === null || suppliedPaymentMethod === "cash") {
      return { paymentStatus, paymentMethod: null, paidAt: null };
    }
    fail("Nota unpaid pada backup tidak boleh memiliki metode pembayaran.");
  }
  if (!paymentMethods.includes(suppliedPaymentMethod)) {
    fail("Nota paid atau partial pada backup wajib memiliki metode pembayaran yang valid.");
  }
  return { paymentStatus, paymentMethod: suppliedPaymentMethod, paidAt };
}

function text(value, label, limit, required = false) {
  if (typeof value !== "string" || value.trim().length > limit || (required && !value.trim())) {
    fail(label + " tidak valid.");
  }
  return value.trim();
}

function decimal(value, scale, maximum, minimum = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum ||
      Number(value.toFixed(scale)) !== value) fail("Nilai harga, stok, atau jumlah tidak valid.");
  return value;
}

function id(value) {
  if (typeof value !== "string" || !/^[1-9]\d{0,17}$/.test(value)) fail("ID tidak valid.");
  return value;
}

function customer(row) {
  return { id: row.id, name: row.name, owner: row.owner, phone: row.phone, area: row.address, initial: Array.from(row.name)[0]?.toLocaleUpperCase("id-ID") };
}

function icon(category) {
  const icons = {
    Telur: "egg", Beras: "grain", Minyak: "oil", Gula: "candy",
    Tepung: "bread", "Mi instan": "noodles", Kopi: "coffee", Minuman: "bottle",
  };
  return Object.hasOwn(icons, category) ? icons[category] : "box";
}

function product(row) {
  return { key: row.id, name: row.name, sku: row.sku, description: row.description, category: row.category, unit: row.unit, price: Number(row.price), stock: Number(row.stock), icon: icon(row.category), archived: !row.is_active };
}

function customerInput(body) {
  return [text(body.name, "Nama toko", 200, true), text(body.owner ?? "", "Pemilik", 200),
    text(body.phone ?? "", "Nomor HP", 40), text(body.area ?? "", "Alamat", 500)];
}

function productInput(body) {
  return [text(body.name, "Nama produk", 200, true), text(body.category, "Kategori", 60, true),
    text(body.unit, "Satuan", 32, true), decimal(body.price, 2, 999999999999.99),
    decimal(body.stock, 3, 99999999999.999)];
}

async function atomic(work) {
  if (syncTransaction.getStore()) return work(syncTransaction.getStore());
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function snapshot(client) {
  const { rows: products } = await client.query(PRODUCT_RANKING_SQL, [TANGGAL_ACUAN]);
  const { rows: productUnits } = await client.query("SELECT name FROM product_units ORDER BY LOWER(name)");
  const { rows: customers } = await client.query(CUSTOMER_RANKING_SQL, [TANGGAL_ACUAN]);
  const { rows: sales } = await client.query(`
    SELECT t.*, COALESCE(s.status, 'processed') AS sync_status,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'key', i.product_id::text, 'name', i.product_name_snapshot, 'unit', i.unit_snapshot,
        'quantity', i.quantity, 'price', i.unit_price, 'subtotal', i.subtotal
      ) ORDER BY i.id) FROM transaction_items i WHERE i.transaction_id = t.id), '[]') AS lines
    FROM transactions t LEFT JOIN sync_records s ON s.server_transaction_id = t.id
    ORDER BY t.transaction_date DESC, t.id DESC
  `);
  const { rows: settings } = await client.query("SELECT name, value FROM dashboard_settings");
  const { rows: incomeEntries } = await client.query(`
    SELECT id::text AS id, to_char(entry_date, 'YYYY-MM-DD') AS date, description, category, amount::float8 AS amount
    FROM income_entries ORDER BY entry_date DESC, id DESC
  `);
  const legacyCustomer = { name: "Pelanggan umum", owner: "", area: "", initial: "P" };
  return {
    items: products.map(product), customers: customers.map(customer), productUnits: productUnits.map(({ name }) => name),
    incomeEntries,
    receipts: sales.map((sale) => ({
      number: sale.invoice_number, clientId: sale.client_transaction_id, createdAt: sale.transaction_date,
      date: dateFormat.format(sale.transaction_date), time: timeFormat.format(sale.transaction_date).replace(":", "."),
      customer: sale.customer_snapshot ?? legacyCustomer, total: Number(sale.total_amount),
      status: sale.fulfillment_status, pending: sale.sync_status !== "processed",
      paymentMethod: sale.payment_method, paymentStatus: sale.payment_status, paidAt: sale.paid_at, notes: sale.notes,
      paidAmount: sale.paid_amount == null ? null : Number(sale.paid_amount), reversals: sale.reversals,
      quantities: sale.lines.reduce((quantities, line) => {
        quantities[line.key] = Number(((quantities[line.key] ?? 0) + line.quantity).toFixed(3));
        return quantities;
      }, {}), lines: sale.lines,
    })),
    ...Object.fromEntries(settings.map(({ name, value }) => [name, value])),
  };
}

async function consistentSnapshot() {
  return atomic(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return snapshot(client);
  });
}

function reply(res, data, status = 200) {
  res.status(status).json({ success: true, data });
}

router.use((req, _res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method) && req.path !== "/backup" &&
      (!req.body || typeof req.body !== "object" || Array.isArray(req.body))) {
    return next(Object.assign(new Error("Body JSON wajib diisi."), { status: 400 }));
  }
  next();
});

router.get("/", async (req, res) => {
  const data = await consistentSnapshot();
  const { rows } = await pool.query("SELECT value FROM device_profiles WHERE user_id=$1", [req.user.id]);
  reply(res, { ...data, profile: rows[0]?.value ?? null });
});

router.put('/profile', async (req, res) => {
  const value = { storeName: text(req.body.storeName, 'Nama toko', 100, true),
    storeAddress: text(req.body.storeAddress, 'Alamat', 160, true), photo: req.body.photo || '' };
  if (typeof value.photo !== 'string' || value.photo.length > 500000 ||
      (value.photo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value.photo))) fail('Foto tidak valid.');
  await pool.query('INSERT INTO device_profiles VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET value=EXCLUDED.value', [req.user.id, value]);
  reply(res, value);
});

// Reuse validated routes inside one transaction with a durable, per-user deduplication ledger.
router.post('/offline-sync', async (req, res) => {
  const { operationId, path, method, body } = req.body;
  if (!uuid.test(operationId || '') || ![
    ['POST', /^\/(customers|products|product-units|income|receipts)$/],
    ['PUT', /^\/(customers|products)\/[1-9]\d*$/],
    ['PUT', /^\/profile$/], ['PUT', /^\/receipts\/[^/]+\/draft$/],
    ['PATCH', /^\/receipts\/[^/]+\/(status|payment)$/],
    ['POST', /^\/receipts\/[^/]+\/reversals$/], ['PATCH', /^\/receipts\/[^/]+\/refund$/],
    ['DELETE', /^\/(products|income)\/[1-9]\d*$/],
  ].some(([verb, pattern]) => method === verb && typeof path === 'string' && pattern.test(path))) fail('Perubahan offline tidak valid.');
  const request = { path, method, body: body ?? null };
  const result = await atomic(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [req.user.id + ':' + operationId]);
    const { rows } = await client.query('SELECT request,response FROM offline_changes WHERE user_id=$1 AND operation_id=$2', [req.user.id, operationId]);
    if (rows.length) {
      const { rows: [same] } = await client.query('SELECT $1::jsonb = $2::jsonb AS ok', [rows[0].request, request]);
      if (!same.ok) fail('ID perubahan sudah dipakai untuk data berbeda.', 409);
      return rows[0].response;
    }
    const data = await syncTransaction.run(client, () => new Promise((resolve, reject) => {
      const nested = { method, url: path, body: body ?? {}, user: req.user, headers: {}, get: () => undefined };
      const response = { statusCode: 200, status(code) { this.statusCode = code; return this; },
        json(value) { if (this.statusCode >= 400 || !value.success) reject(Object.assign(new Error(value.message || 'Sinkronisasi gagal.'), { status: this.statusCode })); else resolve(value.data); } };
      router.handle(nested, response, error => reject(error || Object.assign(new Error('Rute tidak ditemukan.'), { status: 404 })));
    }));
    await client.query('INSERT INTO offline_changes (user_id,operation_id,request,response) VALUES ($1,$2,$3,$4)', [req.user.id, operationId, request, JSON.stringify(data)]);
    return data;
  });
  reply(res, result);
});

async function saveProductUnit(client, value) {
  const name = text(value, "Satuan", 32, true);
  const { rows: [unit] } = await client.query(`
    INSERT INTO product_units (name) VALUES ($1)
    ON CONFLICT (LOWER(name)) DO UPDATE SET name = product_units.name
    RETURNING name
  `, [name]);
  return unit;
}

router.post("/product-units", async (req, res) => reply(res, await saveProductUnit(pool, req.body.name)));

router.post("/customers", async (req, res) => {
  const { rows: [row] } = await pool.query("INSERT INTO customers (name, owner, phone, address) VALUES ($1,$2,$3,$4) RETURNING *", customerInput(req.body));
  reply(res, customer(row), 201);
});

router.put("/customers/:id", async (req, res) => {
  const { rows: [row] } = await pool.query(
    "UPDATE customers SET name=$1, owner=$2, phone=$3, address=$4 WHERE id=$5 RETURNING *",
    [...customerInput(req.body ?? {}), id(req.params.id)],
  );
  if (!row) fail("Pelanggan tidak ditemukan.", 404);
  reply(res, customer(row));
});

async function adjustStock(client, key, stock) {
  await client.query(`
    INSERT INTO stock_movements (product_id, movement_type, quantity_change, notes)
    SELECT id, CASE WHEN $2::numeric > stock THEN 'restock' ELSE 'adjustment' END,
      $2::numeric - stock, 'Penyesuaian stok dari dashboard'
    FROM products WHERE id=$1 AND stock <> $2::numeric
  `, [key, stock]);
}

async function saveProduct(client, input, key, expectedStock) {
  const [name, category, unit, price, stock] = input;
  if (key) {
    const existing = (await lockProducts(client, [key])).get(key);
    if (!existing?.is_active) fail("Produk tidak ditemukan.", 404);
    if (Number(existing.stock) !== expectedStock) fail("Stok berubah. Muat ulang data sebelum mengubah produk.", 409);
  }
  const result = key
    ? await client.query("UPDATE products SET name=$1, category=$2, unit=$3, price=$4 WHERE id=$5 AND is_active RETURNING id", [name, category, unit, price, key])
    : await client.query("INSERT INTO products (name, category, unit, price) VALUES ($1,$2,$3,$4) RETURNING id", [name, category, unit, price]);
  if (!result.rowCount) fail("Produk tidak ditemukan.", 404);
  key = result.rows[0].id;
  await adjustStock(client, key, stock);
  const { rows: [row] } = await client.query("SELECT * FROM products WHERE id=$1", [key]);
  return product(row);
}

router.post("/products", async (req, res) => reply(res, await atomic((client) => saveProduct(client, productInput(req.body))), 201));
router.put("/products/:id", async (req, res) => {
  const expectedStock = decimal(req.body.expectedStock, 3, 99999999999.999);
  reply(res, await atomic((client) => saveProduct(client, productInput(req.body), id(req.params.id), expectedStock)));
});
router.delete("/products/:id", async (req, res) => {
  const result = await pool.query("UPDATE products SET is_active=false WHERE id=$1 RETURNING id", [id(req.params.id)]);
  if (!result.rowCount) fail("Produk tidak ditemukan.", 404);
  reply(res, { key: result.rows[0].id });
});

async function lockProducts(client, keys) {
  const { rows } = await client.query("SELECT * FROM products WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE", [keys]);
  return new Map(rows.map((row) => [row.id, row]));
}

function checkStock(products, lines) {
  for (const line of lines) {
    const row = products.get(line.key);
    if (!row?.is_active) fail("Produk di dalam nota sudah tidak aktif.", 409);
    if (Number(row.stock) < line.quantity) fail("Stok " + row.name + " tidak mencukupi.", 409);
  }
}

async function recordSale(client, saleId, lines) {
  for (const line of lines) {
    await client.query("INSERT INTO stock_movements (product_id, transaction_id, movement_type, quantity_change) VALUES ($1,$2,'sale',$3)", [line.key, saleId, -line.quantity]);
  }
}

function receiptLines(items) {
  if (!Array.isArray(items) || !items.length || items.length > 200) fail("Isi barang nota tidak valid.");
  const lines = items.map((line) => {
    if (!line || typeof line !== "object") fail("Barang tidak valid.");
    return { key: id(line.key), quantity: decimal(line.quantity, 3, 99999999999.999, 0.001), price: decimal(line.price, 2, 999999999999.99), customPrice: line.customPrice === true };
  });
  if (new Set(lines.map((line) => line.key)).size !== lines.length) fail("Produk ganda dalam satu nota.");
  return lines;
}

async function lockReceiptProducts(client, lines) {
  const products = await lockProducts(client, lines.map((line) => line.key));
  checkStock(products, lines);
  for (const line of lines) {
    if (!line.customPrice && Number(products.get(line.key).price) !== line.price) fail("Harga produk berubah. Periksa kembali nota.", 409);
  }
  return products;
}

async function writeReceiptLines(client, saleId, lines, products) {
  for (const line of lines) {
    const row = products.get(line.key);
    await client.query(`
      INSERT INTO transaction_items (transaction_id, product_id, product_name_snapshot, unit_snapshot, quantity, unit_price)
      VALUES ($1,$2,$3,$4,$5,$6)
    `, [saleId, line.key, row.name, row.unit, line.quantity, line.price]);
  }
}

router.post("/receipts", async (req, res) => {
  const { clientId, customerId, status, items, createdAt, deviceId = "web" } = req.body;
  if (typeof clientId !== "string" || !uuid.test(clientId) || !["draft", "ready"].includes(status)) fail("Identitas atau status nota tidak valid.");
  const lines = receiptLines(items);
  const buyerId = id(customerId);
  const device = text(deviceId, "Perangkat", 128, true);
  const transactionDate = createdAt === undefined ? new Date() : new Date(typeof createdAt === "string" ? createdAt : NaN);
  if (!Number.isFinite(transactionDate.getTime()) || transactionDate.getTime() > Date.now() + 300000) fail("Waktu nota tidak valid.");
  const result = await atomic(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [clientId.toLowerCase()]);
    const existing = await client.query("SELECT invoice_number FROM transactions WHERE client_transaction_id=$1", [clientId]);
    if (existing.rowCount) return { number: existing.rows[0].invoice_number };
    const buyer = await client.query("SELECT * FROM customers WHERE id=$1 FOR KEY SHARE", [buyerId]);
    if (!buyer.rowCount) fail("Pelanggan tidak ditemukan.", 404);
    const products = await lockReceiptProducts(client, lines);
    const { rows: [sale] } = await client.query(`
      INSERT INTO transactions (client_transaction_id, invoice_number, customer_id, customer_snapshot, fulfillment_status, payment_method, payment_status, paid_at, transaction_date)
      VALUES ($1, 'NT-' || to_char(nextval('dashboard_invoice_seq'), 'FM000000000000'), $2,$3,$4,NULL,'unpaid',NULL,$5)
      RETURNING id, invoice_number
    `, [clientId, buyerId, customer(buyer.rows[0]), status, transactionDate]);
    await writeReceiptLines(client, sale.id, lines, products);
    if (status === "ready") await recordSale(client, sale.id, lines);
    await client.query(`
      INSERT INTO sync_records (client_transaction_id, device_id, server_transaction_id, status, processed_at)
      VALUES ($1,$2,$3,'processed',NOW())
    `, [clientId, device, sale.id]);
    await client.query("INSERT INTO dashboard_settings VALUES ('lastSync', NOW()) ON CONFLICT (name) DO UPDATE SET value=excluded.value");
    return { number: sale.invoice_number };
  });
  reply(res, result, 201);
});

router.put("/receipts/:number/draft", async (req, res) => {
  const { status, items } = req.body;
  if (!["draft", "ready"].includes(status)) fail("Status nota tidak valid.");
  const lines = receiptLines(items);
  const result = await atomic(async (client) => {
    const { rows: [sale] } = await client.query(
      "SELECT id, invoice_number, fulfillment_status FROM transactions WHERE invoice_number=$1 FOR UPDATE",
      [req.params.number],
    );
    if (!sale) fail("Nota tidak ditemukan.", 404);
    if (sale.fulfillment_status !== "draft") fail("Nota ini sudah bukan draft.", 409);
    const products = await lockReceiptProducts(client, lines);
    await client.query("DELETE FROM transaction_items WHERE transaction_id=$1", [sale.id]);
    await writeReceiptLines(client, sale.id, lines, products);
    if (status === "ready") await recordSale(client, sale.id, lines);
    await client.query("UPDATE transactions SET fulfillment_status=$2 WHERE id=$1", [sale.id, status]);
    return { number: sale.invoice_number };
  });
  reply(res, result);
});

router.patch("/receipts/:number/status", async (req, res) => {
  const { status } = req.body;
  if (!["ready", "delivered"].includes(status)) fail("Status tidak valid.");
  await atomic(async (client) => {
    const { rows: [sale] } = await client.query("SELECT id, fulfillment_status FROM transactions WHERE invoice_number=$1 FOR UPDATE", [req.params.number]);
    if (!sale) fail("Nota tidak ditemukan.", 404);
    if (sale.fulfillment_status === status) return;
    if (['delivered','cancelled'].includes(sale.fulfillment_status)) fail("Status nota tidak dapat diubah lagi.", 409);
    if (sale.fulfillment_status === "draft") {
      const { rows: lines } = await client.query("SELECT product_id AS key, SUM(quantity)::float8 AS quantity FROM transaction_items WHERE transaction_id=$1 GROUP BY product_id ORDER BY product_id", [sale.id]);
      if (!lines.length) fail("Nota tidak memiliki barang.", 409);
      const products = await lockProducts(client, lines.map((line) => line.key));
      checkStock(products, lines);
      await recordSale(client, sale.id, lines);
    }
    await client.query("UPDATE transactions SET fulfillment_status=$2 WHERE id=$1", [sale.id, status]);
  });
  reply(res, { status });
});

router.patch("/receipts/:number/payment", async (req, res) => {
  const { paymentMethod } = req.body;
  if (!paymentMethods.includes(paymentMethod)) fail("Metode pembayaran tidak valid.");
  const payment = await atomic(async (client) => {
    const { rows: [sale] } = await client.query(`
      SELECT id, invoice_number, fulfillment_status, payment_status, payment_method, paid_at, total_amount, reversals, paid_amount
      FROM transactions
      WHERE invoice_number=$1
      FOR UPDATE
    `, [req.params.number]);
    if (!sale) fail("Nota tidak ditemukan.", 404);
    if (sale.payment_status === "paid") {
      if (sale.payment_method !== paymentMethod) fail("Pembayaran nota sudah tercatat dengan metode berbeda.", 409);
      return {
        number: sale.invoice_number,
        paymentMethod: sale.payment_method,
        paymentStatus: sale.payment_status,
        paidAt: sale.paid_at,
        paidAmount: Number(sale.paid_amount ?? sale.total_amount),
      };
    }
    if (sale.payment_status === "partial") fail("Pembayaran partial tidak dapat diselesaikan otomatis.", 409);
    if (sale.payment_status !== "unpaid") fail("Status pembayaran nota tidak dapat diubah.", 409);
    if (sale.fulfillment_status !== "delivered") fail("Pembayaran hanya dapat dicatat setelah nota diantar.", 409);
    const paidAmount = Math.round((Number(sale.total_amount) - sale.reversals.reduce((sum, entry) => sum + entry.value, 0)) * 100) / 100;
    if (paidAmount <= 0) fail('Tidak ada sisa tagihan setelah retur.', 409);
    const { rows: [updated] } = await client.query(`
      UPDATE transactions
      SET payment_method=$2, payment_status='paid', paid_at=NOW(), paid_amount=$3
      WHERE id=$1
      RETURNING invoice_number, payment_method, payment_status, paid_at, paid_amount
    `, [sale.id, paymentMethod, paidAmount]);
    return {
      number: updated.invoice_number,
      paymentMethod: updated.payment_method,
      paymentStatus: updated.payment_status,
      paidAt: updated.paid_at,
      paidAmount: Number(updated.paid_amount),
    };
  });
  reply(res, payment);
});

router.post('/receipts/:number/reversals', async (req, res) => {
  reply(res, await atomic(client => reverseReceipt(client, req.params.number, req.body)));
});
router.patch('/receipts/:number/refund', async (req, res) => {
  reply(res, await atomic(client => recordRefund(client, req.params.number, req.body)));
});

function incomeInput(body) {
  const date = body.date;
  const parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00Z") : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ||
      parsed.getTime() > Date.now() + 86400000) fail("Tanggal pemasukan tidak valid.");
  return [date, text(body.description, "Keterangan", 200, true), text(body.category, "Kategori", 60, true),
    decimal(body.amount, 2, 999999999999.99, 0.01)];
}

router.post("/income", async (req, res) => {
  const { rows: [entry] } = await pool.query(`
    INSERT INTO income_entries (entry_date, description, category, amount, created_by) VALUES ($1,$2,$3,$4,$5)
    RETURNING id::text AS id, to_char(entry_date, 'YYYY-MM-DD') AS date, description, category, amount::float8 AS amount
  `, [...incomeInput(req.body), req.user?.id ?? null]);
  reply(res, entry, 201);
});

router.delete("/income/:id", async (req, res) => {
  const result = await pool.query("DELETE FROM income_entries WHERE id=$1 RETURNING id::text AS id", [id(req.params.id)]);
  if (!result.rowCount) fail("Pemasukan tidak ditemukan.", 404);
  reply(res, result.rows[0]);
});

router.post("/backup", async (_req, res) => {
  const data = await atomic(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const result = await snapshot(client);
    const { rows: [row] } = await client.query("INSERT INTO dashboard_settings VALUES ('lastBackup', NOW()) ON CONFLICT (name) DO UPDATE SET value=excluded.value RETURNING value");
    return { ...result, version: 3, createdAt: row.value, lastBackup: row.value };
  });
  reply(res, data);
});

router.post("/restore", async (req, res) => {
  const { version, items, customers, receipts, productUnits = [], incomeEntries = [] } = req.body;
  if (![2,3].includes(version) || ![items, customers, receipts, productUnits, incomeEntries].every(Array.isArray) || incomeEntries.length > 50000 ||
      items.length > 10000 || customers.length > 10000 || receipts.length > 25000 ||
      productUnits.length > 10000) fail("File backup tidak valid.");
  const paymentStates = receipts.map(restorePaymentState);
  const restored = await atomic(async (client) => {
    if (req.query.replace === "true") {
      // Keep generated row IDs increasing so stale devices cannot target newly imported products by an old ID.
      await client.query(`TRUNCATE products, product_units, customers, transactions, transaction_items,
        stock_movements, sync_records, income_entries CONTINUE IDENTITY`);
    } else {
      await client.query("LOCK TABLE customers, products, transactions, income_entries IN SHARE ROW EXCLUSIVE MODE");
      const { rows: [state] } = await client.query("SELECT EXISTS (SELECT FROM customers UNION ALL SELECT FROM products UNION ALL SELECT FROM transactions UNION ALL SELECT FROM income_entries) AS occupied");
      if (state.occupied) fail("Konfirmasi penggantian data toko diperlukan untuk memulihkan backup.", 409);
    }
    for (const unit of productUnits) await saveProductUnit(client, unit);
    const productIds = new Map();
    const customerIds = new Map();
    for (const item of items) {
      const key = id(item?.key);
      if (productIds.has(key) || typeof item.archived !== "boolean") fail("Produk backup tidak valid.");
      const saved = await saveProduct(client, productInput(item));
      productIds.set(key, saved.key);
      const sku = item.sku == null ? null : text(item.sku, "SKU", 64, true);
      const description = item.description == null ? null : text(item.description, "Deskripsi", 100000);
      await client.query("UPDATE products SET sku=$2, description=$3, is_active=$4 WHERE id=$1", [saved.key, sku, description, !item.archived]);
    }
    for (const entry of customers) {
      const key = id(entry?.id);
      if (customerIds.has(key)) fail("Pelanggan backup ganda.");
      const { rows: [saved] } = await client.query("INSERT INTO customers (name, owner, phone, address) VALUES ($1,$2,$3,$4) RETURNING id", customerInput(entry));
      customerIds.set(key, saved.id);
    }
    let invoiceSequence = 0;
    for (const [index, receipt] of receipts.entries()) {
      if (!receipt || typeof receipt.clientId !== "string" || !uuid.test(receipt.clientId) ||
          !statuses.includes(receipt.status) || !Array.isArray(receipt.lines) || receipt.lines.length > 1000 ||
          typeof receipt.createdAt !== "string" || !Number.isFinite(Date.parse(receipt.createdAt))) fail("Nota backup tidak valid.");
      const number = text(receipt.number, "Nomor nota", 80, true);
      if (/^NT-\d{12}$/.test(number)) invoiceSequence = Math.max(invoiceSequence, Number(number.slice(3)));
      const [name, owner, phone, area] = customerInput(receipt.customer ?? {});
      const customerId = receipt.customer.id ? customerIds.get(id(receipt.customer.id)) : null;
      if (receipt.customer.id && !customerId) fail("Pelanggan nota tidak ditemukan dalam backup.");
      const buyer = { id: customerId, name, owner, phone, area, initial: Array.from(name)[0].toLocaleUpperCase("id-ID") };
        const { paymentStatus, paymentMethod, paidAt } = paymentStates[index];
      const notes = receipt.notes == null ? null : text(receipt.notes, "Catatan", 100000);
      const { rows: [sale] } = await client.query(`
        INSERT INTO transactions (client_transaction_id, invoice_number, customer_id, customer_snapshot, fulfillment_status, transaction_date, payment_method, payment_status, paid_at, notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id
      `, [receipt.clientId, number, customerId, buyer, receipt.status, receipt.createdAt, paymentMethod, paymentStatus, paidAt, notes]);
      for (const line of receipt.lines) {
        const key = productIds.get(id(line?.key));
        if (!key) fail("Produk nota tidak ditemukan dalam backup.");
        await client.query(`
          INSERT INTO transaction_items (transaction_id, product_id, product_name_snapshot, unit_snapshot, quantity, unit_price)
          VALUES ($1,$2,$3,$4,$5,$6)
        `, [sale.id, key, text(line.name,"Nama produk",200,true), text(line.unit,"Satuan",32,true),
          decimal(line.quantity,3,99999999999.999,0.001), decimal(line.price,2,999999999999.99)]);
      }
      const { rows: [saved] } = await client.query("SELECT total_amount FROM transactions WHERE id=$1", [sale.id]);
      if (Number(saved.total_amount) !== receipt.total) fail("Total nota backup tidak cocok dengan rincian.");
      const paidAmount = paymentStatus === 'paid' ? decimal(receipt.paidAmount ?? receipt.total, 2, receipt.total) : null;
      const reversals = validateReversals(receipt.reversals ?? [], receipt.lines, paidAmount ?? 0);
      if (receipt.status === 'cancelled' && (reversals.length !== 1 || reversals[0].type !== 'cancel' || reversals[0].value !== receipt.total)) fail('Riwayat pembatalan tidak cocok.');
      if (receipt.status !== 'cancelled' && reversals.some(entry => entry.type === 'cancel')) fail('Status pembatalan tidak cocok.');
      await client.query('UPDATE transactions SET reversals=$2, paid_amount=$3 WHERE id=$1', [sale.id,
        JSON.stringify(reversals.map(entry => ({...entry, lines: entry.lines.map(line => ({...line, key: productIds.get(line.key)}))}))), paidAmount]);
      await client.query(`
        INSERT INTO sync_records (client_transaction_id, device_id, server_transaction_id, status, processed_at)
        VALUES ($1,'backup',$2,'processed',NOW())
      `, [receipt.clientId, sale.id]);
    }
    for (const entry of incomeEntries) {
      await client.query("INSERT INTO income_entries (entry_date, description, category, amount) VALUES ($1,$2,$3,$4)", incomeInput(entry ?? {}));
    }
    await client.query("INSERT INTO dashboard_settings VALUES ('lastBackup', NOW()), ('lastSync', NOW()) ON CONFLICT (name) DO UPDATE SET value=excluded.value");
    if (invoiceSequence) await client.query("SELECT setval('dashboard_invoice_seq', GREATEST(last_value, $1)) FROM dashboard_invoice_seq", [invoiceSequence]);
    return snapshot(client);
  });
  reply(res, restored);
});

router.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ success: false, message: error.status === 413 ? "File backup terlalu besar." : error.message });
  }
  if (error.code === "22003" || error.code === "23505") {
    return res.status(409).json({ success: false, message: "Nilai melebihi batas atau data sudah ada." });
  }
  next(error);
});

export default router;
