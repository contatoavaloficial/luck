// Push no celular e no computador (Web Push + Service Worker em public/sw.js).
//
// Android/Chrome/Edge/Firefox/Safari no Mac: funciona direto no navegador.
// iPhone/iPad: só depois de "Adicionar à Tela de Início" (iOS 16.4+), abrindo pelo ícone.
import { deletePushSubscription, savePushSubscription } from "./api.js";

const BASE = import.meta.env.BASE_URL || "/";

export function pushInfo() {
  const ua = navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return {
    ios,
    standalone,
    supported,
    needsInstall: ios && !standalone,
    permission: "Notification" in window ? Notification.permission : "unsupported",
  };
}

let registration = null;
export async function registerWorker() {
  if (!("serviceWorker" in navigator)) return null;
  if (registration) return registration;
  try {
    registration = await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE });
    return registration;
  } catch (error) {
    console.warn("Service worker não registrado:", error);
    return null;
  }
}

export async function currentSubscription() {
  const reg = await registerWorker();
  return reg ? reg.pushManager.getSubscription() : null;
}

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceName() {
  const ua = navigator.userAgent || "";
  const os = /android/i.test(ua) ? "Android" : /iphone|ipod/i.test(ua) ? "iPhone" : /ipad/i.test(ua) ? "iPad"
    : /mac os/i.test(ua) ? "Mac" : /windows/i.test(ua) ? "Windows" : /linux/i.test(ua) ? "Linux" : "Aparelho";
  const browser = /edg\//i.test(ua) ? "Edge" : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox"
    : /safari/i.test(ua) ? "Safari" : "Navegador";
  return `${browser} no ${os}`;
}

async function publicKey() {
  const response = await fetch("/api/push-key", { cache: "no-store" });
  if (!response.ok) throw new Error("O servidor de avisos ainda não está configurado.");
  const { key } = await response.json();
  if (!key) throw new Error("O servidor de avisos ainda não está configurado (falta a chave VAPID na Vercel).");
  return key;
}

/** Liga o push neste aparelho. Lança erro com mensagem para a tela. */
export async function enablePush() {
  const info = pushInfo();
  if (info.needsInstall) throw new Error("No iPhone/iPad, adicione a Aval à Tela de Início e abra pelo ícone para ativar.");
  if (!info.supported) throw new Error("Este navegador não recebe notificações push.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("As notificações foram bloqueadas. Libere nas configurações do navegador (cadeado ao lado do endereço).");
  }
  const reg = await registerWorker();
  if (!reg) throw new Error("Não foi possível preparar as notificações neste navegador.");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(await publicKey()) });
  }
  await savePushSubscription(sub.toJSON(), deviceName());
  return sub;
}

/** Desliga o push neste aparelho. */
export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await deletePushSubscription(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Aviso do sistema com a aba em segundo plano (quando o push não está ligado). */
export async function showLocalNotification({ id, title, body, url, kind }) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await registerWorker();
  const options = {
    body,
    tag: `n${id}`,
    renotify: true,
    requireInteraction: kind === "changes_requested",
    icon: `${BASE}icons/icon-192.png`,
    badge: `${BASE}icons/badge-72.png`,
    data: { url },
    vibrate: [180, 80, 180],
  };
  if (reg?.showNotification) reg.showNotification(title, options);
  else new Notification(title, options); // eslint-disable-line no-new
}
