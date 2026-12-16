/* eslint-env node */
// Testes do AI Design Studio no banco (seção 14 do setup.sql): créditos por gráfica, teste grátis,
// franquia mensal, recargas, reserva/devolução, concorrência e permissões.
// Postgres local em memória (PGlite). Não toca no Supabase de verdade.   Uso: npm run test:studio

import { randomUUID } from "node:crypto";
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
async function as(user, call, params = []) {
  try {
    return (await runAs(db, user, `select ${call} as r`, params)).rows[0].r;
  } catch (error) {
    return { error: error.message };
  }
}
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
const err = (out, code) => typeof out?.error === "string" && out.error.includes(code);

const U = {
  dona: randomUUID(), equipe: randomUUID(), outra: randomUUID(), socio: randomUUID(), donaPaga: randomUUID(), semGrafica: randomUUID(),
};
await admin(
  `insert into auth.users (id, email, email_confirmed_at) values
   ($1, 'dona@grafica.com', now()), ($2, 'equipe@grafica.com', now()), ($3, 'dona@outra.com', now()),
   ($4, 'contatoavaloficial@gmail.com', now()), ($5, 'dona@paga.com', now()), ($6, 'solto@x.com', now())`,
  [U.dona, U.equipe, U.outra, U.socio, U.donaPaga, U.semGrafica],
);
const [A] = await admin("insert into public.shops (name, plan, status, current_period_end) values ('Gráfica A', 'gratis', 'trialing', now() + interval '3 days') returning id");
const [B] = await admin("insert into public.shops (name, plan, status, current_period_end) values ('Gráfica B', 'gratis', 'trialing', now() + interval '3 days') returning id");
const [P] = await admin("insert into public.shops (name, plan, status, current_period_end) values ('Gráfica Paga', 'essencial', 'active', now() + interval '20 days') returning id");
const [S] = await admin("insert into public.shops (name) values ('Aval interna') returning id");
await admin(
  `insert into public.shop_members (user_id, shop_id, role) values
   ($1, $2, 'owner'), ($3, $2, 'staff'), ($4, $5, 'owner'), ($6, $7, 'owner'), ($8, $9, 'owner')`,
  [U.dona, A.id, U.equipe, U.outra, B.id, U.donaPaga, P.id, U.socio, S.id],
);

const job = (shop) => {
  const id = randomUUID();
  return { id, input: `${shop}/${id}/entrada.png` };
};
const start = (user, j, extra = {}) =>
  server("public.studio_start_job($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
    user, j.id, extra.mode || "art", extra.name || "Rádio Tubá", j.input, "image/png", 1200, 1600, 800000,
  ]);
const finishOk = (j, cost = 0.07) =>
  server("public.studio_finish_job($1, true, $2::jsonb, null, false)", [
    j.id, JSON.stringify({ svg_path: `${j.input.split("/").slice(0, 2).join("/")}/resultado.svg`, preview_path: `${j.input.split("/").slice(0, 2).join("/")}/previa.png`, cost_usd: cost, provider: "gemini", model: "gemini-nano-banana-3", duration_ms: 40000, usage: { image_tokens: 1680 } }),
  ]);
const balance = async (user) => (await as(user, "public.studio_overview()"))?.balance?.total;

/* 0. Escondido de quem não foi liberado */
check("gráfica não liberada não vê o Studio", (await as(U.dona, "public.studio_overview()"))?.allowed === false);
check("gráfica não liberada não começa reconstrução", err(await start(U.dona, job(A.id)), "studio_unavailable"));
check("gráfica do sócio já é liberada", (await as(U.socio, "public.studio_overview()"))?.allowed === true);
await admin("insert into public.studio_beta (shop_id) values ($1), ($2), ($3)", [A.id, B.id, P.id]);
check("liberada vê o Studio", (await as(U.dona, "public.studio_overview()"))?.allowed === true);

/* 1. Empresa nova recebe cinco créditos de teste */
let ov = await as(U.dona, "public.studio_overview()");
check("antes de ativar: teste disponível e saldo 0", ov.trial.available === true && ov.balance.total === 0, JSON.stringify(ov));
check("sem crédito não reconstrói", err(await start(U.dona, job(A.id)), "no_credits"));
ov = await as(U.dona, "public.studio_start_trial()");
check("1. ativou o teste: 5 créditos", ov.balance.trial === 5 && ov.balance.total === 5 && ov.trial.active === true, JSON.stringify(ov.balance));

