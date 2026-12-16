// Testa as rotas /api (cadastro e webhook do Asaas) com o banco local (PGlite) e o Asaas simulado.
// Não toca no Supabase nem no Asaas de verdade.   Uso: npm run test:db

import { createLocalDb, runAs } from "./base-local.mjs";

Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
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
  if (url.endsWith("/v3/subscriptions")) return reply(200, { id: globalThis.subId || "sub_9" });
  if (/\/v3\/subscriptions\/sub_\w+\/payments/.test(url)) {
    return reply(200, { data: [{ id: "pay_9", invoiceUrl: "https://asaas/i/9", value: 249, dueDate: "2026-12-05" }] });
  }
  if (options.method === "DELETE" && /\/v3\/subscriptions\/sub_\w+$/.test(url)) return reply(200, { deleted: true });
  if (url.endsWith("/v3/payments/pay_9/pixQrCode")) {
    if (globalThis.semPix) return reply(400, { errors: [{ description: "Nenhuma chave Pix cadastrada" }] });
    return reply(200, { success: true, encodedImage: "iVBORw0KGgo=", payload: "00020101pix-copia-e-cola", expirationDate: "2026-12-06 23:59:59" });
  }
  if (url.endsWith("/v3/payments/pay_0_e99kwaolewb3b2")) return reply(200, { id: "pay_0_e99kwaolewb3b2", status: "PENDING" });
  if (url.endsWith("/v3/payments/pay_9")) return reply(200, { id: "pay_9", status: globalThis.pixPago ? "RECEIVED" : "PENDING", billingType: "PIX" });
  if (url.includes("/auth/v1/otp")) return reply(200, {});
  if (url.endsWith("/auth/v1/user")) {
    const token = (options.headers.Authorization || "").replace("Bearer ", "");
    if (token === "token-do-caio") return reply(200, { id: "77777777-7777-4777-8777-777777777777", email: "caio@estampa.com" });
    return token === "token-da-ana" ? reply(200, { id: "99999999-9999-4999-8999-999999999999", email: "ana@teste.com" }) : reply(401, {});
  }
  if (/\/v3\/subscriptions\/sub_9$/.test(url) && (options.method === "POST" || options.method === "DELETE")) {
    if (globalThis.asaasFora) return reply(500, {});
    return reply(200, { id: "sub_9", deleted: options.method === "DELETE" });
  }
  return reply(404, {});
};

const { default: assinar } = await import("../../api/assinar.js");
const { default: webhook } = await import("../../api/asaas-webhook.js");
const { default: cobranca } = await import("../../api/cobranca.js");
const { default: teste } = await import("../../api/teste.js");
const { default: pagamento } = await import("../../api/pagamento.js");
const { default: conta } = await import("../../api/conta.js");

