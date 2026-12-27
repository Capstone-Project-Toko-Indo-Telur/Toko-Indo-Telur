import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import pg from "pg";

const database = {
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
};
const admin = new pg.Pool(database);
const schema = "dashboard_test_" + randomUUID().replaceAll("-", "");
let pool;
let server;
let schemaCreated = false;

try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  process.env.PGOPTIONS = "-c search_path=" + schema;
  ({ pool } = await import("../src/config/database.js"));
  const { rows: [target] } = await pool.query("SELECT current_schema() AS name");
  assert.equal(target.name, schema, "Test operations must stay in an isolated schema.");
  for (const filename of ["001_initial_schema.sql", "002_dashboard.sql"]) {
    await pool.query(await readFile(new URL("../src/database/migrations/" + filename, import.meta.url), "utf8"));
  }
  const legacyUnpaidId = randomUUID();
  await pool.query(
    "INSERT INTO transactions (client_transaction_id, invoice_number, payment_status) VALUES ($1, $2, 'unpaid')",
    [legacyUnpaidId, "LEGACY-UNPAID"],
  );
  await pool.query(await readFile(new URL("../src/database/migrations/003_payment_workflow.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/004_fix_payment_state_constraint.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/006_product_units.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/008_user_accounts.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/009_password_reset_otp.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/010_income_entries.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/013_email_recovery.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/014_qris_payment_method.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/018_offline_changes.sql", import.meta.url), "utf8"));
  await pool.query(await readFile(new URL("../src/database/migrations/019_receipt_reversals.sql", import.meta.url), "utf8"));
  const { hashPassword } = await import("../src/auth.js");
  await pool.query("INSERT INTO users (username, display_name, password_hash) VALUES ('uji', 'Uji', $1)", [await hashPassword("rahasia-uji")]);
  const { rows: [legacyUnpaid] } = await pool.query("SELECT payment_method, paid_at FROM transactions WHERE client_transaction_id=$1", [legacyUnpaidId]);
  assert.equal(legacyUnpaid.payment_method, null);
  assert.equal(legacyUnpaid.paid_at, null);
  const { app } = await import("../src/server.js");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const base = origin + "/api/dashboard";
  const login = await fetch(origin + "/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "uji", password: "rahasia-uji" }),
  });
  assert.equal(login.status, 200);
  const session = login.headers.get("set-cookie").split(";")[0];

  async function request(path = "", method = "GET", body, status = 200) {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? { Cookie: session } : { "Content-Type": "application/json", Cookie: session },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    assert.equal(result.success, status < 400);
    return result.data;
  }

  const values = { name: "Telur uji", category: "Telur", unit: "rak", price: 56000.25, stock: 5 };
  await request("/customers", "POST", undefined, 400);
  const customer = await request("/customers", "POST", { name: "Toko uji", phone: "0812" }, 201);
  const product = await request("/products", "POST", values, 201);
  const draft = { clientId: randomUUID(), customerId: customer.id, status: "draft", items: [{ key: product.key, quantity: 2, price: values.price }] };
  const [first, retry] = await Promise.all([
    request("/receipts", "POST", draft, 201),
    request("/receipts", "POST", draft, 201),
  ]);
  assert.equal(first.number, retry.number);
  let data = await request();
  assert.equal(data.items[0].stock, 5);
  assert.equal(data.receipts.length, 2);
  assert.equal(data.receipts[0].total, 112000.5);
  assert.equal(data.receipts[0].paymentMethod, null);
  assert.equal(data.receipts[0].paymentStatus, "unpaid");
  assert.equal(data.receipts[0].paidAt, null);
  await request("/receipts/TIDAK-ADA/payment", "PATCH", { paymentMethod: "cash" }, 404);
  await request("/receipts/" + first.number + "/payment", "PATCH", { paymentMethod: "cash" }, 409);

  const draftPath = "/receipts/" + first.number + "/draft";
  const editedItems = [{ ...draft.items[0], quantity: 1 }];
  const edited = await request(draftPath, "PUT", { status: "draft", items: editedItems });
  assert.equal(edited.number, first.number);
  data = await request();
  assert.equal(data.receipts.length, 2);
  assert.equal(data.items[0].stock, 5);
  assert.equal(data.receipts.find((receipt) => receipt.number === first.number).total, values.price);
  await request(draftPath, "PUT", { status: "ready", items: [{ ...editedItems[0], quantity: 6 }] }, 409);
  data = await request();
  assert.equal(data.receipts.find((receipt) => receipt.number === first.number).lines[0].quantity, 1);
  await request(draftPath, "PUT", { status: "draft", items: draft.items });

  await request("/products/" + product.key, "PUT", { ...values, price: 60000, expectedStock: 5 });
  await Promise.all([
    request("/receipts/" + first.number + "/status", "PATCH", { status: "ready" }),
    request("/receipts/" + first.number + "/status", "PATCH", { status: "ready" }),
  ]);
  await request("/receipts/" + first.number + "/status", "PATCH", { status: "delivered" });
  await request(draftPath, "PUT", { status: "draft", items: editedItems }, 409);
  await request("/receipts/" + first.number + "/payment", "PATCH", { paymentMethod: "card" }, 400);
  const payment = await request("/receipts/" + first.number + "/payment", "PATCH", { paymentMethod: "transfer" });
  assert.equal(payment.number, first.number);
  assert.equal(payment.paymentMethod, "transfer");
  assert.equal(payment.paymentStatus, "paid");
  assert.ok(payment.paidAt);
  const { rows: [firstPayment] } = await pool.query("SELECT payment_method, payment_status, paid_at FROM transactions WHERE invoice_number=$1", [first.number]);
  assert.equal(firstPayment.payment_method, "transfer");
  assert.equal(firstPayment.payment_status, "paid");
  assert.ok(firstPayment.paid_at);
  const repeatedPayment = await request("/receipts/" + first.number + "/payment", "PATCH", { paymentMethod: "transfer" });
  assert.equal(new Date(repeatedPayment.paidAt).getTime(), new Date(payment.paidAt).getTime());
  const { rows: [repeatedPaymentRow] } = await pool.query("SELECT paid_at FROM transactions WHERE invoice_number=$1", [first.number]);
  assert.equal(new Date(repeatedPaymentRow.paid_at).getTime(), new Date(firstPayment.paid_at).getTime());
  await request("/receipts/" + first.number + "/payment", "PATCH", { paymentMethod: "cash" }, 409);

  const customerPath = "/customers/" + customer.id;
  const changes = { name: "Warung baru", owner: "Bu Ani", phone: "08123456", area: "Jl. Melati" };
  await request(customerPath, "PUT", { ...changes, name: "  " }, 400);
  await request("/customers/999999999", "PUT", changes, 404);
  const updatedCustomer = await request(customerPath, "PUT", changes);
  assert.deepEqual(updatedCustomer, { ...changes, id: customer.id, initial: "W" });
  const cashReceipt = await request("/receipts", "POST", {
    ...draft, clientId: randomUUID(), status: "ready", items: [{ key: product.key, quantity: 1, price: 60000 }],
  }, 201);
  data = await request();
  assert.deepEqual(data.customers, [updatedCustomer]);
  assert.deepEqual(data.receipts.find((receipt) => receipt.number === first.number).customer, customer);
  assert.deepEqual(data.receipts.find((receipt) => receipt.number === cashReceipt.number).customer, updatedCustomer);
  await request("/receipts/" + cashReceipt.number + "/status", "PATCH", { status: "delivered" });
  const cashPayment = await request("/receipts/" + cashReceipt.number + "/payment", "PATCH", { paymentMethod: "cash" });
  assert.equal(cashPayment.paymentMethod, "cash");
  const cashPaymentRow = (await pool.query("SELECT payment_method, payment_status, paid_at FROM transactions WHERE invoice_number=$1", [cashReceipt.number])).rows[0];
  assert.deepEqual({ method: cashPaymentRow.payment_method, status: cashPaymentRow.payment_status }, { method: "cash", status: "paid" });
  assert.ok(cashPaymentRow.paid_at);

  const secondDraft = await request("/receipts", "POST", {
    clientId: randomUUID(), customerId: customer.id, status: "draft", items: [{ key: product.key, quantity: 1, price: 60000 }],
  }, 201);
  await request("/receipts/" + secondDraft.number + "/draft", "PUT", { status: "delivered", items: [{ key: product.key, quantity: 1, price: 60000 }] }, 400);
  await request("/receipts/" + secondDraft.number + "/draft", "PUT", { status: "ready", items: [] }, 400);
  await request("/receipts/" + secondDraft.number + "/draft", "PUT", { status: "ready", items: [{ key: product.key, quantity: 1, price: 60000 }] });
  await request("/receipts/" + secondDraft.number + "/draft", "PUT", { status: "draft", items: [{ key: product.key, quantity: 1, price: 60000 }] }, 409);
  await request("/receipts/" + secondDraft.number + "/status", "PATCH", { status: "ready" });
  await request("/receipts/" + secondDraft.number + "/status", "PATCH", { status: "delivered" });
  const qrisPayment = await request("/receipts/" + secondDraft.number + "/payment", "PATCH", { paymentMethod: "qris" });
  assert.equal(qrisPayment.paymentMethod, "qris");
  assert.equal((await request()).items[0].stock, 1);

  const offlineClientId = randomUUID();
  const offlineCreatedAt = new Date(Date.now() - 3600000).toISOString();
  await request("/receipts", "POST", {
    clientId: offlineClientId, customerId: customer.id, status: "ready", createdAt: offlineCreatedAt,
    items: [{ key: product.key, quantity: 2, price: 60000 }],
  }, 409);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM transactions WHERE client_transaction_id=$1", [offlineClientId])).rows[0].count, 0);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM sync_records WHERE client_transaction_id=$1", [offlineClientId])).rows[0].count, 0);

  await request("/products/" + product.key, "PUT", { ...values, price: 60000, stock: 3, expectedStock: 1 });
  const offlinePayload = {
    clientId: offlineClientId, customerId: customer.id, status: "ready", createdAt: offlineCreatedAt,
    items: [{ key: product.key, quantity: 1, price: 60000 }],
  };
  const offlineSaved = await request("/receipts", "POST", offlinePayload, 201);
  await request("/products/" + product.key, "PUT", { ...values, price: 61000, stock: 2, expectedStock: 2 });
  const offlineRetry = await request("/receipts", "POST", offlinePayload, 201);
  assert.equal(offlineRetry.number, offlineSaved.number);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM transactions WHERE client_transaction_id=$1", [offlineClientId])).rows[0].count, 1);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM sync_records WHERE client_transaction_id=$1", [offlineClientId])).rows[0].count, 1);
  assert.equal((await request()).items[0].stock, 2);

  // Dua request sinkronisasi offline (status ready) bersamaan tidak menggandakan transaksi atau stok.
  await request("/products/" + product.key, "PUT", { ...values, price: 60000, stock: 3, expectedStock: 2 });
  const concurrentOfflineClientId = randomUUID();
  const concurrentOfflinePayload = {
    clientId: concurrentOfflineClientId,
    customerId: customer.id,
    status: "ready",
    createdAt: offlineCreatedAt,
    items: [{ key: product.key, quantity: 1, price: 60000 }],
  };
  const [concurrentA, concurrentB] = await Promise.all([
    request("/receipts", "POST", concurrentOfflinePayload, 201),
    request("/receipts", "POST", concurrentOfflinePayload, 201),
  ]);
  assert.equal(concurrentA.number, concurrentB.number);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM transactions WHERE client_transaction_id=$1", [concurrentOfflineClientId])).rows[0].count, 1);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM sync_records WHERE client_transaction_id=$1 AND status='processed'", [concurrentOfflineClientId])).rows[0].count, 1);
  const { rows: [{ count: concurrentMovementCount }] } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM stock_movements sm
     JOIN transactions t ON t.id = sm.transaction_id
     WHERE t.client_transaction_id = $1 AND sm.movement_type = 'sale'`,
    [concurrentOfflineClientId],
  );
  assert.equal(concurrentMovementCount, 1);
  const reloadedSnapshot = await request();
  assert.equal(reloadedSnapshot.items[0].stock, 2);
  const syncedConcurrentReceipt = reloadedSnapshot.receipts.find((receipt) => receipt.clientId === concurrentOfflineClientId);
  assert.ok(syncedConcurrentReceipt);
  assert.equal(syncedConcurrentReceipt.pending, false);
  assert.equal(syncedConcurrentReceipt.number, concurrentA.number);

  await pool.query(`
    INSERT INTO transactions (client_transaction_id, invoice_number, payment_method, payment_status, fulfillment_status)
    VALUES ($1, 'PARTIAL-PAYMENT', 'cash', 'partial', 'delivered')
  `, [randomUUID()]);
  await request("/receipts/PARTIAL-PAYMENT/payment", "PATCH", { paymentMethod: "cash" }, 409);
  await request("/products/" + product.key, "PUT", { ...values, expectedStock: 5 }, 409);
  await request("/receipts", "POST", { ...draft, clientId: randomUUID(), status: "ready" }, 409);
  await request("/receipts", "POST", {
    ...draft, clientId: randomUUID(), status: "ready", items: [{ key: product.key, quantity: 4, price: 60000 }],
  }, 409);
  data = await request();
  assert.equal(data.items[0].stock, 2);
  const transferredReceipt = data.receipts.find((receipt) => receipt.number === first.number);
  assert.equal(transferredReceipt.lines[0].price, values.price);
  assert.equal(transferredReceipt.pending, false);
  assert.equal(transferredReceipt.status, "delivered");
  assert.equal(transferredReceipt.paymentMethod, "transfer");
  assert.equal(transferredReceipt.paymentStatus, "paid");
  assert.ok(transferredReceipt.paidAt);
  assert.ok(data.lastSync);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS count FROM stock_movements WHERE movement_type='sale'")).rows[0].count, 5);

  await request("/products/" + product.key, "DELETE");
  await request("/receipts", "POST", { ...draft, clientId: randomUUID() }, 409);
  await request("/product-units", "POST", { name: "   " }, 400);
  const [unit, duplicateUnit] = await Promise.all([
    request("/product-units", "POST", { name: "botol" }),
    request("/product-units", "POST", { name: "BOTOL" }),
  ]);
  assert.equal(unit.name.toLowerCase(), "botol");
  assert.equal(duplicateUnit.name, unit.name);
  assert.deepEqual((await request()).productUnits, [unit.name]);
  // Manual income: validated, listed in the snapshot, deletable, and carried through backup/restore.
  const income = await request("/income", "POST", { date: "2026-11-20", description: "Jual kardus bekas", category: "Lain-lain", amount: 25000.5 }, 201);
  assert.deepEqual({ ...income, id: undefined }, { id: undefined, date: "2026-11-20", description: "Jual kardus bekas", category: "Lain-lain", amount: 25000.5 });
  await request("/income", "POST", { date: "2026-11-20", description: "Nol", category: "Lain-lain", amount: 0 }, 400);
  await request("/income", "POST", { date: "2026-02-30", description: "Tanggal salah", category: "Lain-lain", amount: 1000 }, 400);
  await request("/income", "POST", { date: "2999-01-01", description: "Masa depan", category: "Lain-lain", amount: 1000 }, 400);
  await request("/income", "POST", { date: "2026-11-20", description: " ", category: "Lain-lain", amount: 1000 }, 400);
  const mistaken = await request("/income", "POST", { date: "2026-11-21", description: "Salah input", category: "Titipan", amount: 1000 }, 201);
  assert.equal((await request("/income/" + mistaken.id, "DELETE")).id, mistaken.id);
  await request("/income/" + mistaken.id, "DELETE", undefined, 404);
  assert.deepEqual((await request()).incomeEntries.map((entry) => entry.id), [income.id]);
  const backup = await request("/backup", "POST");
  assert.equal(backup.version, 3);
  assert.ok(backup.lastBackup);
  assert.deepEqual(backup.productUnits, [unit.name]);
  const transferredReceiptIndex = backup.receipts.findIndex((receipt) => receipt.number === first.number);
  assert.notEqual(transferredReceiptIndex, -1);
  const backedUpTransfer = backup.receipts[transferredReceiptIndex];
  assert.ok(backedUpTransfer.paidAt);
  await request("/restore", "POST", backup, 409);
  const beforeReplace = await request();
  const brokenBackup = structuredClone(backup);
  brokenBackup.receipts[transferredReceiptIndex].total = 0;
  await request("/restore?replace=true", "POST", brokenBackup, 400);
  assert.deepEqual(await request(), beforeReplace);

  // Reset fixtures only after proving this pool is using the schema created above.
  await pool.query(`TRUNCATE "${schema}".sync_records, "${schema}".stock_movements, "${schema}".transaction_items,
    "${schema}".transactions, "${schema}".products, "${schema}".customers, "${schema}".income_entries, "${schema}".product_units RESTART IDENTITY`);
  const invalid = structuredClone(backup);
  invalid.receipts[transferredReceiptIndex] = { ...invalid.receipts[transferredReceiptIndex], total: 0 };
  await request("/restore", "POST", invalid, 400);
  assert.equal((await request()).items.length, 0);

  for (const invalidPayment of [
    { paymentStatus: "unpaid", paymentMethod: null, paidAt: "2026-11-27T10:00:00.000Z" },
    { paymentStatus: "paid", paymentMethod: "card", paidAt: null },
    { paymentStatus: "unknown", paymentMethod: null, paidAt: null },
  ]) {
    const invalidBackup = structuredClone(backup);
    invalidBackup.receipts[transferredReceiptIndex] = {
      ...invalidBackup.receipts[transferredReceiptIndex], ...invalidPayment,
    };
    await request("/restore", "POST", invalidBackup, 400);
    assert.equal((await request()).items.length, 0);
  }

  const malformedResponse = await fetch(base + "/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: session },
    body: "{invalid-json",
  });
  assert.equal(malformedResponse.status, 400);
  assert.equal((await malformedResponse.json()).success, false);

  await request("/restore", "POST", { ...backup, version: 1 }, 400);
  await request("/restore", "POST", { ...backup, receipts: [null] }, 400);
  for (const table of ["customers", "products", "transactions", "transaction_items", "stock_movements", "sync_records", "product_units"]) {
    assert.equal((await pool.query(`SELECT COUNT(*)::int AS count FROM "${schema}".${table}`)).rows[0].count, 0);
  }

  const historicalBackup = structuredClone(backup);
  for (const receipt of historicalBackup.receipts) delete receipt.paidAt;
  const restored = await request("/restore", "POST", historicalBackup);
  assert.deepEqual(restored.productUnits, [unit.name]);
  assert.equal(restored.items[0].stock, 2);
  assert.equal(restored.items[0].archived, true);
  const restoredTransfer = restored.receipts.find((receipt) => receipt.number === first.number);
  assert.equal(restoredTransfer.total, 112000.5);
  assert.equal(restoredTransfer.customer.id, restored.customers[0].id);
  assert.equal(restoredTransfer.paymentStatus, "paid");
  assert.equal(restoredTransfer.paymentMethod, "transfer");
  assert.equal(restoredTransfer.paidAt, null);

  await pool.query(`TRUNCATE "${schema}".sync_records, "${schema}".stock_movements, "${schema}".transaction_items,
    "${schema}".transactions, "${schema}".products, "${schema}".customers, "${schema}".income_entries RESTART IDENTITY`);
  const legacyUnpaidBackup = structuredClone(backup);
  legacyUnpaidBackup.receipts[transferredReceiptIndex] = {
    ...legacyUnpaidBackup.receipts[transferredReceiptIndex], paymentStatus: "unpaid", paymentMethod: "cash",
  };
  delete legacyUnpaidBackup.receipts[transferredReceiptIndex].paidAt;
  const legacyRestored = await request("/restore", "POST", legacyUnpaidBackup);
  const legacyReceipt = legacyRestored.receipts.find((receipt) => receipt.number === first.number);
  assert.equal(legacyReceipt.paymentStatus, "unpaid");
  assert.equal(legacyReceipt.paymentMethod, null);
  assert.equal(legacyReceipt.paidAt, null);

  const oldProduct = await request("/products", "POST", { ...values, name: "Hanya ada sebelum pemulihan" }, 201);
  await request("/product-units", "POST", { name: "unit lama" });
  const restoredLatest = await request("/restore?replace=true", "POST", backup);
  assert.equal(restoredLatest.items.length, backup.items.length);
  assert.ok(restoredLatest.items.every((item) => Number(item.key) > Number(oldProduct.key)));
  assert.deepEqual(restoredLatest.productUnits, backup.productUnits);
  assert.equal(restoredLatest.receipts.length, backup.receipts.length);
  const restoredLatestTransfer = restoredLatest.receipts.find((receipt) => receipt.number === first.number);
  assert.equal(new Date(restoredLatestTransfer.paidAt).getTime(), new Date(backedUpTransfer.paidAt).getTime());
  assert.deepEqual(restoredLatest.incomeEntries.map(({ date, description, category, amount }) => ({ date, description, category, amount })),
    [{ date: "2026-11-20", description: "Jual kardus bekas", category: "Lain-lain", amount: 25000.5 }]);

  const postRestoreProduct = await request("/products", "POST", { name: "Beras uji", category: "Beras", unit: "kg", price: 15000, stock: 10 }, 201);
  const postRestoreReceipt = await request("/receipts", "POST", {
    clientId: randomUUID(), customerId: restoredLatest.customers[0].id, status: "ready",
    items: [{ key: postRestoreProduct.key, quantity: 2, price: 15000 }],
  }, 201);
  assert.ok(Number(postRestoreReceipt.number.slice(3)) > Number(offlineSaved.number.slice(3)));
  const operationId = randomUUID();
  const operation = { operationId, path: '/customers', method: 'POST', body: { name: 'Offline customer' } };
  const [offlineFirst, offlineAgain] = await Promise.all([
    request('/offline-sync', 'POST', operation), request('/offline-sync', 'POST', operation),
  ]);
  assert.deepEqual(offlineFirst, offlineAgain, 'Lost responses must not create duplicate customers');
  const { rows: [count] } = await pool.query("SELECT count(*)::int AS total FROM customers WHERE name='Offline customer'");
  assert.equal(count.total, 1);
  await assert.rejects(request('/offline-sync', 'POST', { ...operation, body: { name: 'Changed' } }));
  await assert.rejects(request('/offline-sync', 'POST', { operationId: randomUUID(), path: '/restore', method: 'POST', body: {} }));
  const profile = { storeName: 'Offline shop', storeAddress: 'Bontang', photo: '' };
  await request('/offline-sync', 'POST', { operationId: randomUUID(), path: '/profile', method: 'PUT', body: profile });
  assert.deepEqual((await request()).profile, profile);
  const productOperation = { operationId: randomUUID(), path: '/products', method: 'POST', body: { name: 'Offline egg', category: 'Telur', unit: 'rak', price: 1000, stock: 3 } };
  const offlineProduct = await request('/offline-sync', 'POST', productOperation);
  assert.deepEqual(await request('/offline-sync', 'POST', productOperation), offlineProduct);
  await request('/offline-sync', 'POST', { operationId: randomUUID(), path: '/products/'+offlineProduct.key, method: 'PUT', body: { ...productOperation.body, stock: 10, expectedStock: 999 } }, 409);
  assert.equal((await request()).items.find(x => x.key === offlineProduct.key).stock, 3);
  const returnProduct = await request('/products','POST',{name:'Return test',category:'Telur',unit:'rak',price:100,stock:10},201);
  const makeSale = async (status, quantity) => request('/receipts','POST',{clientId:randomUUID(),customerId:offlineFirst.id,status,items:[{key:returnProduct.key,quantity,price:100}]},201);
  const stockNow = async () => (await request()).items.find(item=>item.key===returnProduct.key).stock;
  const readySale = await makeSale('ready',4);
  const cancelBody = {actionId:randomUUID(),type:'cancel',reason:'Pesanan dibatalkan',lines:[{key:returnProduct.key,quantity:4,restock:3}]};
  const cancelled = await request('/receipts/'+readySale.number+'/reversals','POST',cancelBody);
  assert.equal(cancelled.status,'cancelled');assert.equal(await stockNow(),9);
  assert.deepEqual(await request('/receipts/'+readySale.number+'/reversals','POST',cancelBody),cancelled);
  assert.equal(await stockNow(),9);
  await request('/receipts/'+readySale.number+'/status','PATCH',{status:'ready'},409);
  const draftSale=await makeSale('draft',2);
  await request('/receipts/'+draftSale.number+'/reversals','POST',{actionId:randomUUID(),type:'cancel',lines:[{key:returnProduct.key,quantity:2,restock:0}]});
  assert.equal(await stockNow(),9);
  const deliveredSale=await makeSale('ready',4);
  await request('/receipts/'+deliveredSale.number+'/status','PATCH',{status:'delivered'});
  await request('/receipts/'+deliveredSale.number+'/payment','PATCH',{paymentMethod:'cash'});
  const returnBody={actionId:randomUUID(),type:'return',reason:'',lines:[{key:returnProduct.key,quantity:2,restock:1}]};
  const returned=await request('/receipts/'+deliveredSale.number+'/reversals','POST',returnBody);
  assert.equal(await stockNow(),6);assert.equal(returned.reversals[0].refundDue,200);assert.equal(returned.reversals[0].refunded,true);
  assert.equal(returned.reversals[0].reason,'');
  assert.ok(returned.reversals[0].refundedAt);
  assert.deepEqual(await request('/receipts/'+deliveredSale.number+'/reversals','POST',returnBody),returned);
  assert.equal(await stockNow(),6);
  await request('/receipts/'+deliveredSale.number+'/reversals','POST',{...returnBody,actionId:randomUUID(),lines:[{key:returnProduct.key,quantity:3,restock:3}]},409);
  await request('/receipts/'+deliveredSale.number+'/reversals','POST',{...returnBody,actionId:randomUUID(),lines:[{key:returnProduct.key,quantity:1,restock:2}]},400);
  const refundBody={reversalId:returned.reversals[0].id};
  const refunded=await request('/receipts/'+deliveredSale.number+'/refund','PATCH',refundBody);
  assert.equal(refunded.reversals[0].refunded,true);assert.equal(refunded.reversals[0].refundedAt,returned.reversals[0].refundedAt);
  assert.deepEqual(await request('/receipts/'+deliveredSale.number+'/refund','PATCH',refundBody),refunded);
  const finalReturn={...returnBody,actionId:randomUUID(),lines:[{key:returnProduct.key,quantity:2,restock:2}]};
  await request('/receipts/'+deliveredSale.number+'/reversals','POST',finalReturn);
  assert.equal(await stockNow(),8);
  const unpaidSale=await makeSale('ready',2);
  await request('/receipts/'+unpaidSale.number+'/status','PATCH',{status:'delivered'});
  await request('/receipts/'+unpaidSale.number+'/reversals','POST',{...returnBody,actionId:randomUUID(),lines:[{key:returnProduct.key,quantity:1,restock:1}]});
  const netPayment=await request('/receipts/'+unpaidSale.number+'/payment','PATCH',{paymentMethod:'cash'});
  assert.equal(netPayment.paidAmount,100);
  const raceProduct=await request('/products','POST',{name:'Race return',category:'Telur',unit:'rak',price:100,stock:10},201);
  const raceSale=await request('/receipts','POST',{clientId:randomUUID(),customerId:offlineFirst.id,status:'ready',items:[{key:raceProduct.key,quantity:2,price:100}]},201);
  await request('/receipts/'+raceSale.number+'/status','PATCH',{status:'delivered'});
  const raceResults=await Promise.allSettled([1,2].map(()=>request('/receipts/'+raceSale.number+'/reversals','POST',{actionId:randomUUID(),type:'return',reason:'Concurrent return',lines:[{key:raceProduct.key,quantity:2,restock:2}]})));
  assert.equal(raceResults.filter(result=>result.status==='fulfilled').length,1);
  assert.equal((await request()).items.find(item=>item.key===raceProduct.key).stock,10);
  await request('/receipts/'+raceSale.number+'/payment','PATCH',{paymentMethod:'cash'},409);
  const backupWithReturns=await request('/backup','POST');
  const invalidReturnBackup=structuredClone(backupWithReturns);
  invalidReturnBackup.receipts.find(receipt=>receipt.number===deliveredSale.number).reversals[0].refundDue=999999;
  await request('/restore?replace=true','POST',invalidReturnBackup,400);
  assert.equal(await stockNow(),7);
  const recoveredReturns=await request('/restore?replace=true','POST',backupWithReturns);
  assert.equal(recoveredReturns.receipts.find(receipt=>receipt.number===deliveredSale.number).reversals.length,2);
  assert.equal(recoveredReturns.receipts.find(receipt=>receipt.number===deliveredSale.number).reversals.filter(entry=>entry.refunded).reduce((sum,entry)=>sum+entry.refundDue,0),400);
  assert.equal(recoveredReturns.receipts.find(receipt=>receipt.number===readySale.number).status,'cancelled');
  assert.equal(recoveredReturns.items.find(item=>item.name==='Return test').stock,7);
  assert.equal(recoveredReturns.receipts.find(receipt=>receipt.number===unpaidSale.number).paidAmount,100);
  const pricedProduct = (await request()).items.find(item=>item.name==='Return test');
  const specialSale = await request('/receipts','POST',{clientId:randomUUID(),customerId:(await request()).customers[0].id,status:'draft',items:[{key:pricedProduct.key,quantity:2,price:75,customPrice:true}]},201);
  const specialSnapshot=await request();
  assert.equal(specialSnapshot.receipts.find(receipt=>receipt.number===specialSale.number).total,150);
  assert.equal(specialSnapshot.receipts.find(receipt=>receipt.number===specialSale.number).lines[0].price,75);
  assert.equal(specialSnapshot.items.find(item=>item.key===pricedProduct.key).price,100);
  console.log("OK: dashboard, offline deduplication, cancellation, partial returns, refunds, net payment and backup restore.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (pool) await pool.end();
  if (schemaCreated) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  await admin.end();
}
