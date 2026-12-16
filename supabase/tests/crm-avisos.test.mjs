/* eslint-env node */
// Avisos por e-mail aos sócios (lead novo, cobrança gerada, pagamento) e resumo diário do CRM,
// pelas rotas /api de verdade, com o banco local (PGlite), Asaas e e-mail (Resend) simulados.
// Uso: npm run test:crm

import { createLocalDb } from "./base-local.mjs";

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
});

const db = await createLocalDb();
await db.exec("grant usage on schema public, auth to service_role");
const calls = [];
const mails = [];
let mailDown = false;

const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  const body = options.body ? JSON.parse(options.body) : null;
  calls.push({ url, body });
  const rpcMatch = url.match(/\/rest\/v1\/rpc\/(\w+)$/);
  if (rpcMatch) {
    if (options.headers.apikey !== "service-key") return reply(401, { message: "bad key" });
    const keys = Object.keys(body);
    try {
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
  if (url.includes("/v3/customers")) return reply(200, { id: "cus_9" });
  if (url.endsWith("/v3/subscriptions")) return reply(200, { id: "sub_9" });
  if (/\/v3\/subscriptions\/sub_9\/payments/.test(url)) {
    return reply(200, { data: [{ id: "pay_9", invoiceUrl: "https://asaas/i/9", value: 249, dueDate: "2026-12-05" }] });
  }
  if (url.endsWith("/v3/payments/pay_9/pixQrCode")) return reply(200, { encodedImage: "iVBORw0KGgo=", payload: "pix" });
  if (url.includes("/auth/v1/otp")) return reply(200, {});
  if (url.endsWith("/auth/v1/user")) return reply(401, {});
  return reply(404, {});
};

const { default: assinar } = await import("../../api/assinar.js");
const { default: webhook } = await import("../../api/asaas-webhook.js");
const { default: cobranca } = await import("../../api/cobranca.js");
const { default: teste } = await import("../../api/teste.js");

let ip = 0; // uma conexão por pedido (o teste grátis limita 3 por conexão por dia)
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
    handler({ method, body, url: "/", headers: { "x-real-ip": `10.0.0.${ip}`, ...headers } }, res);
  });
}

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}
const crmMails = () => mails.filter((m) => /^Aval CRM:/.test(m.subject));
const ADMINS = ["contatoavaloficial@gmail.com", "luckfrost.lk100@gmail.com"];

/* 1. Lead novo do anúncio: e-mail para os sócios com origem, WhatsApp pronto e link da ficha */
await db.query(`insert into public.app_visitors (visitor, utm_source, utm_campaign, utm_content, fbclid, device)
  values ('navegadordolucas00001', 'facebook', 'teste3dias', 'video-mockup', true, 'mobile')`);
const lead = { shopName: "Malharia Sol", ownerName: "Lucas Lima", email: "lucas.sol@gmail.com", whatsapp: "5585981112222", terms: true, visitor: "navegadordolucas00001" };
const ok = await call(teste, { body: lead });
check("teste grátis continua funcionando com o aviso", ok.status === 200 && ok.body.emailSent === true, JSON.stringify(ok));
let m = crmMails().at(-1);
check("sócios recebem aviso de lead novo", crmMails().length === 1 && /novo teste grátis/.test(m.subject) && /Lucas Lima/.test(m.subject), JSON.stringify(m?.subject));
check("aviso vai só para os sócios", JSON.stringify([...m.to].sort()) === JSON.stringify(ADMINS), JSON.stringify(m.to));
check("aviso traz gráfica, origem, campanha e anúncio", /Malharia Sol/.test(m.text) && /facebook · teste3dias · video-mockup/.test(m.text) && /celular/.test(m.text), m.text);
check("aviso traz WhatsApp formatado e link com mensagem pronta", /\(85\) 98111-2222/.test(m.text) && /https:\/\/wa\.me\/5585981112222\?text=Oi%2C%20Lucas!/.test(m.text), m.text);
check("aviso abre a ficha no CRM", m.text.includes("https://aval.test/#/crm?c=lucassol%40gmail.com") && m.html.includes("Abrir no CRM"), m.text);
check("aviso não leva nada do cliente final nem arte", !/\?p=|arte|pedido de/.test(m.text));

/* 2. Correção de e-mail (mesmo WhatsApp antes de entrar) não avisa de novo */
const fix = await call(teste, { body: { ...lead, email: "lucas.sol2@gmail.com" } });
check("correção de e-mail não gera outro aviso", fix.status === 200 && fix.body.emailChanged === true && crmMails().length === 1, JSON.stringify(fix.body));

/* 3. Conta de sócio pedindo teste (interno) não avisa */
await call(teste, { body: { ...lead, email: "luckfrost.lk100@gmail.com", whatsapp: "5585900001111", visitor: undefined } });
check("conta interna não gera aviso", crmMails().length === 1, String(crmMails().length));

