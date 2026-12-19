"""
Generator data transaksi DUMMY untuk Toko Indo Telur (Capstone Asah 2026, Tim A26-CS201).

Menghasilkan 5 tabel CSV yang kolomnya mengikuti database-schema.md:
    products_dummy.csv, customers_dummy.csv,
    transactions_dummy.csv, transaction_items_dummy.csv,
    stock_movements_dummy.csv

SELURUH DATA INI DUMMY. Bukan data penjualan nyata Toko Indo Telur.
- Pelanggan fiktif (nama, pemilik, telepon, alamat karangan).
- Harga jual = harga acuan x (1 + margin acak). Margin adalah ASUMSI tim.
- Pola popularitas produk, jumlah per nota, dan status adalah hasil rancangan
  (lihat bagian PARAMETER), bukan temuan tentang toko.

Cara menjalankan (Python 3, tanpa library tambahan):
    python data-science/generate_transaksi_dummy.py
    python data-science/generate_transaksi_dummy.py folder/keluaran

Dengan SEED yang sama, hasil selalu identik.
"""
import csv
import hashlib
import json
import math
import random
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

# ----------------------------------------------------------------------------
# PARAMETER (asumsi pembuatan data; ubah di sini, catat di data card)
# ----------------------------------------------------------------------------
SEED = 42
N_TRANSACTIONS = 900                         # ~10 nota/hari x 90 hari
N_CUSTOMERS = 12
START_DATE = datetime(2026, 9, 5)            # tanggal transaksi pertama (histori 90 hari)
END_DATE = datetime(2026, 12, 3)             # tanggal transaksi terakhir
HOUR_RANGE = (7, 16)                         # jam transaksi (WITA)
ITEMS_PER_NOTA = list(range(1, 9))           # 1 sampai 8 item
ITEMS_PER_NOTA_WEIGHTS = [20, 22, 18, 14, 10, 8, 5, 3]
MARGIN_RANGE = (0.05, 0.15)                  # margin harga jual atas harga acuan
N_PRICE_CHANGES = 2                          # jumlah produk yang harganya berubah
PRICE_CHANGE_DATE = datetime(2026, 10, 20, 8, 0)   # di dalam rentang data
PRICE_CHANGE_FACTOR = Decimal("1.04")
FULFILLMENT = ["delivered", "ready", "draft"]
FULFILLMENT_WEIGHTS = [85, 10, 5]
# Pembayaran hanya untuk nota 'delivered' (mengikuti aturan alur pembayaran FS)
PAYMENT_DELIVERED = ["paid", "unpaid", "partial"]
PAYMENT_DELIVERED_WEIGHTS = [65, 30, 5]
PAYMENT_METHODS = ["cash", "transfer"]
PAYMENT_METHOD_WEIGHTS = [60, 40]
PAID_AT_MAX_DELAY_HOURS = 36
PAID_AT_CAP = END_DATE + timedelta(days=2, hours=8)   # paid_at tidak melewati tanggal ini (END_DATE + 2 hari)
POPULARITY_SIGMA = 0.8                       # sebaran popularitas (lognormal)
STAPLE_CATEGORIES = {"Beras", "Gula", "Minyak", "Mi instan", "Telur"}
STAPLE_BOOST = 1.5
TREND_SIGMA = 0.8                            # tren popularitas per produk (naik/turun sepanjang periode)

# --- Pergerakan stok (stock_movements): ASUMSI tim, bukan dari pemilik ---
RESTOCK_INTERVAL_DAYS = 7                    # jadwal restock kira-kira mingguan
RESTOCK_JITTER_DAYS = 1                      # geser acak +/- hari dari jadwal
RESTOCK_HOUR = 6                             # restock pagi, sebelum transaksi pertama (07.00)
SAFETY_FACTOR_RANGE = (1.1, 2.5)             # kelebihan stok atas kebutuhan satu interval (stok pengaman beragam)
RESTOCK_PHASE_RANGE = (1, 7)                 # fase restock pertama per produk (hari ke-), agar tidak serempak
INITIAL_LOTS = 2                             # stok awal minimum (dalam jumlah lot)
LOT_SIZE = {"karung": 5, "dus": 10, "pak": 10, "ball": 5, "rak": 10}

WITA = timezone(timedelta(hours=8))
ALLOWED_CATEGORIES = {"Telur", "Beras", "Minyak", "Gula", "Tepung", "Mi instan", "Kopi", "Lainnya"}

