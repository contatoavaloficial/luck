// Testes da assinatura, do cadastro pago, dos lugares e dos aparelhos (seção 9 do setup.sql).
// Postgres local em memória (PGlite). Não toca no Supabase de verdade.   Uso: npm run test:db

import { createLocalDb, runAs } from "./base-local.mjs";

const db = await createLocalDb();
await db.exec("grant usage on schema public, auth to service_role");

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
async function as(user, sql, params = [], session = null) {
  try {
    return (await runAs(db, user, sql, params, session ? { "x-session": session, "x-forwarded-for": "10.0.0.1" } : {})).rows;
  } catch (error) {
    return { error: error.message };
  }
}
const rpc = async (user, call, params = [], session = null) => {
  const rows = await as(user, `select ${call} as r`, params, session);
  return rows.error ? rows : rows[0].r;
};
/** Como o servidor (/api) chama: papel service_role. */
async function server(call, params = []) {
  try {
    await db.exec("set role service_role");
    return (await db.query(`select ${call} as r`, params)).rows[0].r;
  } catch (error) {
    return { error: error.message };
  } finally {
    await db.exec("reset role");
  }
}

const U = {
  luck: "11111111-1111-4111-8111-111111111111",
  dona: "22222222-2222-4222-8222-222222222222",
  equipe1: "33333333-3333-4333-8333-333333333333",
  equipe2: "44444444-4444-4444-8444-444444444444",
  equipe3: "55555555-5555-4555-8555-555555555555",
  intruso: "66666666-6666-4666-8666-666666666666",
};
await admin(
  `insert into auth.users values
   ($1, 'luckfrost100@gmail.com', now()), ($2, 'dona@graficanova.com', now()),
   ($3, 'e1@graficanova.com', now()), ($4, 'e2@graficanova.com', now()), ($5, 'e3@graficanova.com', now()),
   ($6, 'intruso@exemplo.com', now())`,
  Object.values(U),
);

/* A. Gráfica de cortesia (convite manual) continua funcionando */
const luck = await rpc(U.luck, "public.join_shop()");
check("gráfica do LUCK entra como cortesia", luck?.billing?.plan === "cortesia" && luck.billing.access === true, JSON.stringify(luck));
check("cortesia usa o sistema", !(await rpc(U.luck, "public.list_orders()"))?.error);

/* B. Planos e cadastro */
const plans = await rpc(null, "public.list_plans()");
check("anônimo vê os planos", Array.isArray(plans) && plans[0]?.price == 100, JSON.stringify(plans));
check("anônimo não chama signup_start", (await rpc(null, "public.signup_start('a@b.com','x','y',null,'12345678901','1','mensal')")).error?.includes("permission denied"));
check("logado não chama billing_event", (await rpc(U.intruso, "public.billing_event('e','PAYMENT_RECEIVED','sub_x','{}')")).error?.includes("permission denied"));
check("site não lê cadastros", (await as(U.luck, "select * from public.signups")).error?.includes("permission denied"));
check("site não lê o relatório de repasse", (await as(U.luck, "select * from public.sharing_report")).error?.includes("permission denied"));

check("CPF inválido é recusado", (await server("public.signup_start('x@y.com','G','D',null,'123','1.1.1.1','mensal')")).error?.includes("invalid_document"));
check("plano inexistente é recusado", (await server("public.signup_start('x@y.com','G','D',null,'12345678901','1.1.1.1','ouro')")).error?.includes("invalid_plan"));
check("cliente que já tem gráfica não se cadastra de novo", (await server("public.signup_start('luckfrost100@gmail.com','G','D',null,'12345678901','1.1.1.1','mensal')")).error?.includes("already_customer"));
const signup = await server("public.signup_start(' Dona@GraficaNova.com ','Gráfica Nova','Maria','(93) 98888-7777','123.456.789-01','2.2.2.2','mensal')");
check("cadastro válido devolve id e preço", signup?.id && signup.price == 100, JSON.stringify(signup));
await server("public.signup_attach($1, 'cus_1', 'sub_1')", [signup.id]);
for (let i = 0; i < 5; i += 1) await server("public.signup_start('spam'||$1||'@x.com','G','D',null,'12345678901','9.9.9.9','mensal')", [String(i)]);
check("limite de cadastros por IP", (await server("public.signup_start('spam9@x.com','G','D',null,'12345678901','9.9.9.9','mensal')")).error?.includes("rate_limited"));