/* 4. Desligado por variável e e-mail fora do ar: cadastro segue normal */
process.env.CRM_ALERTS = "off";
await call(teste, { body: { ...lead, email: "desligado@grafica.com", whatsapp: "5585900002222", visitor: undefined } });
check("CRM_ALERTS=off não manda aviso", crmMails().length === 1);
delete process.env.CRM_ALERTS;
mailDown = true;
const down = await call(teste, { body: { ...lead, email: "semail@grafica.com", whatsapp: "5585900003333", visitor: undefined } });
mailDown = false;
check("e-mail fora do ar não atrapalha o teste grátis", down.status === 200 && down.body.ok === true && crmMails().length === 1, JSON.stringify(down.body));

/* 5. Gerou cobrança: aviso de lead quente com plano e valor */
const form = { shopName: "Estamparia Norte", ownerName: "Rita", email: "rita@norte.com", whatsapp: "5591988887777", document: "52998224725", plan: "profissional", terms: true };
const signup = await call(assinar, { body: form });
m = crmMails().at(-1);
check("assinatura continua devolvendo o pagamento", signup.status === 200 && signup.body.payUrl === "https://asaas/i/9", JSON.stringify(signup.body));
check("sócios recebem aviso de cobrança gerada", crmMails().length === 2 && /começou a assinar/.test(m.subject) && /Plano: Profissional · R\$ 249,00/.test(m.text), m?.text);
check("aviso de cobrança não repete no Resend (chave por cobrança)", m.key === "crm-checkout-pay_9");

/* 6. Pagou: aviso de pagamento, e o aviso repetido do Asaas não manda de novo */
const hook = (body) => call(webhook, { body, headers: { "asaas-access-token": "segredo-do-webhook" } });
const paid = await hook({ id: "evt_1", event: "PAYMENT_CONFIRMED", payment: { id: "pay_9", subscription: "sub_9", value: 249, status: "CONFIRMED" } });
m = crmMails().at(-1);
check("pagamento ativa a conta", paid.body.action === "activated", JSON.stringify(paid.body));
check("sócios recebem aviso de pagamento", crmMails().length === 3 && /pagamento confirmado/.test(m.subject) && /Rita/.test(m.subject) && /R\$ 249,00/.test(m.text), m?.subject);
check("cliente recebe o e-mail de boas-vindas dele (separado)", mails.some((x) => x.to.includes("rita@norte.com") && /bem-vindo/.test(x.subject)));
await hook({ id: "evt_1", event: "PAYMENT_CONFIRMED", payment: { id: "pay_9", subscription: "sub_9", value: 249 } });
check("aviso repetido do Asaas não manda outro e-mail aos sócios", crmMails().length === 3);

/* 7. Resumo diário: uma vez por dia, com quem chamar e WhatsApp pronto */
await db.query("update public.trial_claims set created_at = now() - interval '2 hours'").catch(() => {});
await db.query("update public.crm_contacts set trial_at = now() - interval '2 hours'");
await db.query("update public.signups set created_at = now() - interval '2 hours'");
const daily = await call(cobranca, { method: "GET", headers: { authorization: "Bearer segredo-cron" } });
m = crmMails().at(-1);
check("rotina diária manda o resumo", daily.status === 200 && daily.body.digest === true && /resumo do dia/.test(m.subject), JSON.stringify(daily.body));
check("resumo vai para os sócios", JSON.stringify([...m.to].sort()) === JSON.stringify(ADMINS));
check("resumo traz números e a lista de quem chamar", /Cadastros novos: \d+/.test(m.text) && /Quem chamar hoje/.test(m.text) && /Lucas Lima \(Malharia Sol\): Pediu o teste e não entrou/.test(m.text), m.text);
check("resumo traz WhatsApp com mensagem da etapa", /wa\.me\/5585981112222\?text=/.test(m.text) && m.text.includes("https://aval.test/#/crm"), m.text);
check("resumo não inclui contas internas", !/luckfrost/.test(m.text));
const again = await call(cobranca, { method: "GET", headers: { authorization: "Bearer segredo-cron" } });
check("rotina rodando de novo no mesmo dia não repete o resumo", again.body.digest === false && crmMails().filter((x) => /resumo do dia/.test(x.subject)).length === 1, JSON.stringify(again.body));

/* 8. Sem serviço de e-mail configurado: nada de aviso nem consulta extra */
delete process.env.RESEND_API_KEY;
const before = calls.filter((c) => c.url.endsWith("/rpc/crm_alert")).length;
await call(teste, { body: { ...lead, email: "semservico@grafica.com", whatsapp: "5585900004444", visitor: undefined } });
check("sem e-mail configurado nem consulta o banco para avisar", calls.filter((c) => c.url.endsWith("/rpc/crm_alert")).length === before);

console.log(`\n${passed} verificações dos avisos do CRM passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