# Jumlah per nota menurut satuan jual (rentang bilangan bulat, ASUMSI tim)
QTY_RANGE = {"karung": (1, 5), "dus": (1, 10), "pak": (3, 20), "ball": (1, 3), "rak": (2, 10)}

# ----------------------------------------------------------------------------
# KATALOG: (nama, kategori, satuan, harga_acuan, harga_tetap)
# harga_acuan: harga dari contoh nota PEMBELIAN toko, dipakai hanya sebagai acuan
#   skala harga. Harga jual dummy diturunkan dari sini + margin asumsi.
# harga_tetap: dipakai langsung sebagai harga jual (tanpa margin).
# ----------------------------------------------------------------------------
CATALOG = [
    ("Gula KTM 25 kg", "Gula", "karung", 935000, None),
    ("Gula RMI", "Gula", "karung", 925000, None),
    ("Beras Ayam Jantan 25 kg", "Beras", "karung", 418000, None),
    ("Beras Ayam Jantan 10 kg", "Beras", "karung", 172000, None),
    ("Beras Berlian 25 kg", "Beras", "karung", 425000, None),
    ("Beras Berlian 10 kg", "Beras", "karung", 177000, None),
    ("Ketan Cap Udang", "Beras", "karung", 580000, None),
    ("Indomie Kari Ayam", "Mi instan", "dus", 120000, None),
    ("Indomie Rendang", "Mi instan", "dus", 120000, None),
    ("Indomie Seblak", "Mi instan", "dus", 116000, None),
    ("Indomie Soto Lamongan", "Mi instan", "dus", 117000, None),
    ("Indomie Cabe Ijo", "Mi instan", "dus", 120000, None),
    ("Minyak Goreng Sunco 2 Liter", "Minyak", "dus", 288000, None),
    ("Tepung Beras", "Tepung", "dus", 198000, None),
    ("Tepung Tapioka P.Tani", "Tepung", "dus", 268000, None),
    ("Tepung Ketan Rose Brand", "Tepung", "dus", 418000, None),
    ("Kanji Rose Brand (dus)", "Tepung", "dus", 215000, None),
    ("Kanji Rose Brand (karung)", "Tepung", "karung", 235000, None),
    ("Coffeemix", "Kopi", "dus", 855000, None),
    ("Creamylatte", "Kopi", "dus", 199000, None),
    ("Bubuk Vanili Bulat", "Lainnya", "pak", 48000, None),
    ("Asam Jawa Cap Kepala Udang", "Lainnya", "pak", 39000, None),
    ("Nissin Crispy Crackers", "Lainnya", "dus", 318000, None),
    ("Nipis Madu 330 ml", "Lainnya", "dus", 53000, None),
    ("Teh Pucuk", "Lainnya", "dus", 75500, None),
    ("Orange Water", "Lainnya", "dus", 168000, None),
    ("Sohun Srimpi", "Lainnya", "karung", 560000, None),
    ("Naraya Soya", "Lainnya", "dus", 135000, None),
    ("Haan", "Lainnya", "dus", 172000, None),
    ("Collagena", "Lainnya", "dus", 123000, None),
    ("Apollo Pandan", "Lainnya", "dus", 570000, None),
    ("Apollo Cokelat", "Lainnya", "dus", 570000, None),
    ("Apollo Blueberry", "Lainnya", "dus", 570000, None),
    ("Krupuk Unyil", "Lainnya", "ball", 160000, None),
    ("Kenji", "Lainnya", "dus", 66000, None),
    ("Sirup DHT", "Lainnya", "dus", 325000, None),
    ("Le Minerale 1500 ml", "Lainnya", "dus", 60000, None),
    ("Le Minerale Mini", "Lainnya", "dus", 47500, None),
    ("Roma Kelapa", "Lainnya", "dus", 242000, None),
    ("Teh Tarik", "Lainnya", "dus", 363000, None),
    ("Energen Kacang Hijau", "Lainnya", "dus", 322000, None),
    ("Energen Cokelat", "Lainnya", "dus", 322000, None),
    ("Kacang Hijau Kupas", "Lainnya", "karung", 665000, None),
    ("Buavita Jambu", "Lainnya", "dus", 188000, None),
    # Telur tidak ada di contoh nota; harga mengikuti contoh di README DS
    # (Telur ayam 1 rak, 55000). Harga jual langsung, tanpa margin.
    ("Telur Ayam 1 Rak", "Telur", "rak", None, 55000),
]