/* C. Antes de pagar não há acesso */
check("antes de pagar, a dona não entra", (await rpc(U.dona, "public.join_shop()")) === null);

/* D. Pagamento confirmado cria a gráfica */
const pay = { id: "pay_1", dueDate: "2026-12-03", invoiceUrl: "https://asaas/i/1" };
const act = await server("public.billing_event('evt_1','PAYMENT_CONFIRMED','sub_1',$1)", [pay]);
check("pagamento ativa e devolve o e-mail da dona", act?.action === "activated" && act.email === "dona@graficanova.com", JSON.stringify(act));
check("mesmo aviso duas vezes não duplica", (await server("public.billing_event('evt_1','PAYMENT_CONFIRMED','sub_1',$1)", [pay]))?.action === "duplicate");
check("PAYMENT_RECEIVED depois do CONFIRMED só renova", (await server("public.billing_event('evt_1b','PAYMENT_RECEIVED','sub_1',$1)", [pay]))?.action === "renewed");
check("só uma gráfica criada", (await admin("select count(*)::int n from public.shops where asaas_subscription = 'sub_1'"))[0].n === 1);
const nova = await rpc(U.dona, "public.join_shop()");
check("dona entra como owner da gráfica paga", nova?.role === "owner" && nova.name === "Gráfica Nova" && nova.billing.plan === "mensal", JSON.stringify(nova));
check("assinatura ativa com período de 1 mês", nova?.billing?.access === true && nova.billing.status === "active");
check("gráfica nova não vê a do LUCK", (await as(U.dona, "select id from public.shops")).length === 1);

/* E. Lugares (equipe) */
check("convite 1 ok", !(await rpc(U.dona, "public.invite_member('e1@graficanova.com')"))?.error);
check("convite 2 ok", !(await rpc(U.dona, "public.invite_member('e2@graficanova.com')"))?.error);
const bill = await rpc(U.dona, "public.billing_status()");
check("3 de 3 lugares ocupados (dona + 2 convites)", bill?.seats_used === 3 && bill.seat_limit === 3, JSON.stringify(bill));
check("4º lugar é recusado", (await rpc(U.dona, "public.invite_member('e3@graficanova.com')")).error?.includes("seat_limit"));
check("repetir um convite existente não dá erro", !(await rpc(U.dona, "public.invite_member('e1@graficanova.com')"))?.error);
await rpc(U.equipe1, "public.join_shop()");
check("convite usado continua contando como lugar", (await rpc(U.dona, "public.billing_status()"))?.seats_used === 3);

