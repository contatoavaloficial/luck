// Grava os vídeos tutoriais da Central de ajuda usando o app de verdade (build local + banco local
// em memória, como os testes): conta de teste, mockup, envio, cliente pedindo alteração, nova versão
// e aprovação. Sai um .webm por trecho; os .mp4 de public/tutoriais/ são feitos com o ffmpeg
// (comandos em docs/guia-primeiros-passos.md).
//
// Uso: node scripts/gravar-tutoriais.mjs [pasta-de-saida]
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync, renameSync } from "node:fs";
import { join, extname } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } = await import(root + "supabase/tests/servidor-local.mjs");
const TEMA = "geral";
const OUT = process.argv[2] || join(root, "capturas-tutoriais");
mkdirSync(OUT, { recursive: true });
const T = {
  geral: { shop: "Gráfica Exemplo", client: "Corrida da Cidade", project: "Camisa da corrida", art1: join(root, "scripts/tutoriais/corrida-v1.png"), art2: join(root, "scripts/tutoriais/corrida-v2.png"),
    pedido: "Em vez de 5 KM é 10 KM, por favor.", mudou: "5 KM virou 10 KM", quem: "Paula (Corrida da Cidade)" },
}[TEMA];

const API_PORT = 54339, SITE_PORT = 5199, SITE = `http://localhost:${SITE_PORT}`;
const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-tutoriais");
execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
    cwd: root, env: { ...process.env, VERCEL: "1", VITE_SUPABASE_URL: `http://localhost:${API_PORT}`, VITE_SUPABASE_ANON_KEY: TEST_KEY }, stdio: "ignore" });
Object.assign(process.env, { EMAIL_DNS_CHECK: "off", SUPABASE_URL: supa.url, SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY, SITE_URL: SITE });
const teste = (await import(root + "api/teste.js")).default;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
let ip = 0;
const site = createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === "/api/teste") { let raw = ""; for await (const c of req) raw += c; req.body = raw ? JSON.parse(raw) : {}; req.headers["x-real-ip"] = `200.200.209.${++ip}`; return teste(req, res); }
  if (url.pathname.startsWith("/api/")) { res.writeHead(204); return res.end(); }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) { if (extname(url.pathname)) { res.writeHead(404); return res.end(); } file = join(dist, "index.html"); }
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
});
await new Promise((r) => site.listen(SITE_PORT, r));