CUSTOMER_AREAS = ["A", "B", "C", "D"]


# ----------------------------------------------------------------------------
# Fungsi bantu
# ----------------------------------------------------------------------------
def round500(x):
    return int((Decimal(x) / 500).to_integral_value(ROUND_HALF_UP)) * 500


def d2(x):
    return Decimal(x).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def ts(dt):
    return dt.strftime("%Y-%m-%d %H:%M:%S") + "+08"


def fmt2(x):
    return f"{d2(x):.2f}"


def fmt3(x):
    return f"{Decimal(x).quantize(Decimal('0.001')):.3f}"


def slug_sku(name, idx):
    base = re.sub(r"[^A-Z0-9]+", "-", name.upper()).strip("-")[:50]
    return f"{base}-{idx:02d}"


def write_csv(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()[:16]


# ----------------------------------------------------------------------------
# Pembuatan data
# ----------------------------------------------------------------------------
def build(rng):
    # --- products ---
    products = []
    for i, (name, cat, unit, acuan, fixed) in enumerate(CATALOG, start=1):
        if fixed is not None:
            price = Decimal(fixed)
        else:
            margin = Decimal(str(round(rng.uniform(*MARGIN_RANGE), 4)))
            price = Decimal(round500(Decimal(acuan) * (1 + margin)))
        products.append({
            "id": i, "sku": slug_sku(name, i), "name": name, "category": cat,
            "unit": unit, "price_old": price, "price_new": price, "change_dt": None,
        })

    eligible = [p for p in products if CATALOG[p["id"] - 1][4] is None]
    change_dt = PRICE_CHANGE_DATE.replace(tzinfo=WITA)
    for p in rng.sample(eligible, N_PRICE_CHANGES):
        new = Decimal(round500(p["price_old"] * PRICE_CHANGE_FACTOR))
        if new == p["price_old"]:
            new += 500
        p["price_new"], p["change_dt"] = new, change_dt

    def price_at(p, dt):
        if p["change_dt"] is not None and dt >= p["change_dt"]:
            return p["price_new"]
        return p["price_old"]

    weights = []
    for p in products:
        w = rng.lognormvariate(0, POPULARITY_SIGMA)
        if p["category"] in STAPLE_CATEGORIES:
            w *= STAPLE_BOOST
        weights.append(w)

    # tren popularitas per produk: bobot dikali exp(tren x (posisi waktu - 0.5)); simetris, tanpa produk pilihan
    trend = [rng.gauss(0, TREND_SIGMA) for _ in products]

    # --- customers (fiktif) ---
    customers = []
    for i in range(1, N_CUSTOMERS + 1):
        customers.append({
            "id": i,
            "name": f"Toko Dummy {i:02d}",
            "owner": f"Pemilik Dummy {i:02d}",
            "phone": f"0800-0000-{i:04d}",
            "address": f"Area Dummy {CUSTOMER_AREAS[(i - 1) % len(CUSTOMER_AREAS)]}",
        })
    cust_weights = [rng.lognormvariate(0, 0.7) for _ in customers]

    # --- tanggal transaksi (diurutkan agar nomor nota naik seiring waktu) ---
    n_days = (END_DATE - START_DATE).days + 1
    dts = []
    for _ in range(N_TRANSACTIONS):
        dt = START_DATE + timedelta(
            days=rng.randint(0, n_days - 1), hours=rng.randint(*HOUR_RANGE),
            minutes=rng.randint(0, 59), seconds=rng.randint(0, 59))
        dts.append(dt.replace(tzinfo=WITA))
    dts.sort()

    cap = PAID_AT_CAP.replace(tzinfo=WITA)
    transactions, items = [], []
    item_id = 0
    for tid, dt in enumerate(dts, start=1):
        cust = rng.choices(customers, weights=cust_weights)[0]
        status = rng.choices(FULFILLMENT, weights=FULFILLMENT_WEIGHTS)[0]
        if status == "delivered":
            pay = rng.choices(PAYMENT_DELIVERED, weights=PAYMENT_DELIVERED_WEIGHTS)[0]
        else:
            pay = "unpaid"
        method = paid_at = None
        if pay in ("paid", "partial"):
            method = rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS)[0]
        if pay == "paid":
            paid_at = min(dt + timedelta(minutes=rng.randint(5, PAID_AT_MAX_DELAY_HOURS * 60)), cap)
        # 'partial' historis: paid_at kosong (sah menurut skema)

        k = rng.choices(ITEMS_PER_NOTA, weights=ITEMS_PER_NOTA_WEIGHTS)[0]
        frac = (dt - START_DATE.replace(tzinfo=WITA)).total_seconds() / ((END_DATE - START_DATE).total_seconds() + 86400)
        pool = list(range(len(products)))
        w = [weights[j] * math.exp(trend[j] * (frac - 0.5)) for j in pool]
        chosen = []
        for _ in range(k):
            j = rng.choices(range(len(pool)), weights=w)[0]
            chosen.append(pool.pop(j))
            w.pop(j)

        total = Decimal("0.00")
        for pi in chosen:
            p = products[pi]
            lo, hi = QTY_RANGE[p["unit"]]
            qty = Decimal(rng.randint(lo, hi))
            unit_price = d2(price_at(p, dt))
            subtotal = d2(qty * unit_price)
            total += subtotal
            item_id += 1
            items.append({
                "id": item_id, "transaction_id": tid, "product_id": p["id"],
                "name": p["name"], "unit": p["unit"], "qty": qty,
                "unit_price": unit_price, "subtotal": subtotal,
            })

        transactions.append({
            "id": tid,
            "client_id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
            "invoice": f"NT-{tid:012d}",
            "dt": dt, "total": d2(total), "method": method, "pay": pay,
            "created_at": dt + timedelta(seconds=rng.randint(1, 5)),
            "customer": cust, "fulfillment": status, "paid_at": paid_at,
        })
    return products, customers, transactions, items, price_at