/* 2. Empresa utiliza um crédito (reserva no início, confirma no fim) */
const j1 = job(A.id);
const s1 = await start(U.dona, j1);
check("2. reconstrução começa reservando 1 crédito", s1.status === "queued" && s1.credit_state === "reserved" && (await balance(U.dona)) === 4, JSON.stringify(s1));
check("repetir o início não reserva de novo", (await start(U.dona, j1)).id === j1.id && (await balance(U.dona)) === 4);
const claim = await server("public.studio_claim_job($1, $2, 300)", [j1.id, U.dona]);
check("servidor pega a tarefa", claim?.status === "running" && claim.attempts === 1);
check("outra execução não pega a mesma tarefa", (await server("public.studio_claim_job($1, null, 300)", [j1.id])) === null);
const done1 = await finishOk(j1);
check("concluída cobra o crédito reservado", done1.status === "done" && done1.credit_state === "charged" && (await balance(U.dona)) === 4, JSON.stringify(done1));

/* 7. Dois funcionários usam o mesmo saldo */
const j2 = job(A.id);
await start(U.equipe, j2);
check("7. equipe usa o saldo da gráfica", (await balance(U.dona)) === 3 && (await balance(U.equipe)) === 3);
await server("public.studio_claim_job($1, null, 300)", [j2.id]);
check("resultado apontando para pasta de outra gráfica é recusado", err(await server("public.studio_finish_job($1, true, $2::jsonb, null, false)", [j2.id, JSON.stringify({ svg_path: `${B.id}/${j2.id}/r.svg` })]), "invalid_result"));
await finishOk(j2);

/* 11. Operação com falha devolve o crédito */
const j3 = job(A.id);
await start(U.dona, j3);
await server("public.studio_claim_job($1, null, 300)", [j3.id]);
const retry = await server("public.studio_finish_job($1, false, '{}'::jsonb, 'Gemini 503', true)", [j3.id]);
check("falha passageira volta para a fila sem cobrar de novo", retry.status === "queued" && retry.credit_state === "reserved" && (await balance(U.dona)) === 2, JSON.stringify(retry));
await server("public.studio_claim_job($1, null, 300)", [j3.id]);
const failed = await server("public.studio_finish_job($1, false, '{}'::jsonb, 'SVG inválido', false)", [j3.id]);
check("11. falha definitiva devolve o crédito", failed.status === "failed" && failed.credit_state === "refunded" && (await balance(U.dona)) === 3, JSON.stringify(failed));
check("devolução não repete", (await server("public.studio_finish_job($1, false, '{}'::jsonb, 'de novo', false)", [j3.id])).credit_state === "refunded" && (await balance(U.dona)) === 3);
const moves = await admin("select kind, amount from public.studio_credit_moves where job_id = $1 order by id", [j3.id]);
check("histórico registra reserva e devolução", moves.map((m) => `${m.kind}${m.amount}`).join(",") === "reserve-1,refund1", JSON.stringify(moves));

/* tentativas esgotadas devolvem o crédito */
const j4 = job(A.id);
await start(U.dona, j4);
for (let i = 0; i < 3; i += 1) {
  await server("public.studio_claim_job($1, null, 300)", [j4.id]);
  await server("public.studio_finish_job($1, false, '{}'::jsonb, 'timeout', true)", [j4.id]);
}
const j4row = (await admin("select status, credit_state, attempts from public.studio_jobs where id = $1", [j4.id]))[0];
check("depois de 3 tentativas falha e devolve", j4row.status === "failed" && j4row.credit_state === "refunded" && j4row.attempts === 3, JSON.stringify(j4row));

/* tarefa presa (execução caiu) */
const j5 = job(A.id);
await start(U.dona, j5);
await server("public.studio_claim_job($1, null, 300)", [j5.id]);
await admin("update public.studio_jobs set lease_until = now() - interval '10 minutes' where id = $1", [j5.id]);
check("rotina encerra tarefa presa e devolve", (await server("public.studio_sweep()")) === 1 && (await balance(U.dona)) === 3);

