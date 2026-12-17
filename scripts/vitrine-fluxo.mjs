/* eslint-env node */
// Showcase (vitrine das gráficas) de ponta a ponta, no navegador, com o banco local
// (supabase/setup.sql num Postgres em memória): não toca no Supabase de verdade.
//
// Cenários: A publicação, B visitante sem login, C 3D ao abrir o modelo, D/E WhatsApp da
// própria gráfica com as duas mensagens, G remoção sem apagar o projeto, H celular/tablet/
// computador, I falhas (vitrine inexistente, modelo indisponível, vitrine fora do ar).
// O isolamento entre gráficas (F) está em supabase/tests/vitrine.test.mjs.
//
// Uso: node scripts/vitrine-fluxo.mjs [pasta-das-capturas]   (DSF=2 para capturas nítidas)

import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-vitrine");
const API_PORT = 54337;
const SITE_PORT = 5198;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-vitrine");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
  stdio: "ignore",
});
Object.assign(process.env, { EMAIL_DNS_CHECK: "off", SUPABASE_URL: supa.url, SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY, SITE_URL: SITE });
const teste = (await import("../api/teste.js")).default;
const { injectMeta, describe } = await import("../api/vitrine.js");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === "/api/teste") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] = `200.200.202.${++ip}`;
    return teste(req, res);
  }
  if (url.pathname.startsWith("/api/")) {
    res.writeHead(204);
    return res.end();
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(url.pathname)) {
      res.writeHead(404);
      return res.end();
    }
    file = join(dist, "index.html"); // /vitrine/... e o resto: a página do site (como a rota da Vercel)
  }
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((resolve) => site.listen(SITE_PORT, resolve));

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const DSF = Number(process.env.DSF || 1);
const results = [];
const errors = [];
const ok = (name, condition, detail = "") => {
  results.push([condition ? "OK " : "ERRO", name + (condition || !detail ? "" : ` → ${detail}`)]);
  if (!condition) console.log("ERRO:", name, detail);
};
const wait = (page, ms) => page.waitForTimeout(ms);
const snap = (page, name, full = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full });
// espera as miniaturas da grade terminarem de carregar (para a captura não sair vazia)
const imagesLoaded = (page) => page.waitForFunction(() => [...document.querySelectorAll(".sv-card img, .sv-other img")].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const count = async (sql, params = []) => Number((await supa.db.query(sql, params)).rows[0].n);

async function newPage({ width, height, mobile = false }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: DSF, isMobile: mobile, hasTouch: mobile,
    locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aval:apresentacao-vista", "1");
      sessionStorage.setItem("aval:faixa-teste", "mini");
    } catch {
      // nada
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page };
}

const DESK = { width: 1440, height: 900 };
const COVER = join(root, "public/brand/og-aval.png"); // imagem horizontal do próprio site, só para o teste
const TABLET = { width: 820, height: 1180, mobile: true };
const PHONE = { width: 390, height: 844, mobile: true };

// metadados da prévia do link (rota /api/vitrine)
{
  const html = "<html><head><title>Aval</title><meta name=\"description\" content=\"x\" /><meta property=\"og:title\" content=\"Aval\" /></head><body></body></html>";
  const meta = { name: "Arena <Uniformes>", description: "Camisas", color: "#ff6600", item: { title: "Leões", code: "abcd1234", base: "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222", folder: "abcdefghijkmnpqrstu", preview: "mockup.webp" } };
  const out = injectMeta(html, describe(meta, "arena", "abcd1234", "https://avalgroup.vercel.app"));
  ok("prévia do link: título do modelo e da gráfica", out.includes("<title>Leões — Arena &lt;Uniformes&gt;</title>") && (out.match(/<title>/g) || []).length === 1);
  ok("prévia do link: imagem do mockup e endereço do modelo", out.includes("og:image\" content=\"") && out.includes("/storage/v1/object/public/pedidos/") && out.includes("og:url\" content=\"https://avalgroup.vercel.app/vitrine/arena/abcd1234\""));
  ok("prévia do link: texto escapado (sem HTML injetado)", !out.includes("<Uniformes>"));
  const none = injectMeta(html, describe(null, "nao-existe", null, "https://avalgroup.vercel.app"));
  ok("prévia do link de vitrine inexistente não quebra", none.includes("<title>Vitrine — Aval</title>"));
}