function call(handler, { method = "POST", body = {}, headers = {}, query = "/" } = {}) {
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
    handler({ method, body, url: query, headers: { "x-real-ip": "8.8.8.8", ...headers } }, res);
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
check("devolve o Pix (QR Code e copia e cola) para a página do site", ok.body.pix?.payload === "00020101pix-copia-e-cola" && ok.body.pix.image.startsWith("data:image/png;base64,"), JSON.stringify(ok.body));
check("devolve valor e plano da cobrança", ok.body.payment?.id === "pay_9" && ok.body.payment.value === 249 && ok.body.payment.plan === "Profissional");
const status = (id, t, extra = "") => call(pagamento, { method: "GET", query: `/api/pagamento?id=${id}&t=${t}${extra}` });
check("situação da cobrança: aguardando", (await status("pay_9", ok.body.payment.token)).body.status === "pending");
check("situação sem a assinatura certa é recusada", (await status("pay_9", "chute")).status === 404);
check("situação de cobrança alheia é recusada", (await status("pay_8", ok.body.payment.token)).status === 404);
globalThis.pixPago = true;
check("situação da cobrança: Pix pago", (await status("pay_9", ok.body.payment.token)).body.status === "paid");
globalThis.pixPago = false;
check("id de cobrança real do Asaas (pay_0_xxx) é aceito", (await status("pay_0_e99kwaolewb3b2", "x")).status === 404 && (await call(pagamento, { method: "GET", query: `/api/pagamento?id=pay_0_e99kwaolewb3b2&t=${(await import("../../api/_lib.js")).paymentToken("pay_0_e99kwaolewb3b2")}` })).body.status === "pending");
check("recarregar a página traz o Pix de novo", (await status("pay_9", ok.body.payment.token, "&pix=1")).body.pix?.payload === "00020101pix-copia-e-cola");
globalThis.semPix = true;
globalThis.subId = "sub_np";
const noPix = await call(assinar, { body: { ...form, email: "sempix@teste.com" } });
check("sem chave Pix na conta: cadastro segue, com cartão/boleto", noPix.status === 200 && noPix.body.pix === null && noPix.body.payUrl, JSON.stringify(noPix.body));
globalThis.semPix = false;
globalThis.subId = null;
await db.query("delete from public.signups where email = 'sempix@teste.com'");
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

/* A dona muda de plano e cancela pelo site */
await db.query("insert into auth.users values ('99999999-9999-4999-8999-999999999999', 'ana@teste.com', now())");
await db.query("insert into public.shop_members (user_id, shop_id, role) select '99999999-9999-4999-8999-999999999999', id, 'owner' from public.shops where asaas_subscription = 'sub_9'");
const asAna = { authorization: "Bearer token-da-ana" };
check("conta: sem login é recusado", (await call(conta, { body: { action: "cancel" } })).status === 401);
check("conta: token falso é recusado", (await call(conta, { body: { action: "cancel" }, headers: { authorization: "Bearer chute" } })).status === 401);
const change = await call(conta, { body: { action: "change", plan: "equipe", cycle: "monthly" }, headers: asAna });
const upd = calls.filter((item) => item.url.endsWith("/v3/subscriptions/sub_9") && item.body);
check("trocar plano atualiza o valor no Asaas", change.status === 200 && upd.at(-1)?.body.value === 449 && upd.at(-1).body.updatePendingPayments === true, JSON.stringify({ change, body: upd.at(-1)?.body }));
check("trocar plano muda o plano na conta", (await db.query("select plan from public.shops where asaas_subscription='sub_9'")).rows[0].plan === "equipe");
globalThis.asaasFora = true;
const failed = await call(conta, { body: { action: "change", plan: "profissional" }, headers: asAna });
globalThis.asaasFora = false;
check("Asaas fora do ar: nada muda", failed.status === 502 && (await db.query("select plan from public.shops where asaas_subscription='sub_9'")).rows[0].plan === "equipe");
const cancel = await call(conta, { body: { action: "cancel" }, headers: asAna });
check("cancelar apaga a assinatura no Asaas", cancel.status === 200 && calls.some((item) => item.url.endsWith("/v3/subscriptions/sub_9") && item.headers && !item.body), JSON.stringify(cancel));
check("cancelar marca a conta como cancelada", (await db.query("select status from public.shops where asaas_subscription='sub_9'")).rows[0].status === "canceled");

/* Voltou e escolheu outro plano: a assinatura anterior (sem pagar) é apagada no Asaas */
globalThis.subId = "sub_t1";
await call(assinar, { body: { ...form, email: "troca@teste.com", plan: "essencial" } });
globalThis.subId = "sub_t2";
await call(assinar, { body: { ...form, email: "troca@teste.com", plan: "equipe" } });
globalThis.subId = null;
const deletes = calls.filter((item) => item.url.includes("/v3/subscriptions/sub_t"));
check("trocar de plano apaga a assinatura anterior no Asaas", deletes.some((item) => item.url.endsWith("/sub_t1")) && !deletes.some((item) => item.url.endsWith("/sub_t2")), JSON.stringify(deletes.map((d) => d.url)));
await db.query("update public.signups set created_at = now() - interval '6 days' where asaas_subscription = 'sub_t2'");

/* Teste grátis pelo site */
const trialForm = { shopName: "Estamparia Bia", ownerName: "Bia", email: "Bia.Souza@gmail.com", whatsapp: "5521977776666", terms: true, visitor: "navegadordabia000001" };
check("teste: sem aceitar os termos é recusado", (await call(teste, { body: { ...trialForm, terms: false } })).status === 400);
const otpBefore = otp().length;
const trialOk = await call(teste, { body: trialForm });
check("teste grátis começa e manda o código", trialOk.status === 200 && trialOk.body.emailSent === true && otp().length === otpBefore + 1 && otp().at(-1).body.email === "bia.souza@gmail.com", JSON.stringify(trialOk));
const biaCrm = (await db.query("select c.name, c.whatsapp, c.trial_at is not null as trial, v.email_key from public.crm_contacts c left join public.app_visitors v on v.visitor = 'navegadordabia000001' where c.key = 'biasouza@gmail.com'")).rows[0];
check("teste: CRM liga o navegador do cadastro ao lead (nome, WhatsApp, origem)", biaCrm?.name === "Bia" && biaCrm.whatsapp === "5521977776666" && biaCrm.trial && biaCrm.email_key === "biasouza@gmail.com", JSON.stringify(biaCrm));
const trialAgain = await call(teste, { body: { ...trialForm, email: "biasouza+1@gmail.com" } });
check("teste repetido (mesmo Gmail) volta com mensagem clara", trialAgain.status === 409 && trialAgain.body.code === "trial_used" && /já usou o teste/.test(trialAgain.body.error), JSON.stringify(trialAgain));
const trialPhone = await call(teste, { body: { ...trialForm, email: "outra@estamparia.com" } });
check("mesmo WhatsApp antes da 1ª entrada corrige o e-mail e manda o código para o novo", trialPhone.status === 200 && trialPhone.body.emailChanged === true && trialPhone.body.eventId === null && otp().at(-1).body.email === "outra@estamparia.com", JSON.stringify(trialPhone.body));
const otpIsca = otp().length;
const isca = await call(teste, { body: { ...trialForm, email: "safari@x.com", whatsapp: "5511900000000", website: "https://minhagrafica.com" }, headers: { "x-real-ip": "9.9.9.9" } });
check("campo isca preenchido (autopreenchimento do navegador) não deixa a pessoa presa: teste criado e código enviado", isca.status === 200 && isca.body.emailSent === true && Boolean(isca.body.eventId) && otp().length === otpIsca + 1 && (await db.query("select 1 from public.trial_claims where email = 'safari@x.com'")).rows.length === 1, JSON.stringify(isca.body));

/* Entrou pelo "Entrar" (código confirmado) sem ter gráfica: o teste começa sem outro código */
await db.query("insert into auth.users values ('77777777-7777-4777-8777-777777777777', 'caio@estampa.com', now())");
const semLoja = await runAs(db, "77777777-7777-4777-8777-777777777777", "select public.join_shop() as r");
check("conta confirmada sem gráfica cai em 'não liberada'", semLoja.rows[0].r === null);
const caioForm = { shopName: "Estampa do Caio", ownerName: "Caio", email: "caio@estampa.com", whatsapp: "5585999990000", terms: true };
const otpCaio = otp().length;
const outroToken = await call(teste, { body: { ...caioForm, email: "intruso@x.com", whatsapp: "5585999990001" }, headers: { authorization: "Bearer token-do-caio" } });
check("token de outra pessoa não pula o código", outroToken.status === 200 && outroToken.body.verified !== true && otp().length === otpCaio + 1, JSON.stringify(outroToken.body));
const caio = await call(teste, { body: caioForm, headers: { authorization: "Bearer token-do-caio" } });
check("logado sem gráfica: teste começa sem mandar outro código", caio.status === 200 && caio.body.verified === true && otp().length === otpCaio + 1, JSON.stringify(caio.body));
const caioLoja = (await runAs(db, "77777777-7777-4777-8777-777777777777", "select public.join_shop() as r")).rows[0].r;
check("e já entra na gráfica em teste, com 3 dias", caioLoja?.name === "Estampa do Caio" && caioLoja?.role === "owner" && caioLoja?.billing?.status === "trialing", JSON.stringify(caioLoja));

process.env.CRON_SECRET = "segredo-cron";
check("rotina diária sem o segredo é recusada", (await call(cobranca, { method: "GET" })).status === 401);
const daily = await call(cobranca, { method: "GET", headers: { authorization: "Bearer segredo-cron" } });
check("rotina diária com o segredo roda", daily.status === 200 && daily.body.ok === true, JSON.stringify(daily));
check("rotina apaga no Asaas cadastros sem pagamento há 5 dias", daily.body.dropped >= 1 && calls.some((item) => item.url.endsWith("/sub_t2")), JSON.stringify(daily.body));

console.log(`\n${passed} verificações das rotas /api passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
