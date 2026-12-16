/* eslint-env node */
// Jornada do teste grátis: boas-vindas na 1ª entrada, dia 1, fim do teste e teste acabado, e o
// relatório de ativação (1º link em 24 h). Usa as rotas /api de verdade com o banco local (PGlite)
// e o e-mail (Resend) simulado.   Uso: npm run test:jornada (também roda no npm run test:db)

import { createLocalDb, runAs } from "./base-local.mjs";

Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
  SUPABASE_URL: "https://db.local",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  ASAAS_API_KEY: "asaas-key",
  ASAAS_WEBHOOK_TOKEN: "segredo-do-webhook",
  SITE_URL: "https://aval.test",
  RESEND_API_KEY: "re_teste",
  EMAIL_FROM: "Aval <avisos@aval.test>",
  CRON_SECRET: "segredo-cron",
  CRM_ALERTS: "off",
});

const db = await createLocalDb();
await db.exec("grant usage on schema public, auth to service_role");
const mails = [];
let mailDown = false;

const USERS = {
  "token-da-bia": { id: "b1b1b1b1-0000-4000-8000-000000000001", email: "bia@malharia.com" },
  "token-do-caio": { id: "c2c2c2c2-0000-4000-8000-000000000002", email: "caio@estampa.com" },
  "token-da-equipe": { id: "e3e3e3e3-0000-4000-8000-000000000003", email: "equipe@malharia.com" },
  "token-sem-loja": { id: "f4f4f4f4-0000-4000-8000-000000000004", email: "solto@gmail.com" },
};

const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  const body = options.body ? JSON.parse(options.body) : null;
  const rpcMatch = url.match(/\/rest\/v1\/rpc\/(\w+)$/);
  if (rpcMatch) {
    if (options.headers.apikey !== "service-key") return reply(401, { message: "bad key" });
    const keys = Object.keys(body);
    try {
      // chave service_role: sem usuário logado (auth.uid() vazio), como no Supabase
      await db.query("select set_config('request.jwt.claims', '', false)");
      await db.exec("set role service_role");
      const args = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
      const rows = (await db.query(`select public.${rpcMatch[1]}(${args}) as r`, keys.map((key) => body[key]))).rows;
      return reply(200, rows[0].r);
    } catch (error) {
      return reply(400, { message: error.message });
    } finally {
      await db.exec("reset role");
    }
  }
  if (url === "https://api.resend.com/emails") {
    if (mailDown) return reply(500, {});
    mails.push({ ...body, key: options.headers["Idempotency-Key"] });
    return reply(200, { id: `m${mails.length}` });
  }
  if (url.includes("/auth/v1/otp")) return reply(200, {});
  if (url.endsWith("/auth/v1/user")) {
    const user = USERS[(options.headers.Authorization || "").replace("Bearer ", "")];
    return user ? reply(200, user) : reply(401, {});
  }
  return reply(404, {});
};

const { default: teste } = await import("../../api/teste.js");
const { default: conta } = await import("../../api/conta.js");
const { default: cobranca } = await import("../../api/cobranca.js");
const { brWhen, trialMail } = await import("../../api/_jornada.js");

let ip = 0;
function call(handler, { method = "POST", body = {}, headers = {} } = {}) {
  ip += 1;
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(data) {
        resolve({ status: this.statusCode, body: JSON.parse(data) });
      },
    };
    handler({ method, body, url: "/", headers: { "x-real-ip": `10.1.0.${ip}`, ...headers } }, res);
  });
}

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

const to = (email) => mails.filter((m) => m.to.includes(email));
const daily = () => call(cobranca, { method: "GET", headers: { authorization: "Bearer segredo-cron" } });
const welcome = (token) => call(conta, { body: { action: "boas_vindas" }, headers: { authorization: `Bearer ${token}` } });
const shopOf = async (email) => (await db.query("select * from public.shops where owner_email = $1", [email])).rows[0];
const notes = async (email) => (await db.query("select kind, body, author from public.crm_notes where key = public._email_key($1) order by id", [email])).rows;

