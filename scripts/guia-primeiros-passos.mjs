// Teste de ponta a ponta do guia de primeiros passos (guia ao vivo + Central de ajuda),
// no celular e no computador, sem tocar no Supabase de verdade: o banco é o supabase/setup.sql
// num Postgres em memória. Faz o cadastro do teste grátis, entra com o código e confere o guia.
//
// Uso: node scripts/guia-primeiros-passos.mjs [pasta-das-capturas]
// Precisa do Chromium do Playwright instalado.

import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-guia");
const API_PORT = 54331;
const SITE_PORT = 5192;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-guia");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
  stdio: "ignore",
});

Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
  SUPABASE_URL: supa.url,
  SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
  SITE_URL: SITE,
});
const teste = (await import("../api/teste.js")).default;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm", ".mp4": "video/mp4" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === "/api/teste") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] = `200.200.200.${++ip}`;
    return teste(req, res);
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
const { chromium, devices } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const results = [];
const errors = [];
const ok = (name, condition) => {
  results.push([condition ? "OK " : "ERRO", name]);
  if (!condition) console.log("ERRO:", name);
};
let shot = 0;
const snap = async (page, name) => {
  shot += 1;
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(OUT, `${String(shot).padStart(2, "0")}-${name}.png`) });
};

async function device(options) {
  const context = await browser.newContext({ ...options, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aval:apresentacao-vista", "1");
      sessionStorage.setItem("aval:faixa-teste", "mini"); // a faixa do teste não cobre as capturas
    } catch {
      // nada
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && !/Failed to load resource|WebGL|GPU/i.test(message.text()) && errors.push(message.text()));
  return { context, page };
}

/** Cadastro no teste grátis e primeira entrada com o código. */
/** Vai para uma área: pela barra lateral (computador) ou pelo menu das áreas (celular). */
async function goArea(page, label) {
  const rail = page.locator(".rail-item", { hasText: label }).first();
  if (await rail.isVisible().catch(() => false)) return rail.click();
  await page.locator(".area-menu-btn >> visible=true").first().click();
  return page.locator(".area-menu .admin-nav-item", { hasText: label }).first().click();
}

async function signup(page, n) {
  await page.goto(`${SITE}/#/teste`);
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", `Malharia Guia ${n}`);
  await page.fill("#tr-name", "Ana Souza");
  await page.fill("#tr-email", `ana.guia${n}@gmail.com`);
  await page.fill("#tr-phone", `9399123450${n}`);
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
}

const cardTitle = (page) => page.locator(".tour-card h2").innerText();
const inside = (box, view) => box && box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width + 1 && box.y + box.height <= view.height + 1;
const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function walkTour(page, label, view) {
  const titles = [];
  await page.waitForSelector(".tour-card", { timeout: 15000 });
  ok(`${label}: guia abre sozinho no primeiro acesso`, (await cardTitle(page)).includes("Bem-vindo"));
  ok(`${label}: boas-vindas falam dos 3 dias grátis`, (await page.locator(".tour-card p").innerText()).includes("3 dias grátis"));
  await snap(page, `${label}-boas-vindas`);
  await page.click(".tour-card .btn-primary");
  for (let i = 0; i < 12; i += 1) {
    await page.waitForTimeout(500);
    const title = await cardTitle(page);
    titles.push(title);
    const card = await page.locator(".tour-card").boundingBox();
    const spot = await page.locator(".tour-spot").boundingBox().catch(() => null);
    ok(`${label}: balão "${title}" inteiro na tela`, inside(card, view));
    if (spot && !/camisa em 3D/.test(title)) ok(`${label}: balão "${title}" não cobre o destaque`, !overlaps(card, spot));
    const slug = title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await snap(page, `${label}-${slug}`);
    if ((await page.locator(".tour-card .btn-primary").innerText()).includes("primeiro mockup")) break;
    await page.click(".tour-card .tour-foot .btn-primary");
  }
  return titles;
}

try {
  // ---------------------------- Celular ----------------------------
  {
    const phone = devices["iPhone 13"];
    const { page, context } = await device(phone);
    await signup(page, 1);
    const titles = await walkTour(page, "celular", phone.viewport);
    ok("celular: passa por modelo, arte, cores, visual, produção, envio, painel e ajuda", titles.length === 9);
    // no passo da aba, a aba certa fica aberta
    await page.click(".tour-card .btn-primary"); // Criar meu primeiro mockup
    await page.waitForTimeout(500);
    ok("celular: guia some ao terminar", (await page.locator(".tour").count()) === 0);
    ok("celular: termina na aba Artes aberta", (await page.locator(".tab.is-active").innerText()).includes("Artes"));
    await snap(page, "celular-depois-do-guia");

    // Recarregar não mostra de novo
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await page.waitForTimeout(6500);
    ok("celular: guia não volta depois de concluído", (await page.locator(".tour").count()) === 0);

    // Primeiros passos marcando sozinhos
    await page.click(".tab >> text=Modelo");
    await page.waitForTimeout(300);
    await page.locator(".model-card").nth(1).click();
    await page.click(".tab >> text=Cores");
    await page.waitForTimeout(300);
    await page.locator(".preset").first().click();
    await page.waitForTimeout(300);
    await page.click("[data-tour='ajuda']:visible");
    await page.waitForSelector(".help");
    const count = await page.locator(".help-start-count").innerText();
    ok("celular: lista de primeiros passos marca modelo e cores (2/5)", count.replace(/\s/g, "") === "2/5");
    await snap(page, "celular-central-de-ajuda");
    // Perguntas frequentes: a 1ª (o cliente altera a arte?) abre com vídeo em pé que toca
    const faq = page.locator("section[aria-labelledby='help-faq-title'] .help-guide-head");
    ok("celular: ajuda tem as perguntas frequentes", (await faq.count()) >= 5);
    await faq.first().click();
    await page.waitForTimeout(300);
    const faqVideo = page.locator(".help-faq.is-open video");
    ok("celular: pergunta do cliente alterar a arte abre com vídeo em pé", (await faqVideo.count()) === 1 && (await faqVideo.getAttribute("class")).includes("is-tall"));
    const playable = await faqVideo.evaluate((v) => new Promise((done) => {
      if (v.readyState >= 1) return done(v.videoHeight > v.videoWidth);
      v.addEventListener("loadedmetadata", () => done(v.videoHeight > v.videoWidth), { once: true });
      v.addEventListener("error", () => done(false), { once: true });
      setTimeout(() => done(false), 8000);
    }));
    ok("celular: vídeo da pergunta carrega do próprio site", playable);
    await page.locator(".help-faq.is-open").scrollIntoViewIfNeeded();
    await snap(page, "celular-pergunta-frequente");
    await faq.first().click();
    await page.locator("section[aria-labelledby='help-guides-title'] .help-guide-head").nth(1).click();
    await page.waitForTimeout(300);
    ok("celular: tutorial da ferramenta abre com o passo a passo", (await page.locator(".help-guide-body li").count()) >= 3);
    await page.locator(".help-guide.is-open").scrollIntoViewIfNeeded();
    await snap(page, "celular-tutorial-artes");
    // "Fazer agora" leva para a aba certa
    await page.locator(".help-steps li", { hasText: "arte" }).locator("button").click();
    await page.waitForTimeout(500);
    ok("celular: 'Fazer agora' fecha a ajuda e abre a aba Artes", (await page.locator(".help").count()) === 0 && (await page.locator(".tab.is-active").innerText()).includes("Artes"));

    // Painel conta como passo
    await goArea(page, "Aprovações");
    await page.waitForTimeout(800);
    await page.click("[data-tour='ajuda']:visible");
    await page.waitForSelector(".help");
    ok("celular: visitar o painel marca o passo (3/5)", (await page.locator(".help-start-count").innerText()).replace(/\s/g, "") === "3/5");
    ok("celular: ajuda mostra o convite para assinar no teste", (await page.locator(".help-plan").count()) === 1);
    // Rever o guia pela ajuda, a partir de outra área
    await page.click(".help-start .btn-primary");
    await page.waitForSelector(".tour-card", { timeout: 5000 });
    ok("celular: 'Ver o guia de novo' volta ao editor e abre o guia", (await cardTitle(page)).includes("Bem-vindo") && !(await page.locator(".app-editor").getAttribute("hidden")));
    // Pular com o X
    await page.click(".tour-close");
    await page.waitForTimeout(300);
    ok("celular: X fecha o guia", (await page.locator(".tour").count()) === 0);
    await context.close();
  }

  // ------------------------- Pular no início -------------------------
  {
    const { page, context } = await device(devices["Pixel 5"]);
    await signup(page, 2);
    await page.waitForSelector(".tour-card", { timeout: 15000 });
    await page.click("text=Agora não, vou explorar sozinho");
    await page.waitForTimeout(300);
    ok("pular: 'Agora não' fecha o guia", (await page.locator(".tour").count()) === 0);
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await page.waitForTimeout(6500);
    ok("pular: quem pulou não vê o guia de novo sozinho", (await page.locator(".tour").count()) === 0);
    ok("pular: botão de ajuda mostra o ponto de primeiros passos pendentes", (await page.locator(".help-btn .help-dot").count()) === 1);
    await snap(page, "pular-ajuda-com-ponto");
    await context.close();
  }

  // ---------------------------- Computador ----------------------------
  {
    const view = { width: 1440, height: 900 };
    const { page, context } = await device({ viewport: view });
    await signup(page, 3);
    const titles = await walkTour(page, "computador", view);
    ok("computador: guia completo", titles.length === 9);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    ok("computador: Esc fecha o guia", (await page.locator(".tour").count()) === 0);
    await page.click("[data-tour='ajuda']:visible");
    await page.waitForSelector(".help");
    await snap(page, "computador-central-de-ajuda");
    await context.close();
  }

  // --------------------- Link do cliente: sem guia ---------------------
  {
    const { page, context } = await device(devices["iPhone 13"]);
    await page.goto(`${SITE}/?p=token-que-nao-existe`);
    await page.waitForTimeout(6000);
    ok("link do cliente (?p=): sem guia e sem botão de ajuda", (await page.locator(".tour, .help-btn").count()) === 0);
    await context.close();
  }
} finally {
  const relevant = errors.filter((text) => !/token|not_found|404/i.test(text));
  ok(`nenhum erro de JavaScript na página${relevant.length ? `: ${relevant.slice(0, 3).join(" | ")}` : ""}`, relevant.length === 0);
  console.log(results.map((r) => r.join(" ")).join("\n"));
  await browser.close();
  site.close();
  supa.server.close();
}
const failed = results.filter((r) => r[0] !== "OK ").length;
console.log(`\n${results.length - failed} de ${results.length} verificações OK. Capturas em ${OUT}`);
process.exit(failed ? 1 : 0);
