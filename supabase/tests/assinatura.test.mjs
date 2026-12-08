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
const byId = Object.fromEntries((Array.isArray(plans) ? plans : []).map((plan) => [plan.id, plan]));
check("4 planos aprovados à venda", Array.isArray(plans) && plans.length === 4 && !byId.mensal, JSON.stringify(plans));
check("Fundador R$99, 5 pessoas, 20 vagas", byId.fundador?.price == 99 && byId.fundador.seat_limit === 5 && byId.fundador.spots_left === 20);
check("Essencial R$149, 2 pessoas, 40 projetos", byId.essencial?.price == 149 && byId.essencial.seat_limit === 2 && byId.essencial.max_active_orders === 40);
check("Profissional R$249, 5 pessoas, ilimitado", byId.profissional?.price == 249 && byId.profissional.seat_limit === 5 && byId.profissional.max_active_orders === null);
check("Equipe R$449, 15 pessoas", byId.equipe?.price == 449 && byId.equipe.seat_limit === 15);
check("anual = 10 meses", byId.profissional?.price_yearly == 2490 && byId.essencial.price_yearly == 1490);
check("anônimo não chama signup_start", (await rpc(null, "public.signup_start('a@b.com','x','y',null,'12345678901','1','essencial')")).error?.includes("permission denied"));
check("logado não chama billing_event", (await rpc(U.intruso, "public.billing_event('e','PAYMENT_RECEIVED','sub_x','{}')")).error?.includes("permission denied"));
check("logado não chama grant_trial", (await rpc(U.intruso, "public.grant_trial('x@y.com','G')")).error?.includes("permission denied"));
check("logado não chama dunning_due", (await rpc(U.intruso, "public.dunning_due()")).error?.includes("permission denied"));
check("site não lê cadastros", (await as(U.luck, "select * from public.signups")).error?.includes("permission denied"));
check("site não lê o relatório de repasse", (await as(U.luck, "select * from public.sharing_report")).error?.includes("permission denied"));
check("site não lê a lista de exclusão", (await as(U.luck, "select * from public.shops_to_purge")).error?.includes("permission denied"));

check("CPF inválido é recusado", (await server("public.signup_start('x@y.com','G','D',null,'123','1.1.1.1','essencial')")).error?.includes("invalid_document"));
check("plano inexistente é recusado", (await server("public.signup_start('x@y.com','G','D',null,'12345678901','1.1.1.1','ouro')")).error?.includes("invalid_plan"));
check("plano antigo de R$100 não é vendido", (await server("public.signup_start('x@y.com','G','D',null,'12345678901','1.1.1.1','mensal')")).error?.includes("invalid_plan"));
check("cliente que já tem gráfica não se cadastra de novo", (await server("public.signup_start('luckfrost100@gmail.com','G','D',null,'12345678901','1.1.1.1','essencial')")).error?.includes("already_customer"));
const yearly = await server("public.signup_start('anual@x.com','G','D',null,'12345678901','3.3.3.3','profissional','yearly')");
check("anual cobra 10 meses", yearly?.price == 2490 && yearly.cycle === "yearly", JSON.stringify(yearly));
const signup = await server("public.signup_start(' Dona@GraficaNova.com ','Gráfica Nova','Maria','(93) 98888-7777','123.456.789-01','2.2.2.2','essencial')");
check("cadastro válido devolve id e preço", signup?.id && signup.price == 149 && signup.cycle === "monthly", JSON.stringify(signup));
await server("public.signup_attach($1, 'cus_1', 'sub_1')", [signup.id]);
for (let i = 0; i < 5; i += 1) await server("public.signup_start('spam'||$1||'@x.com','G','D',null,'12345678901','9.9.9.9','essencial')", [String(i)]);
check("limite de cadastros por IP", (await server("public.signup_start('spam9@x.com','G','D',null,'12345678901','9.9.9.9','essencial')")).error?.includes("rate_limited"));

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
check("dona entra como owner da gráfica paga", nova?.role === "owner" && nova.name === "Gráfica Nova" && nova.billing.plan === "essencial", JSON.stringify(nova));
check("assinatura ativa com limites do Essencial", nova?.billing?.access === true && nova.billing.status === "active" && nova.billing.max_active_orders === 40);
check("gráfica nova não vê a do LUCK", (await as(U.dona, "select id from public.shops")).length === 1);
const shopId = nova.id;

