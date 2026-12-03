// Chamadas da central de notificações (funções da seção 8 do supabase/setup.sql).
import { callRpc } from "../auth.js";

export const listNotifications = (before = null, limit = 30) =>
  callRpc("list_notifications", { p_limit: limit, p_before: before });
export const markRead = (ids = null) => callRpc("mark_notifications_read", { p_ids: ids });
export const markUnread = (id) => callRpc("mark_notification_unread", { p_id: id });
export const setNotifyEmail = (on) => callRpc("set_notify_email", { p_on: on });
export const savePushSubscription = (sub, device) =>
  callRpc("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: sub.keys.p256dh,
    p_auth: sub.keys.auth,
    p_device: device,
  });
export const deletePushSubscription = (endpoint) => callRpc("delete_push_subscription", { p_endpoint: endpoint });

/** Pede ao servidor para entregar a fila agora (push, e-mail, WhatsApp). Nunca lança erro. */
export function kickDispatch() {
  try {
    fetch("/api/dispatch", { method: "POST", keepalive: true }).catch(() => {});
  } catch {
    // sem a função (ex.: rodando local), o envio acontece pelo agendamento
  }
}

const pad = (n) => String(n).padStart(2, "0");

/** Título e texto de uma notificação, como aparecem no sino e nos avisos. */
export function describe(item) {
  const version = `versão ${pad(item.version)}`;
  const who = item.identity || item.client;
  if (item.kind === "approved") {
    return { title: `Aprovado: ${item.project}`, body: `${who} aprovou a ${version}. Pode seguir para a produção.` };
  }
  const msg = (item.message || "").replace(/\s+/g, " ").trim();
  return {
    title: `Alteração pedida: ${item.project}`,
    body: `${who} pediu mudanças na ${version}${msg ? `: “${msg.length > 160 ? `${msg.slice(0, 160)}…` : msg}”` : "."}`,
  };
}

/** "agora", "há 5 min", "há 2 h", "ontem 14:30", "12/03 09:10". */
export function timeAgo(iso, now = Date.now()) {
  const date = new Date(iso);
  const diff = Math.max(0, (now - date.getTime()) / 1000);
  if (diff < 45) return "agora";
  if (diff < 3600) return `há ${Math.round(diff / 60)} min`;
  if (diff < 6 * 3600) return `há ${Math.round(diff / 3600)} h`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const today = new Date(now);
  const yesterday = new Date(now - 86400000);
  if (date.toDateString() === today.toDateString()) return `hoje ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `ontem ${time}`;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${time}`;
}
