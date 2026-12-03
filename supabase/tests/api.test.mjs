// Testa as rotas /api (cadastro e webhook do Asaas) com o banco local (PGlite) e o Asaas simulado.
// Não toca no Supabase nem no Asaas de verdade.   Uso: npm run test:db

import { createLocalDb } from "./base-local.mjs";

Object.assign(process.env, {
  SUPABASE_URL: "https://db.local",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  ASAAS_API_KEY: "asaas-key",
  ASAAS_WEBHOOK_TOKEN: "segredo-do-webhook",
  SITE_URL: "https://luck.test",
});

const db = await createLocalDb();
await db.exec("grant usage on schema public, auth to service_role");
const calls = [];

const reply = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  const body = options.body ? JSON.parse(options.body) : null;
  calls.push({ url, body, headers: options.headers });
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
  if (url.includes("api-sandbox.asaas.com/v3/customers")) return reply(200, { id: "cus_9" });
  if (url.endsWith("/v3/subscriptions")) return reply(200, { id: "sub_9" });
  if (url.includes("/v3/subscriptions/sub_9/payments")) {
    return reply(200, { data: [{ id: "pay_9", invoiceUrl: "https://asaas/i/9" }] });
  }
  if (url.includes("/auth/v1/otp")) return reply(200, {});
  return reply(404, {});
};

const { default: assinar } = await import("../../api/assinar.js");
const { default: webhook } = await import("../../api/asaas-webhook.js");
const { default: cobranca } = await import("../../api/cobranca.js");

function call(handler, { method = "POST", body = {}, headers = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) {
        this.headers[key] = value;
      },
      end(data) {
        resolve({ status: this.statusCode, body: JSON.parse(data) });
      },
    };
    handler({ method, body, headers: { "x-real-ip": "8.8.8.8", ...headers } }, res);
  });
}

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

const form = {
  shopName: "Gráfica Teste",
  ownerName: "Ana",
  email: "ana@teste.com",
  whatsapp: "5593988887777",
  document: "52998224725",
  plan: "profissional",
  terms: true,
};

check("GET é recusado", (await call(assinar, { method: "GET" })).status === 405);
check("sem aceitar os termos é recusado", (await call(assinar, { body: { ...form, terms: false } })).status === 400);
const bad = await call(assinar, { body: { ...form, document: "1" } });
check("CPF inválido volta com mensagem", bad.status === 400 && /CPF/.test(bad.body.error), JSON.stringify(bad));
const ok = await call(assinar, { body: form });
check("cadastro devolve a página de pagamento", ok.status === 200 && ok.body.payUrl === "https://asaas/i/9", JSON.stringify(ok));
const sub = calls.find((item) => item.url.endsWith("/v3/subscriptions"));
check(
  "assinatura mensal do Profissional (R$249) com cartão/Pix/boleto",
  sub?.body.value === 249 && sub.body.cycle === "MONTHLY" && sub.body.billingType === "UNDEFINED",
  JSON.stringify(sub?.body),
);
check("volta para #/bem-vindo depois de pagar", sub?.body.callback?.successUrl === "https://luck.test/#/bem-vindo");
check("chave do Asaas vai só no cabeçalho do servidor", sub?.headers.access_token === "asaas-key");

check("webhook sem token é recusado", (await call(webhook, { body: { event: "PAYMENT_RECEIVED" } })).status === 401);
check(
  "webhook com token errado é recusado",
  (await call(webhook, { body: { event: "PAYMENT_RECEIVED" }, headers: { "asaas-access-token": "segredo-do-webhooX" } })).status === 401,
);
const hook = (body) => call(webhook, { body, headers: { "asaas-access-token": "segredo-do-webhook" } });
const paid = await hook({
  id: "evt_a",
  event: "PAYMENT_CONFIRMED",
  payment: { id: "pay_9", subscription: "sub_9", dueDate: "2026-12-03", status: "CONFIRMED" },
});
check("pagamento ativa a gráfica", paid.body.action === "activated", JSON.stringify(paid));
const otp = () => calls.filter((item) => item.url.includes("/auth/v1/otp"));
check(
  "manda o código de acesso para a dona",
  otp().length === 1 && otp()[0].body.email === "ana@teste.com" && otp()[0].body.create_user === true,
);
const repeat = await hook({ id: "evt_a", event: "PAYMENT_CONFIRMED", payment: { id: "pay_9", subscription: "sub_9" } });
check("aviso repetido não manda outro e-mail", repeat.body.action === "duplicate" && otp().length === 1);
const shop = (await db.query("select status, plan, seat_limit from public.shops where asaas_subscription = 'sub_9'")).rows[0];
check("gráfica criada com o plano certo", shop?.status === "active" && shop.plan === "profissional" && shop.seat_limit === 5, JSON.stringify(shop));
const again = await call(assinar, { body: form });
check("mesmo e-mail não assina duas vezes", again.status === 409, JSON.stringify(again));

const yearlyForm = { ...form, email: "anual@teste.com", plan: "essencial", cycle: "yearly" };
await call(assinar, { body: yearlyForm });
const subs = calls.filter((item) => item.url.endsWith("/v3/subscriptions"));
check("anual vai para o Asaas como YEARLY de 10 meses", subs.at(-1)?.body.cycle === "YEARLY" && subs.at(-1).body.value === 1490, JSON.stringify(subs.at(-1)?.body));

process.env.CRON_SECRET = "segredo-cron";
check("rotina diária sem o segredo é recusada", (await call(cobranca, { method: "GET" })).status === 401);
const daily = await call(cobranca, { method: "GET", headers: { authorization: "Bearer segredo-cron" } });
check("rotina diária com o segredo roda", daily.status === 200 && daily.body.ok === true, JSON.stringify(daily));

console.log(`\n${passed} verificações das rotas /api passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