/* E. Lugares (equipe): Essencial tem 2 */
check("convite 1 ok", !(await rpc(U.dona, "public.invite_member('e1@graficanova.com')"))?.error);
const bill = await rpc(U.dona, "public.billing_status()");
check("2 de 2 lugares ocupados (dona + 1 convite)", bill?.seats_used === 2 && bill.seat_limit === 2, JSON.stringify(bill));
check("3º lugar é recusado", (await rpc(U.dona, "public.invite_member('e2@graficanova.com')")).error?.includes("seat_limit"));
check("repetir um convite existente não dá erro", !(await rpc(U.dona, "public.invite_member('e1@graficanova.com')"))?.error);
await rpc(U.equipe1, "public.join_shop()");
check("convite usado continua contando como lugar", (await rpc(U.dona, "public.billing_status()"))?.seats_used === 2);

/* F. Projetos ativos: Essencial tem 40 */
const addOrders = async (n, status = "pending") => {
  for (let i = 0; i < n; i += 1) {
    await admin(
      "insert into public.orders (id, shop_id, project_name, client_name, status, token) values (gen_random_uuid(), $1, 'P', 'C', $2, replace(gen_random_uuid()::text, '-', ''))",
      [shopId, status],
    );
  }
};
await addOrders(39);
await addOrders(5, "approved");
const createBogus = () => rpc(U.dona, "public.create_order(gen_random_uuid(),'a','b','','','x','{}','{}',null)", [], "sess-3");
check("39 ativos: ainda cria (falha só pelos arquivos)", !(await createBogus()).error?.includes("order_limit"));
await addOrders(1);
check("40 ativos: o 41º é recusado", (await createBogus()).error?.includes("order_limit"));
check("aprovados não contam", (await rpc(U.dona, "public.billing_status()"))?.active_orders === 40);
await admin("update public.orders set status = 'approved' where shop_id = $1 and status = 'pending'", [shopId]);

/* G. Aparelhos */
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

/* H. Atraso: D0-D7 normal com aviso, D7-D15 só leitura, D15 bloqueio */
const setOverdue = (days) => admin("update public.shops set overdue_since = now() - make_interval(days => $1) where id = $2", [days, shopId]);
const od = await server("public.billing_event('evt_2','PAYMENT_OVERDUE','sub_1',$1)", [{ id: "pay_2", dueDate: new Date().toISOString().slice(0, 10), invoiceUrl: "https://asaas/i/2" }]);
check("atraso vira aviso (D0)", od?.action === "overdue");
const warn = await rpc(U.dona, "public.billing_status()");
check("D0: usa normal, com aviso e link de pagamento", warn?.level === "full" && warn.warning === true && warn.pay_url === "https://asaas/i/2", JSON.stringify(warn));
check("D0: cria trabalho normalmente", !(await createBogus()).error?.match(/read_only|subscription_inactive/));
check("rotina diária no D0 não manda nada (D0 já foi pelo webhook)", (await server("public.dunning_due()")).length === 0);
await setOverdue(3);
const d3 = await server("public.dunning_due()");
check("D3: rotina manda o 2º aviso", d3.length === 1 && d3[0].kind === "d3" && d3[0].email === "dona@graficanova.com", JSON.stringify(d3));
check("D3: não repete no mesmo estágio", (await server("public.dunning_due()")).length === 0);
await setOverdue(8);
check("D8: só leitura", (await rpc(U.dona, "public.billing_status()"))?.level === "read");
check("D8: vê os pedidos", !(await rpc(U.dona, "public.list_orders()", [], dev(3)))?.error);
check("D8: não cria pedido", (await createBogus()).error?.includes("read_only"));
check("D8: não convida ninguém", (await rpc(U.dona, "public.invite_member('nova@x.com')", [], dev(3))).error?.includes("read_only"));
check("D8: marca notificação como lida (permitido)", !(await rpc(U.dona, "public.mark_notifications_read(null)", [], dev(3)))?.error?.includes("read_only"));
const d7 = await server("public.dunning_due()");
check("D7: aviso de só leitura", d7.length === 1 && d7[0].kind === "d7", JSON.stringify(d7));
await setOverdue(16);
check("D16: bloqueado", (await rpc(U.dona, "public.list_orders()", [], dev(3))).error?.includes("subscription_inactive"));
check("D16: ainda vê a situação para pagar", (await rpc(U.dona, "public.billing_status()"))?.access === false);
check("D16: ainda entra (tela de pagamento)", (await rpc(U.dona, "public.join_shop()"))?.billing?.access === false);
const d15 = await server("public.dunning_due()");
check("D15: aviso de bloqueio", d15.length === 1 && d15[0].kind === "d15", JSON.stringify(d15));
await server("public.billing_event('evt_3','PAYMENT_RECEIVED','sub_1',$1)", [{ id: "pay_2", dueDate: "2027-01-03" }]);
const back = await rpc(U.dona, "public.billing_status()");
check("pagou: volta na hora", back?.level === "full" && back.status === "active" && !back.pay_url && !back.blocked_at, JSON.stringify(back));
check("aviso zera depois de pagar", (await admin("select dunning_stage from public.shops where id = $1", [shopId]))[0].dunning_stage === 0);
check("webhook perdido: fim do período vencido há 10 dias vira só leitura", (await admin("update public.shops set current_period_end = now() - interval '10 days' where id = $1", [shopId]), (await rpc(U.dona, "public.billing_status()"))?.level === "read"));
await admin("update public.shops set current_period_end = now() + interval '20 days' where id = $1", [shopId]);
check("60 dias bloqueada entra na lista de exclusão", (await admin("update public.shops set overdue_since = now() - interval '80 days' where id = $1", [shopId]), (await admin("select count(*)::int n from public.shops_to_purge where id = $1", [shopId]))[0].n === 1));
await admin("update public.shops set overdue_since = null where id = $1", [shopId]);