/** Cadastro do teste pelo site + conta confirmada + 1ª entrada (join_shop), como na vida real. */
async function startTrial(token, shopName, whatsapp) {
  const user = USERS[token];
  const res = await call(teste, { body: { shopName, ownerName: "Dona", email: user.email, whatsapp, terms: true } });
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [user.id, user.email]);
  const shop = (await runAs(db, user.id, "select public.join_shop() as r")).rows[0].r;
  return { res, shop };
}

/* 1. Boas-vindas na 1ª entrada: uma vez só, só para a dona do teste */
const bia = await startTrial("token-da-bia", "Malharia da Bia", "5585981110001");
check("teste começa e a dona entra no teste", bia.res.body.ok === true && bia.shop?.billing?.status === "trialing" && bia.shop.role === "owner", JSON.stringify(bia));
let r = await welcome("token-da-bia");
let m = to("bia@malharia.com").at(-1);
check("1ª entrada manda as boas-vindas", r.status === 200 && r.body.sent === true && to("bia@malharia.com").length === 1, JSON.stringify(r.body));
check("boas-vindas: assunto e 3 passos", /boas-vindas/.test(m.subject) && /1\. Escolha o modelo/.test(m.text) && /2\. Toque em Enviar/.test(m.text) && /3\. O cliente vê a camisa em 3D/.test(m.text), m.text);
check("boas-vindas: diz até quando vai o teste (dia da semana e hora de Brasília)", m.text.includes(brWhen((await shopOf("bia@malharia.com")).current_period_end)) && /, às \d{2}h/.test(m.text), m.text);
check("boas-vindas: botão abre a entrada do site e dúvidas por resposta ao e-mail (sem WhatsApp no teste)", m.html.includes("Montar meu 1º mockup") && m.html.includes('href="https://aval.test/#/entrar"') && /responder este e-mail/.test(m.text) && !/WhatsApp da Aval/.test(m.text), m.html.slice(0, 200));
check("boas-vindas: chave contra e-mail repetido no Resend", m.key === `jornada-welcome-${bia.shop.id}`, m.key);
let n = await notes("bia@malharia.com");
check("boas-vindas fica anotada no CRM como anotação (não tira das tarefas)", n.length === 1 && n[0].kind === "note" && n[0].author === "automático" && /boas-vindas/.test(n[0].body), JSON.stringify(n));
r = await welcome("token-da-bia");
check("entrar de novo não manda outra vez", r.body.sent === false && to("bia@malharia.com").length === 1, JSON.stringify(r.body));
check("sem login é recusado", (await welcome("token-falso")).status === 401);
await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [USERS["token-sem-loja"].id, USERS["token-sem-loja"].email]);
r = await welcome("token-sem-loja");
check("conta sem gráfica não recebe nada", r.status === 200 && r.body.sent === false && to("solto@gmail.com").length === 0);
// alguém da equipe (não é a dona) entrando no teste
await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [USERS["token-da-equipe"].id, USERS["token-da-equipe"].email]);
await db.query("insert into public.shop_members (user_id, shop_id, role) values ($1, $2, 'staff')", [USERS["token-da-equipe"].id, bia.shop.id]);
r = await welcome("token-da-equipe");
check("equipe da gráfica não recebe boas-vindas", r.body.sent === false && to("equipe@malharia.com").length === 0);

/* 2. Rotina diária: nada antes de 16 h; depois, dia 1 com o texto de quem ainda não mandou link */
let d = await daily();
check("rotina no mesmo dia não manda nada para quem acabou de entrar", d.status === 200 && d.body.journey === 0 && to("bia@malharia.com").length === 1, JSON.stringify(d.body));
await db.query("update public.shop_members set created_at = now() - interval '20 hours' where user_id = $1", [USERS["token-da-bia"].id]);
d = await daily();
m = to("bia@malharia.com").at(-1);
check("dia 1: quem não mandou link recebe o passo a passo", d.body.journey === 1 && /falta só mandar o 1º link/.test(m.subject) && /Mande o link para o seu próprio WhatsApp/.test(m.text), `${JSON.stringify(d.body)} ${m.subject}`);
check("dia 1 fica anotado no CRM", (await notes("bia@malharia.com")).some((x) => /dia 1 do teste/.test(x.body)));
d = await daily();
check("rotina de novo não repete o dia 1", d.body.journey === 0 && to("bia@malharia.com").length === 2, JSON.stringify(d.body));

