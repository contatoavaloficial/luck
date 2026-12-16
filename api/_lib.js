/* eslint-env node */
// Funções compartilhadas pelas rotas /api (rodam no servidor da Vercel, nunca no navegador).
//
// Variáveis de ambiente (Vercel > Project > Settings > Environment Variables):
//   SUPABASE_URL               endereço do projeto (o mesmo do VITE_SUPABASE_URL)
//   SUPABASE_SERVICE_ROLE_KEY  chave secreta "service_role" (NUNCA com prefixo VITE_)
//   ASAAS_API_KEY              chave de API do Asaas
//   ASAAS_ENV                  "sandbox" (testes) ou "production"
//   ASAAS_WEBHOOK_TOKEN        token escolhido ao cadastrar o webhook no Asaas
//   SITE_URL                   endereço do site, ex.: https://luck.vercel.app
//   SMTP_USER + SMTP_PASS (Gmail) ou RESEND_API_KEY + EMAIL_FROM: e-mails de aviso (api/_mail.js)

import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { brandedHtml, mailProvider, sendMail } from "./_mail.js";

const env = (name) => (process.env[name] || "").trim();

export const SUPABASE_URL = (env("SUPABASE_URL") || env("VITE_SUPABASE_URL")).replace(/\/+$/, "");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
export const SITE_URL = env("SITE_URL").replace(/\/+$/, "");

const ASAAS_BASE = env("ASAAS_ENV") === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";

export function missingConfig(names) {
  return names.filter((name) => !env(name) && !(name === "SUPABASE_URL" && SUPABASE_URL));
}

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export function clientIp(req) {
  const header = req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "";
  return String(header).split(",")[0].trim().slice(0, 64) || "desconhecido";
}

/** Compara segredos sem vazar o tamanho/tempo. */
export function sameSecret(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Assinatura curta do id da cobrança: a página de pagamento só consulta a situação da
 * cobrança que o próprio servidor entregou (ninguém consulta cobranças alheias pelo id).
 */
export function paymentToken(paymentId) {
  const key = env("ASAAS_WEBHOOK_TOKEN") || SERVICE_KEY || "sem-chave";
  return createHmac("sha256", key).update(`pagamento:${paymentId}`).digest("base64url").slice(0, 32);
}

/**
 * QR Code e "copia e cola" do Pix de uma cobrança. Devolve null se o Pix não estiver
 * disponível (ex.: conta do Asaas sem chave Pix cadastrada): a página oferece cartão e boleto.
 */
export async function pixFor(paymentId) {
  try {
    const pix = await asaas(`/payments/${paymentId}/pixQrCode`);
    if (!pix?.payload || !pix?.encodedImage) return null;
    return { image: `data:image/png;base64,${pix.encodedImage}`, payload: pix.payload, expiresAt: pix.expirationDate || null };
  } catch (error) {
    console.warn("Pix indisponível para a cobrança", paymentId, "-", error.message);
    return null;
  }
}

/** Quem está logado: confere o token da sessão no Supabase Auth. Devolve { id, email } ou null. */
export async function userFromRequest(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  return user?.id ? { id: user.id, email: user.email || "" } : null;
}

/** Apaga no Asaas assinaturas abandonadas (sem pagamento). Falha em uma não impede as outras. */
export async function dropSubscriptions(ids) {
  let dropped = 0;
  for (const id of Array.isArray(ids) ? ids : []) {
    try {
      await asaas(`/subscriptions/${id}`, { method: "DELETE" });
      dropped += 1;
    } catch (error) {
      console.warn("não deu para apagar a assinatura", id, "-", error.message);
    }
  }
  return dropped;
}

/** Chama uma função do banco com a chave service_role. */
export async function rpc(name, args) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      // a chave secreta nova (sb_secret_...) não é JWT: vai só no "apikey"
      ...(SERVICE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || `rpc ${name} ${response.status}`);
    error.code = data?.message;
    throw error;
  }
  return data;
}

