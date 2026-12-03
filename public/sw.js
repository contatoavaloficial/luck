// Service Worker da Aval: recebe o push das notificações da gráfica e mostra o aviso
// do sistema (celular e computador), mesmo com o site fechado. Não guarda cache de
// páginas: o site sempre carrega a versão mais nova.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Aval", body: event.data ? event.data.text() : "Você tem um aviso novo." };
  }
  const title = data.title || "Aval — novo aviso";
  const options = {
    body: data.body || "Um cliente respondeu a um pedido de aprovação.",
    tag: data.id ? `n${data.id}` : undefined,
    renotify: true,
    requireInteraction: data.kind === "changes_requested",
    icon: scopeUrl("icons/icon-192.png"),
    badge: scopeUrl("icons/badge-72.png"),
    vibrate: data.kind === "changes_requested" ? [200, 90, 200, 90, 320] : [160, 80, 160],
    timestamp: Date.now(),
    data: { url: data.url || scopeUrl("#/aprovacoes"), order: data.order },
    actions: [{ action: "open", title: "Abrir pedido" }],
  };
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // site aberto em alguma aba: atualiza o sino e toca o som na hora
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      tabs.forEach((tab) => tab.postMessage({ type: "luck:notification", id: data.id }));
      if (self.navigator.setAppBadge) self.navigator.setAppBadge().catch(() => {});
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url, order } = event.notification.data || {};
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const scope = self.registration.scope;
      const tab = tabs.find((t) => t.url.startsWith(scope));
      if (tab) {
        await tab.focus();
        tab.postMessage({ type: "luck:open", order });
        return;
      }
      await self.clients.openWindow(url || scope);
    })(),
  );
});
