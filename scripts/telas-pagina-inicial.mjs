// Refaz as imagens da página inicial (public/landing/) com o sistema de verdade: uma gráfica de
// exemplo cria oito pedidos, os clientes respondem, a produção anda e a vitrine é publicada.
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

// Artes fictícias: as mesmas da página inicial (src/showcase/kits.js), uma imagem por peça
// [projeto, cliente, uniforme, cor, resposta, gênero, modelo na tela, modelo, nome, número]
const PROJECTS = [
  ["Rota 7 Pedal", "Pedal Clube Rota 7", "pedal", "#f2c230", null, "Masculino", "Mangas compridas", "longa"],
  ["Uniforme Café Central", "Café Central", "empresa", "#1f3b2d", "approve", "Feminino", "Gola polo", "polo"],
  ["Interclasse 2027", "Escola Esperança", "escola", "#c8102e", "changes", "Masculino", "Com manga", "manga", "MARINA", "8"],
  ["Goleiro Tigres 2027", "Tigres da Vila", "goleiro", "#cdde52", null, "Masculino", "Com manga", "manga", "ANDRÉ", "1"],
  ["Trovão FC 2027", "Trovão FC", "listrada", "#c3142d", "approve", "Masculino", "Com manga", "manga", "BRUNO", "9"],
  ["Falcões 2027", "Basquete Falcões", "basquete", "#1b2a63", "approve", "Masculino", "Basquete", "lakers", "LUCAS", "23"],
  ["Corrida da Cidade", "Associação dos Corredores", "corrida", "#16213a", "approve", "Masculino", "Com manga", "manga"],
  ["Uniforme Tigres 2027", "Tigres da Vila", "time", "#e8641b", "approve", "Masculino", "Com manga", "manga", "RAFAEL", "7"],
];
const SHOWCASE = [
  ["Rota 7 Pedal", "Rota 7 Pedal Clube", "Ciclismo"],
  ["Uniforme Café Central", "Polo Café Central", "Empresas"],
  ["Interclasse 2027", "Interclasse Escolar", "Escolas"],
  ["Goleiro Tigres 2027", "Tigres da Vila Goleiro", "Futebol"],
  ["Trovão FC 2027", "Trovão FC", "Futebol"],
  ["Falcões 2027", "Falcões Basquete", "Basquete"],
  ["Corrida da Cidade", "Corrida 10K", "Corrida"],
  ["Uniforme Tigres 2027", "Tigres da Vila Titular", "Futebol"],
];
const TRIMS = {};
{
  const { buildSync } = require("esbuild");
  const kits = buildSync({ entryPoints: [join(root, "src/showcase/kits.js")], bundle: true, format: "iife", globalName: "Kits", write: false }).outputFiles[0].text;
  const font = (file) => readFileSync(join(root, "node_modules", file)).toString("base64");
  const page = await newPage({ width: 600, height: 600 }, { deviceScaleFactor: 1 });
  await page.setContent(`<style>
    @font-face{font-family:Anton;src:url(data:font/woff2;base64,${font("@fontsource/anton/files/anton-latin-400-normal.woff2")})}
    @font-face{font-family:"Montserrat Variable";font-style:italic;font-weight:100 900;src:url(data:font/woff2;base64,${font("@fontsource-variable/montserrat/files/montserrat-latin-wght-italic.woff2")})}
    body{margin:0;background:#101513}
    p{margin:0;width:600px;height:600px;display:grid;place-items:center;color:#cdde52;font:italic 900 270px/1 "Montserrat Variable";letter-spacing:-22px;text-indent:-30px}
  </style><p>me</p>`);
  await page.addScriptTag({ content: kits });
  await page.evaluate(() => Promise.all([document.fonts.load("40px Anton"), document.fonts.load('italic 900 40px "Montserrat Variable"')]));
  await page.screenshot({ path: join(OUT, "arte-logo.png") });
  const draw = async (file, kit, fabric, style, player, number) => {
    const made = await page.evaluate(
      ([name, options]) => {
        const parts = Kits.hasSleeves(options.style) ? ["front", "back", "sleeve"] : ["front", "back"]; // eslint-disable-line no-undef
        const images = parts.map((part) => [part, Kits.drawKit(name, part, options).toDataURL("image/png")]); // eslint-disable-line no-undef
        return { images, trim: Kits.kitTrim(name, options.fabric) }; // eslint-disable-line no-undef
      },
      [kit, { fabric, style, player, number, scale: 2.4 }],
    );
    for (const [part, url] of made.images) writeFileSync(join(OUT, `arte-${file}-${part}.png`), Buffer.from(url.split(",")[1], "base64"));
    TRIMS[kit] = made.trim;
  };
  for (const [, , kit, color, , , , style, player, number] of PROJECTS) await draw(kit, kit, color, style, player, number);
  await draw("time-v2", "time", "#e8641b", "manga", "RAFAEL", "10");
  await page.close();
}

