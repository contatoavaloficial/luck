/* eslint-env node */
// Disparador das notificações da gráfica (Vercel Function).
//
// Pega a fila public.notifications (supabase/setup.sql, seção 8) e entrega cada aviso:
//   * push nos aparelhos cadastrados da gráfica (Web Push / VAPID);
//   * e-mail para a equipe (Resend), para quem não desligou;
//   * WhatsApp da gráfica (API oficial do WhatsApp Cloud), se configurado.
//
// Quem chama: a página do cliente logo depois de aprovar/pedir alteração, o próprio
// banco (gatilho com pg_net, se configurado) e o agendamento da Vercel. Pode ser
// chamado por qualquer um sem risco: só esvazia a fila, que já está no banco, e cada
// gráfica recebe apenas os próprios avisos (o banco monta a lista de destinos).
//
// Variáveis de ambiente (Vercel > Settings > Environment Variables):
//   SUPABASE_URL                 endereço do projeto (ou VITE_SUPABASE_URL)
//   SUPABASE_SERVICE_ROLE_KEY    chave "service_role" (secreta; nunca no site)
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT (mailto:voce@dominio)
//   RESEND_API_KEY / EMAIL_FROM  (opcional) e-mail, ex.: "Aval <avisos@seudominio.com>"
//   WHATSAPP_TOKEN / WHATSAPP_PHONE_ID / WHATSAPP_TEMPLATE  (opcional)
//   APP_URL                      endereço do site, para os links (ex.: https://luck.vercel.app)

import webpush from "web-push";

const env = (name) => (process.env[name] || "").trim();
const SUPABASE_URL = (env("SUPABASE_URL") || env("VITE_SUPABASE_URL")).replace(/\/+$/, "");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const VAPID = { pub: env("VAPID_PUBLIC_KEY"), priv: env("VAPID_PRIVATE_KEY"), subject: env("VAPID_SUBJECT") || "mailto:avisos@luck.app" };
const PUSH_READY = Boolean(VAPID.pub && VAPID.priv);
if (PUSH_READY) webpush.setVapidDetails(VAPID.subject, VAPID.pub, VAPID.priv);

// Só servidores de push conhecidos (o endereço vem do navegador; evita usar o disparador
// para chamar outros endereços).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.services\.mozilla\.com$/,
];
export const allowedEndpoint = (endpoint) => {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
};

async function rpc(name, args) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    // a chave secreta nova (sb_secret_...) não é JWT: vai só no "apikey"
    headers: {
      apikey: SERVICE_KEY,
      ...(SERVICE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${name}: ${response.status} ${data?.message || ""}`.trim());
  return data;
}

const appUrl = (req) => {
  const base = env("APP_URL") || (req?.headers?.host ? `https://${req.headers.host}` : "");
  return base.replace(/\/+$/, "");
};
const pad = (n) => String(n).padStart(2, "0");

/** Texto do aviso, igual em todos os canais. */
export function describe(item) {
  const version = `Versão ${pad(item.version)}`;
  if (item.kind === "approved") {
    return {
      title: `✅ Aprovado: ${item.project}`,
      body: `${item.identity || item.client} aprovou a ${version.toLowerCase()} de ${item.client}. Pode seguir para a produção.`,
    };
  }
  const msg = (item.message || "").replace(/\s+/g, " ").trim();
  return {
    title: `✏️ Alteração pedida: ${item.project}`,
    body: `${item.identity || item.client} pediu mudanças na ${version.toLowerCase()}${msg ? `: “${msg.slice(0, 140)}${msg.length > 140 ? "…" : ""}”` : "."}`,
  };
}

async function sendPush(item, text, link) {
  if (!PUSH_READY || !item.push?.length) return { sent: 0, skipped: true };
  const payload = JSON.stringify({
    id: item.id, kind: item.kind, order: item.order_id, title: text.title, body: text.body, url: link,
  });
  let sent = 0;
  await Promise.all(
    item.push.map(async (sub) => {
      if (!allowedEndpoint(sub.endpoint)) {
        await rpc("push_result", { p_endpoint: sub.endpoint, p_ok: false, p_gone: true }).catch(() => {});
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          { TTL: 60 * 60 * 24 * 3, urgency: "high", topic: `n${item.id}` },
        );
        sent += 1;
        await rpc("push_result", { p_endpoint: sub.endpoint, p_ok: true, p_gone: false }).catch(() => {});
      } catch (error) {
        const gone = error.statusCode === 404 || error.statusCode === 410;
        await rpc("push_result", { p_endpoint: sub.endpoint, p_ok: false, p_gone: gone }).catch(() => {});
      }
    }),
  );
  return { sent, total: item.push.length };
}

