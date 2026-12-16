// Pixel da Meta (Facebook/Instagram Ads). Liga sozinho quando a Vercel tem META_PIXEL_ID
// (ou VITE_META_PIXEL_ID) no momento do build; sem ID, nada é carregado.
//
// Eventos enviados (os mesmos que os anúncios usam para otimizar):
//   PageView          ao abrir o site e a cada troca de página (#/...)
//   ViewContent       ao abrir a página de planos (#/assinar) ou do teste (#/teste)
//   Lead + StartTrial cadastro no teste grátis de 3 dias concluído
//   CompleteRegistration  primeira entrada com o código no teste
//   InitiateCheckout  ao abrir a página de pagamento (#/pagar)
//   Purchase          pagamento confirmado (valor em BRL)
// Lead/StartTrial e Purchase também saem pelo servidor (API de Conversões, api/_meta.js) com o
// mesmo event_id: a Meta conta uma vez só, e não perde a conversão quando o navegador bloqueia o pixel.
//
// O link de aprovação do cliente da gráfica (?p=...) nunca carrega o pixel: ele é da gráfica.

import { track as trackUse } from "./track.js";

/* global __META_PIXEL_ID__ */
const PIXEL_ID = typeof __META_PIXEL_ID__ === "string" ? __META_PIXEL_ID__.trim() : "";

let started = false;

function isClientLink() {
  return new URLSearchParams(window.location.search).has("p");
}

export function pixelEnabled() {
  return Boolean(PIXEL_ID) && typeof window !== "undefined" && !isClientLink();
}

/** Carrega o fbevents.js (o mesmo trecho oficial da Meta, sem script inline por causa do CSP). */
export function startPixel() {
  if (started || !pixelEnabled()) return;
  started = true;
  const w = window;
  if (!w.fbq) {
    const n = function (...args) {
      if (n.callMethod) n.callMethod(...args);
      else n.queue.push(args);
    };
    w.fbq = n;
    if (!w._fbq) w._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
  }
  w.fbq("init", PIXEL_ID);
  w.fbq("track", "PageView");
  let last = window.location.hash;
  window.addEventListener("hashchange", () => {
    const now = window.location.hash;
    if (now.split("?")[0] === last.split("?")[0]) return;
    last = now;
    w.fbq("track", "PageView");
    if (now.startsWith("#/assinar") || now.startsWith("#/teste")) track("ViewContent", { content_name: now.startsWith("#/teste") ? "teste" : "planos" });
  });
  if (last.startsWith("#/assinar") || last.startsWith("#/teste")) track("ViewContent", { content_name: last.startsWith("#/teste") ? "teste" : "planos" });
}

/** Evento padrão. `eventId` evita contar duas vezes quando o servidor manda o mesmo evento. */
export function track(name, data = {}, eventId) {
  // a mesma conversão vai para o CRM dos sócios (conv.lead, conv.purchase...), com ou sem pixel
  trackUse(`conv.${name.toLowerCase()}`, { value: data.value, plan: data.content_name });
  if (!pixelEnabled() || !window.fbq) return;
  try {
    window.fbq("track", name, data, eventId ? { eventID: eventId } : undefined);
  } catch {
    /* pixel bloqueado: segue a vida */
  }
}

/** Igual a track(), mas só uma vez por sessão para o mesmo evento e id (recarregar a página não conta de novo). */
export function trackOnce(name, data, eventId) {
  const key = `luck:pixel:${name}:${eventId || ""}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    /* sem sessionStorage */
  }
  track(name, data, eventId);
}
