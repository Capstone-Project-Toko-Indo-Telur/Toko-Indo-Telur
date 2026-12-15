import nodemailer from "nodemailer";

export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

async function sendSmtp(message) {
  const { email } = message;
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (process.env.NODE_ENV === "test" || SMTP_HOST !== "smtp.gmail.com" || SMTP_PORT !== "465" ||
      SMTP_SECURE !== "true" || !normalizeEmail(SMTP_FROM) || !normalizeEmail(SMTP_USER) || !SMTP_PASS) {
    throw new Error("SMTP tidak tersedia");
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
  });
  const { subject, text, html } = template(message);
  await transport.sendMail({ from: SMTP_FROM, to: { address: email, name: "" }, subject,
    text,
    html,
  });
}


function template({code, purpose}) {
  const reset = purpose === "reset";
  const subject = reset ? "Kode Reset Password - Toko Indo Telur" : "Verifikasi Email Akun - Toko Indo Telur";
  const instruction = reset ? "Gunakan kode ini untuk mengganti password." : "Gunakan kode ini untuk memverifikasi email pemulihan akun.";
  const footer = "Berlaku 10 menit. Jangan bagikan kode ini. Abaikan email ini jika Anda tidak meminta perubahan.";

  return {subject, text: [subject,instruction,code,footer].join("\n\n"),
    html: `<h1>${subject}</h1><p>${instruction}</p><p><strong>${code}</strong></p><p>${footer}</p>`};
}

async function sendProvider(message) {
  if (process.env.NODE_ENV === "test") throw new Error("Gunakan mock email pada test");
  const provider = process.env.EMAIL_PROVIDER || "smtp";
  if (provider === "smtp") return sendSmtp(message);
  if (provider !== "brevo") throw new Error("Provider email tidak valid");
  const {BREVO_API_KEY, BREVO_FROM_EMAIL, BREVO_FROM_NAME} = process.env;
  if (!BREVO_API_KEY?.trim() || !normalizeEmail(BREVO_FROM_EMAIL) || !BREVO_FROM_NAME?.trim()) {
    throw new Error("Konfigurasi Brevo tidak lengkap");
  }
  const content = template(message);
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: {"api-key": BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json"},
      body: JSON.stringify({sender: {email: normalizeEmail(BREVO_FROM_EMAIL), name: BREVO_FROM_NAME},
        to: [{email: message.email}], subject: content.subject, textContent: content.text, htmlContent: content.html}),
    });
    if (response.status !== 201) throw new Error("Provider menolak email");
    await response.body?.cancel();
    return {accepted: true, provider: "brevo"};
  } catch {
    throw new Error("Pengiriman Brevo gagal");
  }
}

let sender = sendProvider;
export function setOtpSenderForTest(mock) {
  if (process.env.NODE_ENV !== "test") throw new Error("Mock hanya untuk test");
  sender = mock ?? sendProvider;
}
export function sendEmailCode(message) { return sender(message); }
