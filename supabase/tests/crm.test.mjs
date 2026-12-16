/* eslint-env node */
// Testes do CRM dos administradores e do registro de eventos (seção 11 do setup.sql).
// Postgres local em memória (PGlite). Não toca no Supabase de verdade.   Uso: npm run test:crm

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
async function as(user, sql, params = [], ip = "10.0.0.9") {
  try {
    return (await runAs(db, user, sql, params, { "x-forwarded-for": ip })).rows;
  } catch (error) {
    return { error: error.message };
  }
}
const rpc = async (user, call, params = [], ip) => {
  const rows = await as(user, `select ${call} as r`, params, ip);
  return rows.error ? rows : rows[0].r;
};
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
const denied = (out) => /permission denied/.test(out?.error || "");
const forbidden = (out) => /forbidden/.test(out?.error || "");
const log = (user, visitor, events, ctx = {}, ip) =>
  rpc(user, "public.log_events($1, $2, $3::jsonb, $4::jsonb)", [visitor, "sessao0001", JSON.stringify(events), JSON.stringify(ctx)], ip);

const U = {
  socio: "11111111-1111-4111-8111-111111111111",
  socioSemConfirmar: "22222222-2222-4222-8222-222222222222",
  lead: "33333333-3333-4333-8333-333333333333",
  curioso: "44444444-4444-4444-8444-444444444444",
  outraGrafica: "55555555-5555-4555-8555-555555555555",
};
await admin("insert into public.platform_admins (email, name) values ('socio2@aval.com', 'Sócio 2') on conflict do nothing");
await admin(
  `insert into auth.users (id, email, email_confirmed_at) values
   ($1, 'contatoavaloficial@gmail.com', now()), ($2, 'socio2@aval.com', null),
   ($3, 'maria.grafica@gmail.com', now()), ($4, 'curioso@exemplo.com', now()), ($5, 'dona@outra.com', now())`,
  Object.values(U),
);

/* 1. Quem pode ver o CRM */
check("sócio é administrador", (await rpc(U.socio, "public.crm_is_admin()")) === true);
check("e-mail de sócio sem confirmar não é administrador", (await rpc(U.socioSemConfirmar, "public.crm_is_admin()")) === false);
check("conta comum não é administradora", (await rpc(U.curioso, "public.crm_is_admin()")) === false);
check("visitante anônimo não pergunta", denied(await rpc(null, "public.crm_is_admin()")));
for (const call of ["public.crm_contacts()", "public.crm_overview(30)", "public.crm_contact('x@y.com')",
  "public.crm_add_note('x@y.com', 'oi')", "public.crm_delete_note(1)", "public.crm_save_contact('x@y.com', null, null, '{}')"]) {
  check(`conta comum recebe "forbidden" em ${call}`, forbidden(await rpc(U.curioso, call)), JSON.stringify(await rpc(U.curioso, call)));
  check(`sócio sem e-mail confirmado recebe "forbidden" em ${call}`, forbidden(await rpc(U.socioSemConfirmar, call)));
  check(`anônimo não chama ${call}`, denied(await rpc(null, call)));
}
for (const table of ["app_events", "app_visitors", "crm_contacts", "crm_notes", "platform_admins"]) {
  check(`site não lê ${table} (anônimo)`, denied(await as(null, `select * from public.${table}`)));
  check(`site não lê ${table} (logado)`, denied(await as(U.socio, `select * from public.${table}`)));
  check(`site não escreve em ${table}`, denied(await as(U.socio, `insert into public.${table} default values`)));
}
check("ninguém do site se promove a sócio", denied(await as(U.curioso, "insert into public.platform_admins (email) values ('curioso@exemplo.com')")));
check("site não liga visitante a e-mail", denied(await rpc(null, "public.crm_link_visitor('abcdefghijkl1234', 'a@b.com')")));
check("conta logada não liga visitante a e-mail", denied(await rpc(U.curioso, "public.crm_link_visitor('abcdefghijkl1234', 'a@b.com')")));
check("site não apaga eventos", denied(await rpc(U.socio, "public.crm_purge_events(30)")));
check("funções internas fechadas", denied(await rpc(U.socio, "public._crm_rows()")) && denied(await rpc(U.socio, "public._require_admin()")));