const require = createRequire(root + "package.json");
const { chromium } = require("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const DESK = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };

const OVERLAY = () => {
  const css = `#cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:88%;background:rgba(10,12,20,.9);color:#fff;font:600 20px/1.35 Inter,system-ui,sans-serif;padding:12px 20px;border-radius:14px;z-index:2147483647;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.4);pointer-events:none;transition:opacity .25s}
  #cap:empty{opacity:0} #cap b{color:#7CFFB0}
  #cur{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(255,196,0,.55);border:3px solid #ffb300;z-index:2147483647;pointer-events:none;transition:transform .7s cubic-bezier(.4,0,.2,1)}
  #cur.tap{animation:tap .45s} @keyframes tap{50%{box-shadow:0 0 0 14px rgba(255,179,0,.35)}}
  @media (max-width:500px){#cap{font-size:16px;bottom:auto;top:12px;padding:10px 14px}}`;
  const add = () => { if (document.getElementById("cap")) return; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
    const c = document.createElement("div"); c.id = "cap"; document.body.appendChild(c); const k = document.createElement("div"); k.id = "cur"; k.style.transform = `translate(${innerWidth / 2}px,${innerHeight / 2}px)`; document.body.appendChild(k); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", add) : add();
  window.__cap = (t) => { add(); document.getElementById("cap").innerHTML = t || ""; };
  window.__cur = (x, y, tap) => { add(); const k = document.getElementById("cur"); k.style.transform = `translate(${x}px,${y}px)`; if (tap) { k.classList.remove("tap"); void k.offsetWidth; k.classList.add("tap"); } };
  try { localStorage.setItem("aval:apresentacao-vista", "1"); sessionStorage.setItem("aval:faixa-teste", "mini"); } catch {}
};

async function ctx(view, name, record = true) {
  const { width, height, ...rest } = view;
  const context = await browser.newContext({ viewport: { width, height }, ...rest, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    ...(record ? { recordVideo: { dir: join(OUT, "raw-" + name), size: { width, height } } } : {}) });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror", name, e.message));
  return { context, page, name };
}
const W = (p, ms) => p.waitForTimeout(ms);
const cap = async (p, t, ms = 0) => { await p.evaluate((x) => window.__cap(x), t); if (ms) await W(p, ms); };
async function point(p, loc) { const l = typeof loc === "string" ? p.locator(loc).first() : loc; await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); await p.evaluate(([x, y]) => window.__cur(x, y), [b.x + b.width / 2, b.y + b.height / 2]); await W(p, 850); return l; }
async function tap(p, loc, after = 700) { const l = await point(p, loc); const b = await l.boundingBox(); await p.evaluate(([x, y]) => window.__cur(x, y, true), [b.x + b.width / 2, b.y + b.height / 2]); await l.click(); await W(p, after); }
async function typeIn(p, sel, text) { await tap(p, sel, 200); await p.locator(sel).first().pressSequentially(text, { delay: 45 }); await W(p, 400); }
async function editorTab(p, label) { await tap(p, p.locator(".tab", { hasText: label }).first(), 900); }
async function shrink(p) {
  const z = p.locator(".art-adjust input[type=range]").first(); if (!(await z.count())) return;
  await point(p, z);
  for (const v of [0.9, 0.8, 0.7, 0.62]) { await z.fill(String(v)); await W(p, 350); }
  const y = p.locator(".art-adjust input[type=range]").nth(2); if (await y.count()) { await y.fill("-0.06"); await W(p, 400); }
  await W(p, 1200);
}
async function finish(c) { const v = c.page.video(); await c.context.close(); if (v) renameSync(await v.path(), join(OUT, c.name + ".webm")); }

// ---------- conta (sem gravar) ----------
const setup = await ctx(DESK, "setup", false);
{ const p = setup.page; const email = `exemplo.${TEMA}@gmail.com`;
  await p.goto(`${SITE}/#/teste`); await p.waitForSelector("#tr-shop");
  await p.fill("#tr-shop", T.shop); await p.fill("#tr-name", "Exemplo"); await p.fill("#tr-email", email); await p.fill("#tr-phone", "22997690000");
  await p.check(".check-row input"); await p.click("button[type=submit]"); await p.waitForSelector("#tr-code"); await p.fill("#tr-code", TEST_CODE); await p.click("button[type=submit]");
  await p.waitForSelector(".topbar", { timeout: 30000 });
  await p.waitForSelector(".tour-card", { timeout: 15000 }).catch(() => {});
  if (await p.locator("text=Agora não, vou explorar sozinho").count()) await p.click("text=Agora não, vou explorar sozinho");
  await W(p, 800);
}
const state = await setup.context.storageState();
await setup.context.close();

async function deskCtx(name) {
  const c = await ctx(DESK, name); await c.context.addCookies(state.cookies);
  // mesma sessão: copia o localStorage
  await c.context.addInitScript((origins) => { const o = origins.find((x) => x.origin === location.origin); if (o && !sessionStorage.getItem("__seed")) { for (const { name, value } of o.localStorage) localStorage.setItem(name, value); sessionStorage.setItem("__seed", "1"); } }, state.origins);
  return c;
}

// ---------- vídeo 1: montar e enviar ----------
const A = await deskCtx("1-montar-e-enviar"); let link;
{ const p = A.page; await p.goto(`${SITE}/#/`); await p.waitForSelector(".topbar", { timeout: 30000 }); await W(p, 2500);
  if (await p.locator(".tour-card").count()) { await p.keyboard.press("Escape"); await W(p, 500); }
  await cap(p, "Este é o editor da Aval. Vamos montar a camisa do pedido.", 2500);
  await editorTab(p, "Modelo"); await cap(p, "1. Na aba <b>Modelo</b>, escolha o tipo de camisa.", 1200);
  await tap(p, p.locator(".model-card").first(), 1500);
  await editorTab(p, "Artes"); await cap(p, "2. Na aba <b>Artes</b>, envie a arte da frente (PNG com fundo transparente fica melhor).", 1500);
  await point(p, p.locator(".art-card label.icon-btn").first());
  await p.locator(".art-card input[type=file]").first().setInputFiles(T.art1); await W(p, 1500);
  if (await p.locator(".art-preview .btn-primary").count()) await tap(p, p.locator(".art-preview .btn-primary").first(), 1500);
  await cap(p, "Ajuste o tamanho e a posição da arte no peito.", 300);
  await shrink(p);
  await editorTab(p, "Cores"); await cap(p, "3. Na aba <b>Cores</b>, cole o código da cor em cada parte. Aqui, azul-marinho.", 1200);
  for (let i = 0; i < 4; i++) { const hex = p.locator(".color-hex").nth(i); await tap(p, hex, 150); await hex.fill(""); await hex.pressSequentially("#16213a", { delay: i ? 25 : 70 }); await hex.press("Enter"); await W(p, i ? 500 : 1200); }
  await W(p, 1500);
  await cap(p, "Pronto: a camisa em 3D, com a arte e a cor certas.", 3000);
  await cap(p, "4. Agora toque em <b>Enviar para aprovação</b>.", 300); await tap(p, "[data-tour='enviar']", 1200);
  await cap(p, "Coloque o nome do cliente e do projeto.", 300);
  await typeIn(p, "#send-client", T.client); await typeIn(p, "#send-project", T.project);
  await tap(p, p.locator(".modal button[type=submit]"), 500);
  await p.waitForSelector(".order-box", { timeout: 60000 }); await W(p, 1200);
  link = await p.locator("input[aria-label='Link de aprovação']").inputValue();
  await cap(p, "Pronto! A Aval cria o link do pedido. Mande pelo botão do <b>WhatsApp</b> ou copie o link.", 300);
  const wa = p.locator(".order-box a, .order-box button", { hasText: /WhatsApp/i }).first(); if (await wa.count()) await point(p, wa);
  await W(p, 4000); await cap(p, "", 500);
}
await finish(A);

// ---------- vídeo 2: cliente pede alteração (celular) ----------
const B = await ctx(PHONE, "2-cliente-pede-alteracao");
{ const p = B.page; await p.goto(link); await p.waitForSelector("text=Aprovar projeto", { timeout: 30000 }); await W(p, 2000);
  await cap(p, "Assim o seu cliente vê o link, no celular.", 2500);
  await cap(p, "Ele gira a camisa com o dedo e vê de todos os lados.", 300);
  const box = await p.locator("canvas").first().boundingBox().catch(() => null);
  if (box) { const y = box.y + box.height / 2; await p.evaluate(([x, y]) => window.__cur(x, y), [box.x + 80, y]); await W(p, 700);
    await p.mouse.move(box.x + 80, y); await p.mouse.down(); for (let i = 0; i <= 20; i++) { const x = box.x + 80 + i * 11; await p.mouse.move(x, y); await p.evaluate(([x, y]) => window.__cur(x, y), [x, y]); await W(p, 45); } await p.mouse.up(); }
  await W(p, 1500);
  const frente = p.locator("button", { hasText: "Frente" }).first(); if (await frente.count()) { await cap(p, "Ou toca em <b>Frente</b>, <b>Costas</b> e mangas para ver cada lado.", 300); await tap(p, frente, 2000); }
  await cap(p, "Não gostou de algo? Ele toca em <b>Solicitar alteração</b>.", 300);
  await tap(p, p.locator("button", { hasText: "Solicitar alteração" }).first(), 900);
  await cap(p, "Escreve o que quer mudar e o nome dele.", 300);
  await typeIn(p, "#answer-message", T.pedido); await typeIn(p, "#answer-name", T.quem);
  await tap(p, p.locator(".modal button[type=submit]"), 2500);
  await cap(p, "Pronto. O cliente não mexe na sua arte: ele só pede, e quem altera é você.", 4500); await cap(p, "", 300);
}
await finish(B);

// ---------- vídeo 3: você ajusta e manda a versão 2 ----------
const C = await deskCtx("3-voce-ajusta");
{ const p = C.page; await p.goto(`${SITE}/#/`); await p.waitForSelector(".topbar", { timeout: 30000 }); await W(p, 2000);
  await cap(p, "Do seu lado, o <b>sino</b> avisa na hora que o cliente respondeu.", 300);
  await tap(p, ".notif-bell:visible", 2200);
  const item = p.locator(".notif-item-main").first();
  if (await item.count()) { await cap(p, "Toque no aviso para abrir o pedido.", 300); await tap(p, item, 1800); }
  if (!(await p.locator(".btn", { hasText: "Criar nova versão" }).count())) { await tap(p, "[data-tour='aprovacoes']:visible", 1800); await tap(p, p.locator(".order-row", { hasText: T.project }).first(), 1500); }
  await cap(p, "Abra o pedido: o comentário do cliente está aqui.", 300);
  const msg = p.getByText(T.pedido.slice(0, 20), { exact: false }).first(); if (await msg.count()) await point(p, msg);
  await W(p, 3500);
  await cap(p, "Você corrige a arte no seu programa (Corel, Photoshop…) e toca em <b>Criar nova versão</b>.", 300);
  await tap(p, p.locator(".btn", { hasText: "Criar nova versão" }).first(), 2500);
  await editorTab(p, "Artes"); await cap(p, "Na aba <b>Artes</b>, troque pela arte corrigida.", 300);
  await point(p, p.locator(".art-card label.icon-btn").first());
  await p.locator(".art-card input[type=file]").first().setInputFiles(T.art2); await W(p, 1500);
  if (await p.locator(".art-preview .btn-primary").count()) await tap(p, p.locator(".art-preview .btn-primary").first(), 1500);
  await shrink(p);
  await cap(p, "Toque em <b>Enviar nova versão</b>.", 300);
  await tap(p, "[data-tour='enviar']", 1200);
  if (await p.locator("#send-note").count()) await typeIn(p, "#send-note", T.mudou);
  await tap(p, p.locator(".modal button[type=submit]"), 500);
  await p.waitForSelector(".order-box", { timeout: 60000 }); await W(p, 1000);
  await cap(p, "Pronto: a versão 2 já está no <b>mesmo link</b>. Não precisa mandar outro.", 4500); await cap(p, "", 300);
}
await finish(C);

// ---------- vídeo 4: cliente aprova a versão 2 ----------
const D = await ctx(PHONE, "4-cliente-aprova");
{ const p = D.page; await p.goto(link); await p.waitForSelector("text=Aprovar projeto", { timeout: 30000 }); await W(p, 2000);
  await cap(p, "O cliente abre o mesmo link e já vê a versão 2.", 3500);
  await tap(p, p.locator("button", { hasText: "Aprovar projeto" }).first(), 900);
  await cap(p, "Tocou em <b>Aprovar projeto</b>, escreveu o nome e confirmou.", 300);
  await typeIn(p, "#answer-name", T.quem); await tap(p, p.locator(".modal button[type=submit]"), 2500);
  await cap(p, "Aprovado! Você recebe o aviso e o pedido fica registrado com data e hora.", 4500); await cap(p, "", 300);
}
await finish(D);

// ---------- painel final (computador) ----------
const E = await deskCtx("5-painel-aprovado");
{ const p = E.page; await p.goto(`${SITE}/#/`); await p.waitForSelector(".topbar", { timeout: 30000 }); await W(p, 1500); await tap(p, "[data-tour='aprovacoes']:visible", 1500);
  await cap(p, "No painel, o pedido aparece como <b>Aprovado</b>, com todas as versões guardadas.", 300);
  const row = p.locator(".order-row", { hasText: T.project }).first(); if (await row.count()) { await tap(p, row, 1500); }
  await W(p, 3500); await cap(p, "", 300);
}
await finish(E);
console.log("LINK", link);
await browser.close(); site.close(); await supa.close?.(); process.exit(0);
