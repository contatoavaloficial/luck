/* eslint-env node */
// Teste de ponta a ponta do AI Design Studio no navegador, sem serviços reais:
// Supabase imitado (servidor-local.mjs), Gemini simulado no formato real da API e site compilado.
// Fluxo: cadastro no teste grátis → Studio → ativar teste do Studio → enviar arte → reconstrução →
// editor de camadas → "Troque o número 78 por 80" → aplicar no uniforme 3D → créditos.
// Uso: node scripts/studio-fluxo.mjs [pasta-das-capturas]

import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TEST_CODE, TEST_KEY, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-studio");
const API_PORT = 54341;
const SITE_PORT = 5193;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
await supa.db.query("update public.studio_config set open_to_all = true");
const dist = join(root, "dist-studio");
if (!process.env.SEM_BUILD) {
  execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
    cwd: root,
    env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: supa.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
    stdio: "ignore",
  });
}

Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
  SUPABASE_URL: supa.url,
  SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
  SITE_URL: SITE,
  GEMINI_API_KEY: "chave-simulada",
  CRM_ALERTS: "off",
});

// Gemini simulado: devolve, no formato da API, a arte "Rádio Tubá" reconstruída em camadas.
const RADIO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200" width="900" height="1200">
<defs><linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b3d91"/><stop offset="1" stop-color="#06204d"/></linearGradient></defs>
<g id="fundo"><rect x="0" y="0" width="900" height="1200" fill="url(#ceu)"/></g>
<g id="logo-radio-tuba"><circle cx="450" cy="230" r="120" fill="#ffd200"/><path d="M390 250 Q450 130 510 250 Z" fill="#0b3d91"/><rect x="430" y="250" width="40" height="70" fill="#0b3d91"/></g>
<g id="texto-radio"><text x="450" y="420" font-family="Anton, sans-serif" font-size="88" fill="#ffffff" text-anchor="middle">RÁDIO TUBÁ</text></g>
<g id="texto-fm"><text x="450" y="500" font-family="Montserrat" font-weight="700" font-size="56" fill="#ffd200" text-anchor="middle">104.9 FM</text></g>
<g id="numero-78"><text x="450" y="860" font-family="Anton" font-size="330" fill="#ffffff" text-anchor="middle">78</text></g>
<g id="assinatura"><text x="450" y="960" font-family="Brush Script MT, cursive" font-size="64" fill="#ffd200" text-anchor="middle">Tubá</text></g>
<g id="frase-inferior"><text x="450" y="1110" font-family="Inter" font-size="36" fill="#cfe0ff" text-anchor="middle">A rádio que toca você</text></g>
</svg>`;
const realFetch = globalThis.fetch;
let geminiCalls = 0;
globalThis.fetch = async (input, options = {}) => {
  if (String(input).includes("generativelanguage.googleapis.com")) {
    geminiCalls += 1;
    const body = JSON.parse(options.body);
    if (body.generationConfig?.imageConfig?.task !== "SVG_LAYERING") return new Response("{}", { status: 400 });
    await new Promise((resolve) => setTimeout(resolve, 2500)); // a IA demora
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/svg+xml", data: Buffer.from(RADIO_SVG).toString("base64") } }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1300, candidatesTokenCount: 2300, thoughtsTokenCount: 2400, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1680 }] },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(input, options);
};

const handlers = {
  "/api/teste": (await import("../api/teste.js")).default,
  "/api/studio": (await import("../api/studio.js")).default,
};
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (handlers[url.pathname]) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    req.body = raw ? JSON.parse(raw) : {};
    req.headers["x-real-ip"] = `200.200.201.${++ip}`;
    return handlers[url.pathname](req, res);
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) {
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
const ok = (name, condition) => {
  results.push([condition ? "OK " : "ERRO", name]);
  if (!condition) console.log("ERRO:", name);
};
let shot = 0;
const snap = async (page, name) => {
  shot += 1;
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${String(shot).padStart(2, "0")}-${name}.png`) });
};

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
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
page.on("console", (m) => m.type() === "error" && !/Failed to load resource|WebGL|GPU|404/i.test(m.text()) && errors.push(m.text()));