/* 2. Registro de eventos */
const V1 = "visitante0000000000001";
const n1 = await log(null, V1, [
  { n: "page.view", p: "#/" },
  { n: "page.view", p: "#/teste?email=fulano@x.com" },
  { n: "ui.click", p: "#/teste", d: { label: "Testar grátis" } },
  { n: "DROP TABLE", p: "#/" },
  { n: "ui.click", p: "javascript:alert(1)" },
  { n: "big.props", p: "#/", d: { x: "y".repeat(900) } },
  { n: "trial.view", p: "#/teste", ago: 5000 },
], { utm_source: "facebook", utm_medium: "paid", utm_campaign: "AVAL | Leads", utm_content: "video-1", fbclid: "true", device: "mobile", landing: "/?utm_source=facebook&fbclid=abc", ref: "instagram.com" });
check("eventos válidos gravados, nome inválido descartado", n1 === 6, String(n1));
const evs = await admin("select name, path, props from public.app_events where visitor = $1 order by id", [V1]);
check("nada depois de '?' é gravado na rota", evs.every((e) => !String(e.path || "").includes("?")) && evs[1].path === "#/teste", JSON.stringify(evs.map((e) => e.path)));
check("rota estranha vira vazia", evs.find((e) => e.name === "ui.click" && e.path === null) !== undefined);
check("dados grandes demais são descartados", JSON.stringify(evs.find((e) => e.name === "big.props").props) === "{}");
const vis = (await admin("select * from public.app_visitors where visitor = $1", [V1]))[0];
check("origem do anúncio guardada", vis.utm_source === "facebook" && vis.utm_campaign === "AVAL | Leads" && vis.fbclid === true && vis.device === "mobile");
check("página de entrada sem parâmetros", vis.landing === "/", vis.landing);
await log(null, V1, [{ n: "page.view", p: "#/" }], { utm_source: "google" });
check("primeira origem não é trocada por visita seguinte", (await admin("select utm_source from public.app_visitors where visitor = $1", [V1]))[0].utm_source === "facebook");
check("visitante inválido é recusado", /invalid_visitor/.test((await log(null, "X", [{ n: "page.view" }])).error || ""));
check("lista vazia é recusada", /invalid_events/.test((await log(null, V1, [])).error || ""));
check("mais de 40 eventos por envio é recusado", /invalid_events/.test((await log(null, V1, Array.from({ length: 41 }, () => ({ n: "page.view" })))).error || ""));
check("evento anônimo não tem conta nem gráfica", (await admin("select count(*)::int n from public.app_events where visitor = $1 and (user_id is not null or shop_id is not null)", [V1]))[0].n === 0);
await admin("insert into public.rate_limits (key, window_start, hits) values ('ev:6.6.6.6', now(), 2000) on conflict (key) do update set hits = 2000, window_start = now()");
check("excesso de envios da mesma conexão é descartado em silêncio", (await log(null, "visitanteabusivo01", [{ n: "page.view" }], {}, "6.6.6.6")) === 0);

/* 3. Jornada de um lead: anúncio → teste → entrou → usou → pagamento */
const trial = await server("public.trial_start('maria.grafica@gmail.com', 'Gráfica da Maria', 'Maria Souza', '5585999990000', '1.2.3.4')");
check("teste grátis criado", Boolean(trial?.shop), JSON.stringify(trial));
check("servidor liga visitante ao e-mail do lead", !(await server("public.crm_link_visitor($1, 'maria.grafica@gmail.com', 'Maria Souza', '5585999990000', true)", [V1]))?.error);

let contacts = await rpc(U.socio, "public.crm_contacts()");
const maria = () => contacts.find((c) => c.key === "mariagrafica@gmail.com");
check("lead aparece no CRM", Boolean(maria()), JSON.stringify(contacts));
check("lead com nome, WhatsApp e origem", maria()?.name === "Maria Souza" && maria()?.whatsapp === "5585999990000" && maria()?.source === "facebook" && maria()?.campaign === "AVAL | Leads" && maria()?.ad === "video-1", JSON.stringify(maria()));
check("lead que não entrou fica em 'cadastrou'", maria()?.stage === "cadastrou", maria()?.stage);
check("CRM não expõe ids internos", maria() && !("user_id" in maria()) && !("shop_id" in maria()));