/* 3. O site não chamou as boas-vindas: a rotina manda (rede de segurança); depois o dia 1 de quem já mandou link */
const caio = await startTrial("token-do-caio", "Estampa do Caio", "5585981110002");
d = await daily();
m = to("caio@estampa.com").at(-1);
check("rotina manda as boas-vindas que o site não pediu", d.body.journey === 1 && /boas-vindas/.test(m?.subject), JSON.stringify(d.body));
await db.query("update public.shop_members set created_at = now() - interval '20 hours' where user_id = $1", [USERS["token-do-caio"].id]);
const orderId = "0a0a0a0a-0000-4000-8000-00000000000a";
await db.query("insert into public.orders (id, shop_id, project_name, client_name, token) values ($1, $2, 'Camisa time', 'Time do bairro', repeat('ab', 16))", [orderId, caio.shop.id]);
await db.query("insert into public.order_events (order_id, shop_id, version_number, type, actor) values ($1, $2, 1, 'link_sent', 'shop')", [orderId, caio.shop.id]);
d = await daily();
m = to("caio@estampa.com").at(-1);
check("dia 1: quem já mandou link recebe os próximos passos", /já recebeu o link/.test(m.subject) && /versão nova no mesmo link/.test(m.text) && m.html.includes("https://aval.test/#/aprovacoes"), m.subject);
check("e a boas-vindas não volta depois", to("caio@estampa.com").filter((x) => /boas-vindas/.test(x.subject)).length === 1);

/* 4. Fim do teste (últimas 24 h) com a oferta Fundador e teste acabado */
await db.query("update public.shops set current_period_end = now() + interval '10 hours' where id = $1", [bia.shop.id]);
d = await daily();
m = to("bia@malharia.com").at(-1);
check("últimas 24 h: aviso de fim do teste", /está acabando/.test(m.subject) && /Plano Fundador: R\$ 99/.test(m.text) && m.html.includes("https://aval.test/#/assinar"), m.subject);
check("fim do teste: links dos clientes seguem e suporte no WhatsApp só assinando", /não param de funcionar/.test(m.text) && /suporte direto no WhatsApp/.test(m.text), m.text);
const countBia = to("bia@malharia.com").length;
await db.query("update public.shops set current_period_end = now() - interval '1 hour' where id = $1", [bia.shop.id]);
d = await daily();
m = to("bia@malharia.com").at(-1);
check("acabou: e-mail de tudo guardado, só um", to("bia@malharia.com").length === countBia + 1 && /está tudo guardado/.test(m.subject) && /continuam abrindo/.test(m.text), m.subject);
d = await daily();
check("teste acabado não recebe mais nada", to("bia@malharia.com").length === countBia + 1, JSON.stringify(d.body));

/* 5. Teste que a rotina perdeu (acabou sem aviso de fim): só o "acabou", nunca um "termina" com data passada */
const ana = { id: "a5a5a5a5-0000-4000-8000-000000000005", email: "ana@silk.com" };
USERS["token-da-ana"] = ana;
await startTrial("token-da-ana", "Silk da Ana", "5585981110003");
await db.query("update public.shops set nurture_stage = 2, current_period_end = now() - interval '2 hours' where owner_email = 'ana@silk.com'");
await db.query("update public.shop_members set created_at = now() - interval '3 days' where user_id = $1", [ana.id]);
const anaBefore = to("ana@silk.com").length;
d = await daily();
check("teste acabado sem aviso: só o e-mail de acabou", to("ana@silk.com").length === anaBefore + 1 && /está tudo guardado/.test(to("ana@silk.com").at(-1).subject), to("ana@silk.com").map((x) => x.subject).join(" | "));