try {
  // A arte de teste (desenhada no navegador): fundo azul, logo, textos e o número 78.
  await page.goto(`${SITE}/#/teste`);
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 1200;
    const x = c.getContext("2d");
    x.fillStyle = "#0b3d91";
    x.fillRect(0, 0, 900, 1200);
    x.fillStyle = "#ffd200";
    x.beginPath();
    x.arc(450, 230, 120, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#fff";
    x.textAlign = "center";
    x.font = "bold 88px Arial";
    x.fillText("RÁDIO TUBÁ", 450, 420);
    x.fillStyle = "#ffd200";
    x.font = "bold 56px Arial";
    x.fillText("104.9 FM", 450, 500);
    x.fillStyle = "#fff";
    x.font = "bold 330px Impact";
    x.fillText("78", 450, 860);
    x.font = "36px Arial";
    x.fillStyle = "#cfe0ff";
    x.fillText("A rádio que toca você", 450, 1110);
    return c.toDataURL("image/png").split(",")[1];
  });
  const artPath = join(OUT, "radio-tuba.png");
  writeFileSync(artPath, Buffer.from(png, "base64"));

  // Cadastro no teste grátis da Aval e entrada.
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", "Malharia Studio");
  await page.fill("#tr-name", "Ana Souza");
  await page.fill("#tr-email", "ana.studio@gmail.com");
  await page.fill("#tr-phone", "93991234500");
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
  await page.waitForTimeout(1500);
  // fecha o guia de primeiros passos, se abrir
  if (await page.locator(".tour-card").count()) await page.keyboard.press("Escape");

  // entra pela navegação (barra lateral no computador), como a dona faria
  await page.reload();
  await page.waitForSelector(".topbar", { timeout: 30000 });
  const railStudio = page.locator(".rail-item", { hasText: /Studio/ }).first();
  await railStudio.waitFor({ timeout: 15000 }).catch(() => {});
  const navOk = await railStudio.isVisible().catch(() => false);
  ok("botão do Studio aparece na navegação", navOk);
  if (navOk) await railStudio.click();
  else await page.goto(`${SITE}/#/studio`);
  await page.waitForSelector(".studio-hero", { timeout: 20000 });
  ok("título da tela inicial", (await page.locator(".studio-hero h1").innerText()).includes("Transforme qualquer arte em um projeto editável"));
  ok("saldo começa em 0", (await page.locator(".studio-credits strong").innerText()) === "0");
  await snap(page, "studio-inicio");

  await page.click(".studio-trial .btn-primary");
  await page.waitForFunction(() => document.querySelector(".studio-credits strong")?.textContent === "5");
  ok("teste do Studio: 5 créditos", true);
  ok("cartão do teste some depois de ativar", (await page.locator(".studio-trial").count()) === 0);

  await page.setInputFiles(".studio-drop input[type=file]", artPath);
  await page.waitForSelector(".studio-drop img");
  await snap(page, "studio-imagem-escolhida");
  await page.click(".studio-upload-actions .btn-primary");
  await page.waitForSelector(".studio-steps", { timeout: 15000 });
  await page.waitForSelector(".studio-steps li.is-active", { timeout: 15000 });
  const activeStep = await page.locator(".studio-steps li.is-active strong").innerText();
  ok(`progresso mostra a etapa real (${activeStep})`, /Reconstruindo|Recebendo|Validando|Salvando/.test(activeStep));
  await snap(page, "studio-processando");

  await page.waitForSelector(".layer-editor .le-canvas", { timeout: 30000 });
  await page.waitForTimeout(800);
  ok("Gemini chamado uma vez", geminiCalls === 1);
  const layerNames = await page.locator(".le-layers li strong").allInnerTexts();
  ok(`camadas separadas (${layerNames.length})`, layerNames.length === 7);
  ok("número 78 virou texto editável", layerNames.includes("78"));
  ok("créditos: 4 depois da reconstrução", (await page.locator(".studio-credits strong").innerText()) === "4");
  await snap(page, "editor-camadas");

  await page.fill(".le-assistant input", "Troque o número 78 por 80");
  await page.click(".le-assistant button[type=submit]");
  await page.waitForTimeout(500);
  const textsAfter = await page.locator(".le-canvas text").allTextContents();
  ok("assistente trocou 78 por 80", textsAfter.includes("80") && !textsAfter.includes("78"));
  ok("os outros textos continuam iguais", ["RÁDIO TUBÁ", "104.9 FM", "Tubá", "A rádio que toca você"].every((t) => textsAfter.includes(t)));
  await page.waitForSelector(".le-save.is-saved", { timeout: 10000 });
  ok("salvamento automático", true);
  await snap(page, "editor-numero-80");

  // Troca de cor por comando e desfazer
  await page.fill(".le-assistant input", "Altere o amarelo para verde");
  await page.click(".le-assistant button[type=submit]");
  await page.waitForTimeout(400);
  ok("trocou a cor amarela", (await page.locator(".le-canvas text[fill='#14a44d']").count()) >= 1);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  ok("desfazer volta a cor", (await page.locator(".le-canvas text[fill='#14a44d']").count()) === 0);

  // Remover pede confirmação
  await page.fill(".le-assistant input", "Remova o texto inferior");
  await page.click(".le-assistant button[type=submit]");
  await page.waitForTimeout(300);
  ok("remover mostra prévia e pede confirmação", (await page.locator(".le-assistant .btn-danger").count()) === 1 && !(await page.locator(".le-canvas text").allTextContents()).includes("A rádio que toca você"));
  await page.click(".le-assistant button:has-text('Cancelar')");
  await page.waitForTimeout(300);
  ok("cancelar mantém o texto", (await page.locator(".le-canvas text").allTextContents()).includes("A rádio que toca você"));

  // Edição manual: seleciona e arrasta o número
  const num = page.locator(".le-canvas text", { hasText: "80" });
  const box = await num.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 - 30, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const box2 = await num.boundingBox();
  ok("arrastar move a camada", Math.abs(box2.x - box.x - 40) < 6);
  ok("painel de propriedades abre ao selecionar", (await page.locator(".le-props-body").count()) === 1);
  await snap(page, "editor-selecao");

  // Recarregar mantém as edições (salvas no banco)
  await page.waitForSelector(".le-save.is-saved", { timeout: 10000 });
  await page.reload();
  await page.waitForSelector(".layer-editor .le-canvas", { timeout: 20000 });
  await page.waitForTimeout(500);
  ok("edições continuam depois de recarregar", (await page.locator(".le-canvas text").allTextContents()).includes("80"));
  ok("abrir de novo não gasta crédito", (await page.locator(".studio-credits strong").innerText()) === "4" && geminiCalls === 1);

  // Aplicar no uniforme 3D
  await page.click(".le-top-actions .btn-primary");
  await page.waitForSelector(".modal");
  await snap(page, "aplicar-3d");
  await page.click(".modal .btn-primary");
  await page.waitForFunction(() => location.hash === "#/" || location.hash === "", null, { timeout: 15000 });
  await page.waitForTimeout(2500);
  const toast = await page.locator(".toast").allInnerTexts().catch(() => []);
  ok("arte aplicada no editor 3D", toast.some((t) => /Arte do Studio aplicada/.test(t)));
  await snap(page, "editor-3d-com-arte");

  // Créditos
  await page.goto(`${SITE}/#/studio/creditos`);
  await page.waitForSelector(".studio-credits-page .studio-table", { timeout: 15000 });
  ok("dona vê consumo por pessoa e movimentações", (await page.locator(".studio-credits-page tbody tr").count()) >= 3);
  await snap(page, "creditos");

  // Celular
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${SITE}/#/studio`);
  await page.waitForSelector(".studio-hero");
  const overflow = await page.evaluate(() => document.querySelector(".studio-main").scrollWidth > window.innerWidth + 1);
  ok("celular: tela do Studio sem rolagem lateral", !overflow);
  await snap(page, "celular-studio");
} catch (error) {
  ok(`fluxo travou: ${error.message.split("\n")[0]}`, false);
  await snap(page, "erro").catch(() => {});
} finally {
  ok(`sem erros no navegador${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`, errors.length === 0);
  await browser.close();
  site.close();
  supa.server.close();
  const failed = results.filter(([s]) => s !== "OK ");
  results.forEach(([s, n]) => console.log(s, n));
  console.log(`\n${results.length - failed.length} de ${results.length} verificações do fluxo do Studio passaram. Capturas em ${OUT}`);
  process.exit(failed.length ? 1 : 0);
}