const shop = await rpc(U.lead, "public.join_shop()");
check("lead entra na gráfica do teste", Boolean(shop?.id), JSON.stringify(shop));
contacts = await rpc(U.socio, "public.crm_contacts()");
check("depois do código fica em 'entrou'", maria()?.stage === "entrou" && maria()?.member === true, maria()?.stage);

const V2 = "visitantecelularmaria2"; // entrou por outro aparelho: liga pela conta
await log(U.lead, V2, [
  { n: "page.view", p: "#/" }, { n: "editor.model", p: "#/", d: { style: "polo" } }, { n: "editor.art", p: "#/", d: { parts: 1 } },
  { n: "editor.color", p: "#/" }, { n: "order.sent", p: "#/", d: { version: 1 } },
]);
const ev2 = await admin("select user_id, shop_id from public.app_events where visitor = $1 limit 1", [V2]);
check("evento logado leva conta e gráfica", ev2[0]?.user_id === U.lead && ev2[0]?.shop_id === shop.id);
contacts = await rpc(U.socio, "public.crm_contacts()");
check("usou o editor: 'usando'", maria()?.stage === "usando" && maria()?.editor_actions === 4, `${maria()?.stage} ${maria()?.editor_actions}`);
check("as visitas dos dois aparelhos contam", maria()?.sessions >= 1 && maria()?.events === 12, String(maria()?.events));

await log(U.lead, V2, [{ n: "page.view", p: "#/pagar" }, { n: "checkout.view", p: "#/pagar" }]);
contacts = await rpc(U.socio, "public.crm_contacts()");
check("abriu o pagamento: 'checkout'", maria()?.stage === "checkout", maria()?.stage);

const signup = await server("public.signup_start('maria.grafica@gmail.com', 'Gráfica da Maria', 'Maria Souza', '5585999990000', '12345678901', '1.2.3.4', 'essencial', 'monthly')");
check("cadastro pago começou", !signup?.error, JSON.stringify(signup));
contacts = await rpc(U.socio, "public.crm_contacts()");
check("gerou cobrança e não pagou: 'tentou_pagar'", maria()?.stage === "tentou_pagar" && maria()?.pay_attempts === 1, maria()?.stage);
check("pontuação cresce com o uso", maria()?.score >= 60 && maria()?.score < 100, String(maria()?.score));

/* 3b. Teste pedido e nunca usado: some do banco em 24 h, mas o lead continua no CRM */
await server("public.trial_start('sumiu@gmail.com', 'Gráfica Sumida', 'Zé', '5511988887777', '1.2.3.5')");
await server("public.crm_link_visitor('visitantesumido000001', 'sumiu@gmail.com', 'Zé', '+55 (11) 98888-7777', true)");
await admin("update public.shops set created_at = now() - interval '2 days' where owner_email = 'sumiu@gmail.com'");
check("teste sem uso apagado pela rotina", (await server("public.purge_unverified_trials(24)")) === 1);
contacts = await rpc(U.socio, "public.crm_contacts()");
const sumiu = contacts.find((c) => c.key === "sumiu@gmail.com");
check("lead do teste apagado continua no CRM como 'cadastrou', com WhatsApp e e-mail", sumiu?.stage === "cadastrou" && sumiu.whatsapp === "5511988887777" && sumiu.name === "Zé" && sumiu.email === "sumiu@gmail.com", JSON.stringify(sumiu));
await admin("update public.crm_contacts set trial_at = now() - interval '3 days', updated_at = now() - interval '3 days' where key = 'sumiu@gmail.com'");
await rpc(U.socio, "public.crm_save_contact('sumiu@gmail.com', null, null, array['ligar'])");
const sumiuDepois = (await rpc(U.socio, "public.crm_contacts()")).find((c) => c.key === "sumiu@gmail.com");
check("editar o contato não muda a data de cadastro (não vira lead novo)", Date.now() - new Date(sumiuDepois?.signed_up).getTime() > 2 * 86400000, sumiuDepois?.signed_up);

/* 4. Quem criou conta pelo "Entrar" sem pedir teste */
const curioso = contacts.find((c) => c.key === "curioso@exemplo.com");
check("conta sem teste aparece como 'sem_teste'", curioso?.stage === "sem_teste", curioso?.stage);
check("conta dos sócios fica como 'interno'", contacts.find((c) => c.key === "contatoavaloficial@gmail.com")?.stage === "interno");

