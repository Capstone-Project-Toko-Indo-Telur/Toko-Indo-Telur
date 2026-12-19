# Implementation timeline

Catatan outcome implementasi yang telah diverifikasi. Record terbaru diletakkan paling atas.

## 19 Desember 2026 — Ketahanan Baileys

Lock sesi PostgreSQL, penyimpanan file dan opsi snapshot terenkripsi (017), antrean per pengirim, penghentian saat ledger gagal, serta diagnostik admin. [Bukti lokal dan batas pengujian](../baileys-stability-report.md). Penyebab 401 belum diketahui.

## 13 Desember 2026 — Pemulihan akun melalui email

Migration 013, verifikasi email di menu Akun, dan OTP reset berbasis Gmail SMTP menggantikan pemulihan WhatsApp. Chatbot tetap memakai WhatsApp. [Kontrak dan konfigurasi](../auth-email.md). SMTP live belum diuji.

## Domain

- [Chatbot](./chatbot/README.md)
