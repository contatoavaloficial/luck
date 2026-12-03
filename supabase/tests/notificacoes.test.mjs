// Testes das notificações da gráfica (seção 8 do supabase/setup.sql), num Postgres
// local em memória (PGlite). Não toca no Supabase de verdade.   Uso:  npm run test:notif

import { createLocalDb, runAs } from "./base-local.mjs";

const db = await createLocalDb();
let passed = 0;
const failures = [];
const check = (name, ok, detail = "") => (ok ? (passed += 1) : failures.push(`${name}${detail ? ` → ${detail}` : ""}`));

async function as(user, sql, params = []) {
  try {
    return (await runAs(db, user, sql, params)).rows;
  } catch (error) {
    return { error: error.message };
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const rpc = async (user, call, params = []) => {
  const rows = await as(user, `select ${call} as r`, params);
  return rows.error ? rows : rows[0].r;
};
/** Como o disparador (chave de serviço). */
async function service(call, params = []) {
  await db.exec("reset role");
  await db.exec("set role service_role");
  try {
    return (await db.query(`select ${call} as r`, params)).rows[0].r;
  } catch (error) {
    return { error: error.message };
  } finally {
    await db.exec("reset role");
  }
}
const count = async (table, where = "true") => (await admin(`select count(*)::int n from public.${table} where ${where}`))[0].n;
const uuid = async () => (await admin("select gen_random_uuid() as id"))[0].id;
const folder = () => Array.from({ length: 20 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("");

await admin("grant usage on schema public to service_role");

const U = {
  dona: "11111111-1111-4111-8111-111111111111",
  equipe: "55555555-5555-4555-8555-555555555555",
  outra: "22222222-2222-4222-8222-222222222222",
  semGrafica: "33333333-3333-4333-8333-333333333333",
};
await admin(
  `insert into auth.users values ($1, 'luckfrost100@gmail.com', now()), ($2, 'equipe@exemplo.com', now()),
   ($3, 'contato@outra.com', now()), ($4, 'curioso@exemplo.com', now())`,
  Object.values(U),
);
await admin("insert into public.shop_invites (email, shop_name) values ('contato@outra.com', 'Outra Gráfica')");
const luck = await rpc(U.dona, "public.join_shop()");
await rpc(U.dona, "public.invite_member('equipe@exemplo.com')");
await rpc(U.equipe, "public.join_shop()");
const outra = await rpc(U.outra, "public.join_shop()");

/** Cria um pedido (com os arquivos da versão) e devolve { id, token }. */
async function newOrder(user, shop, project) {
  const id = await uuid();
  const dir = folder();
  await as(user, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${shop}/${id}/${dir}/mockup.webp`]);
  const out = await rpc(user, "public.create_order($1,$2,'Cliente','','',$3,$4,'{}','mockup.webp')", [id, project, dir, { gender: "masc", style: "manga" }]);
  return { id, token: out.token };
}
const decide = (token, action, message = "") =>
  rpc(null, "public.client_decide($1, 1, $2, 'João Silva', $3)", [token, action, message]);

const a = await newOrder(U.dona, luck.id, "Camisa Time A");
const b = await newOrder(U.dona, luck.id, "Camisa Time B");
const c = await newOrder(U.outra, outra.id, "Pedido da Outra");
await admin("delete from public.rate_limits");
await decide(a.token, "approve");
await decide(b.token, "request_changes", "Trocar o azul por vermelho");
await decide(c.token, "approve");

// A. Central de notificações
const feed = await rpc(U.dona, "public.list_notifications(30, null)");
check("dona vê as 2 notificações da gráfica, mais nova primeiro", feed.items?.length === 2 && feed.items[0].project === "Camisa Time B" && feed.items[1].kind === "approved", JSON.stringify(feed));
check("2 não lidas", feed.unread === 2);
check("pedido de alteração traz o texto do cliente", feed.items[0].message === "Trocar o azul por vermelho" && feed.items[0].identity === "João Silva");
check("outra gráfica só vê a sua", (await rpc(U.outra, "public.list_notifications(30, null)")).items.length === 1
  && (await rpc(U.outra, "public.list_notifications(30, null)")).items[0].project === "Pedido da Outra");
check("conta sem gráfica não lista", (await rpc(U.semGrafica, "public.list_notifications(30, null)")).error?.includes("no_shop"));
check("anônimo não lista", (await rpc(null, "public.list_notifications(30, null)")).error?.includes("permission denied"));
check("paginação por id", (await rpc(U.dona, "public.list_notifications(1, $1)", [feed.items[0].id])).items.length === 1
  && (await rpc(U.dona, "public.list_notifications(1, $1)", [feed.items[0].id])).items[0].id === feed.items[1].id);

// B. Lida / não lida, por pessoa
const otherId = (await admin("select id from public.notifications where shop_id = $1", [outra.id]))[0].id;
check("marcar uma como lida", (await rpc(U.dona, "public.mark_notifications_read($1)", [[feed.items[0].id]])) === 1);
check("a lida aparece como lida", (await rpc(U.dona, "public.list_notifications(30, null)")).items[0].read === true);
check("equipe continua com as 2 não lidas (lida é por pessoa)", (await rpc(U.equipe, "public.list_notifications(30, null)")).unread === 2);
check("marcar a de outra gráfica não faz nada", (await rpc(U.dona, "public.mark_notifications_read($1)", [[otherId]])) === 1
  && (await count("notification_reads", `notification_id = ${otherId}`)) === 0);
check("marcar todas", (await rpc(U.dona, "public.mark_notifications_read(null)")) === 0 && (await count("notification_reads", `user_id = '${U.dona}'`)) === 2);
await rpc(U.dona, "public.mark_notification_unread($1)", [feed.items[1].id]);
check("voltar para não lida", (await rpc(U.dona, "public.list_notifications(30, null)")).unread === 1);
await rpc(U.outra, "public.mark_notification_unread($1)", [feed.items[0].id]);
check("outra gráfica não mexe na leitura alheia", (await count("notification_reads", `user_id = '${U.dona}'`)) === 1);
check("ninguém lê as tabelas de leitura e aparelhos direto",
  (await as(U.dona, "select * from public.notification_reads")).error?.includes("permission denied")
  && (await as(U.dona, "select * from public.push_subscriptions")).error?.includes("permission denied")
  && (await as(U.dona, "select * from public.app_config")).error?.includes("permission denied")
  && (await as(null, "select * from public.notifications")).error?.includes("permission denied"));

// C. Aparelhos para push
const KEY = "B".repeat(87);
const sub = (user, endpoint) => rpc(user, "public.save_push_subscription($1, $2, 'abcdefghijklmnop', 'Chrome no Windows')", [endpoint, KEY]);
check("dona cadastra o aparelho", !(await sub(U.dona, "https://fcm.googleapis.com/fcm/send/dona1"))?.error);
check("equipe cadastra o aparelho", !(await sub(U.equipe, "https://web.push.apple.com/equipe1"))?.error);
check("outra gráfica cadastra o aparelho", !(await sub(U.outra, "https://fcm.googleapis.com/fcm/send/outra1"))?.error);
check("endereço que não é https é recusado", (await sub(U.dona, "http://exemplo.com/x")).error?.includes("check"));
check("chave inválida é recusada", (await rpc(U.dona, "public.save_push_subscription('https://fcm.googleapis.com/x', 'curta', 'abcdefghijkl', '')")).error?.includes("check"));
check("anônimo não cadastra", (await sub(null, "https://fcm.googleapis.com/fcm/send/anon")).error?.includes("permission denied"));
check("contagem de aparelhos nas configurações", (await rpc(U.dona, "public.list_notifications(1, null)")).settings.devices === 1);
await rpc(U.outra, "public.delete_push_subscription('https://fcm.googleapis.com/fcm/send/dona1')");
check("outra conta não remove o aparelho alheio", (await count("push_subscriptions")) === 3);
for (let i = 0; i < 12; i += 1) await sub(U.dona, `https://fcm.googleapis.com/fcm/send/extra${i}`);
check("no máximo 10 aparelhos por pessoa", (await count("push_subscriptions", `user_id = '${U.dona}'`)) === 10);
await admin(`delete from public.push_subscriptions where user_id = '${U.dona}' and endpoint like '%extra%'`);
await sub(U.dona, "https://fcm.googleapis.com/fcm/send/dona1");
await admin("delete from public.rate_limits");

// D. E-mail por pessoa
await rpc(U.equipe, "public.set_notify_email(false)");
check("equipe desliga o e-mail", (await rpc(U.equipe, "public.list_notifications(1, null)")).settings.email === false
  && (await rpc(U.dona, "public.list_notifications(1, null)")).settings.email === true);

// E. Disparador
check("site não chama o disparador", (await rpc(U.dona, "public.claim_notifications(10)")).error?.includes("permission denied")
  && (await rpc(null, "public.claim_notifications(10)")).error?.includes("permission denied")
  && (await rpc(U.dona, "public.finish_notification(1, 'sent', '{}', null)")).error?.includes("permission denied"));
const batch = await service("public.claim_notifications(10)");
check("disparador pega as 3 da fila", Array.isArray(batch) && batch.length === 3, JSON.stringify(batch));
const mine = batch.filter((item) => item.shop.id === luck.id);
const theirs = batch.find((item) => item.shop.id === outra.id);
check("cada notificação leva só os aparelhos da própria gráfica",
  mine.every((item) => item.push.length === 2 && item.push.every((p) => !p.endpoint.includes("outra")))
  && theirs.push.length === 1 && theirs.push[0].endpoint.endsWith("outra1"), JSON.stringify(batch.map((i) => i.push)));
check("cada notificação leva só os e-mails da própria gráfica (e respeita quem desligou)",
  mine.every((item) => JSON.stringify(item.emails) === '["luckfrost100@gmail.com"]') && JSON.stringify(theirs.emails) === '["contato@outra.com"]');
check("reservadas não são pegas de novo", (await service("public.claim_notifications(10)")).length === 0);
await service("public.finish_notification($1, 'sent', $2, null)", [mine[0].id, { push: 2 }]);
check("enviada fica 'sent' e entra no histórico", (await admin("select status from public.notifications where id = $1", [mine[0].id]))[0].status === "sent"
  && (await count("order_events", "type = 'notification_sent'")) === 1);
await service("public.finish_notification($1, 'error', '{}', 'timeout')", [mine[1].id]);
const retry = (await admin("select status, attempts, next_attempt_at > now() as later from public.notifications where id = $1", [mine[1].id]))[0];
check("falha volta para a fila com espera", retry.status === "queued" && retry.attempts === 1 && retry.later);
await admin("update public.notifications set next_attempt_at = now(), attempts = 5 where id = $1", [mine[1].id]);
await service("public.claim_notifications(10)");
await service("public.finish_notification($1, 'error', '{}', 'timeout')", [mine[1].id]);
check("na 6ª falha desiste e registra", (await admin("select status from public.notifications where id = $1", [mine[1].id]))[0].status === "failed"
  && (await count("order_events", "type = 'notification_failed'")) === 1);
await service("public.finish_notification($1, 'skipped', '{}', null)", [theirs.id]);
check("sem canal configurado fica 'skipped'", (await admin("select status from public.notifications where id = $1", [theirs.id]))[0].status === "skipped");
await admin("update public.notifications set status = 'sending', next_attempt_at = now() - interval '1 minute' where id = $1", [mine[0].id]);
await admin("update public.notifications set status = 'sent' where id = $1", [mine[0].id]);
await service("public.push_result('https://web.push.apple.com/equipe1', false, true)");
check("aparelho que não existe mais é removido", (await count("push_subscriptions", "endpoint like '%equipe1'")) === 0);

// F. Excluir pedido apaga as notificações e as leituras
await rpc(U.dona, "public.cancel_order($1, '')", [a.id]);
const del = await rpc(U.dona, "public.delete_order($1)", [a.id]);
check("excluir pedido leva as notificações e leituras junto", !del?.error && (await count("notifications", `order_id = '${a.id}'`)) === 0, JSON.stringify(del));

// G. Gatilho do disparador não atrapalha a decisão do cliente
await admin("insert into public.app_config values ('dispatch_url', 'https://exemplo.vercel.app/api/dispatch') on conflict (key) do update set value = excluded.value");
const d = await newOrder(U.dona, luck.id, "Com gatilho");
await admin("delete from public.rate_limits");
check("com o gatilho ligado (sem pg_net), a aprovação funciona", (await decide(d.token, "approve")).result === "ok" && (await count("notifications", `order_id = '${d.id}'`)) === 1);

console.log(`\n${passed} verificações passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
