// Refaz as imagens da página inicial (public/landing/) com o sistema de verdade: uma gráfica de
// exemplo cria três pedidos, os clientes respondem, a produção anda e a vitrine é publicada.
// Também fotografa a camisa em 24 ângulos, para o visitante girar na simulação do cliente.
// Banco local em memória: não toca no Supabase. Nomes e artes são fictícios.
//
// Uso: node scripts/telas-pagina-inicial.mjs [pasta]   (sai em PNG; telas-pagina-inicial-webp.py converte)
// Precisa do Chromium do Playwright instalado.

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-inicial");
const API_PORT = 54341;
const SITE_PORT = 5201;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-inicial");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
  stdio: "ignore",
});
Object.assign(process.env, { EMAIL_DNS_CHECK: "off", SUPABASE_URL: supa.url, SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY, SITE_URL: SITE });
const teste = (await import("../api/teste.js")).default;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === "/api/teste") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] = `200.200.211.${++ip}`;
    return teste(req, res);
  }
  if (url.pathname.startsWith("/api/")) {
    res.writeHead(204);
    return res.end();
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // arquivo que não existe aqui (ex.: /_vercel/insights, só na Vercel): 404, como no site
    if (extname(url.pathname)) {
      res.writeHead(404);
      return res.end();
    }
    file = join(dist, "index.html");
  }
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((resolve) => site.listen(SITE_PORT, resolve));

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const DSF = Number(process.env.DSF || 1);
const wait = (page, ms) => page.waitForTimeout(ms);
const DESK = { width: 1280, height: 800 };
async function newPage(view, more = {}) {
  const context = await browser.newContext({ viewport: view, deviceScaleFactor: DSF, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...more });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aval:apresentacao-vista", "1");
      sessionStorage.setItem("aval:faixa-teste", "mini");
    } catch {
      // nada
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("erro na página:", error.message));
  return page;
}
// sem o aviso do teste, avisos passageiros e contagens por cima da tela
const snap = async (page, name) => {
  await page.addStyleTag({ content: ".trial-chip,.toast,.toasts,.notif-toasts,.notif-toast{display:none!important}" });
  for (const close of await page.locator("button[aria-label='Fechar aviso']").all()) await close.click().catch(() => {});
  await wait(page, 500);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  console.log("ok", name);
};

// Artes fictícias (PNG com fundo transparente)
const font = (file) => readFileSync(join(root, "node_modules/@fontsource", file)).toString("base64");
const ANTON = font("anton/files/anton-latin-400-normal.woff2");
const ARTS = {
  tigres: `<path d="M300 20 410 60v95c0 75-52 118-110 145-58-27-110-70-110-145V60z" fill="#141414"/><path d="M300 46 387 78v77c0 58-39 92-87 116-48-24-87-58-87-116V78z" fill="#fff"/>
    <path d="M250 92c14 50 14 90 2 130 24-38 28-84 14-130zM293 84c14 58 14 104 0 152 28-46 32-100 18-152zM338 92c12 46 10 82-4 116 26-32 32-72 20-116z" fill="#141414"/>
    <text x="300" y="392" font-size="84" fill="#141414">TIGRES DA VILA</text><text x="300" y="640" font-size="260" fill="#fff">10</text><text x="300" y="712" font-size="42" fill="#141414" letter-spacing="4">PADARIA CENTRAL</text>`,
  costas: `<text x="300" y="150" font-size="104" fill="#141414" letter-spacing="4">RAFAEL</text><text x="300" y="560" font-size="430" fill="#fff">10</text>`,
  costas7: `<text x="300" y="150" font-size="104" fill="#141414" letter-spacing="4">RAFAEL</text><text x="300" y="560" font-size="430" fill="#fff">7</text>`,
  falcoes: `<text x="300" y="330" font-size="118" fill="#fff" letter-spacing="3">FALCÕES</text><text x="300" y="640" font-size="300" fill="#ffc400">23</text>`,
  cafe: `<circle cx="430" cy="250" r="44" fill="#f4ead8"/><text x="430" y="272" font-size="58" fill="#1f3b2d">C</text><text x="430" y="326" font-size="24" fill="#f4ead8" letter-spacing="2">CAFÉ CENTRAL</text>`,
  pedal: `<path d="M90 330h420M90 352h420" stroke="#141414" stroke-width="8"/><text x="300" y="300" font-size="120" fill="#141414">ROTA 7</text><text x="300" y="440" font-size="64" fill="#141414" letter-spacing="8">PEDAL CLUBE</text>`,
  logo: `<rect width="600" height="760" fill="#f4efe6"/><path d="M130 250h340l-60 90v230H190V340z" fill="#e8641b"/><text x="300" y="500" font-size="170" fill="#f4efe6">M</text>`,
  corrida: `<text x="300" y="250" font-size="96" fill="#fff">CORRIDA</text><text x="300" y="345" font-size="84" fill="#ffc400">DA CIDADE</text><rect x="110" y="378" width="380" height="8" fill="#fff"/><text x="300" y="560" font-size="180" fill="#fff">10 KM</text><text x="300" y="630" font-size="46" fill="#ffc400" letter-spacing="6">EDIÇÃO 2027</text>`,
  escola: `<circle cx="300" cy="190" r="110" fill="#fff"/><text x="300" y="235" font-size="120" fill="#c8102e">E</text><text x="300" y="420" font-size="92" fill="#fff">INTERCLASSE</text><text x="300" y="560" font-size="130" fill="#fff">2027</text>`,
};
{
  const page = await newPage({ width: 600, height: 760 }, { deviceScaleFactor: 3 });
  for (const [name, art] of Object.entries(ARTS)) {
    await page.setContent(`<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${ANTON})}body{margin:0;background:transparent}</style><svg width="600" height="760" font-family="A" text-anchor="middle">${art}</svg>`);
    await page.evaluate(() => document.fonts.load("40px A").then(() => document.fonts.ready));
    await wait(page, 200);
    await page.screenshot({ path: join(OUT, `arte-${name}.png`), omitBackground: true });
  }
  await page.close();
}