/* 3. Empresa utiliza os cinco créditos / 8. fica sem créditos */
for (let i = 0; i < 3; i += 1) {
  const j = job(A.id);
  await start(U.dona, j);
  await server("public.studio_claim_job($1, null, 300)", [j.id]);
  await finishOk(j);
}
check("3. usou os 5 créditos do teste", (await balance(U.dona)) === 0);
check("8. sem créditos não começa", err(await start(U.dona, job(A.id)), "no_credits"));

/* 5. Empresa não consegue repetir o teste (nem trocando de usuário) */
check("5. não repete o teste", err(await as(U.dona, "public.studio_start_trial()"), "trial_used"));
check("5. outro funcionário também não", err(await as(U.equipe, "public.studio_start_trial()"), "trial_used"));

/* 4. Teste expira após três dias */
const ovB = await as(U.outra, "public.studio_start_trial()");
check("B ativa o próprio teste", ovB.balance.total === 5);
await admin("update public.studio_credit_lots set expires_at = now() - interval '1 minute' where shop_id = $1", [B.id]);
await admin("update public.studio_accounts set trial_ends_at = now() - interval '1 minute' where shop_id = $1", [B.id]);
const ovB2 = await as(U.outra, "public.studio_overview()");
check("4. teste vencido não vale mais", ovB2.balance.total === 0 && ovB2.trial.active === false && ovB2.trial.available === false, JSON.stringify(ovB2.trial));
check("4. vencido não reconstrói", err(await start(U.outra, job(B.id)), "no_credits"));

/* 6. Empresa com franquia recebe 15 créditos no ciclo */
const ovP = await as(U.donaPaga, "public.studio_overview()");
check("6. plano pago recebe 15 no ciclo", ovP.balance.monthly === 15 && ovP.monthly.eligible === true, JSON.stringify(ovP.balance));
await as(U.donaPaga, "public.studio_overview()");
check("franquia não duplica", (await admin("select count(*)::int as n from public.studio_credit_lots where shop_id = $1 and kind = 'monthly'", [P.id]))[0].n === 1);
check("teste grátis não recebe franquia", (await as(U.dona, "public.studio_overview()")).balance.monthly === 0);

/* 12. Duas requisições simultâneas não geram saldo incorreto */
await admin("update public.studio_credit_lots set remaining = 1 where shop_id = $1 and kind = 'monthly'", [P.id]);
const [c1, c2] = await Promise.all([start(U.donaPaga, job(P.id)), start(U.donaPaga, job(P.id))]);
const okCount = [c1, c2].filter((r) => r?.status === "queued").length;
const remaining = (await admin("select sum(remaining)::int as n from public.studio_credit_lots where shop_id = $1", [P.id]))[0].n;
check("12. com 1 crédito, só uma de duas simultâneas começa", okCount === 1 && remaining === 0, JSON.stringify([c1, c2, remaining]));
check("nenhum lote negativo", (await admin("select count(*)::int as n from public.studio_credit_lots where remaining < 0"))[0].n === 0);
const pend = await admin("select id from public.studio_jobs where shop_id = $1 and status = 'queued'", [P.id]);
for (const row of pend) {
  await server("public.studio_claim_job($1, null, 300)", [row.id]);
  await server("public.studio_finish_job($1, false, '{}'::jsonb, 'teste', false)", [row.id]);
}