/**
 * Liga o navegador do cadastro (id do src/track.js) ao e-mail do lead, para o CRM dos sócios saber
 * de qual anúncio ele veio. Nunca atrapalha o cadastro: qualquer falha só vai para o log.
 */
export async function linkLead(body, email, trial) {
  const visitor = typeof body?.visitor === "string" && /^[a-z0-9]{12,40}$/.test(body.visitor) ? body.visitor : null;
  try {
    await rpc("crm_link_visitor", {
      p_visitor: visitor,
      p_email: email,
      p_name: String(body?.ownerName || "").trim().slice(0, 120) || null,
      p_whatsapp: String(body?.whatsapp || "").replace(/\D/g, "").slice(0, 15) || null,
      p_trial: Boolean(trial),
    });
  } catch (error) {
    console.error("crm: ligar visitante", error.message);
  }
}

/** Chama a API do Asaas. */
export async function asaas(path, { method = "GET", body } = {}) {
  const response = await fetch(`${ASAAS_BASE}${path}`, {
    method,
    headers: {
      access_token: env("ASAAS_API_KEY"),
      "Content-Type": "application/json",
      "User-Agent": "luck-saas",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.errors?.map((item) => item.description).join(" ") || `Asaas ${response.status}`;
    const error = new Error(detail);
    error.status = response.status;
    throw error;
  }
  return data;
}

/**
 * Manda o e-mail de acesso (código de 6 dígitos e link) pelo Supabase Auth.
 * Cria a conta se ainda não existir. O conteúdo do e-mail é o modelo "Magic Link" do Supabase.
 */
export async function sendAccessEmail(email) {
  const redirect = SITE_URL ? `?redirect_to=${encodeURIComponent(`${SITE_URL}/`)}` : "";
  const response = await fetch(`${SUPABASE_URL}/auth/v1/otp${redirect}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: true }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.msg || data.error_description || `otp ${response.status}`);
  }
}

/**
 * E-mail avulso (avisos de cobrança, fim do teste, pagamento confirmado). Sai pelo Resend ou pelo
 * Gmail/SMTP (veja api/_mail.js). Devolve false se nenhum dos dois estiver configurado.
 * `extra.button` + `extra.link` mostram um botão verde no e-mail.
 */
export async function sendNotice(to, subject, text, extra = {}) {
  if (!to) return false;
  if (!mailProvider()) {
    console.warn("e-mail não enviado: configure SMTP_USER/SMTP_PASS (Gmail) ou RESEND_API_KEY/EMAIL_FROM na Vercel");
    return false;
  }
  const title = subject.replace(/^Aval:\s*/, "");
  const html = brandedHtml({ title, body: text, button: extra.button, link: extra.link });
  return sendMail({ to, subject, text, html, idempotencyKey: extra.idempotencyKey });
}

/** Lê o corpo JSON (a Vercel já entrega pronto; em outros ambientes, lê o stream). */
export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("too_large");
  }
  return JSON.parse(raw || "{}");
}

/** Data de hoje no horário de Brasília (AAAA-MM-DD). */
export function todayBrasilia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/**
 * O domínio do e-mail recebe e-mails? (ex.: "gmial.com" não). Só recusa quando o DNS responde
 * que não existe; se o DNS demorar ou falhar, deixa passar para não travar cadastro de verdade.
 */
export async function emailDomainOk(email) {
  const domain = String(email || "").split("@")[1];
  if (!domain) return false;
  if (process.env.EMAIL_DNS_CHECK === "off") return true; // testes sem internet
  try {
    const records = await Promise.race([resolveMx(domain), new Promise((resolve) => setTimeout(() => resolve(null), 2500))]);
    return records === null || records.length > 0;
  } catch (error) {
    return !["ENOTFOUND", "ENODATA", "ESERVFAIL"].includes(error.code) ? true : false;
  }
}