/* 5. Ficha do contato */
const ficha = await rpc(U.socio, "public.crm_contact('mariagrafica@gmail.com')");
const whats = (ficha?.timeline || []).map((t) => t.what);
check("linha do tempo tem cadastro, entrada, uso e pagamento",
  ["trial.claimed", "shop.joined", "editor.art", "order.sent", "checkout.view", "checkout.started", "account.code_ok"].every((w) => whats.includes(w)),
  whats.join(","));
check("linha do tempo do mais novo para o mais velho", ficha.timeline.every((t, i, a) => i === 0 || new Date(a[i - 1].at) >= new Date(t.at)));
check("ficha mostra os aparelhos e a origem", ficha.visitors.length === 2 && ficha.visitors.some((v) => v.utm_campaign === "AVAL | Leads"));
check("contato inexistente", /not_found/.test((await rpc(U.socio, "public.crm_contact('nada@nada.com')")).error || ""));

/* 6. Notas, etapa à mão e etiquetas */
const note = await rpc(U.socio, "public.crm_add_note('mariagrafica@gmail.com', 'Liguei, pediu desconto')");
check("nota gravada com autor", note?.author === "contatoavaloficial@gmail.com" && note.body === "Liguei, pediu desconto");
check("nota vazia recusada", /invalid_note/.test((await rpc(U.socio, "public.crm_add_note('mariagrafica@gmail.com', '   ')")).error || ""));
check("etapa inexistente recusada", /invalid_stage/.test((await rpc(U.socio, "public.crm_save_contact('mariagrafica@gmail.com', 'xpto', null, '{}')")).error || ""));
check("salva etapa, nome e etiquetas", !(await rpc(U.socio, "public.crm_save_contact('mariagrafica@gmail.com', 'perdido', 'Maria S.', array['quente', 'quente', ' pix '])"))?.error);
contacts = await rpc(U.socio, "public.crm_contacts()");
check("etapa à mão vale, automática continua visível", maria()?.stage === "perdido" && maria()?.stage_auto === "tentou_pagar");
check("etiquetas sem repetição", JSON.stringify([...maria().tags].sort()) === JSON.stringify(["pix", "quente"]), JSON.stringify(maria()?.tags));
await rpc(U.socio, "public.crm_save_contact('mariagrafica@gmail.com', null, 'Maria S.', '{}')");
contacts = await rpc(U.socio, "public.crm_contacts()");
check("etapa vazia volta para a automática", maria()?.stage === "tentou_pagar");
check("nota apagada", !(await rpc(U.socio, `public.crm_delete_note(${note.id})`))?.error
  && (await rpc(U.socio, "public.crm_contact('mariagrafica@gmail.com')")).notes.length === 0);

/* 7. Visão geral */
const SOCIO_V = "visitantedosocio000001";
await log(U.socio, SOCIO_V, [{ n: "page.view", p: "#/crm" }]);
const ov = await rpc(U.socio, "public.crm_overview(30)");
check("funil do período", ov?.funnel?.leads === 4 && ov.funnel.trials === 2 && ov.funnel.no_trial === 2 && ov.funnel.entered === 1
  && ov.funnel.used === 1 && ov.funnel.tried_pay === 1 && ov.funnel.paid === 0, JSON.stringify(ov?.funnel));
check("visitas dos sócios ficam fora do funil", ov.funnel.visitors === 2, String(ov.funnel.visitors));
check("origem facebook com 1 lead", ov.sources.some((s) => s.source === "facebook" && s.leads === 1), JSON.stringify(ov.sources));
check("campanha e anúncio listados", ov.campaigns.some((c) => c.campaign === "AVAL | Leads" && c.ad === "video-1"));
check("cliques por rótulo", ov.clicks.some((c) => c.label === "Testar grátis"));
check("dia a dia preenchido", Array.isArray(ov.daily) && ov.daily.length >= 30);
check("telas mais vistas", ov.pages.some((p) => p.path === "#/teste"));

