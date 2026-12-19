"""Hitung urutan produk dari jumlah nota dan pelanggan dari frekuensi nota.

Script ini memakai library standar Python saja. Data dibaca dari file CSV
dummy di folder data-science/data. Produk diurutkan berjenjang dari jumlah nota
30 hari terakhir, jumlah nota total histori, nilai rupiah 30 hari, dan penjualan
terakhir. Pelanggan diurutkan dari jumlah nota selama rentang hari yang dipilih.

Aturan lengkap ada di algoritma-urutan-produk-pelanggan.md. Hasil produk dapat
dicocokkan dengan artefak notebook melalui --periksa-artefak.

Contoh menjalankan dari root repository.
    python data-science/hitung_ranking.py
    python data-science/hitung_ranking.py --top 10
    python data-science/hitung_ranking.py --periksa-artefak data-science/artefak_tim/produk_urutan_halaman.csv
"""

import argparse
import csv
import os
import re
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
    elif re.search(r"[+-]\d{2}$", teks) and (" " in teks or "T" in teks):
        # Format seperti 2026-09-05 08:49:27+08 dilengkapi menjadi +08:00.
        teks += ":00"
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


def kunci_id(nilai):
    """Id angka diurutkan sebagai angka, selain itu sebagai teks."""
    teks = str(nilai)
    return (0, int(teks), "") if teks.isdigit() else (1, 0, teks)


def periksa_artefak(jalur, urutan_produk):
    """Bandingkan urutan hasil hitung dengan kolom peringkat_usulan pada artefak."""
    with open(jalur, newline="", encoding="utf-8-sig") as berkas:
        baris_artefak = list(csv.DictReader(berkas))
    dari_artefak = [
        str(b["product_id"])
        for b in sorted(baris_artefak, key=lambda b: int(b["peringkat_usulan"]))
    ]
    dari_hitung = [b["id"] for b in urutan_produk]
    if len(dari_artefak) != len(dari_hitung):
        print(
            "Pemeriksaan artefak: jumlah produk berbeda ({0} pada artefak, {1} pada hitungan).".format(
                len(dari_artefak), len(dari_hitung)
            )
        )
        return False
    beda = [i + 1 for i, (a, b) in enumerate(zip(dari_artefak, dari_hitung)) if a != b]
    if beda:
        print(
            "Pemeriksaan artefak: {0} dari {1} posisi berbeda, pertama pada peringkat {2}.".format(
                len(beda), len(dari_hitung), beda[0]
            )
        )
        return False
    print(
        "Pemeriksaan artefak: urutan sama untuk {0} dari {0} produk.".format(len(dari_hitung))
    )
    return True


def main():
    parser = argparse.ArgumentParser(
        description="Urutkan produk dari jumlah nota dan pelanggan dari frekuensi nota."
    )
    parser.add_argument(
        "--data-dir",
        default=os.path.join("data-science", "data"),
        help="Folder berisi file CSV dummy. Bawaan data-science/data.",
    )
    parser.add_argument(
        "--hari-produk",
        type=int,
        default=30,
        help="Jendela terkini untuk produk dalam hari kalender, termasuk tanggal acuan. Bawaan 30.",
    )
    parser.add_argument(
        "--hari",
        type=int,
        default=90,
        help="Rentang hari ke belakang untuk pelanggan. Bawaan 90.",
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
    parser.add_argument(
        "--periksa-artefak",
        default=None,
        help="Jalur produk_urutan_halaman.csv untuk dicocokkan dengan hasil hitung produk.",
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

    # Produk: histori sampai akhir tanggal acuan, jendela terkini N hari kalender.
    akhir_hari = acuan.replace(hour=23, minute=59, second=59, microsecond=999999)
    awal_produk = acuan.replace(
        hour=0, minute=0, second=0, microsecond=0
    ) - timedelta(days=args.hari_produk - 1)
    nota_histori = {
        nota_id: nota
        for nota_id, nota in nota_valid.items()
        if nota["tanggal"] <= akhir_hari
    }

    # Urutan produk berjenjang: nota 30 hari, nota total, nilai 30 hari,
    # penjualan terakhir, nama A-Z, id. Kuantitas tidak dipakai.
    nota_total_produk = defaultdict(set)
    nota_terbaru_produk = defaultdict(set)
    nilai_terbaru = defaultdict(float)
    terakhir_produk = {}
    for baris in item:
        nota_id = str(baris.get("transaction_id") or "")
        produk_id = str(baris.get("product_id") or "")
        if nota_id not in nota_histori or not produk_id:
            continue
        tanggal = nota_histori[nota_id]["tanggal"]
        nota_total_produk[produk_id].add(nota_id)
        if produk_id not in terakhir_produk or tanggal > terakhir_produk[produk_id]:
            terakhir_produk[produk_id] = tanggal
        if tanggal >= awal_produk:
            nota_terbaru_produk[produk_id].add(nota_id)
            nilai_terbaru[produk_id] += angka(baris.get("subtotal"))

    ranking_produk = []
    for baris in produk:
        if not aktif(baris.get("is_active")):
            continue
        produk_id = str(baris.get("id") or "")
        ranking_produk.append(
            {
                "id": produk_id,
                "nama": (baris.get("name") or "").strip(),
                "satuan": (baris.get("unit") or "").strip(),
                "nota_30": len(nota_terbaru_produk.get(produk_id, set())),
                "nota_total": len(nota_total_produk.get(produk_id, set())),
                "nilai_30": nilai_terbaru.get(produk_id, 0.0),
                "terakhir": terakhir_produk.get(produk_id),
            }
        )
    ranking_produk.sort(
        key=lambda x: (
            -x["nota_30"],
            -x["nota_total"],
            -x["nilai_30"],
            -(x["terakhir"].timestamp() if x["terakhir"] else 0),
            x["nama"].lower(),
            kunci_id(x["id"]),
        )
    )

    # Pelanggan: jumlah nota dalam rentang hari ke belakang dari tanggal acuan.
    batas = acuan - timedelta(days=args.hari)
    nota_dalam_rentang = {
        nota_id: nota
        for nota_id, nota in nota_valid.items()
        if batas <= nota["tanggal"] <= acuan
    }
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
        "Tanggal acuan {0}. Produk: {1} hari kalender terakhir. Pelanggan: {2} hari. "
        "Nota valid {3}.".format(
            acuan.date().isoformat(),
            args.hari_produk,
            args.hari,
            len(nota_valid),
        )
    )
    print()
    print("Produk dengan jumlah nota terbanyak (30 hari, lalu total histori)")
    for nomor, baris in enumerate(ranking_produk[: args.top], start=1):
        terakhir = baris["terakhir"].date().isoformat() if baris["terakhir"] else "-"
        print(
            "{0}. {1} | {2} nota 30 hari | {3} nota total | nilai 30 hari Rp{4:,.0f} | terakhir {5}".format(
                nomor,
                baris["nama"],
                baris["nota_30"],
                baris["nota_total"],
                baris["nilai_30"],
                terakhir,
            ).replace(",", ".")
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

    if args.periksa_artefak:
        print()
        if not periksa_artefak(args.periksa_artefak, ranking_produk):
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
