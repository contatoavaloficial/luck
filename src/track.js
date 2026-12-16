// Rastreamento de uso do site para o CRM dos sócios (#/crm). Grava no Supabase por
// public.log_events (supabase/setup.sql, seção 11).
//
// O que é registrado:
//   visita     origem da primeira visita (utm_*, clique de anúncio da Meta, site de origem, aparelho)
//   page.view  cada tela aberta (#/rota, sem nada depois de "?")
//   ui.click   botões e links clicados (só o rótulo curto do botão)
//   eventos    ações importantes chamadas por track() (cadastro, editor, pedido, pagamento, erros)
//
// O que NUNCA é registrado: o link do cliente final (?p=, ?m=, ?view=client), o que é digitado,
// conteúdo de artes, nomes de pedidos e clientes. Na área de pedidos só vale o rótulo fixo do botão.

import { parseClientLink } from "./link.js";
import { SUPABASE_KEY, SUPABASE_URL, getToken, hasSession } from "./auth.js";

const VISITOR_KEY = "aval:vid";
const FIRST_KEY = "aval:origem";
const SESSION_KEY = "aval:sid";
const MAX_BATCH = 40;
const FLUSH_MS = 4000;
const MAX_ERRORS = 5;

let enabled = false;
let queue = [];
let timer = 0;
let sending = false;
let errors = 0;
let context = null;

const randomId = (size) => {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
};

function stored(storage, key, make) {
  try {
    let value = storage.getItem(key);
    if (!value) {
      value = make();
      storage.setItem(key, value);
    }
    return value;
  } catch {
    return make();
  }
}