/* I. Estorno e cancelamento */
await server("public.billing_event('evt_4','PAYMENT_CHARGEBACK_REQUESTED','sub_1',$1)", [{ id: "pay_2" }]);
check("chargeback suspende", (await rpc(U.dona, "public.list_orders()", [], dev(3))).error?.includes("subscription_inactive"));
await server("public.billing_event('evt_5','PAYMENT_RECEIVED','sub_1',$1)", [{ id: "pay_3", dueDate: "2027-02-03" }]);
await server("public.billing_event('evt_6','SUBSCRIPTION_DELETED','sub_1','{}')");
check("cancelada: usa até o fim do período pago", (await rpc(U.dona, "public.billing_status()"))?.access === true);
await admin("update public.shops set current_period_end = now() - interval '1 minute' where asaas_subscription = 'sub_1'");
check("cancelada e vencida: bloqueia e pode assinar de novo", (await rpc(U.dona, "public.billing_status()"))?.access === false && (await rpc(U.dona, "public.billing_status()"))?.can_subscribe === true);
const again = await server("public.signup_start('dona@graficanova.com','Gráfica Nova','Maria',null,'12345678901','4.4.4.4','profissional')");
check("cancelada assina de novo para a mesma gráfica", again?.existing_shop === true, JSON.stringify(again));
await server("public.signup_attach($1, 'cus_1', 'sub_1b')", [again.id]);
const re = await server("public.billing_event('evt_6b','PAYMENT_RECEIVED','sub_1b',$1)", [{ id: "pay_4", dueDate: "2027-03-03" }]);
const reShop = (await admin("select id, plan, seat_limit, status from public.shops where asaas_subscription = 'sub_1b'"))[0];
check("reassinatura reativa a mesma gráfica com o plano novo", re?.action === "reactivated" && reShop?.id === shopId && reShop.plan === "profissional" && reShop.seat_limit === 5, JSON.stringify({ re, reShop }));
check("evento de assinatura desconhecida é ignorado", (await server("public.billing_event('evt_7','PAYMENT_RECEIVED','sub_zz','{}')"))?.action === "ignored");