/* 9/10. Recarga de R$ 30 → 5 créditos depois da confirmação (simulada) */
check("15. funcionário não compra recarga", err(await server("public.studio_topup_create($1, 'basico')", [U.equipe]), "not_owner"));
check("pacote inexistente recusado", err(await server("public.studio_topup_create($1, 'mega')", [U.dona]), "invalid_pack"));
const t1 = await server("public.studio_topup_create($1, 'basico')", [U.dona]);
check("9. recarga de R$ 30 criada com 5 créditos", Number(t1.price) === 30 && t1.credits === 5, JSON.stringify(t1));
await server("public.studio_topup_attach($1, 'cus_1', 'pay_r1', 'https://asaas/i/r1')", [t1.id]);
check("recarga não libera antes de pagar", (await balance(U.dona)) === 0);
check("valor menor que o preço não libera", (await server("public.studio_topup_paid($1, 'pay_r1', 10)", [t1.id])).action === "underpaid");
check("pagamento de outra cobrança não libera", (await server("public.studio_topup_paid($1, 'pay_xx', 30)", [t1.id])).action === "mismatch");
const paid = await server("public.studio_topup_paid($1, 'pay_r1', 30)", [t1.id]);
check("10. pagamento confirmado: +5 créditos", paid.action === "credited" && (await balance(U.dona)) === 5, JSON.stringify(paid));
check("aviso repetido do pagamento não duplica", (await server("public.studio_topup_paid($1, 'pay_r1', 30)", [t1.id])).action === "duplicate" && (await balance(U.dona)) === 5);
const t2 = await server("public.studio_topup_create($1, 'duplo')", [U.dona]);
check("pacote duplo: R$ 60 = 10", Number(t2.price) === 60 && t2.credits === 10);

/* 13. Créditos mensais expiram / 14. recargas continuam */
await admin("update public.studio_credit_lots set remaining = 15 where shop_id = $1 and kind = 'monthly'", [P.id]);
const tP = await server("public.studio_topup_create($1, 'basico')", [U.donaPaga]);
await server("public.studio_topup_paid($1, 'pay_p1', 30)", [tP.id]);
check("plano pago: 15 mensais + 5 de recarga", (await as(U.donaPaga, "public.studio_overview()")).balance.total === 20);
const jP = job(P.id);
await start(U.donaPaga, jP);
const used = (await admin("select l.kind from public.studio_jobs j join public.studio_credit_lots l on l.id = j.lot_id where j.id = $1", [jP.id]))[0];
check("gasta primeiro o mensal (vence antes)", used.kind === "monthly");
await admin("update public.studio_credit_lots set expires_at = now() - interval '1 second' where shop_id = $1 and kind = 'monthly'", [P.id]);
await admin("update public.shops set current_period_end = now() - interval '1 second' where id = $1", [P.id]);
let bP = (await as(U.donaPaga, "public.studio_overview()"))?.balance;
check("13. mensal vencido sai do saldo", bP && bP.monthly === 0, JSON.stringify(bP));
check("14. recarga continua disponível", bP && bP.topup === 5);
await admin("update public.shops set current_period_end = now() + interval '1 month' where id = $1", [P.id]);
bP = (await as(U.donaPaga, "public.studio_overview()")).balance;
check("novo ciclo pago: nova franquia de 15", bP.monthly === 15 && bP.topup === 5, JSON.stringify(bP));

/* 15. Usuário sem permissão não compra, não administra e não altera saldo */
check("15. site não chama as funções do servidor", err(await as(U.dona, "public.studio_start_job($1, $2, 'art', 'x', 'a/b/c.png', 'image/png', 100, 100, 10)", [U.dona, randomUUID()]), "permission denied"));
check("15. site não credita recarga", err(await as(U.dona, "public.studio_topup_paid($1, 'pay', 30)", [t2.id]), "permission denied"));
check("15. gráfica não usa o painel dos sócios", err(await as(U.dona, "public.studio_admin_overview()"), "forbidden"));
check("15. gráfica não dá crédito a si mesma", err(await as(U.dona, "public.studio_admin_adjust($1, 50, 'quero mais', null)", [A.id]), "forbidden"));
check("15. gráfica não lê tabelas do Studio", err(await as(U.dona, "(select count(*) from public.studio_credit_lots)"), "permission denied"));
check("15. funcionário não vê consumo e compras", err(await as(U.equipe, "public.studio_usage()"), "not_owner"));
check("dona vê consumo por pessoa", (await as(U.dona, "public.studio_usage()")).by_user.length === 2);
check("histórico não pode ser alterado", /append_only/.test(await admin("update public.studio_credit_moves set amount = 99").then(() => "", (e) => e.message)));
check("histórico não pode ser apagado", /append_only/.test(await admin("delete from public.studio_credit_moves").then(() => "", (e) => e.message)));

