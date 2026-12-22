// Simulação de ponta a ponta do teste grátis e do pagamento, num celular, sem tocar no Supabase
// nem no Asaas de verdade: o banco é o supabase/setup.sql num Postgres em memória e o Asaas é
// imitado aqui. Tira uma captura de cada etapa.
//
// Uso: node scripts/fluxo-assinatura.mjs [pasta-das-capturas]
// Precisa do Chromium do Playwright instalado.

import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-fluxo");
const API_PORT = 54329;
const SITE_PORT = 5190;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const QR = process.env.QR_PNG_BASE64 || "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

// 1. Banco imitado e site compilado apontando para ele
const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-fluxo");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
  stdio: "ignore",
});

// 2. Rotas /api de verdade, com o Asaas imitado
Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
  SUPABASE_URL: supa.url,
  SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
  ASAAS_API_KEY: "asaas-de-teste",
  ASAAS_WEBHOOK_TOKEN: "webhook-de-teste",
  SITE_URL: SITE,
});
const asaas = { n: 0, payments: new Map(), subscriptions: new Map(), deleted: [] };
const realFetch = globalThis.fetch;
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  if (!url.includes("asaas.com")) return realFetch(input, options);
  const body = options.body ? JSON.parse(options.body) : null;
  const path = new URL(url).pathname.replace(/^\/v3/, "");
  const method = options.method || "GET";
  let m;
  if (path === "/customers" && method === "POST") return json(200, { id: `cus_${++asaas.n}` });
  if (path === "/subscriptions" && method === "POST") {
    const id = `sub_${++asaas.n}`;
    const pay = { id: `pay_0_${asaas.n}ab`, subscription: id, status: "PENDING", value: body.value, dueDate: body.nextDueDate, billingType: "UNDEFINED", invoiceUrl: `${SITE}/fatura-asaas` };
    asaas.subscriptions.set(id, { ...body, id });
    asaas.payments.set(pay.id, pay);
    return json(200, { id });
  }
  if ((m = path.match(/^\/subscriptions\/(sub_\d+)\/payments$/))) return json(200, { data: [...asaas.payments.values()].filter((p) => p.subscription === m[1]) });
  if ((m = path.match(/^\/subscriptions\/(sub_\d+)$/)) && method === "POST") {
    Object.assign(asaas.subscriptions.get(m[1]), body);
    return json(200, asaas.subscriptions.get(m[1]));
  }
  if ((m = path.match(/^\/subscriptions\/(sub_\d+)$/)) && method === "DELETE") {
    asaas.deleted.push(m[1]);
    return json(200, { deleted: true });
  }
  if ((m = path.match(/^\/payments\/(pay_\w+)\/pixQrCode$/))) {
    if (process.env.SEM_PIX) return json(400, { errors: [{ description: "Não há nenhuma chave Pix cadastrada." }] });
    return json(200, { success: true, encodedImage: QR, payload: "00020126580014br.gov.bcb.pix0136aval-exemplo5204000053039865406149.005802BR5904AVAL6009SAO PAULO6304ABCD", expirationDate: "2026-12-31 23:59:59" });
  }
  if ((m = path.match(/^\/payments\/(pay_\w+)$/))) return json(200, asaas.payments.get(m[1]) || {});
  return json(404, { errors: [{ description: `rota não imitada ${method} ${path}` }] });
};
const handlers = {};
for (const name of ["teste", "assinar", "pagamento", "asaas-webhook", "conta"]) handlers[name] = (await import(`../api/${name}.js`)).default;

/** Banco "confirma" o Pix: marca pago e manda o aviso do Asaas para o webhook, como na vida real. */
async function payPix(paymentId) {
  const pay = asaas.payments.get(paymentId);
  pay.status = "RECEIVED";
  pay.billingType = "PIX";
  await realFetch(`${SITE}/api/asaas-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "asaas-access-token": "webhook-de-teste" },
    body: JSON.stringify({ id: `evt_${paymentId}`, event: "PAYMENT_RECEIVED", payment: pay }),
  });
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm" };
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  const api = url.pathname.match(/^\/api\/([a-z-]+)$/);
  if (api && handlers[api[1]]) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] ||= "200.200.200.1";
    return handlers[api[1]](req, res);
  }
  if (url.pathname === "/fatura-asaas") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end("<h1 style='font-family:sans-serif'>Fatura do Asaas (imitação)</h1>");
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((resolve) => site.listen(SITE_PORT, resolve));

// 3. O celular
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const results = [];
const ok = (name, condition) => {
  results.push([condition ? "OK " : "ERRO", name]);
  if (!condition) console.log("ERRO:", name);
};
const phone = async () => {
  const context = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aval:apresentacao-vista", "1");
    } catch {
      // nada
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("erro na página:", error.message));
  return { context, page };
};
let shot = 0;
const snap = async (page, name, full = false) => {
  shot += 1;
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${String(shot).padStart(2, "0")}-${name}.png`), fullPage: full });
};
const hasText = async (page, text) => (await page.getByText(text, { exact: false }).count()) > 0;

