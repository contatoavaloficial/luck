// Confere todas as telas da gráfica em várias larguras (celular, tablet, computador) e usa cada
// ferramenta de verdade: Baixar, modelo, arte, cores, visual, produção (ZIP), envio para aprovação,
// resposta do cliente, link de apresentação, painel, configurações, ajuda e suporte.
// Banco local (supabase/setup.sql num Postgres em memória): não toca no Supabase de verdade.
//
// Uso: node scripts/telas-responsivas.mjs [pasta-das-capturas]
// Precisa do Chromium do Playwright instalado.

import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-telas");
const API_PORT = 54333;
const SITE_PORT = 5194;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-telas");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
  stdio: "ignore",
});
Object.assign(process.env, { EMAIL_DNS_CHECK: "off", SUPABASE_URL: supa.url, SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY, SITE_URL: SITE });
const teste = (await import("../api/teste.js")).default;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".mp4": "video/mp4" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === "/api/teste") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] = `200.200.201.${++ip}`;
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
const results = [];
const errors = [];
const ok = (name, condition, detail = "") => {
  results.push([condition ? "OK " : "ERRO", name + (condition || !detail ? "" : ` → ${detail}`)]);
  if (!condition) console.log("ERRO:", name, detail);
};
const wait = (page, ms) => page.waitForTimeout(ms);
const snap = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) });
const ART = join(root, "public/icons/icon-512.png");

const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const VIEWS = [
  { name: "celular-320", width: 320, height: 568, ...PHONE },
  { name: "celular-360", width: 360, height: 740, ...PHONE },
  { name: "celular-390", width: 390, height: 844, ...PHONE },
  { name: "celular-412", width: 412, height: 915, ...PHONE },
  { name: "celular-deitado", width: 844, height: 390, ...PHONE },
  { name: "tablet-768", width: 768, height: 1024, ...PHONE },
  { name: "computador-1024", width: 1024, height: 768 },
  { name: "computador-1366", width: 1366, height: 768 },
  { name: "computador-1440", width: 1440, height: 900 },
  { name: "computador-1920", width: 1920, height: 1080 },
];
const SHOTS = new Set(["celular-360", "computador-1440"]);

async function newPage(view) {
  const { name, width, height, ...rest } = view;
  const context = await browser.newContext({ viewport: { width, height }, ...rest, locale: "pt-BR", timezoneId: "America/Sao_Paulo", acceptDownloads: true });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aval:apresentacao-vista", "1");
      sessionStorage.setItem("aval:faixa-teste", "mini");
    } catch {
      // nada
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  return { context, page };
}

let signups = 0;
/** Vai para uma área: pela barra lateral (computador) ou pelo menu das áreas (celular). */
async function goArea(page, label) {
  const rail = page.locator(".rail-item", { hasText: label }).first();
  if (await rail.isVisible().catch(() => false)) return rail.click();
  await page.locator(".area-menu-btn >> visible=true").first().click();
  return page.locator(".area-menu .admin-nav-item", { hasText: label }).first().click();
}

async function signup(page) {
  signups += 1;
  await page.goto(`${SITE}/#/teste`);
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", `Gráfica Tela ${signups}`);
  await page.fill("#tr-name", "Rita Alves");
  await page.fill("#tr-email", `rita.tela${signups}@gmail.com`);
  await page.fill("#tr-phone", `939912345${String(signups).padStart(2, "0")}`);
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
  // o guia do primeiro acesso: aqui é pulado (ele tem o próprio teste, npm run test:guia)
  await page.waitForSelector(".tour-card", { timeout: 15000 });
  await page.click("text=Agora não, vou explorar sozinho");
  return `rita.tela${signups}@gmail.com`;
}