/* 7b. Tarefas de hoje, contatos registrados, avisos e resumo diário */
for (const call of ["public.crm_tasks()"]) {
  check(`conta comum recebe "forbidden" em ${call}`, forbidden(await rpc(U.curioso, call)));
}
for (const call of ["public.crm_log_contact('a@b.com', 'email', 'x')", "public.crm_alert('a@b.com')", "public.crm_digest()", "public._crm_tasks()", "public.crm_digest_claim()"]) {
  check(`site não chama ${call} (logado)`, denied(await rpc(U.socio, call)));
  check(`site não chama ${call} (anônimo)`, denied(await rpc(null, call)));
}
await admin("update auth.users set created_at = now() - interval '1 day'");
await admin("update public.trial_claims set created_at = now() - interval '1 day'");
await admin("update public.crm_contacts set updated_at = now() - interval '1 day'");
let tasks = await rpc(U.socio, "public.crm_tasks()");
check("tarefas em ordem de prioridade", Array.isArray(tasks) && tasks[0]?.key === "mariagrafica@gmail.com" && tasks[0].reason === "Tentou pagar e não concluiu", JSON.stringify(tasks?.map((x) => [x.key, x.priority])));
check("quem criou conta sem teste está nas tarefas", tasks.some((x) => x.key === "curioso@exemplo.com" && x.priority === 6));
check("contas internas fora das tarefas", !tasks.some((x) => x.key === "contatoavaloficial@gmail.com"));
const wa = await rpc(U.socio, "public.crm_add_note('mariagrafica@gmail.com', 'Chamou no WhatsApp', 'whatsapp')");
check("contato pelo WhatsApp registrado", wa?.kind === "whatsapp");
check("tipo de anotação inválido recusado", /invalid_kind/.test((await rpc(U.socio, "public.crm_add_note('mariagrafica@gmail.com', 'x', 'sms')")).error || ""));
tasks = await rpc(U.socio, "public.crm_tasks()");
check("depois do contato sai das tarefas por 24 h", !tasks.some((x) => x.key === "mariagrafica@gmail.com"));
contacts = await rpc(U.socio, "public.crm_contacts()");
check("contato mostra último contato e quantidade", Boolean(maria()?.last_contact) && maria()?.contacts === 1, JSON.stringify([maria()?.last_contact, maria()?.contacts]));
await admin("update public.crm_notes set at = now() - interval '25 hours' where kind = 'whatsapp'");
check("volta para as tarefas depois de 24 h", (await rpc(U.socio, "public.crm_tasks()")).some((x) => x.key === "mariagrafica@gmail.com"));
check("automação registra contato pelo servidor", typeof (await server("public.crm_log_contact('Curioso@Exemplo.com', 'email', 'Boas-vindas enviadas')")) === "number");
check("canal inválido recusado", /invalid_kind/.test((await server("public.crm_log_contact('curioso@exemplo.com', 'sms', 'x')")).error || ""));
tasks = await rpc(U.socio, "public.crm_tasks()");
check("contato registrado pela automação também tira das tarefas", !tasks.some((x) => x.key === "curioso@exemplo.com"));
const ficha2 = await rpc(U.socio, "public.crm_contact('curioso@exemplo.com')");
check("ficha mostra o contato automático", ficha2.notes.some((n) => n.kind === "email" && n.author === "automático"));
const alert = await server("public.crm_alert('maria.grafica@gmail.com')");
check("aviso traz sócios e o lead com origem", alert?.admins?.includes("contatoavaloficial@gmail.com") && alert.contact?.name === "Maria S." && alert.contact.source === "facebook", JSON.stringify(alert));
check("aviso de conta interna vem vazio", (await server("public.crm_alert('contatoavaloficial@gmail.com')"))?.contact === null);
const digest = await server("public.crm_digest()");
check("resumo diário sai uma vez por dia", (await server("public.crm_digest_claim()")) === true && (await server("public.crm_digest_claim()")) === false);
check("resumo diário com números e tarefas", digest?.admins?.length === 3 && Array.isArray(digest.tasks) && digest.tasks.length >= 1 && typeof digest.leads_24h === "number", JSON.stringify(digest));

/* 8. Uma gráfica não enxerga nada do CRM de outra (nem do próprio) */
check("gráfica não lê eventos nem pelo CRM", forbidden(await rpc(U.lead, "public.crm_contacts()")));

/* 9. Limpeza */
await admin("update public.app_events set at = now() - interval '400 days' where visitor = $1", [V1]);
check("rotina apaga eventos antigos", (await server("public.crm_purge_events(365)")) >= 1);

console.log(`\n${passed} verificações do CRM passaram, ${failures.length} falharam.`);
if (failures.length) {
  failures.forEach((f) => console.log(`  FALHOU: ${f}`));
  process.exit(1);
}