try {
  const { page } = await phone();

  // Página inicial com a demonstração 3D
  await page.goto(`${SITE}/#/`);
  await page.waitForTimeout(7000);
  await snap(page, "pagina-inicial");
  const cta = page.locator(".lx-cta");
  await cta.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  ok("início mostra 'Testar grátis por 3 dias'", (await cta.innerText()).includes("3 dias"));
  await snap(page, "botao-teste-gratis");
  ok(
    "a página inicial não tem formulário de login, só o botão Entrar no topo",
    (await page.locator(".lx-nav-login").count()) === 1 && (await page.locator("#login-email").count()) === 0,
  );
  await page.locator(".lx-nav-login").click();
  await page.waitForSelector("#login-email");
  ok("'Entrar' abre a página de login, sem a página inicial", page.url().endsWith("#/entrar") && (await page.locator(".lx").count()) === 0);
  await snap(page, "pagina-de-login");
  await page.locator(".login-back").click();
  await page.waitForSelector(".lx-cta");
  ok("'Página inicial' volta para a página de informação", (await page.locator("#login-email").count()) === 0);

  // Cadastro do teste
  await cta.click();
  await page.waitForSelector("#tr-shop");
  await snap(page, "cadastro-teste-vazio");
  await page.fill("#tr-shop", "Gráfica Pérola");
  await page.fill("#tr-name", "Marcos Lima");
  await page.fill("#tr-email", "marcos.perola@gmail.com");
  await page.fill("#tr-phone", "93991234567");
  await page.check(".check-row input");
  await snap(page, "cadastro-teste-preenchido", true);
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  ok("pede o código do e-mail", await hasText(page, "Confira seu e-mail"));
  await page.fill("#tr-code", TEST_CODE);
  await snap(page, "codigo-do-email");
  await page.click("button[type=submit]");

  // Dentro do sistema, em teste
  await page.waitForSelector(".billing-banner.is-trial", { timeout: 20000 });
  await page.waitForTimeout(2500);
  // O guia de primeiros passos abre sozinho no 1º acesso (testado em guia-primeiros-passos.mjs): aqui, pula.
  if (await page.locator(".tour").count()) {
    await page.click(".tour-close");
    await page.waitForTimeout(500);
  }
  const banner = await page.locator(".billing-banner.is-trial").innerText();
  ok("faixa mostra 'faltam 3 dias' (ou 2 dias e 23 h)", /faltam (3 dias|2 dias e 23 h)/.test(banner));
  await snap(page, "dentro-do-teste");
  await page.evaluate(() => {
    window.location.hash = "#/conta";
  });
  await page.waitForTimeout(1200);
  if (await page.locator(".account-section").count()) await snap(page, "minha-conta-no-teste");
  await page.goBack().catch(() => {});
  await page.waitForTimeout(800);
  // depois de 10 s a faixa vira um atalho pequeno
  await page.waitForSelector(".trial-chip", { timeout: 15000 });
  ok("faixa vira atalho pequeno depois de 10 s", (await page.locator(".trial-chip").innerText()).includes("Teste"));
  await snap(page, "atalho-do-teste");

  // Faltando menos de 1 dia: a faixa fica amarela
  await supa.db.query("update public.shops set current_period_end = now() + interval '9 hours 20 minutes' where owner_email = 'marcos.perola@gmail.com'");
  await page.reload();
  await page.waitForSelector(".billing-banner.is-trial.is-urgent", { timeout: 20000 });
  await page.waitForTimeout(2000);
  ok("último dia: faixa de alerta", await hasText(page, "faltam 9 h"));
  await snap(page, "ultimo-dia-do-teste");

  // Escolha do plano
  await page.click(".billing-banner a");
  await page.waitForSelector(".plan-list");
  ok("planos com e-mail e gráfica já preenchidos", (await page.inputValue("#su-email")) === "marcos.perola@gmail.com" && (await page.inputValue("#su-shop")) === "Gráfica Pérola");
  await snap(page, "escolher-plano");
  await page.locator(".plan-card", { hasText: "Essencial" }).click();
  await page.fill("#su-name", "Marcos Lima");
  await page.fill("#su-phone", "93991234567");
  await page.fill("#su-doc", "52998224725");
  await page.check(".check-row input");
  await page.locator("button[type=submit]").scrollIntoViewIfNeeded();
  await snap(page, "dados-para-cobranca");

  // Pagamento: Pix primeiro
  await page.click("button[type=submit]");
  await page.waitForSelector(".pix-qr", { timeout: 15000 });
  ok("Pix é a opção aberta por padrão", (await page.locator(".pay-methods .is-active").innerText()).includes("Pix"));
  ok("valor do Essencial R$ 149", await hasText(page, "149,00"));
  await snap(page, "pagamento-pix");
  await page.click(".pix-box .btn-primary");
  ok("botão copia o código Pix", await page.getByText("Código copiado").waitFor({ timeout: 4000 }).then(() => true, () => false));
  await page.locator(".pix-wait").scrollIntoViewIfNeeded();
  await snap(page, "pix-copiado-aguardando");
  await page.locator(".pay-methods button", { hasText: "Cartão" }).click();
  await snap(page, "opcao-cartao");
  await page.locator(".pay-methods button", { hasText: "Boleto" }).click();
  await snap(page, "opcao-boleto");
  await page.locator(".pay-methods button", { hasText: "Pix" }).click();

  // O Pix cai: a tela muda sozinha
  const paymentId = await page.evaluate(() => JSON.parse(sessionStorage.getItem("aval:pagamento")).payment.id);
  await payPix(paymentId);
  await page.waitForSelector(".checkout-done", { timeout: 15000 });
  ok("tela muda sozinha quando o Pix cai", await hasText(page, "Pagamento confirmado"));
  await snap(page, "pix-confirmado");
  await page.click(".checkout-done .btn-primary");
  await page.waitForTimeout(3500);
  const shop = (await supa.db.query("select status, plan, current_period_end::date::text as fim from public.shops where owner_email = 'marcos.perola@gmail.com'")).rows[0];
  const month = new Date();
  month.setMonth(month.getMonth() + 1);
  ok("assinatura ativa no Essencial", shop.status === "active" && shop.plan === "essencial");
  ok(`mês pago conta do dia do pagamento (até ${shop.fim})`, shop.fim === month.toISOString().slice(0, 10) || Math.abs(Date.parse(shop.fim) - month) < 2 * 86400000);
  ok("faixa do teste some depois de pagar", (await page.locator(".billing-banner").count()) === 0);
  await snap(page, "assinatura-ativa");

  // Mudar de plano e cancelar sozinho, em Minha conta
  await page.evaluate(() => {
    window.location.hash = "#/conta";
  });
  await page.waitForSelector(".billing-actions", { timeout: 15000 });
  await page.locator(".billing-actions").scrollIntoViewIfNeeded();
  await snap(page, "plano-e-conta");
  await page.getByRole("button", { name: "Mudar de plano" }).click();
  await page.waitForSelector(".plan-modal .plan-card");
  await page.locator(".plan-modal .plan-card", { hasText: "Profissional" }).click();
  await page.waitForTimeout(300);
  await snap(page, "mudar-de-plano");
  await page.getByRole("button", { name: "Confirmar troca" }).click();
  await page.getByText("Agora você está no plano Profissional").waitFor({ timeout: 10000 });
  const subNow = [...asaas.subscriptions.values()].at(-1);
  ok("trocar plano: Asaas cobra R$ 249 na próxima", Number(subNow.value) === 249);
  ok("trocar plano: conta no Profissional", (await supa.db.query("select plan from public.shops where owner_email = 'marcos.perola@gmail.com'")).rows[0].plan === "profissional");
  await snap(page, "plano-trocado");
  await page.getByRole("button", { name: "Cancelar assinatura" }).click();
  await page.waitForSelector(".cancel-facts");
  await snap(page, "cancelar-confirmacao");
  await page.locator(".modal-foot button[type=submit], button[type=submit]", { hasText: "Cancelar assinatura" }).last().click();
  await page.getByText("Assinatura cancelada. Nada mais será cobrado").waitFor({ timeout: 10000 });
  ok("cancelar: assinatura apagada no Asaas", asaas.deleted.includes(subNow.id));
  ok("cancelar: continua usando até o fim do mês pago", await hasText(page, "Reativar assinatura"));
  await page.getByText("Reativar assinatura").scrollIntoViewIfNeeded();
  await snap(page, "assinatura-cancelada");

  // Sair leva à página de login; entrar de novo por ela abre o sistema em #/
  await page.goto(`${SITE}/#/inicio`);
  await page.reload();
  await page.locator('button[title="Sair"]').first().click();
  await page.waitForSelector("#login-email");
  ok("sair leva para a página de login", page.url().endsWith("#/entrar") && (await page.locator(".lx").count()) === 0);
  await page.fill("#login-email", "marcos.perola@gmail.com");
  await page.click("button[type=submit]");
  await page.waitForSelector("#login-code");
  await page.fill("#login-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".shell", { timeout: 20000 });
  ok("entrar pela página de login abre o sistema", page.url().endsWith("#/"));

  // Outra pessoa: teste acaba sem pagar
  const second = await phone();
  const p2 = second.page;
  await p2.goto(`${SITE}/#/teste`);
  await p2.waitForSelector("#tr-shop");
  await p2.fill("#tr-shop", "Estamparia Sol");
  await p2.fill("#tr-name", "Joana");
  await p2.fill("#tr-email", "joana@estampariasol.com");
  await p2.fill("#tr-phone", "11987654321");
  await p2.check(".check-row input");
  await p2.click("button[type=submit]");
  await p2.waitForSelector("#tr-code");
  await p2.fill("#tr-code", TEST_CODE);
  await p2.click("button[type=submit]");
  await p2.waitForSelector(".billing-banner.is-trial", { timeout: 20000 });
  await supa.db.query("update public.shops set current_period_end = now() - interval '1 minute' where owner_email = 'joana@estampariasol.com'");
  await p2.reload();
  await p2.waitForTimeout(3000);
  ok("fim do teste: tela 'Seu teste grátis terminou'", await hasText(p2, "Seu teste grátis terminou"));
  await snap(p2, "fim-do-teste");

  // Tentando ganhar outro teste com outro e-mail e o mesmo WhatsApp
  await p2.evaluate(() => localStorage.clear());
  await p2.goto(`${SITE}/#/teste`);
  await p2.reload();
  await p2.waitForSelector("#tr-shop");
  await p2.fill("#tr-shop", "Estamparia Sol 2");
  await p2.fill("#tr-name", "Joana");
  await p2.fill("#tr-email", "joana.sol+novo@gmail.com");
  await p2.fill("#tr-phone", "11987654321");
  await p2.check(".check-row input");
  await p2.click("button[type=submit]");
  await p2.waitForSelector(".notice-error");
  ok("segundo teste com o mesmo WhatsApp é recusado", await hasText(p2, "já usou o teste grátis"));
  await p2.locator(".notice-error").scrollIntoViewIfNeeded();
  await snap(p2, "segundo-teste-recusado");

  // Conta sem chave Pix no Asaas: a página explica e oferece cartão/boleto
  process.env.SEM_PIX = "1";
  const third = await phone();
  const p3 = third.page;
  await p3.goto(`${SITE}/#/assinar`);
  await p3.waitForSelector(".plan-list");
  await p3.fill("#su-shop", "Gráfica Norte");
  await p3.fill("#su-name", "Rui");
  await p3.fill("#su-email", "rui@graficanorte.com");
  await p3.fill("#su-phone", "92991112222");
  await p3.fill("#su-doc", "11144477735");
  await p3.check(".check-row input");
  await p3.click("button[type=submit]");
  await p3.waitForSelector(".pay-methods", { timeout: 15000 });
  ok("sem Pix na conta: abre em Cartão e não quebra", (await p3.locator(".pay-methods .is-active").innerText()).includes("Cartão"));
  delete process.env.SEM_PIX;
  await snap(p3, "assinar-direto-sem-pix-na-conta");
} finally {
  console.log(results.map((r) => r.join(" ")).join("\n"));
  await browser.close();
  site.close();
  supa.server.close();
}
const failed = results.filter((r) => r[0] !== "OK ").length;
console.log(`\n${results.length - failed} de ${results.length} etapas OK. Capturas em ${OUT}`);
process.exit(failed ? 1 : 0);