/** Problemas de layout na tela atual: rolagem lateral, botão fora da tela, texto cortado, botões encavalados. */
function audit(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const issues = [];
    if (document.documentElement.scrollWidth > vw + 1) issues.push(`rolagem lateral (${document.documentElement.scrollWidth}px > ${vw}px)`);
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (s.display === "none" || s.visibility === "hidden" || node.hidden || Number(s.opacity) === 0) return false;
        // rolado para fora de uma área com rolagem: não está na tela agora
        if (node !== el && s.overflowY !== "visible") {
          const box = node.getBoundingClientRect();
          if (r.bottom <= box.top + 1 || r.top >= box.bottom - 1) return false;
        }
      }
      return !el.closest(".visually-hidden");
    };
    const scroller = (el) => {
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (/(auto|scroll)/.test(s.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
      }
      return false;
    };
    const label = (el) => (el.getAttribute("aria-label") || el.innerText || el.placeholder || el.className || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    // Com uma janela aberta, só conta o que está nela (o resto fica por trás, coberto de propósito).
    const modal = [...document.querySelectorAll(".modal")].find(shown);
    const items = [...document.querySelectorAll("button, a.btn, a.admin-nav-item, input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea, [role=tab]")]
      .filter(shown)
      .filter((el) => !modal || modal.contains(el));
    /** Dá para rolar e tirar o botão de baixo do aviso? */
    const canScrollAway = (el) => {
      for (let node = el.parentElement; node; node = node.parentElement) {
        const s = node === document.documentElement ? { overflowY: "auto" } : getComputedStyle(node);
        if (/(auto|scroll)/.test(s.overflowY) && node.scrollHeight > node.clientHeight + 1) {
          return node.scrollTop + node.clientHeight < node.scrollHeight - 2;
        }
      }
      return false;
    };
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if ((r.left < -1 || r.right > vw + 1) && !scroller(el)) issues.push(`fora da tela: "${label(el)}"`);
      if (el.tagName === "BUTTON" || el.classList.contains("btn")) {
        const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.querySelector("span:not(.visually-hidden)");
        if (text && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== "visible") issues.push(`texto cortado: "${label(el)}"`);
      }
    }
    // Botões da barra de cima não podem encostar uns nos outros.
    const bar = [...document.querySelectorAll(".topbar")].find(shown);
    if (bar) {
      const parts = [...bar.querySelectorAll("button, a, input")].filter(shown).filter((el) => !el.closest(".notif-panel"));
      for (let i = 0; i < parts.length; i += 1) {
        for (let j = i + 1; j < parts.length; j += 1) {
          if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue;
          const a = parts[i].getBoundingClientRect();
          const b = parts[j].getBoundingClientRect();
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) issues.push(`barra de cima encavalada: "${label(parts[i])}" × "${label(parts[j])}"`);
        }
      }
      const name = bar.querySelector(".project-name");
      if (name && shown(name) && name.getBoundingClientRect().width < 90) issues.push(`nome do mockup espremido (${Math.round(name.getBoundingClientRect().width)}px)`);
    }
    // Avisos fixos (atalho do teste) não podem cobrir botões.
    for (const fixed of document.querySelectorAll(".trial-chip, .billing-banner")) {
      if (!shown(fixed)) continue;
      const f = fixed.getBoundingClientRect();
      for (const el of items) {
        if (fixed.contains(el) || el.contains(fixed)) continue;
        const r = el.getBoundingClientRect();
        if (r.left < f.right - 1 && f.left < r.right - 1 && r.top < f.bottom - 1 && f.top < r.bottom - 1 && !canScrollAway(el)) {
          issues.push(`atalho do teste cobre "${label(el)}"`);
        }
      }
    }
    return [...new Set(issues)];
  });
}

async function check(page, view, screen) {
  await wait(page, 350);
  const issues = await audit(page);
  ok(`${view.name} · ${screen}: layout`, issues.length === 0, issues.join("; "));
  if (SHOTS.has(view.name)) await snap(page, `${view.name}-${screen.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`);
}

async function editorTab(page, label) {
  const tab = page.locator(".tab", { hasText: label }).first();
  const open = async () => (await tab.getAttribute("aria-selected")) === "true" && (await page.locator(".workspace.is-sheet-open").count()) === 1;
  if (!(await open())) await tab.click();
  if (!(await open())) await tab.click(); // tocar na aba que já está aberta fecha o painel no celular
  await wait(page, 300);
}

