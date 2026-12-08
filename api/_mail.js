/* eslint-env node */
// Envio de e-mails da Aval (avisos de cobrança, fim do teste, pagamento confirmado e avisos de
// pedido). Usa o primeiro serviço configurado na Vercel:
//
//   1. Resend (quando tiver domínio próprio):  RESEND_API_KEY + EMAIL_FROM ("Aval <avisos@dominio>")
//   2. Gmail/SMTP (funciona já, sem domínio):  SMTP_USER + SMTP_PASS (senha de app do Gmail)
//        SMTP_HOST (padrão smtp.gmail.com), SMTP_PORT (padrão 465), EMAIL_FROM (padrão "Aval <SMTP_USER>")
//
// Os códigos de entrada NÃO passam por aqui: saem pelo e-mail configurado no Supabase (Auth > SMTP).

import nodemailer from "nodemailer";

const env = (name) => (process.env[name] || "").trim();

export function mailProvider() {
  if (env("RESEND_API_KEY") && env("EMAIL_FROM")) return "resend";
  if (env("SMTP_USER") && env("SMTP_PASS")) return "smtp";
  return null;
}

const fromAddress = () => env("EMAIL_FROM") || `Aval <${env("SMTP_USER")}>`;

let transport = null;
function smtp() {
  if (!transport) {
    const port = Number(env("SMTP_PORT") || 465);
    transport = nodemailer.createTransport({
      host: env("SMTP_HOST") || "smtp.gmail.com",
      port,
      secure: port === 465,
      auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS").replace(/\s+/g, "") },
    });
  }
  return transport;
}

export const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Corpo HTML com a identidade da Aval (preto, verde #028D3E, branco). `body` é texto simples:
 * linhas em branco viram parágrafos e endereços http viram links.
 */
export function brandedHtml({ title, body, button, link, eyebrow, accent = "#028D3E" }) {
  const paragraphs = String(body || "")
    .split(/\n{2,}/)
    .map((p) =>
      escapeHtml(p)
        .replace(/\n/g, "<br>")
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#028D3E;word-break:break-all">$1</a>'),
    )
    .map((p) => `<p style="margin:0 0 14px;color:#222;font-size:15px;line-height:1.55">${p}</p>`)
    .join("");
  const cta = button && link
    ? `<p style="margin:22px 0 4px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#028D3E;color:#fff;text-decoration:none;padding:13px 20px;border-radius:10px;font-weight:700;font-size:15px">${escapeHtml(button)}</a></p>`
    : "";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f2f2f2;font-family:Montserrat,Segoe UI,Arial,sans-serif">
  <div style="max-width:540px;margin:24px auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e5e5e5">
    <div style="background:#000;padding:18px 24px"><span style="color:#fff;font-size:24px;font-weight:800;letter-spacing:-0.5px">a<span style="color:#028D3E">✓</span>al</span></div>
    <div style="height:4px;background:${accent}"></div>
    <div style="padding:26px 24px 22px">
      ${eyebrow ? `<p style="margin:0 0 6px;color:#666;font-size:13px">${escapeHtml(eyebrow)}</p>` : ""}
      <h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#000">${escapeHtml(title)}</h1>
      ${paragraphs}${cta}
    </div>
  </div>
  <p style="max-width:540px;margin:0 auto 28px;color:#777;font-size:12px;text-align:center">Aval · Mostrou. <b style="color:#028D3E">Aprovou.</b></p>
</body></html>`;
}

/**
 * Manda um e-mail. Devolve true se saiu, false se nenhum serviço de e-mail está configurado.
 * Lança erro se o serviço recusar.
 */
export async function sendMail({ to, subject, text, html, idempotencyKey }) {
  const list = (Array.isArray(to) ? to : [to]).filter(Boolean).slice(0, 20);
  if (!list.length) return false;
  const provider = mailProvider();
  if (!provider) return false;
  if (provider === "resend") {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("RESEND_API_KEY")}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: env("EMAIL_FROM"), to: list, subject, text, ...(html ? { html } : {}) }),
    });
    if (!response.ok) throw new Error(`resend ${response.status}`);
    return true;
  }
  // Vários destinatários da mesma gráfica: cada um recebe o seu (sem ver o e-mail dos outros).
  await smtp().sendMail({ from: fromAddress(), to: list.length === 1 ? list[0] : fromAddress(), bcc: list.length > 1 ? list : undefined, subject, text, html });
  return true;
}

/** Confere o login no Gmail/SMTP sem mandar e-mail (usado por /api/status). */
export async function verifyMail() {
  const provider = mailProvider();
  if (provider !== "smtp") return { provider, ok: provider === "resend" ? null : false };
  try {
    await smtp().verify();
    return { provider, ok: true };
  } catch (error) {
    return { provider, ok: false, error: String(error.responseCode || error.code || "erro") };
  }
}