// [projeto, cliente, arte, cor, resposta, gênero, modelo]
const PROJECTS = [
  ["Rota 7 Pedal", "Pedal Clube Rota 7", "pedal", "#f2c230", null, "Masculino", "Mangas compridas"],
  ["Uniforme Café Central", "Café Central", "cafe", "#1f3b2d", "approve", "Feminino", "Gola polo"],
  ["Falcões 2027", "Basquete Falcões", "falcoes", "#1b2a63", "approve", "Masculino", "Basquete"],
  ["Interclasse 2027", "Escola Esperança", "escola", "#c8102e", "changes", "Masculino", "Com manga"],
  ["Corrida da Cidade", "Associação dos Corredores", "corrida", "#16213a", "approve", "Masculino", "Com manga"],
  ["Uniforme Tigres 2027", "Tigres da Vila", "tigres", "#e8641b", "approve", "Masculino", "Com manga"],
];
const SHOWCASE = [
  ["Rota 7 Pedal", "Rota 7 Pedal Clube", "Ciclismo"],
  ["Uniforme Café Central", "Polo Café Central", "Empresas"],
  ["Interclasse 2027", "Interclasse Escolar", "Escolas"],
  ["Falcões 2027", "Falcões Basquete", "Esporte"],
  ["Corrida da Cidade", "Corrida 10 KM", "Esporte"],
  ["Uniforme Tigres 2027", "Tigres da Vila", "Esporte"],
];