try {
  const { page } = await newPage(DESK);
  await page.goto(`${SITE}/#/teste`);
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", "Malharia Exemplo");
  await page.fill("#tr-name", "Rita Alves");
  await page.fill("#tr-email", "rita.vitrine@gmail.com");
  await page.fill("#tr-phone", "93991234567");
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
  await page.waitForSelector(".tour-card", { timeout: 15000 });
  await page.click("text=Agora não, vou explorar sozinho");

  ok("menu tem Minha vitrine", await page.locator(".rail-item[title='Minha vitrine'], .rail-item:has-text('Minha vitrine')").first().isVisible());

  // Projeto de cliente, criado pelo caminho normal (Enviar para aprovação)
  await wait(page, 2500);
  await page.locator(".tab", { hasText: "Cores" }).first().click();
  await page.locator(".preset").nth(1).click();
  await wait(page, 1200);
  await page.locator("[data-tour='enviar']:visible").first().click();
  await page.waitForSelector("#send-client");
  await page.fill("#send-client", "Time Leões FC");
  await page.fill("#send-project", "Camisa Leões 2027");
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".order-box", { timeout: 60000 });

  // Início: primeiros passos da vitrine (já tem 1 projeto; falta o resto)
  await page.goto(`${SITE}/#/inicio`);
  await page.waitForSelector(".vt-onboarding", { timeout: 20000 });
  ok("Início mostra os primeiros passos da vitrine (1 de 6)", (await page.locator(".vt-onb-count").innerText()) === "1/6");
  ok("passo seguinte com botão de ação", (await page.locator(".vt-onb-steps .is-next button").innerText()).length > 0);
  await page.locator("button", { hasText: "Esconder por enquanto" }).click();
  ok("primeiros passos podem ser escondidos", (await page.locator(".vt-onboarding").count()) === 0);

  // Minha vitrine vazia: criar
  await page.locator(".rail-item[title='Minha vitrine'], .rail-item:has-text('Minha vitrine')").first().click();
  await page.waitForSelector(".vt-setup", { timeout: 20000 });
  await snap(page, "01-computador-criar-vitrine");
  ok("endereço sugerido a partir do nome da gráfica", (await page.inputValue("#vt-slug")) === "malharia-exemplo");
  await page.fill("#vt-phone", "(93) 99123-4567");
  await page.locator("button", { hasText: "Criar minha vitrine" }).click();
  await page.waitForSelector(".vt-status", { timeout: 20000 });
  ok("vitrine criada em rascunho", (await page.locator(".vt-status").innerText()).includes("rascunho"));

  // A. Publicar o projeto do editor
  await page.locator("button", { hasText: "Adicionar modelo" }).first().click();
  await page.waitForSelector(".vt-project", { timeout: 20000 });
  await page.locator(".vt-project", { hasText: "Camisa Leões 2027" }).click();
  await wait(page, 400);
  ok("nome comercial sugerido pelo projeto", (await page.inputValue("#vt-title")) === "Camisa Leões 2027");
  await page.fill("#vt-title", "Leões Home 2027");
  await page.fill("#vt-desc", "Dry-fit, gola V, com nome e número.");
  await page.locator(".modal input[aria-label='Nova categoria']").fill("Futebol");
  await page.locator(".modal button", { hasText: "Criar" }).click();
  await wait(page, 800);
  ok("categoria criada na hora e selecionada", (await page.locator("#vt-cat option:checked").innerText()) === "Futebol");
  await snap(page, "02-computador-adicionar-ao-showcase");
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".vt-checklist", { timeout: 20000 });
  ok("A: modelo referenciado (nenhuma versão nova criada)", (await count("select count(*) n from public.order_versions")) === 1
    && (await count("select count(*) n from public.showcase_items")) === 1);

  // Botão "Showcase" do editor: o mockup da tela vira projeto e vai para a vitrine
  await page.goto(`${SITE}/#/`);
  await wait(page, 1500);
  await page.locator(".tab", { hasText: "Cores" }).first().click();
  await page.locator(".preset").nth(3).click();
  await page.fill(".topbar .project-name >> visible=true", "Regata Vôlei Praia");
  await wait(page, 600);
  await page.locator(".topbar-showcase:visible").click();
  await page.waitForSelector("#vt-title", { timeout: 60000 });
  ok("editor: botão Adicionar ao Showcase salva e abre a publicação", (await page.inputValue("#vt-title")) === "Regata Vôlei Praia");
  const orders = (await supa.db.query("select project_name, client_name, current_version from public.orders order by created_at")).rows;
  ok("editor: projeto de cliente não ganhou versão nova; a vitrine ganhou um projeto próprio",
    orders.length === 2 && orders[0].current_version === 1 && orders[1].client_name === "Vitrine", JSON.stringify(orders));
  await page.locator(".modal input[aria-label='Nova categoria']").fill("Vôlei");
  await page.locator(".modal button", { hasText: "Criar" }).click();
  await wait(page, 800);
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".toast", { timeout: 15000 });
  ok("editor: modelo publicado", (await count("select count(*) n from public.showcase_items")) === 2);

  // "Criar modelo novo" em Minha vitrine: editor em branco, modelo fora do limite e sem aprovação
  await page.goto(`${SITE}/#/vitrine/modelos`);
  await page.locator("button", { hasText: "Criar modelo novo" }).first().click();
  await wait(page, 800);
  if (await page.locator(".modal button", { hasText: "Começar o modelo novo" }).count()) {
    await page.locator(".modal button", { hasText: "Começar o modelo novo" }).click();
  }
  await page.waitForSelector(".toast:visible", { timeout: 15000 });
  ok("Criar modelo novo abre o editor em branco", (await page.inputValue(".topbar .project-name >> visible=true")) === "" && page.url().endsWith("#/"));
  await page.fill(".topbar .project-name >> visible=true", "Modelo Zero Vitrine");
  await wait(page, 1500);
  await page.locator(".topbar-showcase:visible").click();
  await page.waitForSelector("#vt-title", { timeout: 60000 });
  await page.locator(".modal button[type=submit]").click();
  await wait(page, 1500);
  const zero = (await supa.db.query("select showcase, internal_stage from public.orders where project_name = 'Modelo Zero Vitrine'")).rows[0];
  ok("modelo novo da vitrine fica fora do limite e em rascunho", zero?.showcase === true && zero.internal_stage === "draft", JSON.stringify(zero));
  await page.goto(`${SITE}/#/aprovacoes`);
  await wait(page, 2500);
  ok("modelo da vitrine não aparece nas aprovações", !(await page.locator("text=Modelo Zero Vitrine").count()));
  await page.goto(`${SITE}/#/vitrine/modelos`);
  await page.waitForSelector(".vt-item", { timeout: 20000 });
  await page.locator(".vt-item", { hasText: "Modelo Zero Vitrine" }).locator("button[title='Tirar da vitrine']").click();
  await page.locator(".modal button.btn-danger").click();
  await wait(page, 1200);

  // Identidade e publicação
  await page.goto(`${SITE}/#/vitrine/identidade`);
  await page.waitForSelector("#vt-description", { timeout: 20000 });
  await page.fill("#vt-description", "Uniformes esportivos personalizados.\nEntrega em todo o Pará.");
  await page.fill("#vt-city", "Santarém - PA");
  await page.fill("#vt-ig", "@malhariaexemplo");
  await page.fill("#vt-site", "Https://www.malhariaexemplo.com.br");
  await page.locator("#vt-city").click();
  ok("site com Https maiúsculo vira https://", (await page.inputValue("#vt-site")) === "https://www.malhariaexemplo.com.br");
  ok("Instagram com @ fica só o usuário", (await page.inputValue("#vt-ig")) === "malhariaexemplo");
  // capa: uma foto horizontal qualquer do próprio site
  await page.locator("input[aria-label='Imagem de capa']").setInputFiles(COVER);
  await page.waitForSelector(".vt-cover-frame", { timeout: 20000 });
  ok("capa enviada aparece para posicionar", (await page.locator(".vt-cover-frame").count()) === 1);
  ok("sem seletor de cores: a vitrine usa as cores da Aval", (await page.locator("#vt-c1").count()) === 0);
  await snap(page, "03-computador-identidade");
  await page.locator("button", { hasText: "Salvar alterações" }).click();
  await wait(page, 1200);
  await page.goto(`${SITE}/#/vitrine/geral`);
  await page.waitForSelector(".vt-status");
  await page.locator("button", { hasText: "Publicar vitrine" }).click();
  await wait(page, 1500);
  ok("vitrine publicada", (await page.locator(".vt-status").innerText()).includes("no ar"));
  const publicUrl = await page.inputValue("input[aria-label='Link da vitrine']");
  ok("link público com o endereço da gráfica", publicUrl === `${SITE}/vitrine/malharia-exemplo`, publicUrl);
  await page.locator("button", { hasText: "QR Code" }).click();
  await page.waitForSelector(".vt-qr img", { timeout: 10000 });
  ok("QR Code gerado", (await page.locator(".vt-qr img").getAttribute("src")).startsWith("data:image/png"));
  await snap(page, "04-computador-qrcode");
  await page.keyboard.press("Escape");
  ok("link compartilhado conta como passo feito", (await page.locator(".vt-checklist li.is-done").count()) === 5);
  await page.locator("button", { hasText: "Mostrar os primeiros passos no Início de novo" }).click();
  await page.goto(`${SITE}/#/inicio`);
  await page.waitForSelector(".vt-onboarding", { timeout: 20000 });
  ok("primeiros passos voltam no Início e contam o progresso real (5 de 6, falta a logo)", (await page.locator(".vt-onb-count").innerText()) === "5/6");
  await page.goto(`${SITE}/#/vitrine/geral`);
  await page.waitForSelector(".vt-stats");
  ok("estatísticas vazias explicam que aparecem depois das visitas", (await page.locator(".vt-stats").innerText()).includes("aparecem depois das primeiras visitas"));
  await snap(page, "05-computador-visao-geral");

  // B. Visitante sem login, no celular
  const visitor = await newPage(PHONE);
  const v = visitor.page;
  await v.goto(publicUrl);
  await v.waitForSelector(".sv-card", { timeout: 30000 });
  ok("B: visitante sem login vê a vitrine", (await v.locator(".sv-brand-name").innerText()) === "Malharia Exemplo");
  ok("grade sem 3D: só miniaturas estáticas", (await v.locator(".sv-grid canvas").count()) === 0);
  ok("B: dois modelos com imagem estática", (await v.locator(".sv-card").count()) === 2 && (await v.locator(".sv-card img").count()) === 2);
  ok("B: nenhum 3D carregado na grade", (await v.locator("canvas").count()) === 0);
  ok("categorias dinâmicas (Todos, Futebol, Vôlei)", (await v.locator(".sv-tabs button").allInnerTexts()).join("|") === "Todos os modelos|Futebol|Vôlei");
  ok("H: celular sem rolagem lateral", !(await sideways(v)));
  ok("capa no topo e marca embaixo dela, sem ficar em cima da foto", await v.evaluate(() => {
    const cover = document.querySelector(".sv-cover")?.getBoundingClientRect();
    const brand = document.querySelector(".sv-brand")?.getBoundingClientRect();
    return Boolean(cover && brand && brand.top >= cover.bottom - 1);
  }));
  ok("cores da Aval no botão principal", await v.evaluate(() => getComputedStyle(document.querySelector(".sv-tabs button.is-active")).color === "rgb(47, 227, 148)"));
  ok("celular: grade em 2 colunas", await v.evaluate(() => getComputedStyle(document.querySelector(".sv-grid")).gridTemplateColumns.split(" ").length === 2));
  ok("nome e categoria embaixo da imagem, com dica de 3D", (await v.locator(".sv-card", { hasText: "Regata Vôlei Praia" }).innerText()).includes("Ver em 3D")
    && (await v.locator(".sv-card .sv-card-cat").count()) === 2);
  ok("primeira tela já mostra camisas", await v.evaluate(() => document.querySelector(".sv-card-img").getBoundingClientRect().top < window.innerHeight * 0.6));
  await imagesLoaded(v);
  await snap(v, "06-celular-vitrine", true);
  await v.locator(".sv-tabs button", { hasText: "Vôlei" }).click();
  ok("filtro por categoria", (await v.locator(".sv-card").count()) === 1 && (await v.locator(".sv-card strong").innerText()) === "Regata Vôlei Praia");
  await v.locator(".sv-tabs button", { hasText: "Todos" }).click();

  // C. 3D ao abrir o modelo
  await v.locator(".sv-card", { hasText: "Leões Home 2027" }).click();
  await v.waitForSelector(".sv-product-info h1", { timeout: 30000 });
  await v.waitForSelector(".sv-stage canvas", { timeout: 60000 });
  ok("C: o 3D carrega na página do modelo", (await v.locator(".sv-stage canvas").count()) >= 1);
  ok("C: endereço próprio do modelo", /\/vitrine\/malharia-exemplo\/[a-z0-9]{8}$/.test(v.url()), v.url());
  await wait(v, 3000);
  ok("C: a foto do modelo sai da frente quando o 3D abre", (await v.locator(".sv-stage-poster.is-hidden").count()) === 1);
  ok("outros modelos: só miniaturas estáticas", (await v.locator(".sv-others .sv-other").count()) === 1 && (await v.locator(".sv-others canvas").count()) === 0);
  ok("anterior/próximo entre os modelos", (await v.locator(".sv-steps a.sv-step").count()) === 1);
  const bar = await v.locator(".sv-ctas").boundingBox();
  ok("celular: botões do WhatsApp sempre visíveis embaixo", bar && bar.y + bar.height <= PHONE.height + 1 && bar.y > PHONE.height * 0.7, JSON.stringify(bar));
  await imagesLoaded(v);
  await snap(v, "07-celular-modelo-3d");

  // D/E. WhatsApp da gráfica, com as duas mensagens
  const interest = await v.locator(".sv-ctas a", { hasText: "Quero uma dessa" }).getAttribute("href");
  const order = await v.locator(".sv-ctas a", { hasText: "Fazer uma encomenda" }).getAttribute("href");
  const code = v.url().split("/").pop();
  const textOf = (href) => decodeURIComponent(new URL(href).searchParams.get("text"));
  ok("D: abre o WhatsApp da própria gráfica", interest.startsWith("https://wa.me/5593991234567?text="), interest);
  ok("D: mensagem 'Quero uma dessa' identifica o modelo", textOf(interest).startsWith("Olá! Encontrei o modelo Leões Home 2027 na vitrine de vocês")
    && textOf(interest).includes(`código ${code}`) && textOf(interest).includes(`${SITE}/vitrine/malharia-exemplo/${code}`) && textOf(interest).includes("Gráfica: Malharia Exemplo"));
  ok("E: mensagem de encomenda pede orçamento", order.startsWith("https://wa.me/5593991234567?text=") && textOf(order).includes("solicitar um orçamento do modelo Leões Home 2027")
    && textOf(order).includes("quantidades, tamanhos, personalização e valores"));
  const popup = v.context().waitForEvent("page", { timeout: 5000 }).catch(() => null);
  await v.locator(".sv-ctas a", { hasText: "Quero uma dessa" }).click();
  await (await popup)?.close().catch(() => {});
  await v.locator(".sv-ctas a", { hasText: "Fazer uma encomenda" }).click({ modifiers: [] }).catch(() => {});
  await wait(v, 1500);
  const events = (await supa.db.query("select type, count(*)::int n from public.showcase_events group by type")).rows;
  const ev = Object.fromEntries(events.map((e) => [e.type, e.n]));
  ok("estatísticas: visita, modelo aberto e cliques registrados", ev.page_view >= 1 && ev.product_view >= 1 && ev.whatsapp_interest === 1 && ev.whatsapp_order === 1, JSON.stringify(ev));

  // estatísticas no painel
  await page.reload();
  await page.waitForSelector(".vt-numbers", { timeout: 20000 });
  ok("painel mostra as estatísticas reais", (await page.locator(".vt-numbers").innerText()).includes("“Quero uma dessa”"));
  await snap(page, "08-computador-estatisticas");

  // H. tablet e computador
  const tab = await newPage(TABLET);
  await tab.page.goto(publicUrl);
  await tab.page.waitForSelector(".sv-card", { timeout: 30000 });
  ok("H: tablet sem rolagem lateral", !(await sideways(tab.page)));
  await snap(tab.page, "09-tablet-vitrine");
  const desk = await newPage(DESK);
  await desk.page.goto(publicUrl);
  await desk.page.waitForSelector(".sv-card", { timeout: 30000 });
  ok("H: computador sem rolagem lateral", !(await sideways(desk.page)));
  await imagesLoaded(desk.page);
  await snap(desk.page, "10-computador-vitrine");
  await desk.page.locator(".sv-card").first().click();
  await desk.page.waitForSelector(".sv-stage canvas", { timeout: 60000 });
  await wait(desk.page, 3000);
  await snap(desk.page, "11-computador-modelo-3d");

  // Ocultar e G. remover
  await page.goto(`${SITE}/#/vitrine/modelos`);
  await page.waitForSelector(".vt-item");
  await page.locator(".vt-item", { hasText: "Regata Vôlei Praia" }).locator("button", { hasText: "Ocultar" }).click();
  await wait(page, 1200);
  await snap(page, "12-computador-modelos");
  await v.goto(publicUrl);
  await v.waitForSelector(".sv-card", { timeout: 30000 });
  ok("ocultar tira o modelo da vitrine pública", (await v.locator(".sv-card").count()) === 1);
  await page.locator(".vt-item", { hasText: "Leões Home 2027" }).locator("button[aria-label^='Tirar']").click();
  await page.locator(".modal button[type=submit]").click();
  await wait(page, 1200);
  await v.reload();
  await v.waitForSelector(".sv-problem", { timeout: 30000 });
  ok("G: modelo removido some da vitrine", (await v.locator(".sv-card").count()) === 0 && (await v.locator(".sv-problem").innerText()).includes("Novos modelos em breve"));
  ok("G: projeto original continua salvo", (await count("select count(*) n from public.orders where project_name = 'Camisa Leões 2027'")) === 1);
  await snap(v, "13-celular-vitrine-vazia");
  await v.goto(`${SITE}/vitrine/malharia-exemplo/${code}`);
  await v.waitForSelector(".sv-problem", { timeout: 30000 });
  ok("I: link de modelo removido mostra aviso amigável", (await v.locator(".sv-problem h1").innerText()).includes("não está mais disponível"));
  await snap(v, "14-celular-modelo-indisponivel");

  // I. vitrine inexistente e fora do ar
  await v.goto(`${SITE}/vitrine/nao-existe-esta`);
  await v.waitForSelector(".sv-problem", { timeout: 30000 });
  ok("I: vitrine inexistente", (await v.locator(".sv-problem h1").innerText()) === "Vitrine não encontrada");
  await snap(v, "15-celular-vitrine-inexistente");
  await page.goto(`${SITE}/#/vitrine/geral`);
  await page.waitForSelector(".vt-status");
  await page.locator("button", { hasText: "Tirar do ar" }).click();
  await wait(page, 1200);
  await v.goto(publicUrl);
  await v.waitForSelector(".sv-problem", { timeout: 30000 });
  ok("I: vitrine fora do ar mostra aviso", (await v.locator(".sv-problem h1").innerText()).includes("fechada no momento"));

  // I. imagem que não carrega: o card mostra um ícone no lugar
  await page.locator("button", { hasText: "Publicar vitrine" }).click();
  await wait(page, 1000);
  await page.goto(`${SITE}/#/vitrine/modelos`);
  await page.waitForSelector(".vt-item");
  await page.locator(".vt-item", { hasText: "Regata Vôlei Praia" }).locator("button", { hasText: "Mostrar" }).click();
  await wait(page, 1000);
  await v.route("**/storage/v1/object/public/pedidos/**", (route) => route.abort());
  await v.goto(publicUrl);
  await v.waitForSelector(".sv-card", { timeout: 30000 });
  await wait(v, 800);
  ok("I: sem imagem, o card continua com um ícone", (await v.locator(".sv-card .fa-shirt").count()) === 1);
  ok("nenhum erro de página", errors.length === 0, errors.join(" | "));
} catch (error) {
  ok("roteiro terminou sem travar", false, error.stack);
}

await browser.close();
site.close();
supa.server.close();
console.log(results.map(([s, n]) => `${s} ${n}`).join("\n"));
const failed = results.filter(([s]) => s === "ERRO").length;
console.log(`\n${results.length - failed} verificações passaram, ${failed} falharam. Capturas em ${OUT}`);
process.exit(failed ? 1 : 0);