/* J. Anual */
await server("public.signup_attach($1, 'cus_a', 'sub_a')", [yearly.id]);
await server("public.billing_event('evt_a','PAYMENT_RECEIVED','sub_a',$1)", [{ id: "pay_a", dueDate: "2026-12-03" }]);
const annual = (await admin("select billing_cycle, current_period_end::date::text as end from public.shops where asaas_subscription = 'sub_a'"))[0];
check("anual vale 1 ano", annual?.billing_cycle === "yearly" && annual.end === "2027-12-03", JSON.stringify(annual));

/* K. Teste grátis dado à mão pelos donos (padrão 3 dias) */
const trialShop = await server("public.grant_trial('E3@graficanova.com','Gráfica Teste','profissional')");
check("teste grátis criado", typeof trialShop === "string", JSON.stringify(trialShop));
const trial = await rpc(U.equipe3, "public.join_shop()");
const trialDays = (await admin("select round(extract(epoch from current_period_end - now()) / 86400) as d from public.shops where id = $1", [trialShop]))[0];
check("teste manual tem 3 dias por padrão", Number(trialDays?.d) === 3, JSON.stringify(trialDays));
check("pessoa do teste entra como dona, plano Profissional", trial?.role === "owner" && trial.billing.status === "trialing" && trial.billing.seat_limit === 5, JSON.stringify(trial));
check("teste repetido para o mesmo e-mail é recusado", (await server("public.grant_trial('e3@graficanova.com','X')")).error?.includes("already_customer"));
check("rotina avisa quando o teste está acabando", (await admin("update public.shops set current_period_end = now() + interval '20 hours' where id = $1", [trialShop]), (await server("public.dunning_due()")).some((item) => item.kind === "trial_end")));
await admin("update public.shops set current_period_end = now() - interval '1 minute' where id = $1", [trialShop]);
const ended = await rpc(U.equipe3, "public.billing_status()");
check("teste acabou: bloqueia e oferece assinar", ended?.access === false && ended.can_subscribe === true, JSON.stringify(ended));
const conv = await server("public.signup_start('e3@graficanova.com','Gráfica Teste','Ana',null,'12345678901','5.5.5.5','fundador')");
check("quem testou assina para a mesma gráfica", conv?.existing_shop === true && conv.price == 99, JSON.stringify(conv));
await server("public.signup_attach($1, 'cus_t', 'sub_t')", [conv.id]);
const convEv = await server("public.billing_event('evt_t','PAYMENT_CONFIRMED','sub_t',$1)", [{ id: "pay_t", dueDate: "2026-12-10" }]);
const convShop = (await admin("select id, plan, status from public.shops where asaas_subscription = 'sub_t'"))[0];
check("pagou depois do teste: mesma gráfica, plano Fundador", convEv?.action === "reactivated" && convShop?.id === trialShop && convShop.plan === "fundador" && convShop.status === "active", JSON.stringify(convShop));

/* L. Fundador: 20 vagas */
check("vagas do Fundador diminuem", (await rpc(null, "public.list_plans()")).find((plan) => plan.id === "fundador")?.spots_left === 19);
await admin("insert into public.shops (name, plan) select 'F' || g, 'fundador' from generate_series(1, 19) g");
check("Fundador some da venda com 20 assinantes", !(await rpc(null, "public.list_plans()")).some((plan) => plan.id === "fundador"));
check("Fundador lotado é recusado no cadastro", (await server("public.signup_start('f21@x.com','G','D',null,'12345678901','6.6.6.6','fundador')")).error?.includes("invalid_plan"));
await admin("delete from public.shops where name like 'F%' and plan = 'fundador'");
await admin("update public.plans set available_until = now() - interval '1 minute' where id = 'fundador'");
check("Fundador some da venda depois de 31/01", !(await rpc(null, "public.list_plans()")).some((plan) => plan.id === "fundador"));

