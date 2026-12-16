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
//   CRM_ALERTS                 "off" desliga os avisos por e-mail aos sócios (lead novo, cobrança, pagamento, resumo)

import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { whatsappLink, whatsappNumber } from "../src/crm/mensagens.js";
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

const ALERTS = {
  lead: ["Novo teste grátis", "Pediu o teste grátis agora. Quem fala nos primeiros minutos tem muito mais chance de virar cliente."],
  checkout: ["Começou a assinar", "Gerou a cobrança da assinatura. Se não pagar logo, chame: é o lead mais quente que existe."],
  paid: ["Pagamento confirmado", "Pagou a assinatura. Dê as boas-vindas e ajude no primeiro pedido."],
};
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
const brPhone = (value) => {
  const digits = whatsappNumber(value) || "";
  const m = digits.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : digits;
};
function alertWhatsapp(kind, contact) {
  const hi = firstName(contact.name) ? `Oi, ${firstName(contact.name)}! ` : "Oi! ";
  const text = {
    lead: `${hi}Aqui é da Aval. Vi que você pediu o teste grátis agora. O código de acesso chegou no seu e-mail? Se quiser, te mostro em 5 minutos como montar o primeiro mockup.`,
    checkout: `${hi}Aqui é da Aval. Vi que você começou a assinatura. Ficou alguma dúvida no pagamento (Pix ou cartão)? Te ajudo agora.`,
    paid: `${hi}Aqui é da Aval. Recebemos o seu pagamento, seja bem-vindo! Quer ajuda para mandar o primeiro pedido para aprovação?`,
  }[kind];
  return whatsappLink(contact, text);
}
const crmLink = (key) => `${SITE_URL || ""}/#/crm${key ? `?c=${encodeURIComponent(key)}` : ""}`;

/** Texto do aviso aos sócios (separado para os testes). */
export function adminAlertMail(kind, contact, extra = {}) {
  const [title, hint] = ALERTS[kind] || ALERTS.lead;
  const who = contact.name || contact.email;
  const plan = extra.plan || (kind !== "lead" ? contact.plan : null);
  const origin = [contact.source || "origem desconhecida", contact.campaign, contact.ad].filter(Boolean).join(" · ");
  const lines = [
    `${who}${contact.shop_name ? ` (${contact.shop_name})` : ""}: ${hint}`,
    [
      `E-mail: ${contact.email}`,
      contact.whatsapp ? `WhatsApp: ${brPhone(contact.whatsapp)}` : null,
      `Origem: ${origin}${contact.device ? ` · ${contact.device === "mobile" ? "celular" : contact.device === "desktop" ? "computador" : contact.device}` : ""}`,
      plan ? `Plano: ${plan}${extra.value ? ` · R$ ${Number(extra.value).toFixed(2).replace(".", ",")}` : ""}` : null,
      `Pontuação: ${contact.score ?? 0}`,
    ].filter(Boolean).join("\n"),
  ];
  const wa = alertWhatsapp(kind, contact);
  if (wa) lines.push(`Chamar no WhatsApp (mensagem pronta): ${wa}`);
  const link = crmLink(contact.key || contact.email);
  return { subject: `Aval CRM: ${title.toLowerCase()} · ${who}`, title, text: lines.join("\n\n"), link };
}

/**
 * Aviso por e-mail aos sócios (lista public.platform_admins): lead novo, cobrança gerada e pagamento.
 * Contas internas não avisam. Desliga com CRM_ALERTS=off. Nunca atrapalha a rota que chamou:
 * falhas vão para o log e a espera é limitada a 4 s.
 */
export async function alertAdmins(email, kind, extra = {}) {
  if (env("CRM_ALERTS") === "off" || !email || !mailProvider()) return false;
  const work = (async () => {
    const info = await rpc("crm_alert", { p_email: email });
    const contact = info?.contact;
    const admins = Array.isArray(info?.admins) ? info.admins : [];
    if (!contact || !admins.length) return false;
    const mail = adminAlertMail(kind, contact, extra);
    const html = brandedHtml({ title: mail.title, body: mail.text, button: "Abrir no CRM", link: mail.link, eyebrow: "Só para os sócios" });
    return sendMail({ to: admins, subject: mail.subject, text: `${mail.text}\n\nAbrir no CRM: ${mail.link}`, html,
      idempotencyKey: extra.id ? `crm-${kind}-${extra.id}`.slice(0, 200) : undefined });
  })().catch((error) => {
    console.error("crm: aviso aos sócios", kind, error.message);
    return false;
  });
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), 4000);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** Texto do resumo diário (separado para os testes). */
export function digestMail(data) {
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
  const numbers = [
    `Cadastros novos: ${data.leads_24h ?? 0}`,
    `Visitantes no site: ${data.visitors_24h ?? 0}`,
    `Testes que usaram a plataforma: ${data.entered_24h ?? 0}`,
    `Em teste agora: ${data.trialing ?? 0} · Clientes pagantes: ${data.paid_total ?? 0}`,
  ].join("\n");
  const list = tasks.map((t, i) => {
    const who = `${t.name || t.email}${t.shop_name ? ` (${t.shop_name})` : ""}`;
    const wa = whatsappLink(t);
    return `${i + 1}. ${who}: ${t.reason}${wa ? `\nWhatsApp: ${wa}` : `\nE-mail: ${t.email}`}`;
  });
  const text = [
    "Bom dia! Últimas 24 horas na Aval:",
    numbers,
    tasks.length ? `Quem chamar hoje, em ordem de prioridade:\n\n${list.join("\n\n")}` : "Ninguém para chamar hoje.",
    "Os links acima abrem a conversa direto. Depois de falar, marque \"Feito\" no CRM (ou chame pelo botão de WhatsApp de lá, que já registra) para a pessoa sair da lista por 24 h.",
  ].join("\n\n");
  return {
    subject: `Aval CRM: resumo do dia · ${tasks.length} ${tasks.length === 1 ? "pessoa" : "pessoas"} para chamar`,
    title: "Resumo do dia",
    text,
    link: crmLink(null),
  };
}

/**
 * Resumo diário aos sócios (chamado por api/cobranca.js). Só sai uma vez por dia (crm_digest_claim)
 * e só quando há algo para contar. Devolve true se mandou.
 */
export async function sendDigest() {
  if (env("CRM_ALERTS") === "off" || !mailProvider()) return false;
  const data = await rpc("crm_digest", {});
  const admins = Array.isArray(data?.admins) ? data.admins : [];
  if (!admins.length || (!data.tasks?.length && !data.leads_24h && !data.visitors_24h)) return false;
  if ((await rpc("crm_digest_claim", {})) !== true) return false; // já saiu hoje
  const mail = digestMail(data);
  const html = brandedHtml({ title: mail.title, body: mail.text, button: "Abrir o CRM", link: mail.link, eyebrow: "Só para os sócios" });
  return sendMail({ to: admins, subject: mail.subject, text: `${mail.text}\n\nAbrir o CRM: ${mail.link}`, html,
    idempotencyKey: `crm-digest-${todayBrasilia()}` });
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