/** Envia a arte de cada peça pelos cartões do editor (a arte cobre a peça inteira). */
async function putArts(page, file, parts) {
  await page.locator(".tab", { hasText: "Artes" }).first().click();
  for (const [index, part] of parts.entries()) {
    await page.locator(".art-card").nth(index).locator("input[type=file]").first().setInputFiles(join(OUT, `arte-${file}-${part}.png`));
    await wait(page, 1000);
    if (await page.locator(".art-preview .btn-primary").count()) await page.locator(".art-preview .btn-primary").first().click();
    await wait(page, 500);
  }
}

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
  for (const [project, client, kit, color, , gender, label, style] of PROJECTS) {
    await page.goto(`${SITE}/#/`);
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await wait(page, 2000);
    if (await page.locator("button", { hasText: "Descartar" }).count()) await page.locator("button", { hasText: "Descartar" }).first().click();
    await page.locator(".tab", { hasText: "Modelo" }).first().click();
    await page.locator("button", { hasText: new RegExp(`^\\s*${gender}\\s*$`) }).first().click();
    await page.locator(".model-card", { hasText: label }).first().click();
    await wait(page, 1500);
    await page.locator(".tab", { hasText: "Cores" }).first().click();
    const total = await page.locator(".color-hex").count();
    for (let i = 0; i < Math.min(4, total); i += 1) {
      const hex = page.locator(".color-hex").nth(i);
      await hex.fill(color);
      await hex.press("Enter");
    }
    const trim = page.locator("input[aria-label='Código da cor de Gola e acabamentos']");
    await trim.fill(TRIMS[kit]);
    await trim.press("Enter");
    await putArts(page, kit, style === "lakers" ? ["front", "back"] : ["front", "back", "sleeve", "sleeve"]);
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
  await answer(links.at(-1), "Rafael", "Trocar o número para 10.");
  await page.goto(`${SITE}/#/aprovacoes`);
  await page.locator(".order-row", { hasText: "Uniforme Tigres" }).first().click();
  await page.locator(".btn", { hasText: "Criar nova versão" }).first().click();
  await wait(page, 2500);
  await putArts(page, "time-v2", ["front", "back"]);
  await page.locator(".viewbar button:visible", { hasText: "Frente" }).first().click();
  await wait(page, 1800);
  await snap(page, "editor");
  await page.locator("[data-tour='enviar']:visible").first().click();
  if (await page.locator("#send-note").count()) await page.fill("#send-note", "Número trocado para 10.");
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
  await page.locator(".order-row", { hasText: "Uniforme Tigres" }).first().click();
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
    await page.locator(".vt-project", { hasText: project }).first().click();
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
  await desk.locator(".sv-card", { hasText: "Titular" }).click();
  await desk.waitForSelector(".sv-stage canvas", { timeout: 60000 });
  await wait(desk, 4000);
  await snap(desk, "vitrine-modelo-computador");
  await desk.context().close();
  const visitor = await newPage({ width: 390, height: 780 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await visitor.goto(url);
  await visitor.waitForSelector(".sv-card", { timeout: 30000 });
  await wait(visitor, 1500);
  await snap(visitor, "vitrine-celular");
  await visitor.locator(".sv-card", { hasText: "Titular" }).click();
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