/* M. Teste grátis de 3 dias pelo site (sem cartão), sem brechas */
const T = {
  ana: "77777777-7777-4777-8777-777777777777",
  bia: "88888888-8888-4888-8888-888888888888",
};
const trialArgs = (email, phone, ip = "7.7.7.7") => [email, "Gráfica da Ana", "Ana", phone, ip];
const ts = (args) => server("public.trial_start($1, $2, $3, $4, $5)", args);
check("anônimo não chama trial_start", (await rpc(null, "public.trial_start('a@b.com','G','A','5511999990000','1')")).error?.includes("permission denied"));
check("logado não chama trial_start", (await rpc(U.intruso, "public.trial_start('a@b.com','G','A','5511999990000','1')")).error?.includes("permission denied"));
check("teste exige WhatsApp", (await ts(trialArgs("ana.lima@gmail.com", ""))).error?.includes("invalid_whatsapp"));
check("teste exige e-mail válido", (await ts(trialArgs("ana", "5511988887777"))).error?.includes("invalid_email"));
const anaStart = await ts(trialArgs("Ana.Lima@gmail.com", "5511988887777"));
check("teste grátis criado pelo site com 3 dias", anaStart?.days === 3 && typeof anaStart.shop === "string", JSON.stringify(anaStart));
const anaShop = (await admin("select * from public.shops where id = $1", [anaStart.shop]))[0];
check("gráfica do teste: em teste, 2 pessoas, 10 projetos", anaShop?.status === "trialing" && anaShop.plan === "gratis" && anaShop.seat_limit === 2 && anaShop.max_active_orders === 10, JSON.stringify(anaShop));
check("mesmo e-mail não ganha outro teste", (await ts(trialArgs("ana.lima@gmail.com", "5511900001111"))).error?.match(/already_customer|trial_used/));
check("mesmo Gmail com pontos/+apelido não ganha outro teste", (await ts(trialArgs("a.n.a.l.i.m.a+2@googlemail.com", "5511900002222"))).error?.includes("trial_used"));
check("e-mail de quem já é cliente não ganha teste", (await ts(trialArgs("dona@graficanova.com", "5511900003333"))).error?.includes("already_customer"));
// O relógio só começa na 1ª entrada: simula que a pessoa demorou 2 dias para abrir o e-mail.
await admin("update public.shops set current_period_end = now() + interval '1 day' where id = $1", [anaStart.shop]);
check("antes de entrar, não manda aviso de fim de teste", !(await server("public.dunning_due()")).some((item) => item.shop === anaStart.shop));
await admin("insert into auth.users values ($1, 'ana.lima@gmail.com', now()), ($2, 'bia@estamparia.com', now())", [T.ana, T.bia]);
const anaIn = await rpc(T.ana, "public.join_shop()");
const anaLeft = (Date.parse(anaIn?.billing?.trial_ends_at) - Date.now()) / 3600000;
check("os 3 dias contam da 1ª entrada", anaIn?.role === "owner" && anaLeft > 71.5 && anaLeft <= 72, JSON.stringify(anaIn?.billing));
check("mesmo WhatsApp não ganha outro teste depois de entrar", (await ts(trialArgs("outra@empresa.com", "5511988887777"))).error?.includes("trial_used"));
// E-mail digitado errado: antes da 1ª entrada, o mesmo WhatsApp corrige o e-mail (o teste passa para o certo)
const typo = await ts(["caio@gmial.com", "Gráfica do Caio", "Caio", "5511955554444", "6.6.6.6"]);
const fixed = await ts(["caio@gmail.com", "Gráfica do Caio", "Caio", "5511955554444", "6.6.6.6"]);
const caioShop = (await admin("select owner_email, status from public.shops where id = $1", [typo.shop]))[0];
const caioInv = await admin("select email from public.shop_invites where shop_id = $1 and used_at is null", [typo.shop]);
check("e-mail errado é corrigido no mesmo teste", fixed?.emailChanged === true && fixed.shop === typo.shop && caioShop?.owner_email === "caio@gmail.com" && caioInv.length === 1 && caioInv[0].email === "caio@gmail.com", JSON.stringify({ fixed, caioShop, caioInv }));
check("e-mail errado fica livre e o certo não ganha 2º teste", (await ts(["caio@gmail.com", "G", "Caio", "5511955559999", "6.6.6.7"])).error?.match(/already_customer|trial_used/));
check("correção não vale para e-mail que já teve teste", (await ts(["bia.outra@gmail.com", "G", "A", "5511988887777", "6.6.6.8"])).error?.includes("trial_used"));
// Teste nunca usado (ninguém digitou o código): some depois de 24 h e libera e-mail e WhatsApp
const ghost = await ts(["fantasma@gmail.com", "Gráfica Fantasma", "F", "5511944443333", "5.5.5.5"]);
await admin("update public.shops set created_at = now() - interval '25 hours' where id = $1", [ghost.shop]);
const purgedNow = await server("public.purge_unverified_trials(24)");
const ghostLeft = await admin("select (select count(*) from public.shops where id = $1)::int s, (select count(*) from public.trial_claims where whatsapp = '5511944443333')::int c, (select count(*) from public.shop_invites where email = 'fantasma@gmail.com')::int i", [ghost.shop]);
check("teste sem uso some depois de 24 h (gráfica, vaga e convite)", purgedNow >= 1 && ghostLeft[0].s === 0 && ghostLeft[0].c === 0 && ghostLeft[0].i === 0, JSON.stringify({ purgedNow, ghostLeft }));
check("teste usado não é apagado pela limpeza", (await admin("select count(*)::int n from public.shops where id = $1", [anaStart.shop]))[0].n === 1);
check("depois da limpeza o mesmo e-mail e WhatsApp podem testar", typeof (await ts(["fantasma@gmail.com", "G", "F", "5511944443333", "5.5.5.6"]))?.shop === "string");
check("teste mostra nome 'Teste grátis'", anaIn?.billing?.plan_name === "Teste grátis" && anaIn.billing.can_subscribe === true);
const anaAgain = await rpc(T.ana, "public.join_shop()");
check("entrar de novo não renova o teste", Math.abs(Date.parse(anaAgain?.billing?.trial_ends_at) - Date.parse(anaIn.billing.trial_ends_at)) < 1000);
check("trial_claims não é lido pelo site", (await as(T.ana, "select * from public.trial_claims")).error?.includes("permission denied"));
// Durante o teste usa normalmente
check("no teste, dá para usar", (await rpc(T.ana, "public.billing_status()"))?.access === true);
// Fim do teste: bloqueia, dados ficam
await admin("update public.shops set current_period_end = now() - interval '1 minute' where id = $1", [anaStart.shop]);
const anaOver = await rpc(T.ana, "public.billing_status()");
check("teste acabou: bloqueia e oferece assinar", anaOver?.access === false && anaOver.can_subscribe === true, JSON.stringify(anaOver));
check("teste acabou: não cria pedido", Boolean((await rpc(T.ana, "public.list_orders()"))?.error));
// Assina: mesma gráfica, mês pago conta do dia do pagamento
const anaPay = await server("public.signup_start('ana.lima@gmail.com','Gráfica da Ana','Ana',null,'12345678901','7.7.7.8','essencial')");
check("quem testou assina para a mesma gráfica", anaPay?.existing_shop === true && anaPay.price == 149, JSON.stringify(anaPay));
await server("public.signup_attach($1, 'cus_ana', 'sub_ana')", [anaPay.id]);
const anaToday = new Date().toISOString().slice(0, 10);
const payEv = await server("public.billing_event('evt_ana','PAYMENT_RECEIVED','sub_ana',$1)", [{ id: "pay_ana", dueDate: anaToday }]);
const anaPaid = (await admin("select id, plan, status, current_period_end::date::text as end, seat_limit from public.shops where asaas_subscription = 'sub_ana'"))[0];
const anaMonth = new Date(`${anaToday}T12:00:00Z`); anaMonth.setUTCMonth(anaMonth.getUTCMonth() + 1);
check("pagou: mesma gráfica, plano Essencial, ativo", payEv?.action === "reactivated" && anaPaid?.id === anaStart.shop && anaPaid.plan === "essencial" && anaPaid.status === "active" && anaPaid.seat_limit === 2, JSON.stringify(anaPaid));
check("mês pago começa no dia do pagamento", anaPaid?.end === anaMonth.toISOString().slice(0, 10), JSON.stringify(anaPaid));
// Limite de testes por conexão
await ts(["c1@x.com", "G", "A", "5511911110001", "9.9.9.9"]);
await ts(["c2@x.com", "G", "A", "5511911110002", "9.9.9.9"]);
await ts(["c3@x.com", "G", "A", "5511911110003", "9.9.9.9"]);
check("no máximo 3 testes por dia na mesma conexão", (await ts(["c4@x.com", "G", "A", "5511911110004", "9.9.9.9"])).error?.includes("rate_limited"));
check("pedido recusado não gasta o limite de outra conexão", typeof (await ts(["bia@estamparia.com", "G", "Bia", "5521977776666", "8.8.8.8"]))?.shop === "string");