const TABS = ["Modelo", "Artes", "Cores", "Visual", "Produção", "Enviar"];

try {
  // ------------------- 1. Layout em todas as larguras -------------------
  for (const view of VIEWS) {
    const { page, context } = await newPage(view);
    await signup(page);
    await wait(page, 1500);
    await check(page, view, "editor");
    for (const tab of TABS) {
      await editorTab(page, tab);
      await check(page, view, `aba ${tab}`);
      // no celular o painel rola: confere também o fim de cada aba
      await page.evaluate(() => {
        const body = document.querySelector(".panel-body");
        if (body) body.scrollTop = body.scrollHeight;
      });
      await check(page, view, `aba ${tab} (fim)`);
    }
    const baixar = page.locator(".topbar-actions .btn-ghost[title=\"Baixar imagem\"]");
    ok(`${view.name}: botão Baixar visível na barra de cima`, await baixar.isVisible());
    await page.locator("[data-tour='ajuda']:visible").click();
    await page.waitForSelector(".help");
    await check(page, view, "ajuda");
    await page.keyboard.press("Escape");
    await goArea(page, "Aprovações");
    await wait(page, 800);
    await check(page, view, "aprovacoes");
    await goArea(page, /Configurações|Ajustes/);
    await wait(page, 800);
    const sections = await page.locator(".settings-nav-item").count();
    for (let i = 0; i < sections; i += 1) {
      const item = page.locator(".settings-nav-item").nth(i);
      const title = (await item.innerText()).split("\n")[0];
      await item.click();
      await wait(page, 600);
      await check(page, view, `configuracoes ${title}`);
      if (await page.locator(".settings-nav-item").first().isHidden()) await page.goBack(); // no celular a lista e a seção são telas separadas
      await wait(page, 300);
    }
    await context.close();
  }

  // ------------------- 2. Cada ferramenta funcionando -------------------
  for (const view of [VIEWS[2], VIEWS[8]]) {
    const { page, context } = await newPage(view);
    const email = await signup(page);
    await wait(page, 2500);
    const tag = view.name;

    // Baixar (barra de cima)
    let download = page.waitForEvent("download", { timeout: 20000 });
    await page.locator(".topbar-actions .btn-ghost[title=\"Baixar imagem\"]").click();
    let file = await download.catch(() => null);
    ok(`${tag}: Baixar na barra de cima baixa a imagem PNG`, Boolean(file) && file.suggestedFilename().endsWith(".png"));

    // Modelo
    await editorTab(page, "Modelo");
    const models = await page.locator(".model-card").count();
    let allModels = true;
    for (let i = 0; i < models; i += 1) {
      await page.locator(".model-card").nth(i).click();
      await wait(page, 700);
      allModels &&= (await page.locator(".model-card").nth(i).getAttribute("class")).includes("is-active");
    }
    await page.locator(".model-card").first().click();
    await page.locator(".segmented button", { hasText: "Feminino" }).click();
    await wait(page, 600);
    ok(`${tag}: Modelo troca os ${models} tipos e o público`, models >= 4 && allModels && (await page.locator(".segmented button", { hasText: "Feminino" }).getAttribute("class")).includes("is-active"));
    await page.locator(".segmented button", { hasText: "Masculino" }).click();
    await wait(page, 600);

    // Artes
    await editorTab(page, "Artes");
    await page.locator(".art-card input[type=file]").first().setInputFiles(ART);
    await wait(page, 800);
    if (await page.locator(".art-preview .btn-primary").count()) await page.locator(".art-preview .btn-primary").first().click();
    await wait(page, 800);
    ok(`${tag}: Artes aplica a arte na frente`, (await page.locator(".tab-count").innerText().catch(() => "")) === "1");

    // Cores
    await editorTab(page, "Cores");
    await page.locator(".preset").nth(1).click();
    await wait(page, 300);
    const presetOk = (await page.locator(".preset").nth(1).getAttribute("class")).includes("is-active");
    await page.locator(".color-hex").first().fill("#ff0000");
    await page.locator(".color-hex").first().press("Enter");
    await wait(page, 300);
    ok(`${tag}: Cores aplica combinação pronta e código de cor`, presetOk && (await page.locator(".preset-custom.is-active").count()) === 1);

    // Visual
    await editorTab(page, "Visual");
    if (await page.locator(".ambient-card").count()) {
      await page.locator(".ambient-card").nth(1).click();
      await wait(page, 800);
    }
    const ambientOk = (await page.locator(".ambient-card.is-active").count()) === 1;
    await page.locator(".angle-grid .chip", { hasText: "Costas" }).click();
    await page.locator(".btn", { hasText: "Girar 360°" }).click();
    await page.locator(".btn", { hasText: "Centralizar" }).click();
    await page.locator(".panel-content .btn", { hasText: "Tela cheia" }).click();
    await wait(page, 500);
    const presenting = (await page.locator(".app-editor.is-presenting").count()) === 1;
    await page.keyboard.press("Escape");
    if (await page.locator(".app-editor.is-presenting").count()) {
      await page.locator(".viewbar button[aria-label*='tela cheia' i], .viewbar button[title*='tela cheia' i]").first().click().catch(() => {});
    }
    await wait(page, 400);
    ok(`${tag}: Visual troca ambiente, ângulo, giro e tela cheia`, ambientOk && presenting);
    if (await page.locator(".app-editor.is-presenting").count()) await page.evaluate(() => document.exitFullscreen?.().catch(() => {}));
    download = page.waitForEvent("download", { timeout: 20000 });
    await page.locator(".panel-content .btn", { hasText: "Baixar imagem" }).click();
    file = await download.catch(() => null);
    ok(`${tag}: Baixar imagem (aba Visual) funciona`, Boolean(file) && file.suggestedFilename().endsWith(".png"));

    // Produção: gráfica nova ainda sem medidas → "Testar com medidas de exemplo"
    await editorTab(page, "Produção");
    const samples = page.locator(".prod-start .btn-primary");
    ok(`${tag}: Produção sem medidas mostra o caminho para começar`, (await samples.count()) === 1);
    if (await samples.count()) {
      await samples.click();
      await page.waitForSelector(".notice-test", { timeout: 15000 });
    }
    const skip = page.locator(".btn", { hasText: "Desmarcar as peças sem medida" });
    if ((await skip.count()) && (await skip.isEnabled())) await skip.click();
    const pack = page.locator(".btn", { hasText: "Gerar pacote para gráfica" });
    if (await pack.isEnabled()) {
      download = page.waitForEvent("download", { timeout: 180000 });
      await pack.click();
      file = await download.catch(() => null);
      ok(`${tag}: Produção gera o ZIP para a gráfica`, Boolean(file) && file.suggestedFilename().endsWith(".zip"), file ? file.suggestedFilename() : "sem download");
    } else {
      ok(`${tag}: Produção com o botão do pacote liberado`, false, "botão desligado");
    }

    // Enviar para aprovação
    await page.locator("[data-tour='enviar']").click();
    await page.waitForSelector("#send-client");
    await page.fill("#send-client", "Time Azul FC");
    await page.fill("#send-project", "Uniforme 2027");
    await page.locator(".modal button[type=submit]").click();
    await page.waitForSelector(".order-box", { timeout: 60000 });
    const approval = await page.locator("input[aria-label='Link de aprovação']").inputValue();
    ok(`${tag}: Enviar para aprovação cria o pedido e o link`, /\?p=/.test(approval), approval);
    await check(page, view, "pedido enviado");

    // Cliente responde pelo celular
    const client = await newPage(VIEWS[2]);
    await client.page.goto(approval);
    await client.page.waitForSelector("text=Aprovar projeto", { timeout: 30000 });
    await wait(client.page, 1500);
    await check(client.page, VIEWS[2], `cliente aprova (${tag})`);
    await client.page.locator("button", { hasText: "Aprovar projeto" }).first().click();
    await client.page.fill("#answer-name", "João do Time");
    await client.page.locator(".modal button[type=submit]").click();
    await wait(client.page, 2000);
    ok(`${tag}: cliente aprova pelo link`, (await client.page.getByText("aprovado", { exact: false }).count()) > 0);
    ok(`${tag}: página do cliente sem guia e sem ajuda`, (await client.page.locator(".tour, .help-btn").count()) === 0);
    await client.context.close();

    // Link de apresentação: "Falar com a malharia" vai para o WhatsApp da gráfica
    await editorTab(page, "Enviar");
    await page.locator(".btn", { hasText: "Gerar link de apresentação" }).click();
    await page.waitForSelector("input[aria-label='Link do cliente']", { timeout: 60000 });
    const presentation = await page.locator("input[aria-label='Link do cliente']").inputValue();
    const viewer = await newPage(VIEWS[2]);
    await viewer.page.goto(presentation);
    await viewer.page.waitForSelector(".client-head", { timeout: 30000 });
    await wait(viewer.page, 1500);
    const contact = await viewer.page.locator(".client-contact").getAttribute("href").catch(() => "");
    ok(`${tag}: link de apresentação leva o cliente ao WhatsApp da gráfica (não da Aval)`, /wa\.me\/55939912345/.test(contact || ""), contact);
    await viewer.context.close();

    // Painel: o pedido aparece aprovado
    await goArea(page, "Aprovações");
    await wait(page, 1500);
    ok(`${tag}: painel mostra o pedido aprovado`, (await page.locator(".order-row", { hasText: "Uniforme 2027" }).count()) === 1);
    await page.locator(".order-row", { hasText: "Uniforme 2027" }).click();
    await wait(page, 1200);
    await check(page, view, "pedido aberto");
    const newVersion = page.locator(".btn", { hasText: "Criar nova versão" });
    if (await newVersion.count()) {
      await newVersion.first().click();
      await wait(page, 1500);
      ok(`${tag}: "Criar nova versão" volta ao editor com o pedido`, !(await page.locator(".app-editor").getAttribute("hidden")) && (await page.locator(".order-box").count()) === 1);
    }

    // Suporte: no teste, sem WhatsApp da Aval; assinante, com
    await page.locator("[data-tour='ajuda']:visible").click();
    await page.waitForSelector(".help");
    ok(`${tag}: no teste grátis a ajuda não mostra o WhatsApp da Aval`, (await page.locator(".help-support").count()) === 0);
    await page.keyboard.press("Escape");
    await supa.db.query("update public.shops set status = 'active', plan = 'essencial', current_period_end = now() + interval '30 days' where owner_email = $1", [email]);
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await wait(page, 1500);
    await page.locator("[data-tour='ajuda']:visible").click();
    await page.waitForSelector(".help");
    const support = await page.locator(".help-support a").getAttribute("href").catch(() => "");
    ok(`${tag}: assinante vê o suporte no WhatsApp da Aval (85 98158-4808)`, (support || "").includes("wa.me/5585981584808"), support);
    await check(page, view, "ajuda assinante");
    await page.keyboard.press("Escape");
    await editorTab(page, "Enviar");
    await page.evaluate(() => {
      const body = document.querySelector(".panel-body");
      if (body) body.scrollTop = body.scrollHeight;
    });
    ok(`${tag}: assinante tem o botão WhatsApp da Aval na aba Enviar`, (await page.locator(".panel-content a.btn-whatsapp", { hasText: "WhatsApp da Aval" }).count()) === 1);
    await check(page, view, "suporte na aba enviar");
    await context.close();
  }
} finally {
  ok(`nenhum erro de JavaScript${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`, errors.length === 0);
  console.log(results.map((r) => r.join(" ")).join("\n"));
  await browser.close();
  site.close();
  supa.server.close();
}
const failed = results.filter((r) => r[0] !== "OK ").length;
console.log(`\n${results.length - failed} de ${results.length} verificações OK. Capturas em ${OUT}`);
process.exit(failed ? 1 : 0);
