// Notificação nova chega na hora pelo Supabase Realtime. A regra de acesso (RLS) da
// tabela notifications garante que só chegam as da gráfica logada.
import { RealtimeClient } from "@supabase/realtime-js";
import { SUPABASE_KEY, SUPABASE_URL, getToken } from "../auth.js";

/** Escuta notificações novas da gráfica. Devolve a função que para de escutar. */
export function listenNotifications(shopId, onInsert, onStatus) {
  if (!SUPABASE_URL || !SUPABASE_KEY || !shopId) return () => {};
  let stopped = false;
  const client = new RealtimeClient(`${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1`, {
    params: { apikey: SUPABASE_KEY },
    heartbeatIntervalMs: 25000,
  });
  const auth = async () => {
    try {
      const token = await getToken();
      if (!stopped) await client.setAuth(token);
    } catch {
      // sessão terminou: o restante do site já mostra o aviso de entrar de novo
    }
  };
  let channel = null;
  auth().then(() => {
    if (stopped) return;
    channel = client
      .channel(`luck-notif-${shopId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `shop_id=eq.${shopId}` }, (msg) =>
        onInsert(msg.new),
      )
      .subscribe((status) => onStatus?.(status));
  });
  // o token da sessão vence a cada hora: renova antes
  const timer = setInterval(auth, 4 * 60 * 1000);
  return () => {
    stopped = true;
    clearInterval(timer);
    if (channel) client.removeChannel(channel);
    client.disconnect();
  };
}
