"""Hitung urutan produk dari total penjualan dan pelanggan dari frekuensi nota.

Script ini memakai library standar Python saja. Data dibaca dari file CSV
dummy di folder data-science/data, lalu produk diurutkan dari total quantity terjual dan pelanggan
dari jumlah nota selama rentang hari yang dipilih.

Contoh menjalankan dari root repository.
    python data-science/hitung_ranking.py
    python data-science/hitung_ranking.py --hari 90 --top 10
"""

import argparse
import csv
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone


STATUS_DIHITUNG = {"ready", "delivered"}


def baca_csv(folder, nama_dasar):
    """Baca CSV dummy, atau versi tanpa akhiran _dummy jika itu yang ada."""
    for nama in (nama_dasar + "_dummy.csv", nama_dasar + ".csv"):
        jalur = os.path.join(folder, nama)
        if os.path.exists(jalur):
            with open(jalur, newline="", encoding="utf-8-sig") as berkas:
                return list(csv.DictReader(berkas))
    raise FileNotFoundError(
        "File {0}_dummy.csv tidak ditemukan di folder {1}".format(nama_dasar, folder)
    )


def parse_tanggal(nilai):
    """Ubah teks tanggal ISO menjadi datetime yang sadar zona waktu."""
    teks = (nilai or "").strip()
    if not teks:
        return None
    if teks.endswith("Z"):
        teks = teks[:-1] + "+00:00"
    hasil = datetime.fromisoformat(teks)
    if hasil.tzinfo is None:
        hasil = hasil.replace(tzinfo=timezone.utc)
    return hasil


def aktif(nilai):
    if nilai is None or str(nilai).strip() == "":
        return True
    return str(nilai).strip().lower() in {"true", "t", "1", "yes", "ya"}


def angka(nilai):
    try:
        return float(str(nilai).replace(",", "."))
    except (TypeError, ValueError):
        return 0.0