/** Tela atual sem parâmetros e sem ids (#/aprovacoes/<id> vira #/aprovacoes/:id). */
export function currentPath() {
  const hash = (window.location.hash || "").split("?")[0];
  const route = hash.startsWith("#/") ? hash : `#/${hash.replace(/^#/, "")}`;
  return route
    .split("/")
    .map((part) => (/^[0-9a-f-]{16,}$/i.test(part) || /\d{4,}/.test(part) ? ":id" : part))
    .join("/")
    .replace(/[^A-Za-z0-9/_:#.-]/g, "")
    .slice(0, 120);
}

const deviceType = () => {
  const w = Math.min(window.screen?.width || window.innerWidth, window.innerWidth || 9999);
  if (/iPad|Tablet/i.test(navigator.userAgent) || (w >= 600 && w < 1024 && "ontouchstart" in window)) return "tablet";
  return w < 600 || /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobile" : "desktop";
};

/** Origem da visita: UTM e clique de anúncio. A primeira origem fica guardada no aparelho. */
function readContext() {
  const params = new URLSearchParams(window.location.search);
  const now = {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((key) => {
    const value = params.get(key);
    if (value) now[key] = value.slice(0, 150);
  });
  if (params.has("fbclid")) now.fbclid = "true";
  let ref = "";
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : "";
    if (host && host !== window.location.hostname) ref = host.replace(/^www\./, "").replace(/^(l|lm|m)\.(facebook|instagram)\.com$/, "$2.com");
  } catch {
    ref = "";
  }
  if (ref) now.ref = ref;
  now.landing = window.location.pathname || "/";
  now.device = deviceType();
  // Visita nova vinda de anúncio substitui a origem guardada só se a guardada não tinha anúncio.
  try {
    const saved = JSON.parse(localStorage.getItem(FIRST_KEY) || "null");
    if (!saved || (!saved.utm_source && !saved.fbclid && (now.utm_source || now.fbclid))) {
      localStorage.setItem(FIRST_KEY, JSON.stringify(now));
      return now;
    }
    return { ...saved, device: now.device };
  } catch {
    return now;
  }
}

export const visitorId = () => (enabled ? stored(localStorage, VISITOR_KEY, () => randomId(20)) : null);
const sessionId = () => stored(sessionStorage, SESSION_KEY, () => randomId(16));

async function send(batch, keepalive = false) {
  let token = SUPABASE_KEY;
  if (hasSession()) {
    try {
      token = (await getToken()) || SUPABASE_KEY;
    } catch {
      token = SUPABASE_KEY;
    }
  }
  const body = JSON.stringify({
    p_visitor: visitorId(),
    p_session: sessionId(),
    p_events: batch.map((e) => ({ n: e.n, p: e.p, d: e.d, ago: Math.max(0, Date.now() - e.t) })),
    p_context: context || {},
  });
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/log_events`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body,
    keepalive,
  });
  if (!response.ok && response.status >= 500) throw new Error(`log_events ${response.status}`);
}

/** Envia o que está na fila. Em caso de falha de rede, os eventos voltam para a fila (até 200). */
export async function flush(keepalive = false) {
  clearTimeout(timer);
  timer = 0;
  if (!enabled || sending || queue.length === 0) return;
  const batch = queue.splice(0, MAX_BATCH);
  sending = true;
  try {
    await send(batch, keepalive);
  } catch {
    queue = batch.concat(queue).slice(0, 200);
  } finally {
    sending = false;
  }
  if (queue.length) schedule();
}

function schedule() {
  if (!timer) timer = setTimeout(() => flush(), FLUSH_MS);
}

const clean = (data) => {
  const out = {};
  Object.entries(data || {}).forEach(([key, value]) => {
    if (Object.keys(out).length >= 8 || !/^[a-z_]{1,24}$/i.test(key)) return;
    if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string") out[key] = value.replace(/[^\s@]+@[^\s@]+/g, "[e-mail]").slice(0, 80);
  });
  return out;
};

/** Registra uma ação (nome como "trial.submitted", "editor.art", "checkout.pix_copied"). */
export function track(name, data) {
  if (!enabled || !/^[a-z][a-z0-9_.]{1,47}$/.test(name)) return;
  queue.push({ n: name, p: currentPath(), d: clean(data), t: Date.now() });
  if (queue.length >= MAX_BATCH) flush();
  else schedule();
}

/** Rótulo curto de um botão/link. Áreas com dados de clientes da gráfica só usam o rótulo fixo. */
function labelOf(el) {
  const fixed = el.getAttribute("data-track") || el.getAttribute("aria-label") || el.getAttribute("title");
  if (fixed) return fixed.trim().slice(0, 60);
  if (el.closest("[data-private], .orders-panel, .order-detail") || currentPath().startsWith("#/aprovacoes")) {
    const icon = el.querySelector("i[class*='fa-']");
    return icon ? `ícone ${(icon.className.match(/fa-(?!solid|regular|brands)[a-z-]+/) || [""])[0]}` : "(botão)";
  }
  const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  if (!text) {
    const icon = el.querySelector("i[class*='fa-']");
    return icon ? `ícone ${(icon.className.match(/fa-(?!solid|regular|brands)[a-z-]+/) || [""])[0]}` : "(botão)";
  }
  return text.replace(/[^\s@]+@[^\s@]+/g, "[e-mail]").replace(/\d{4,}/g, "#").slice(0, 50);
}

function onClick(event) {
  const el = event.target?.closest?.("button, a, [role='button'], [role='tab'], summary, [data-track]");
  if (!el || el.closest("[data-track-ignore]")) return;
  track("ui.click", { label: labelOf(el), tag: el.tagName.toLowerCase() });
}

/** Liga o rastreamento (uma vez, em main.jsx). Fica desligado no link do cliente final. */
export function startTracking() {
  if (enabled || typeof window === "undefined" || !SUPABASE_URL || !SUPABASE_KEY) return;
  if (parseClientLink()) return; // link do cliente da gráfica: nada é registrado
  enabled = true;
  context = readContext();
  track("page.view");
  let last = currentPath();
  window.addEventListener("hashchange", () => {
    const now = currentPath();
    if (now === last) return;
    last = now;
    track("page.view");
  });
  document.addEventListener("click", onClick, true);
  // Guia de primeiros passos (src/onboarding): iniciou, pulou, concluiu cada passo...
  window.addEventListener("aval:guia", (event) => {
    const { acao, passo, origem, feitos, total } = event.detail || {};
    if (typeof acao === "string" && /^[a-z_]{2,40}$/.test(acao)) track(`guia.${acao}`, { passo, origem, feitos, total });
  });
  const onError = (message) => {
    if (errors >= MAX_ERRORS) return;
    errors += 1;
    track("app.error", { message: String(message || "erro").slice(0, 80) });
  };
  window.addEventListener("error", (event) => onError(event.message));
  window.addEventListener("unhandledrejection", (event) => onError(event.reason?.message || event.reason));
  // fechar ou trocar de aba: manda o que falta
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", () => flush(true));
}

const lastAt = new Map();
/** Igual a track(), mas no máximo uma vez a cada `ms` para o mesmo nome (cores, arrastar...). */
export function trackThrottled(name, data, ms = 15000) {
  const now = Date.now();
  if (now - (lastAt.get(name) || 0) < ms) return;
  lastAt.set(name, now);
  track(name, data);
}