/* Outra gráfica não vê nem mexe nas reconstruções */
check("outra gráfica não abre a tarefa", err(await as(U.outra, "public.studio_job($1)", [j1.id]), "not_found"));
check("outra gráfica não reconstrói com pasta alheia", err(await start(U.outra, { id: randomUUID(), input: `${A.id}/${randomUUID()}/e.png` }), "invalid_input"));
check("outra gráfica não reaproveita id de tarefa alheia", err(await start(U.outra, { id: j1.id, input: `${B.id}/${j1.id}/e.png` }), "not_found"));
check("outra gráfica não salva camadas alheias", err(await as(U.outra, "public.studio_save_document($1, '{\"layers\":[]}'::jsonb, 0)", [j1.id]), "not_found"));

/* Camadas: salvar com controle de revisão */
const doc = { width: 1200, height: 1600, layers: [{ id: "t1", type: "text", text: "80" }] };
check("salva as camadas", (await as(U.dona, "public.studio_save_document($1, $2::jsonb, 0)", [j1.id, JSON.stringify(doc)])) === 1);
check("revisão velha não sobrescreve", err(await as(U.equipe, "public.studio_save_document($1, $2::jsonb, 0)", [j1.id, JSON.stringify(doc)]), "stale_document"));
check("documento volta igual", (await as(U.dona, "public.studio_job($1)", [j1.id])).document.layers[0].text === "80");

/* Painel dos sócios */
const adm = await as(U.socio, "public.studio_admin_overview()");
check("sócio vê empresas, custos e receita", adm.shops.length >= 4 && Number(adm.revenue.total) === 60 && adm.recent_jobs.length > 0, JSON.stringify(adm.revenue));
check("ajuste exige justificativa", err(await as(U.socio, "public.studio_admin_adjust($1, 3, '', null)", [A.id]), "reason_required"));
const adj = await as(U.socio, "public.studio_admin_adjust($1, 3, 'Cortesia de lançamento', 30)", [A.id]);
check("sócio dá créditos promocionais", adj.promo === 3 && adj.total === 8, JSON.stringify(adj));
const adj2 = await as(U.socio, "public.studio_admin_adjust($1, -2, 'Correção de saldo', null)", [A.id]);
check("sócio corrige saldo para baixo", adj2.total === 6, JSON.stringify(adj2));
check("correção não deixa negativo", err(await as(U.socio, "public.studio_admin_adjust($1, -99, 'Correção grande', null)", [A.id]), "insufficient_balance"));
await as(U.socio, "public.studio_admin_suspend($1, true, 'Uso abusivo')", [A.id]);
check("gráfica suspensa não reconstrói", err(await start(U.dona, job(A.id)), "studio_suspended"));
await as(U.socio, "public.studio_admin_suspend($1, false, 'Conversamos')", [A.id]);
check("liberada volta a reconstruir", (await start(U.dona, job(A.id))).status === "queued");
const cfg = await as(U.socio, "public.studio_admin_config($1::jsonb, 'Novo preço de teste')", [JSON.stringify({ monthly_credits: 20, packs: [{ id: "basico", name: "Pacote básico", credits: 5, price: 35 }] })]);
check("sócio muda franquia e preço", cfg.monthly_credits === 20 && cfg.packs[0].price === 35);
check("campo desconhecido recusado", err(await as(U.socio, "public.studio_admin_config('{\"x\":1}'::jsonb, 'teste xx')"), "invalid_field"));
const audit = await admin("select action from public.studio_audit order by id");
check("toda ação dos sócios fica registrada", audit.map((a) => a.action).join(",") === "ajuste_saldo,ajuste_saldo,suspender,liberar,config", audit.map((a) => a.action).join(","));

/* Limites de custo */
await as(U.socio, "public.studio_admin_config('{\"daily_budget_usd\":0}'::jsonb, 'Orçamento zerado')");
check("orçamento diário estourado bloqueia", err(await start(U.donaPaga, job(P.id)), "budget_exceeded"));
await as(U.socio, "public.studio_admin_config('{\"daily_budget_usd\":10,\"max_running_per_shop\":1}'::jsonb, 'Limite de fila')");
check("limite de tarefas ao mesmo tempo", err(await start(U.dona, job(A.id)), "too_many_running"));

console.log(`\n${passed} verificações do Studio passaram, ${failures.length} falharam.`);
if (failures.length) {
  failures.forEach((f) => console.log(`  FALHOU: ${f}`));
  process.exit(1);
}