try {
  const page = await newPage(DESK);
  await page.goto(`${SITE}/#/teste`);
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", "Malharia Exemplo");
  await page.fill("#tr-name", "Rita Alves");
  await page.fill("#tr-email", "rita.inicial@gmail.com");
  await page.fill("#tr-phone", "93991234567");
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
  await page.waitForSelector(".tour-card", { timeout: 15000 });
  await page.click("text=Agora não, vou explorar sozinho");

  const links = [];
  for (const [project, client, art, color, , gender, style] of PROJECTS) {
    await page.goto(`${SITE}/#/`);
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await wait(page, 2000);
    if (await page.locator("button", { hasText: "Descartar" }).count()) await page.locator("button", { hasText: "Descartar" }).first().click();
    await page.locator(".tab", { hasText: "Modelo" }).first().click();
    await page.locator("button", { hasText: new RegExp(`^\\s*${gender}\\s*$`) }).first().click();
    await page.locator(".model-card", { hasText: style }).first().click();
    await wait(page, 1500);
    await page.locator(".tab", { hasText: "Cores" }).first().click();
    const total = await page.locator(".color-hex").count();
    for (let i = 0; i < Math.min(4, total); i += 1) {
      const hex = page.locator(".color-hex").nth(i);
      await hex.fill(color);
      await hex.press("Enter");
    }
    await page.locator(".tab", { hasText: "Artes" }).first().click();
    await page.locator(".art-card input[type=file]").first().setInputFiles(join(OUT, `arte-${art}.png`));
    await wait(page, 1200);
    if (await page.locator(".art-preview .btn-primary").count()) await page.locator(".art-preview .btn-primary").first().click();
    await wait(page, 600);
    const size = page.locator(".art-adjust input[type=range]").first();
    if (await size.count()) await size.fill("0.72");
    const vertical = page.locator(".art-adjust input[type=range]").nth(2);
    if (await vertical.count()) await vertical.fill("-0.05");
    if (art === "tigres") {
      await page.locator(".art-card", { hasText: "Costas" }).filter({ hasText: "Sem arte" }).first().locator("input[type=file]").first().setInputFiles(join(OUT, "arte-costas7.png"));
      await wait(page, 1200);
      if (await page.locator(".art-preview .btn-primary").count()) await page.locator(".art-preview .btn-primary").first().click();
      await wait(page, 800);
      const back = page.locator(".art-card").nth(1).locator("input[type=range]").first();
      if (await back.count()) await back.fill("0.72");
    }
    // botão de vista embaixo da camisa ("Duplicar em: Frente" copiaria a arte das costas)
    await page.locator(".viewbar button:visible", { hasText: "Frente" }).first().click();
    await wait(page, 1800);
    await page.locator("[data-tour='enviar']:visible").first().click();
    await page.waitForSelector("#send-client");
    await page.fill("#send-client", client);
    await page.fill("#send-project", project);
    await page.locator(".modal button[type=submit]").click();
    await page.waitForSelector(".order-box", { timeout: 60000 });
    links.push(await page.locator("input[aria-label='Link de aprovação']").inputValue());
  }

  // Resposta do cliente pelo link, no celular
  const answer = async (link, name, change) => {
    const client = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    await client.goto(link);
    await client.waitForSelector("text=Aprovar projeto", { timeout: 30000 });
    await client.locator("button", { hasText: change ? "Solicitar alteração" : "Aprovar projeto" }).first().click();
    await client.fill("#answer-name", name);
    if (change) await client.locator(".modal textarea").fill(change);
    await client.locator(".modal button[type=submit]").click();
    await wait(client, 1500);
    await client.context().close();
  };

  // Tigres: o cliente pede uma alteração e a gráfica manda a versão 02 no mesmo link
  await answer(links.at(-1), "Rafael", "Trocar o número das costas para 10.");
  await page.goto(`${SITE}/#/aprovacoes`);
  await page.locator(".order-row", { hasText: "Tigres" }).first().click();
  await page.locator(".btn", { hasText: "Criar nova versão" }).first().click();
  await wait(page, 2500);
  await page.locator(".tab", { hasText: "Artes" }).first().click();
  await page.locator(".art-card").nth(1).locator("input[type=file]").first().setInputFiles(join(OUT, "arte-costas.png"));
  await wait(page, 1200);
  if (await page.locator(".art-preview .btn-primary").count()) await page.locator(".art-preview .btn-primary").first().click();
  await wait(page, 800);
  const backSize = page.locator(".art-card").nth(1).locator("input[type=range]").first();
  if (await backSize.count()) await backSize.fill("0.72");
  await page.locator(".viewbar button:visible", { hasText: "Frente" }).first().click();
  await wait(page, 1800);
  await snap(page, "editor");
  await page.locator("[data-tour='enviar']:visible").first().click();
  if (await page.locator("#send-note").count()) await page.fill("#send-note", "Número das costas trocado para 10.");
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".order-box", { timeout: 60000 });
  await wait(page, 1500);

  // Camisa em 24 ângulos (fundo transparente), pela página que o cliente abre
  {
    const client = await newPage({ width: 900, height: 900 });
    await client.goto(links.at(-1));
    await client.waitForSelector("text=Aprovar projeto", { timeout: 30000 });
    await wait(client, 2500);
    await client.locator("button", { hasText: "Frente" }).first().click();
    await wait(client, 2500);
    const canvas = client.locator("canvas").first();
    const box = await canvas.boundingBox();
    const step = box.height / 24 / 0.85; // OrbitControls: uma volta = altura / rotateSpeed
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    for (let i = 0; i < 24; i += 1) {
      let last = "";
      for (let tries = 0; tries < 30; tries += 1) {
        const now = await canvas.evaluate((el) => el.toDataURL("image/png"));
        if (now === last) break;
        last = now;
        await wait(client, 250);
      }
      writeFileSync(join(OUT, `giro-${String(i).padStart(2, "0")}.png`), Buffer.from(last.split(",")[1], "base64"));
      await client.mouse.move(x, y);
      await client.mouse.down();
      await client.mouse.move(x - step / 2, y);
      await client.mouse.move(x - step, y);
      await client.mouse.up();
    }
    console.log("ok giro");
    await client.context().close();
  }

  for (const [index, [, name, , , action]] of PROJECTS.entries()) {
    if (action) await answer(links[index], index === PROJECTS.length - 1 ? "Rafael" : name, action === "changes" && "Trocar o ano para 2028 e aumentar o escudo.");
  }

  // Projeto com as duas versões e o histórico
  await page.goto(`${SITE}/#/aprovacoes`);
  await page.reload();
  await page.locator(".order-row", { hasText: "Tigres" }).first().click();
  await page.waitForSelector(".detail-grid");
  await wait(page, 2500);
  await snap(page, "projeto");

  // Produção
  await page.locator(".rail-item", { hasText: "Produção" }).click();
  await page.waitForSelector(".kanban");
  await wait(page, 1200);
  await page.locator(".prod-card").first().locator(".btn-primary").click();
  await wait(page, 1200);
  await page.locator(".kanban-col").nth(1).locator(".prod-card-main").click();
  await page.waitForSelector("#prod-owner");
  await page.locator(".stage-option", { hasText: "Produção" }).click();
  await page.fill("#prod-owner", "Marcos");
  await page.fill("#prod-due", new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
  await page.locator(".modal button[type=submit]").click();
  await wait(page, 1500);
  await snap(page, "producao");

  // Logo da gráfica (aparece na vitrine e na página do cliente)
  await page.goto(`${SITE}/#/configuracoes`);
  await page.locator(".logo-row input[type=file], input[type=file][accept*='webp']").first().setInputFiles(join(OUT, "arte-logo.png"));
  await wait(page, 2500);

  // Vitrine: criada pela tela e publicada com os projetos
  await page.goto(`${SITE}/#/vitrine`);
  await page.waitForSelector(".vt-setup", { timeout: 20000 });
  await page.fill("#vt-phone", "(93) 99123-4567");
  await page.locator("button", { hasText: "Criar minha vitrine" }).click();
  await page.waitForSelector(".vt-status", { timeout: 20000 });
  const used = new Set();
  for (const [project, title, category] of SHOWCASE) {
    await page.goto(`${SITE}/#/vitrine/modelos`);
    await page.locator("button", { hasText: "Adicionar modelo" }).first().click();
    await page.waitForSelector(".vt-project", { timeout: 20000 });
    await page.locator(".vt-project", { hasText: project }).click();
    await wait(page, 400);
    await page.fill("#vt-title", title);
    if (!used.has(category)) {
      await page.locator(".modal input[aria-label='Nova categoria']").fill(category);
      await page.locator(".modal button", { hasText: "Criar" }).click();
      used.add(category);
    } else {
      await page.locator("#vt-cat").selectOption({ label: category });
    }
    await wait(page, 700);
    await page.locator(".modal button[type=submit]").click();
    await wait(page, 1500);
  }
  await page.goto(`${SITE}/#/vitrine/identidade`);
  await page.waitForSelector("#vt-description", { timeout: 20000 });
  await page.fill("#vt-description", "Uniformes esportivos personalizados.");
  await page.fill("#vt-city", "Santarém - PA");
  await page.locator("button", { hasText: "Salvar alterações" }).click();
  await wait(page, 1200);
  await page.goto(`${SITE}/#/vitrine/geral`);
  await page.waitForSelector(".vt-status");
  await page.locator("button", { hasText: "Publicar vitrine" }).click();
  await wait(page, 1500);
  await snap(page, "vitrine-painel");
  const url = await page.inputValue("input[aria-label='Link da vitrine']");
  const desk = await newPage(DESK);
  await desk.goto(url);
  await desk.waitForSelector(".sv-card", { timeout: 30000 });
  await wait(desk, 1500);
  await snap(desk, "vitrine-computador");
  await desk.locator(".sv-card", { hasText: "Tigres" }).click();
  await desk.waitForSelector(".sv-stage canvas", { timeout: 60000 });
  await wait(desk, 4000);
  await snap(desk, "vitrine-modelo-computador");
  await desk.context().close();
  const visitor = await newPage({ width: 390, height: 780 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await visitor.goto(url);
  await visitor.waitForSelector(".sv-card", { timeout: 30000 });
  await wait(visitor, 1500);
  await snap(visitor, "vitrine-celular");
  await visitor.locator(".sv-card", { hasText: "Tigres" }).click();
  await visitor.waitForSelector(".sv-stage canvas", { timeout: 60000 });
  await wait(visitor, 4000);
  await snap(visitor, "vitrine-modelo-celular");

  await page.goto(`${SITE}/#/inicio`);
  await page.waitForSelector(".kpi-grid");
  if (await page.locator("button", { hasText: "Esconder por enquanto" }).count()) await page.locator("button", { hasText: "Esconder por enquanto" }).click();
  await wait(page, 1500);
  await snap(page, "inicio");
  await page.goto(`${SITE}/#/aprovacoes`);
  await wait(page, 1500);
  await snap(page, "aprovacoes");
} finally {
  await browser.close();
  site.close();
  supa.server.close();
  rmSync(dist, { recursive: true, force: true });
}
process.exit(0);