/* 6. Quem assinou, quem nunca entrou e teste acabado há muito tempo ficam de fora */
await db.query("update public.shops set status = 'active', plan = 'essencial' where id = $1", [caio.shop.id]);
await db.query("update public.shops set nurture_stage = 0 where id = $1", [caio.shop.id]);
const caioBefore = to("caio@estampa.com").length;
await call(teste, { body: { shopName: "Nunca Entrou", ownerName: "Zé", email: "ze@nunca.com", whatsapp: "5585981110004", terms: true } });
d = await daily();
check("assinante não recebe e-mails do teste", to("caio@estampa.com").length === caioBefore);
check("quem pediu o teste e nunca entrou não recebe a jornada", to("ze@nunca.com").length === 0);
await db.query("update public.shops set nurture_stage = 0, current_period_end = now() - interval '5 days' where owner_email = 'ana@silk.com'");
d = await daily();
check("teste acabado há mais de 3 dias não recebe nada", to("ana@silk.com").length === anaBefore + 1);

/* 7. Sem vaga no Fundador: e-mails não oferecem o que não existe */
check("textos sem Fundador quando acabaram as vagas", !/Fundador/.test(trialMail({ kind: "trial_end", name: "X", trial_end: new Date().toISOString(), fundador: false }).text) && /Fundador/.test(trialMail({ kind: "expired", name: "X", fundador: true }).text));
await db.query("update public.plans set max_subscribers = 0 where id = 'fundador'");
const due = (await db.query("select public.trial_nurture_due() as r")).rows[0].r;
check("rotina sabe que o Fundador fechou", due.fundador === false, JSON.stringify(due));
await db.query("update public.plans set max_subscribers = 20 where id = 'fundador'");

/* 8. E-mail fora do ar não quebra a rotina */
mailDown = true;
const eva = { id: "e6e6e6e6-0000-4000-8000-000000000006", email: "eva@print.com" };
USERS["token-da-eva"] = eva;
await startTrial("token-da-eva", "Eva Print", "5585981110005");
delete process.env.ASAAS_API_KEY; // boas-vindas não depende do Asaas
r = await welcome("token-da-eva");
process.env.ASAAS_API_KEY = "asaas-key";
mailDown = false;
check("e-mail fora do ar (e Asaas sem chave): entrada segue normal", r.status === 200 && r.body.sent === false, JSON.stringify(r.body));
check("sem e-mail saído, nada é anotado no CRM", (await notes("eva@print.com")).length === 0);

/* 9. Relatório de ativação (1º link em até 24 h) */
const rep = (await db.query("select public.activation_report(30) as r")).rows[0].r;
const row = (email) => rep.rows.find((x) => x.email === email);
check("relatório conta os testes que entraram", rep.trials >= 4 && row("caio@estampa.com") && row("bia@malharia.com") && !row("ze@nunca.com"), JSON.stringify(rep));
check("quem mandou link em até 24 h conta como ativado", row("caio@estampa.com").activated_24h === true && row("caio@estampa.com").hours_to_link >= 19 && row("caio@estampa.com").paying === true, JSON.stringify(row("caio@estampa.com")));
check("quem não mandou link não está ativado", row("bia@malharia.com").activated_24h === false && row("bia@malharia.com").first_link_at === null);
check("resumo: ativados, com link e pagantes", rep.activated_24h === 1 && rep.with_link === 1 && rep.paying === 1, JSON.stringify({ a: rep.activated_24h, l: rep.with_link, p: rep.paying }));
let forbidden = "";
try {
  await runAs(db, USERS["token-da-bia"].id, "select public.activation_report(30)");
} catch (error) {
  forbidden = error.message;
}
check("conta comum não vê o relatório", /forbidden/.test(forbidden), forbidden);
await db.query("insert into public.platform_admins (email) values ('caio@estampa.com') on conflict do nothing");
const asAdmin = (await runAs(db, USERS["token-do-caio"].id, "select public.activation_report(7) as r")).rows[0].r;
check("sócio vê o relatório", asAdmin.days === 7 && asAdmin.trials >= 4, JSON.stringify(asAdmin).slice(0, 120));
let anon = "";
try {
  await runAs(db, null, "select public.activation_report(30)");
} catch (error) {
  anon = error.message;
}
check("visitante sem login não chama o relatório", /permission denied/.test(anon), anon);
let closed = "";
try {
  await runAs(db, USERS["token-da-bia"].id, "select public.trial_nurture_due()");
} catch (error) {
  closed = error.message;
}
check("conta logada não dispara a rotina da jornada", /permission denied/.test(closed), closed);

console.log(`\n${passed} verificações da jornada do teste passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