# ----------------------------------------------------------------------------
# Pengecekan aturan skema
# ----------------------------------------------------------------------------
def validate(products, customers, transactions, items):
    pid = {p["id"] for p in products}
    cid = {c["id"] for c in customers}
    tid = {t["id"] for t in transactions}
    assert len({p["sku"] for p in products}) == len(products), "SKU tidak unik"
    assert len({t["invoice"] for t in transactions}) == len(transactions), "Nomor nota tidak unik"
    assert len({t["client_id"] for t in transactions}) == len(transactions), "UUID tidak unik"
    assert all(p["category"] in ALLOWED_CATEGORIES for p in products), "Kategori tidak sah"
    assert all(p["price_old"] >= 0 and p["price_new"] >= 0 for p in products), "Harga negatif"
    assert all(t["customer"]["id"] in cid for t in transactions), "customer_id tidak ada"

    sums = {}
    for it in items:
        assert it["transaction_id"] in tid, "transaction_id tidak ada"
        assert it["product_id"] in pid, "product_id tidak ada"
        assert it["qty"] > 0, "quantity harus > 0"
        assert it["unit_price"] >= 0, "unit_price negatif"
        assert it["subtotal"] == d2(it["qty"] * it["unit_price"]), "subtotal salah"
        sums[it["transaction_id"]] = sums.get(it["transaction_id"], Decimal("0")) + it["subtotal"]

    seen_products = {}
    for it in items:
        seen_products.setdefault(it["transaction_id"], []).append(it["product_id"])
    for t in transactions:
        assert t["id"] in sums, "nota tanpa item"
        assert t["total"] == d2(sums[t["id"]]), "total_amount != jumlah subtotal"
        assert len(set(seen_products[t["id"]])) == len(seen_products[t["id"]]), "produk dobel dalam satu nota"
        assert t["fulfillment"] in ("draft", "ready", "delivered")
        assert t["pay"] in ("unpaid", "paid", "partial")
        if t["pay"] == "unpaid":
            assert t["method"] is None and t["paid_at"] is None, "unpaid harus tanpa metode dan paid_at"
        else:
            assert t["method"] in ("cash", "transfer"), "paid/partial wajib punya metode"
            assert t["fulfillment"] == "delivered", "pembayaran hanya untuk nota delivered"
        if t["paid_at"] is not None:
            assert t["paid_at"] >= t["dt"], "paid_at sebelum tanggal nota"
    assert {t["fulfillment"] for t in transactions} == {"draft", "ready", "delivered"}, "status kurang bervariasi"


