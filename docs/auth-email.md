# Pemulihan akun kasir

Akun lama tetap masuk dengan username dan password. Menu **Akun → Email pemulihan** meminta email baru dan password saat ini, lalu kode dari kotak masuk baru. Email sebelumnya tetap aktif sampai verifikasi berhasil. Nomor WhatsApp tetap menjadi atribut kontak, bukan mekanisme pemulihan.

| POST di bawah /api/auth | Otorisasi | JSON | Hasil |
|---|---|---|---|
| /email/request | Cookie sesi | email, currentPassword | Kirim OTP verifikasi. Password salah: 403; alamat dipakai: 409; batas pengiriman: 429; pengiriman gagal: 503. |
| /email/verify | Cookie sesi | email, code | Data akun dengan email dan emailVerified; salah/kedaluwarsa: 400. |
| /forgot | Publik | email | 200 dan pesan generik sebelum pencarian akun. Bukan konfirmasi bahwa SMTP berhasil. |
| /reset | Publik | email, code, newPassword | 200 bila berhasil; cabut semua sesi. Kode tidak valid: 400. Masuk kembali dengan username. |

Kode berupa string enam digit (nol di depan dipertahankan). Kode terikat pada akun dan tujuan; kode verifikasi juga terikat alamat baru. Masa berlaku 10 menit, lima percobaan per kode, jeda 60 detik dan lima penerbitan per jam per akun per tujuan, ditambah limiter IP. Kegagalan pengiriman membatalkan kode, bukan mencetaknya ke terminal.

## Gmail SMTP

1. Pada akun Gmail pengirim, aktifkan verifikasi dua langkah dan buat App Password bila diizinkan kebijakan akun. Jangan gunakan password login Gmail.
2. Salin konfigurasi SMTP dari [template backend](../backend/.env.example) ke environment backend: host smtp.gmail.com, port 465, SMTP_SECURE=true, SMTP_USER dan SMTP_FROM alamat Gmail pengirim, SMTP_PASS App Password. Jangan masukkan secret ke frontend, Git, atau log.
3. Terapkan migration via `npm.cmd run migrate` dari backend **setelah memverifikasi target**. Restart backend setelah konfigurasi diubah. Akun awal dibuat seperti biasa, tidak ada bypass verifikasi.
4. QA otomatis: gunakan cluster QA, NODE_ENV=test, override PG dan DOTENV_CONFIG_PATH=NUL, lalu `npm.cmd run test:auth`. Suite memakai mock; SMTP sungguhan ditolak pada mode test. Pengujian Gmail live dengan kotak surat milik penguji membutuhkan persetujuan terpisah.

Untuk melepas email, buka **Akun → Email pemulihan → Lepas email pemulihan**. DELETE /api/auth/email membutuhkan cookie sesi dan currentPassword. Dalam satu transaksi, alamat dan status verifikasi dikosongkan serta semua OTP reset dan verifikasi yang belum digunakan dibatalkan. Login username/password tetap tersedia.