const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function sendEmail(item, text, link) {
  const key = env("RESEND_API_KEY");
  const from = env("EMAIL_FROM");
  if (!key || !from || !item.emails?.length) return { sent: 0, skipped: true };
  const color = item.kind === "approved" ? "#19C37D" : "#f5b041";
  const html = `<!doctype html><html><body style="margin:0;background:#F6F4EF;font-family:Inter,Segoe UI,Arial,sans-serif">
  <div style="max-width:520px;margin:24px auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e8ef">
    <div style="height:6px;background:${color}"></div>
    <div style="padding:24px">
      <p style="margin:0 0 4px;color:#6b7686;font-size:13px">${escapeHtml(item.shop?.name)}</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#0E1A36">${escapeHtml(text.title)}</h1>
      <p style="margin:0 0 20px;color:#333;font-size:15px;line-height:1.5">${escapeHtml(text.body)}</p>
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#0E1A36;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600">Abrir o pedido</a>
    </div>
  </div>
  <p style="max-width:520px;margin:0 auto 24px;color:#566079;font-size:12px;text-align:center">Aval · Mostrou. Aprovou.</p>
  </body></html>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `luck-notif-${item.id}` },
    body: JSON.stringify({ from, to: item.emails.slice(0, 20), subject: text.title, html, text: `${text.body}\n\n${link}` }),
  });
  if (!response.ok) throw new Error(`email ${response.status}`);
  return { sent: item.emails.length };
}

async function sendWhatsapp(item, text) {
  const token = env("WHATSAPP_TOKEN");
  const phoneId = env("WHATSAPP_PHONE_ID");
  const template = env("WHATSAPP_TEMPLATE");
  if (!token || !phoneId || !template || !item.shop?.whatsapp) return { sent: 0, skipped: true };
  // Modelo aprovado na Meta com 2 variáveis no corpo: {{1}} título, {{2}} detalhe.
  const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: item.shop.whatsapp,
      type: "template",
      template: {
        name: template,
        language: { code: env("WHATSAPP_LANG") || "pt_BR" },
        components: [{ type: "body", parameters: [{ type: "text", text: text.title.slice(0, 200) }, { type: "text", text: text.body.slice(0, 900) }] }],
      },
    }),
  });
  if (!response.ok) throw new Error(`whatsapp ${response.status}`);
  return { sent: 1 };
}

async function deliver(item, base) {
  const text = describe(item);
  const link = `${base}/#/aprovacoes/${item.order_id}`;
  const channels = {};
  const errors = [];
  for (const [name, fn] of [["push", sendPush], ["email", sendEmail], ["whatsapp", sendWhatsapp]]) {
    try {
      channels[name] = await fn(item, text, link);
    } catch (error) {
      channels[name] = { sent: 0, error: String(error.message || error).slice(0, 120) };
      errors.push(`${name}: ${channels[name].error}`);
    }
  }
  const delivered = Object.values(channels).some((c) => c.sent > 0);
  // Sem erro e sem entrega (nenhum canal configurado ou aparelhos que sumiram): não repete.
  const status = delivered ? "sent" : errors.length ? "error" : "skipped";
  await rpc("finish_notification", { p_id: item.id, p_status: status, p_channels: channels, p_error: errors.join("; ") || null });
  return { id: item.id, status };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST" && req.method !== "GET") return res.status(405).json({ error: "method" });
  if (!SUPABASE_URL || !SERVICE_KEY) return res.status(503).json({ error: "not_configured" });
  try {
    const base = appUrl(req);
    const results = [];
    // Até 3 rodadas por chamada (60 avisos), para não estourar o tempo da função.
    for (let round = 0; round < 3; round += 1) {
      const batch = await rpc("claim_notifications", { p_limit: 20 });
      if (!batch?.length) break;
      results.push(...(await Promise.all(batch.map((item) => deliver(item, base)))));
    }
    return res.status(200).json({ processed: results.length, results });
  } catch (error) {
    console.error("dispatch:", error);
    return res.status(500).json({ error: "dispatch_failed" });
  }
}