def build_stock(products, transactions, items):
    """Membuat stock_movements dari transaksi. Pembuat acak TERPISAH dari build()
    agar empat tabel lain tetap identik. Nota draft tidak memotong stok."""
    rng = random.Random(SEED + 1000)
    unit = {p["id"]: p["unit"] for p in products}
    tx = {t["id"]: t for t in transactions}
    n_days = (END_DATE - START_DATE).days + 1

    sales = {}
    for it in items:
        t = tx[it["transaction_id"]]
        if t["fulfillment"] == "draft":
            continue
        sales.setdefault(it["product_id"], []).append((t["created_at"], t["id"], it["id"], it["qty"]))

    total_demand = {pid: sum((q for (_, _, _, q) in v), Decimal(0)) for pid, v in sales.items()}
    events, seq = [], 0
    for p in products:
        pid = p["id"]
        lot = LOT_SIZE[unit[pid]]
        phase = rng.randint(*RESTOCK_PHASE_RANGE)     # fase tiap produk berbeda (tidak serempak)
        days, k = [0], 0
        while True:
            d = max(1, phase + RESTOCK_INTERVAL_DAYS * k + rng.randint(-RESTOCK_JITTER_DAYS, RESTOCK_JITTER_DAYS))
            if d > n_days - 1:
                break
            if d > days[-1]:
                days.append(d)
            k += 1
        times = [(START_DATE + timedelta(days=d, hours=RESTOCK_HOUR, minutes=rng.randint(0, 59),
                                         seconds=rng.randint(0, 59))).replace(tzinfo=WITA) for d in days]
        ps = sorted(sales.get(pid, []))
        stock = Decimal(0)
        for i, t0 in enumerate(times):
            t1 = times[i + 1] if i + 1 < len(times) else None
            demand = sum((q for (c, _, _, q) in ps if c >= t0 and (t1 is None or c < t1)), Decimal(0))
            factor = Decimal(str(round(rng.uniform(*SAFETY_FACTOR_RANGE), 3)))
            plan = demand
            if t1 is None:
                # restock terakhir: periode berikutnya belum teramati, jadi dimensikan untuk SATU interval penuh
                # berdasarkan laju rata-rata produk (bukan hanya sisa hari sampai END_DATE)
                forecast = total_demand.get(pid, Decimal(0)) / n_days * RESTOCK_INTERVAL_DAYS
                plan = max(demand, Decimal(str(round(forecast, 3))))
            need = plan * factor - stock
            if i == 0:
                need = max(need, Decimal(lot * INITIAL_LOTS))
            amount = Decimal(math.ceil(need / lot) * lot) if need > 0 else Decimal(0)
            if amount > 0:
                seq += 1
                note = "Stok awal (dummy)" if i == 0 else "Restock (dummy)"
                events.append((t0, 0, seq, pid, None, amount, note))
            stock = stock + amount - demand
        for (c, txid, _, q) in ps:
            seq += 1
            events.append((c, 1, seq, pid, txid, -q, ""))

    events.sort(key=lambda e: (e[0], e[1], e[2]))
    running = {p["id"]: Decimal(0) for p in products}
    movements = []
    for mid, (c, kind, _, pid, txid, change, note) in enumerate(events, start=1):
        before = running[pid]
        after = before + change
        assert after >= 0, "stok menjadi negatif"
        running[pid] = after
        movements.append({"id": mid, "product_id": pid, "transaction_id": txid,
                          "type": "restock" if kind == 0 else "sale", "change": change,
                          "before": before, "after": after, "notes": note, "created_at": c})
    return movements, running