def main():
    parser = argparse.ArgumentParser(
        description="Urutkan produk dari total penjualan dan pelanggan dari frekuensi nota."
    )
    parser.add_argument(
        "--data-dir",
        default=os.path.join("data-science", "data"),
        help="Folder berisi file CSV dummy. Bawaan data-science/data.",
    )
    parser.add_argument(
        "--hari",
        type=int,
        default=90,
        help="Rentang hari ke belakang yang dihitung. Bawaan 90.",
    )
    parser.add_argument(
        "--top",
        type=int,
        default=10,
        help="Jumlah baris teratas yang ditampilkan. Bawaan 10.",
    )
    parser.add_argument(
        "--tanggal-acuan",
        default=None,
        help="Tanggal acuan format YYYY-MM-DD. Bawaan tanggal transaksi terakhir.",
    )
    args = parser.parse_args()

    try:
        produk = baca_csv(args.data_dir, "products")
        pelanggan = baca_csv(args.data_dir, "customers")
        transaksi = baca_csv(args.data_dir, "transactions")
        item = baca_csv(args.data_dir, "transaction_items")
    except FileNotFoundError as galat:
        print(galat, file=sys.stderr)
        return 1

    # Saring nota yang benar-benar menjadi penjualan.
    nota_valid = {}
    for baris in transaksi:
        status = (baris.get("fulfillment_status") or "").strip().lower()
        if status and status not in STATUS_DIHITUNG:
            continue
        tanggal = parse_tanggal(
            baris.get("transaction_date") or baris.get("created_at")
        )
        if tanggal is None:
            continue
        nota_valid[str(baris.get("id"))] = {
            "customer_id": str(baris.get("customer_id") or ""),
            "tanggal": tanggal,
            "total": angka(baris.get("total_amount")),
        }

    if not nota_valid:
        print("Tidak ada nota ready atau delivered yang dapat dihitung.")
        return 1

    if args.tanggal_acuan:
        acuan = parse_tanggal(args.tanggal_acuan)
    else:
        acuan = max(nota["tanggal"] for nota in nota_valid.values())
    batas = acuan - timedelta(days=args.hari)

    nota_dalam_rentang = {
        nota_id: nota
        for nota_id, nota in nota_valid.items()
        if batas <= nota["tanggal"] <= acuan
    }

    # Skor utama produk adalah total quantity terjual. Jumlah nota berbeda
    # hanya dipakai sebagai tie breaker jika total quantity sama.
    nota_per_produk = defaultdict(set)
    terakhir_produk = {}
    jumlah_barang = defaultdict(float)
    for baris in item:
        nota_id = str(baris.get("transaction_id") or "")
        produk_id = str(baris.get("product_id") or "")
        if nota_id not in nota_dalam_rentang or not produk_id:
            continue
        nota_per_produk[produk_id].add(nota_id)
        jumlah_barang[produk_id] += angka(baris.get("quantity"))
        tanggal = nota_dalam_rentang[nota_id]["tanggal"]
        if produk_id not in terakhir_produk or tanggal > terakhir_produk[produk_id]:
            terakhir_produk[produk_id] = tanggal

    ranking_produk = []
    for baris in produk:
        if not aktif(baris.get("is_active")):
            continue
        produk_id = str(baris.get("id") or "")
        ranking_produk.append(
            {
                "nama": (baris.get("name") or "").strip(),
                "satuan": (baris.get("unit") or "").strip(),
                "frekuensi": len(nota_per_produk.get(produk_id, set())),
                "terakhir": terakhir_produk.get(produk_id),
                "jumlah_barang": jumlah_barang.get(produk_id, 0.0),
            }
        )
    ranking_produk.sort(
        key=lambda x: (
            -x["jumlah_barang"],
            -x["frekuensi"],
            -(x["terakhir"].timestamp() if x["terakhir"] else 0),
            x["nama"].lower(),
        )
    )

    nota_per_pelanggan = defaultdict(int)
    terakhir_pelanggan = {}
    total_belanja = defaultdict(float)
    for nota in nota_dalam_rentang.values():
        pelanggan_id = nota["customer_id"]
        if not pelanggan_id:
            continue
        nota_per_pelanggan[pelanggan_id] += 1
        total_belanja[pelanggan_id] += nota["total"]
        if (
            pelanggan_id not in terakhir_pelanggan
            or nota["tanggal"] > terakhir_pelanggan[pelanggan_id]
        ):
            terakhir_pelanggan[pelanggan_id] = nota["tanggal"]

    ranking_pelanggan = []
    for baris in pelanggan:
        pelanggan_id = str(baris.get("id") or "")
        ranking_pelanggan.append(
            {
                "nama": (baris.get("name") or "").strip(),
                "jumlah_nota": nota_per_pelanggan.get(pelanggan_id, 0),
                "terakhir": terakhir_pelanggan.get(pelanggan_id),
                "total": total_belanja.get(pelanggan_id, 0.0),
            }
        )
    ranking_pelanggan.sort(
        key=lambda x: (
            -x["jumlah_nota"],
            -(x["terakhir"].timestamp() if x["terakhir"] else 0),
            x["nama"].lower(),
        )
    )

    print(
        "Rentang hitung {0} hari sampai {1}. Nota yang dihitung {2} dari {3}.".format(
            args.hari,
            acuan.date().isoformat(),
            len(nota_dalam_rentang),
            len(nota_valid),
        )
    )
    print()
    print("Produk dengan total penjualan terbesar")
    for nomor, baris in enumerate(ranking_produk[: args.top], start=1):
        terakhir = baris["terakhir"].date().isoformat() if baris["terakhir"] else "-"
        print(
            "{0}. {1} | total {2:g} {3} | {4} nota | terakhir {5}".format(
                nomor,
                baris["nama"],
                baris["jumlah_barang"],
                baris["satuan"],
                baris["frekuensi"],
                terakhir,
            )
        )
    print()
    print("Pelanggan paling sering membeli")
    for nomor, baris in enumerate(ranking_pelanggan[: args.top], start=1):
        terakhir = baris["terakhir"].date().isoformat() if baris["terakhir"] else "-"
        print(
            "{0}. {1} | {2} nota | terakhir {3} | total Rp{4:,.0f}".format(
                nomor,
                baris["nama"],
                baris["jumlah_nota"],
                terakhir,
                baris["total"],
            ).replace(",", ".")
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