/* F. Aparelhos */
const dev = (n) => `sess-${n}`;
check("1º aparelho", (await rpc(U.dona, "public.register_device('Chrome no Windows')", [], dev(1)))?.disconnected === 0);
check("2º aparelho", (await rpc(U.dona, "public.register_device('Safari no iPhone')", [], dev(2)))?.disconnected === 0);
const third = await rpc(U.dona, "public.register_device('Chrome no Android')", [], dev(3));
check("3º aparelho desconecta o mais antigo", third?.disconnected === 1, JSON.stringify(third));
check("aparelho desconectado não usa o sistema", (await rpc(U.dona, "public.list_orders()", [], dev(1))).error?.includes("session_revoked"));
check("aparelho desconectado não se registra de novo", (await rpc(U.dona, "public.register_device('x')", [], dev(1))).error?.includes("session_revoked"));
check("aparelho atual continua usando", !(await rpc(U.dona, "public.list_orders()", [], dev(3)))?.error);
check("acessos ficam registrados", (await admin("select count(*)::int n from public.access_log where user_id = $1", [U.dona]))[0].n === 3);
await rpc(U.equipe1, "public.register_device('Firefox')", [], dev(10));
check("dona vê os aparelhos da equipe", (await rpc(U.dona, "public.list_devices()", [], dev(3)))?.length === 3);
check("equipe vê só os próprios aparelhos", (await rpc(U.equipe1, "public.list_devices()", [], dev(10)))?.length === 1);
await rpc(U.equipe1, "public.revoke_device($1)", [dev(3)], dev(10));
check("equipe não desconecta a dona", !(await rpc(U.dona, "public.list_orders()", [], dev(3)))?.error);
await rpc(U.dona, "public.revoke_device($1)", [dev(10)], dev(3));
check("dona desconecta aparelho da equipe", (await rpc(U.equipe1, "public.list_orders()", [], dev(10))).error?.includes("session_revoked"));
check("outra gráfica não desconecta aparelhos daqui", (await rpc(U.luck, "public.revoke_device($1)", [dev(2)]), !(await rpc(U.dona, "public.list_orders()", [], dev(2)))?.error));

/* G. Atraso, carência e bloqueio */
const od = await server("public.billing_event('evt_2','PAYMENT_OVERDUE','sub_1',$1)", [{ id: "pay_2", dueDate: "2027-01-03", invoiceUrl: "https://asaas/i/2" }]);
check("atraso vira aviso", od?.action === "overdue");
const warn = await rpc(U.dona, "public.billing_status()");
check("na carência ainda usa, com aviso e link de pagamento", warn?.access === true && warn.warning === true && warn.pay_url === "https://asaas/i/2", JSON.stringify(warn));
check("na carência o sistema funciona", !(await rpc(U.dona, "public.list_orders()", [], dev(3)))?.error);
await admin("update public.shops set grace_until = now() - interval '1 minute' where asaas_subscription = 'sub_1'");
check("depois da carência fica bloqueado", (await rpc(U.dona, "public.list_orders()", [], dev(3))).error?.includes("subscription_inactive"));
check("bloqueado ainda vê a situação para pagar", (await rpc(U.dona, "public.billing_status()"))?.access === false);
check("bloqueado ainda entra (para ver a tela de pagamento)", (await rpc(U.dona, "public.join_shop()"))?.billing?.access === false);
await server("public.billing_event('evt_3','PAYMENT_RECEIVED','sub_1',$1)", [{ id: "pay_2", dueDate: "2027-01-03" }]);
const back = await rpc(U.dona, "public.billing_status()");
check("pagou: volta na hora", back?.access === true && back.status === "active" && !back.pay_url && !back.grace_until, JSON.stringify(back));

/* H. Estorno e cancelamento */
await server("public.billing_event('evt_4','PAYMENT_CHARGEBACK_REQUESTED','sub_1',$1)", [{ id: "pay_2" }]);
check("chargeback suspende", (await rpc(U.dona, "public.list_orders()", [], dev(3))).error?.includes("subscription_inactive"));
await server("public.billing_event('evt_5','PAYMENT_RECEIVED','sub_1',$1)", [{ id: "pay_3", dueDate: "2027-02-03" }]);
await server("public.billing_event('evt_6','SUBSCRIPTION_DELETED','sub_1','{}')");
check("cancelada: usa até o fim do período pago", (await rpc(U.dona, "public.billing_status()"))?.access === true);
await admin("update public.shops set current_period_end = now() - interval '1 minute' where asaas_subscription = 'sub_1'");
check("cancelada e vencida: bloqueia", (await rpc(U.dona, "public.billing_status()"))?.access === false);
check("evento de assinatura desconhecida é ignorado", (await server("public.billing_event('evt_7','PAYMENT_RECEIVED','sub_zz','{}')"))?.action === "ignored");

console.log(`\n${passed} verificações de assinatura passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
