/* eslint-env node */
// API de Conversões da Meta: manda do servidor os eventos que importam para os anúncios
// (Lead/StartTrial no teste grátis, Purchase/Subscribe no pagamento confirmado), com o mesmo
// event_id do pixel do navegador, para a Meta contar uma vez só.
//
// Vercel: META_PIXEL_ID (o mesmo do pixel) + META_CAPI_TOKEN (Gerenciador de Eventos > Configurações >
// API de Conversões > Gerar token). Opcional: META_TEST_EVENT_CODE para ver os eventos em "Testar eventos".
// Sem essas variáveis, não faz nada.

import { createHash } from "node:crypto";

const env = (name) => (process.env[name] || "").trim();
const sha = (value) => createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");

export const metaEnabled = () => Boolean((env("META_PIXEL_ID") || env("VITE_META_PIXEL_ID")) && env("META_CAPI_TOKEN"));

function cookie(req, name) {
  const raw = req?.headers?.cookie || "";
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

/**
 * events: [{ name, id, value?, email?, phone?, sourceUrl?, data? }]. `req` (opcional) dá IP,
 * navegador e os cookies _fbp/_fbc, que melhoram a correspondência com quem viu o anúncio.
 * Nunca lança erro: conversão perdida não pode atrapalhar cadastro nem pagamento.
 */
export async function sendMetaEvents(events, req) {
  if (!metaEnabled() || !events?.length) return false;
  const pixel = env("META_PIXEL_ID") || env("VITE_META_PIXEL_ID");
  const site = (env("SITE_URL") || env("APP_URL")).replace(/\/+$/, "");
  const ip = req ? String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim() : "";
  const userBase = {
    ...(ip ? { client_ip_address: ip } : {}),
    ...(req?.headers?.["user-agent"] ? { client_user_agent: String(req.headers["user-agent"]).slice(0, 400) } : {}),
    ...(cookie(req, "_fbp") ? { fbp: cookie(req, "_fbp") } : {}),
    ...(cookie(req, "_fbc") ? { fbc: cookie(req, "_fbc") } : {}),
  };
  const data = events.map((e) => ({
    event_name: e.name,
    event_time: Math.floor(Date.now() / 1000),
    event_id: e.id,
    action_source: "website",
    event_source_url: e.sourceUrl || site || undefined,
    user_data: {
      ...userBase,
      ...(e.email ? { em: [sha(e.email)] } : {}),
      ...(e.phone ? { ph: [sha(String(e.phone).replace(/\D/g, ""))] } : {}),
      country: [sha("br")],
    },
    custom_data: { currency: "BRL", ...(e.value != null ? { value: Number(e.value) } : {}), ...(e.data || {}) },
  }));
  try {
    const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(env("META_CAPI_TOKEN"))}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, ...(env("META_TEST_EVENT_CODE") ? { test_event_code: env("META_TEST_EVENT_CODE") } : {}) }),
    });
    if (!response.ok) console.error("meta capi:", response.status, (await response.text()).slice(0, 200));
    return response.ok;
  } catch (error) {
    console.error("meta capi:", error.message);
    return false;
  }
}