/* N. A dona muda de plano ou cancela sozinha (api/conta.js → billing_manage) */
const bm = (user, action, plan = null, cycle = null, apply = false) =>
  server("public.billing_manage($1, $2, $3, $4, $5)", [user, action, plan, cycle, apply]);
// a Ana (seção M) assinou o Essencial
check("site não chama billing_manage", (await rpc(T.ana, `public.billing_manage('${T.ana}','cancel')`)).error?.includes("permission denied"));
check("quem não é dona não muda plano", (await bm(U.intruso, "change", "equipe")).error?.includes("not_owner"));
check("mesmo plano é recusado", (await bm(T.ana, "change", "essencial", "monthly")).error?.includes("same_plan"));
check("plano inexistente é recusado", (await bm(T.ana, "change", "ouro")).error?.includes("invalid_plan"));
const upCheck = await bm(T.ana, "change", "profissional", "monthly");
check("conferir troca não muda nada", upCheck?.price == 249 && upCheck.subscription === "sub_ana" && (await admin("select plan from public.shops where asaas_subscription='sub_ana'"))[0].plan === "essencial", JSON.stringify(upCheck));
await bm(T.ana, "change", "profissional", "monthly", true);
const upShop = (await admin("select plan, seat_limit, max_active_orders, billing_cycle from public.shops where asaas_subscription='sub_ana'"))[0];
check("troca para Profissional: limites mudam na hora", upShop.plan === "profissional" && upShop.seat_limit === 5 && upShop.max_active_orders === null, JSON.stringify(upShop));
const yr = await bm(T.ana, "change", "profissional", "yearly", true);
check("troca para anual: valor de 10 meses", yr?.price == 2490 && yr.cycle === "yearly");
// equipe de 3 não cabe no Essencial (2 pessoas)
await admin("insert into public.shop_invites (email, shop_id, role) select 'x1@ana.com', shop_id, 'staff' from public.shop_members where user_id = $1", [T.ana]);
await admin("insert into public.shop_invites (email, shop_id, role) select 'x2@ana.com', shop_id, 'staff' from public.shop_members where user_id = $1", [T.ana]);
check("plano menor que a equipe é recusado", (await bm(T.ana, "change", "essencial", "monthly")).error?.includes("too_many_seats"));
await admin("delete from public.shop_invites where email in ('x1@ana.com','x2@ana.com')");
await admin("update public.shops set status = 'past_due' where asaas_subscription='sub_ana'");
check("com cobrança em aberto, pede para pagar antes de trocar", (await bm(T.ana, "change", "equipe", "monthly")).error?.includes("pay_first"));
check("com cobrança em aberto, ainda dá para cancelar", (await bm(T.ana, "cancel"))?.subscription === "sub_ana");
await admin("update public.shops set status = 'active', current_period_end = now() + interval '20 days' where asaas_subscription='sub_ana'");
await bm(T.ana, "cancel", null, null, true);
const canc = await rpc(T.ana, "public.billing_status()");
check("cancelou: continua usando até o fim do período pago", canc?.status === "canceled" && canc.access === true && canc.can_subscribe === true, JSON.stringify(canc));
check("cancelada não cancela de novo", (await bm(T.ana, "cancel")).error?.includes("no_subscription"));
const anaBack = await server("public.signup_start('ana.lima@gmail.com','Gráfica da Ana','Ana',null,'12345678901','7.7.7.9','essencial')");
check("reativar: só cobra quando acabam os dias pagos", anaBack?.existing_shop === true && typeof anaBack.starts_on === "string" && anaBack.starts_on > new Date().toISOString().slice(0, 10), JSON.stringify(anaBack));

console.log(`\n${passed} verificações de assinatura passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