def validate_stock(products, transactions, items, movements, final_stock):
    tx = {t["id"]: t for t in transactions}
    pids = {p["id"] for p in products}
    expected, n_expected = {}, 0
    for it in items:
        if tx[it["transaction_id"]]["fulfillment"] != "draft":
            expected[it["product_id"]] = expected.get(it["product_id"], Decimal(0)) + it["qty"]
            n_expected += 1
    got, n_sale, last_after = {}, 0, {}
    assert [m["id"] for m in movements] == list(range(1, len(movements) + 1)), "id movement tidak berurutan"
    for m in movements:
        assert m["product_id"] in pids, "product_id movement tidak ada"
        assert m["change"] != 0, "quantity_change tidak boleh 0"
        assert m["before"] >= 0 and m["after"] >= 0, "stok negatif"
        assert m["after"] == m["before"] + m["change"], "stock_after tidak konsisten"
        assert m["before"] == last_after.get(m["product_id"], Decimal(0)), "rantai stok putus"
        last_after[m["product_id"]] = m["after"]
        if m["type"] == "sale":
            assert m["transaction_id"] is not None and m["change"] < 0, "sale harus bertransaksi dan negatif"
            assert tx[m["transaction_id"]]["fulfillment"] != "draft", "nota draft tidak boleh memotong stok"
            got[m["product_id"]] = got.get(m["product_id"], Decimal(0)) - m["change"]
            n_sale += 1
        else:
            assert m["transaction_id"] is None and m["change"] > 0, "restock tanpa transaksi dan positif"
    assert n_sale == n_expected, "jumlah sale != item nota ready/delivered"
    assert got == expected, "total sale per produk != total kuantitas item"
    for p in products:
        assert final_stock[p["id"]] == last_after.get(p["id"], Decimal(0)), "stok akhir produk tidak cocok"


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "data"
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(SEED)
    products, customers, transactions, items, price_at = build(rng)
    validate(products, customers, transactions, items)
    movements, final_stock = build_stock(products, transactions, items)
    validate_stock(products, transactions, items, movements, final_stock)

    created = (START_DATE - timedelta(days=1)).replace(hour=8, minute=0, tzinfo=WITA)   # sebelum transaksi pertama
    # stock = stok akhir hasil stock_movements (stok hanya berubah lewat tabel itu)
    p_rows = [[p["id"], p["sku"], p["name"], "Data dummy", p["category"],
               fmt2(p["price_new"]), fmt3(final_stock[p["id"]]), p["unit"], "true",
               ts(created), ts(p["change_dt"] or created)] for p in products]
    c_rows = [[c["id"], c["name"], c["owner"], c["phone"], c["address"]] for c in customers]
    t_rows = []
    for t in transactions:
        c = t["customer"]
        snap = json.dumps({"name": c["name"], "owner": c["owner"],
                           "phone": c["phone"], "address": c["address"]}, ensure_ascii=False)
        t_rows.append([t["id"], t["client_id"], t["invoice"], ts(t["dt"]), fmt2(t["total"]),
                       t["method"] or "", t["pay"], "", ts(t["created_at"]), c["id"], snap,
                       t["fulfillment"], ts(t["paid_at"]) if t["paid_at"] else ""])
    i_rows = [[i["id"], i["transaction_id"], i["product_id"], i["name"], i["unit"],
               fmt3(i["qty"]), fmt2(i["unit_price"]), fmt2(i["subtotal"])] for i in items]
    m_rows = [[m["id"], m["product_id"], "" if m["transaction_id"] is None else m["transaction_id"],
               m["type"], fmt3(m["change"]), fmt3(m["before"]), fmt3(m["after"]),
               m["notes"], ts(m["created_at"])] for m in movements]

    files = {
        "products_dummy.csv": (["id", "sku", "name", "description", "category", "price", "stock",
                                "unit", "is_active", "created_at", "updated_at"], p_rows),
        "customers_dummy.csv": (["id", "name", "owner", "phone", "address"], c_rows),
        "transactions_dummy.csv": (["id", "client_transaction_id", "invoice_number", "transaction_date",
                                    "total_amount", "payment_method", "payment_status", "notes",
                                    "created_at", "customer_id", "customer_snapshot",
                                    "fulfillment_status", "paid_at"], t_rows),
        "transaction_items_dummy.csv": (["id", "transaction_id", "product_id", "product_name_snapshot",
                                         "unit_snapshot", "quantity", "unit_price", "subtotal"], i_rows),
        "stock_movements_dummy.csv": (["id", "product_id", "transaction_id", "movement_type",
                                       "quantity_change", "stock_before", "stock_after", "notes",
                                       "created_at"], m_rows),
    }
    for name, (header, rows) in files.items():
        write_csv(out / name, header, rows)

    print(f"Seed={SEED} | keluaran: {out}")
    for name, (_, rows) in files.items():
        print(f"  {name:<30} {len(rows):>4} baris  sha256={sha256(out / name)}")
    from collections import Counter
    print("  status pemenuhan:", dict(Counter(t["fulfillment"] for t in transactions)))
    print("  status bayar    :", dict(Counter(t["pay"] for t in transactions)))
    print("  item per nota   : rata-rata %.2f" % (len(items) / len(transactions)))
    print("  pergerakan stok :", dict(Counter(m["type"] for m in movements)),
          "| produk berstok akhir 0:", sum(1 for v in final_stock.values() if v == 0))
    assert min(t["dt"] for t in transactions) > created, "products.created_at harus sebelum transaksi pertama"
    print("  Semua pengecekan skema LOLOS. Seluruh data DUMMY.")


if __name__ == "__main__":
    main()