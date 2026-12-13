import nodemailer from "nodemailer";

export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

async function sendSmtp({ email, code, purpose }) {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (process.env.NODE_ENV === "test" || SMTP_HOST !== "smtp.gmail.com" || SMTP_PORT !== "465" ||
      SMTP_SECURE !== "true" || !normalizeEmail(SMTP_FROM) || !normalizeEmail(SMTP_USER) || !SMTP_PASS) {
    throw new Error("SMTP tidak tersedia");
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
  });
  const reset = purpose === "reset";
  const subject = reset ? "Kode Reset Password - Toko Indo Telur" : "Verifikasi Email Akun - Toko Indo Telur";
  const instruction = reset ? "Gunakan kode ini untuk mengganti password." : "Gunakan kode ini untuk memverifikasi email pemulihan akun.";
  const footer = "Berlaku 10 menit. Jangan bagikan kode ini. Abaikan email ini jika Anda tidak meminta perubahan.";
  await transport.sendMail({ from: SMTP_FROM, to: { address: email, name: "" }, subject,
    text: [subject, instruction, code, footer].join("\n\n"),
    html: `<h1>${subject}</h1><p>${instruction}</p><p><strong>${code}</strong></p><p>${footer}</p>`,
  });
}

let sender = sendSmtp;
export function setOtpSenderForTest(mock) {
  if (process.env.NODE_ENV !== "test") throw new Error("Mock hanya untuk test");
  sender = mock ?? sendSmtp;
}
export function sendEmailCode(message) { return sender(message); }
