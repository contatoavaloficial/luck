// Áreas novas (Início, Produção) e navegação lateral com dados de verdade: cria pedidos pelo editor,
// o cliente aprova pelo link, a produção anda e o Início resume. Tira capturas e confere o layout.
// Banco local (supabase/setup.sql num Postgres em memória): não toca no Supabase de verdade.
//
// Uso: node scripts/aval-areas.mjs [pasta-das-capturas]   (DSF=2 para capturas nítidas)
// Precisa do Chromium do Playwright instalado.

import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { TEST_KEY, TEST_CODE, TEST_SERVICE_KEY, startLocalSupabase } from "../supabase/tests/servidor-local.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = process.argv[2] || join(root, "capturas-aval");
const API_PORT = 54335;
const SITE_PORT = 5196;
const SITE = `http://localhost:${SITE_PORT}`;
mkdirSync(OUT, { recursive: true });

const supa = await startLocalSupabase(API_PORT);
const dist = join(root, "dist-aval");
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
const DSF = Number(process.env.DSF || 1);
const results = [];
const errors = [];
const ok = (name, condition, detail = "") => {
  results.push([condition ? "OK " : "ERRO", name + (condition || !detail ? "" : ` → ${detail}`)]);
  if (!condition) console.log("ERRO:", name, detail);
};
const wait = (page, ms) => page.waitForTimeout(ms);
// fecha os avisos de resposta do cliente antes da captura (eles somem sozinhos na vida real)
const snap = async (page, name) => {
  for (const close of await page.locator("button[aria-label='Fechar aviso']").all()) await close.click().catch(() => {});
  await page.waitForTimeout(250);
  return page.screenshot({ path: join(OUT, `${name}.png`) });
};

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

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, mobile: true };

try {
  const { page, context } = await newPage(DESK);
  await page.goto(`${SITE}/#/teste`);
  await page.waitForSelector("#tr-shop");
  await page.fill("#tr-shop", "Malharia Exemplo");
  await page.fill("#tr-name", "Rita Alves");
  await page.fill("#tr-email", "rita.areas@gmail.com");
  await page.fill("#tr-phone", "93991234567");
  await page.check(".check-row input");
  await page.click("button[type=submit]");
  await page.waitForSelector("#tr-code");
  await page.fill("#tr-code", TEST_CODE);
  await page.click("button[type=submit]");
  await page.waitForSelector(".topbar", { timeout: 30000 });
  await page.waitForSelector(".tour-card", { timeout: 15000 });
  await page.click("text=Agora não, vou explorar sozinho");
  ok("barra lateral aparece no computador", await page.locator(".rail").isVisible());
  ok("barra de cima não repete as áreas no computador", !(await page.locator(".topbar .admin-nav").isVisible()));

  // Três pedidos de verdade, cada um com uma combinação de cores
  const PROJECTS = [
    ["Uniforme 2027", "Time Azul FC", 1],
    ["Camisa Interclasse", "Escola Esperança", 3],
    ["Fardamento Loja", "Mercado Bom Preço", 2],
  ];
  const links = [];
  for (const [project, client, preset] of PROJECTS) {
    await page.goto(`${SITE}/#/`);
    await page.reload();
    await page.waitForSelector(".topbar", { timeout: 30000 });
    await wait(page, 2500);
    await page.locator(".tab", { hasText: "Cores" }).first().click();
    await page.locator(".preset").nth(preset).click();
    await wait(page, 1500);
    await page.locator("[data-tour='enviar']:visible").first().click();
    await page.waitForSelector("#send-client");
    await page.fill("#send-client", client);
    await page.fill("#send-project", project);
    await page.locator(".modal button[type=submit]").click();
    await page.waitForSelector(".order-box", { timeout: 60000 });
    links.push(await page.locator("input[aria-label='Link de aprovação']").inputValue());
  }
  ok("três pedidos enviados", links.length === 3 && links.every((link) => /\?p=/.test(link)));

  // Clientes: dois aprovam, um pede alteração
  for (const [index, action] of [[0, "approve"], [1, "approve"], [2, "changes"]]) {
    const client = await newPage(PHONE);
    await client.page.goto(links[index]);
    if (action === "approve") {
      await client.page.waitForSelector("text=Aprovar projeto", { timeout: 30000 });
      await client.page.locator("button", { hasText: "Aprovar projeto" }).first().click();
      await client.page.fill("#answer-name", "Cliente " + (index + 1));
    } else {
      await client.page.waitForSelector("text=Solicitar alteração", { timeout: 30000 });
      await client.page.locator("button", { hasText: "Solicitar alteração" }).first().click();
      await client.page.fill("#answer-name", "Cliente 3");
      await client.page.locator(".modal textarea").fill("Trocar o azul por verde e aumentar o escudo.");
    }
    await client.page.locator(".modal button[type=submit]").click();
    await wait(client.page, 1500);
    await client.context.close();
  }

  // Produção: o primeiro aprovado vai da fila para Preparação e depois Produção
  await page.locator(".rail-item", { hasText: "Produção" }).click();
  await page.waitForSelector(".kanban");
  await wait(page, 1200);
  ok("produção mostra os dois aprovados na fila", (await page.locator(".kanban-col").first().locator(".prod-card").count()) === 2);
  await page.locator(".prod-card").first().locator(".btn-primary").click();
  await wait(page, 1200);
  ok("pedido vai para Preparação", (await page.locator(".kanban-col").nth(1).locator(".prod-card").count()) === 1);
  await page.locator(".kanban-col").nth(1).locator(".prod-card-main").click();
  await page.waitForSelector("#prod-owner");
  await page.locator(".stage-option", { hasText: "Produção" }).click();
  await page.fill("#prod-owner", "Marcos");
  const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await page.fill("#prod-due", due);
  await page.fill("#prod-note", "Tecido separado");
  await snap(page, "computador-producao-editar");
  await page.locator(".modal button[type=submit]").click();
  await wait(page, 1200);
  ok("pedido em produção com responsável e prazo",
    (await page.locator(".kanban-col").nth(2).locator(".prod-card", { hasText: "Marcos" }).count()) === 1);
  const event = await supa.db.query("select meta from public.order_events where type = 'production' order by id desc limit 1");
  ok("mudança registrada no histórico do pedido", event.rows[0]?.meta?.stage === "producao" && event.rows[0].meta.owner === "Marcos");
  ok("produção sem rolagem lateral", !(await sideways(page)));
  await snap(page, "computador-producao");

  // Início
  await page.locator(".rail-item", { hasText: "Início" }).click();
  await page.waitForSelector(".kpi-grid");
  await wait(page, 1500);
  const kpis = await page.locator(".kpi .kpi-value").allInnerTexts();
  ok("início: 3 projetos, 1 aguardando... indicadores reais", kpis[0] === "3" && kpis[4] === "2" && kpis[5] === "1", kpis.join(","));
  ok("início mostra miniaturas reais", (await page.locator(".project-thumb img").count()) === 3);
  ok("início mostra as respostas dos clientes", (await page.locator(".activity-list li").count()) === 3);
  ok("início sem rolagem lateral", !(await sideways(page)));
  await snap(page, "computador-inicio");
  await page.locator(".home-select select").first().selectOption("Time Azul FC");
  await wait(page, 300);
  ok("filtro por cliente", (await page.locator(".project-card").count()) === 1);

  // Editor: ferramentas à esquerda, desfazer/refazer e salvamento automático com recuperação
  await page.goto(`${SITE}/#/`);
  await page.reload();
  await page.waitForSelector(".topbar >> visible=true", { timeout: 30000 });
  await wait(page, 2500);
  const tabsBox = await page.locator(".app-editor .tabs").boundingBox();
  const stageBox = await page.locator(".app-editor .stage").boundingBox();
  ok("editor: ferramentas numa coluna à esquerda do 3D", tabsBox && stageBox && tabsBox.x + tabsBox.width <= stageBox.x + 1 && tabsBox.height > tabsBox.width);
  await page.locator(".tab", { hasText: "Cores" }).first().click();
  const undoBtn = page.locator(".history-btns button").first();
  const redoBtn = page.locator(".history-btns button").nth(1);
  ok("desfazer começa desligado", await undoBtn.isDisabled());
  const before = await page.locator(".preset.is-active").innerText();
  await page.locator(".preset").nth(4).click();
  await wait(page, 300);
  const changed = await page.locator(".preset.is-active").innerText();
  await undoBtn.click();
  await wait(page, 300);
  ok("desfazer volta as cores", changed !== before && (await page.locator(".preset.is-active").innerText()) === before);
  await redoBtn.click();
  await wait(page, 300);
  ok("refazer aplica de novo", (await page.locator(".preset.is-active").innerText()) === changed);
  await page.keyboard.press("Control+z");
  await wait(page, 300);
  ok("Ctrl+Z desfaz", (await page.locator(".preset.is-active").innerText()) === before);
  await page.fill(".topbar .project-name >> visible=true", "Camisa recuperada");
  await page.locator(".preset").nth(2).click();
  await page.waitForSelector(".autosave-saved", { timeout: 10000 });
  ok("salvamento automático mostra Salvo", await page.locator(".autosave-saved").isVisible());
  await snap(page, "computador-editor");
  await page.reload();
  await page.waitForSelector(".recovery-bar", { timeout: 20000 });
  await snap(page, "computador-editor-recuperar");
  await page.locator(".recovery-bar .btn-primary").click();
  await wait(page, 800);
  await page.locator(".tab", { hasText: "Cores" }).first().click();
  ok("recupera o mockup não terminado", (await page.inputValue(".topbar .project-name >> visible=true")) === "Camisa recuperada"
    && (await page.locator(".preset.is-active").innerText()) === (await page.locator(".preset").nth(2).innerText()));

  // Texto vira arte, gira 90° e o giro vai junto no envio ao cliente
  await page.locator(".tab", { hasText: "Artes" }).first().click();
  await page.locator("button[aria-label='Escrever texto em Frente']").click();
  await page.fill(".text-art textarea", "TIME AZUL\n2027");
  await page.locator(".text-art button[type=submit]").click();
  await page.waitForSelector(".art-preview", { timeout: 15000 });
  ok("texto vira prévia de arte", (await page.locator(".art-preview .art-meta").innerText()).includes("×"));
  await page.locator(".art-preview .btn-primary").click();
  await page.waitForSelector(".art-adjust", { timeout: 10000 });
  await wait(page, 2000); // o aviso "Arte aplicada" some e volta o nome do arquivo
  ok("arte de texto aplicada na frente", (await page.locator(".art-card.is-selected .art-status").innerText()).includes("Texto - TIME AZUL"));
  await page.locator("button[title='Girar 90° para a direita']").click();
  await wait(page, 400);
  ok("girar 90° muda o ângulo", (await page.locator(".art-adjust label", { hasText: "Girar" }).innerText()).includes("90°"));
  await page.locator(".history-btns button").first().click();
  await wait(page, 300);
  ok("desfazer volta o giro", (await page.locator(".art-adjust label", { hasText: "Girar" }).innerText()).includes("(0°)"));
  await page.locator(".history-btns button").nth(1).click();
  await wait(page, 600);
  // Camadas: travar a arte bloqueia ajustes e troca; duplicar leva a arte (com o giro) para outra parte
  await page.locator("button[aria-label='Travar arte de Frente']").click();
  await wait(page, 300);
  ok("travar bloqueia tamanho, giro e remoção",
    (await page.locator(".art-adjust input[type=range]").first().isDisabled())
    && (await page.locator("button[aria-label='Remover arte de Frente']").isDisabled())
    && (await page.locator(".art-card.is-selected .art-lock-badge").count()) === 1);
  await page.locator("button[aria-label='Duplicar arte de Frente em Costas']").click();
  await wait(page, 500);
  ok("duplicar põe a arte nas costas", (await page.locator(".art-card", { has: page.locator(".art-text strong", { hasText: /^Costas/ }) }).locator(".art-status").innerText()).includes("Texto - TIME AZUL"));
  await snap(page, "computador-editor-camadas");
  await page.locator(".history-btns button").first().click();
  await wait(page, 400);
  ok("desfazer tira a cópia", (await page.locator(".art-card", { has: page.locator(".art-text strong", { hasText: /^Costas/ }) }).locator(".art-status").innerText()).includes("Sem arte"));
  await page.locator("button[aria-label='Destravar arte de Frente']").click();
  await wait(page, 300);
  ok("destravar libera os ajustes", !(await page.locator(".art-adjust input[type=range]").first().isDisabled()));
  await wait(page, 2000);
  await snap(page, "computador-editor-texto-girado");
  await page.locator(".app-editor .tab", { hasText: "Produção" }).first().click();
  await wait(page, 2500);
  await snap(page, "computador-editor-producao-girado");
  const sentBodies = [];
  const listen = (request) => request.method() === "POST" && sentBodies.push(request.postData() || "");
  page.on("request", listen);
  await page.locator("[data-tour='enviar']:visible").first().click();
  await page.waitForSelector("#send-client");
  await page.fill("#send-client", "Time Azul FC");
  await page.fill("#send-project", "Camisa com texto");
  // revisão interna: o link só abre depois que alguém com papel de revisão liberar
  await page.locator(".send-stage button", { hasText: "Revisão interna" }).click();
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".order-box", { timeout: 60000 });
  page.off("request", listen);
  ok("giro salvo na versão enviada", sentBodies.some((body) => /"rot":90\b/.test(body)));
  ok("editor avisa que o projeto está em revisão", (await page.locator(".order-box").innerText()).includes("Em revisão interna"));
  const textLink = await page.locator("input[aria-label='Link de aprovação']").inputValue();
  const blocked = await newPage(PHONE);
  await blocked.page.goto(textLink);
  await blocked.page.waitForSelector("text=ainda está sendo preparado", { timeout: 30000 });
  ok("cliente não abre projeto em revisão", true);
  await blocked.context.close();
  await page.keyboard.press("Escape");
  await page.locator(".rail-item", { hasText: "Aprovações" }).click();
  await page.waitForSelector(".order-row", { timeout: 15000 });
  ok("painel mostra a situação Em revisão", (await page.locator(".order-row", { hasText: "Camisa com texto" }).innerText()).includes("Em revisão"));
  await page.locator(".order-row", { hasText: "Camisa com texto" }).click();
  await page.waitForSelector(".review-card", { timeout: 15000 });
  await page.fill("#order-comment", "Conferir o tamanho do texto antes de liberar");
  await page.locator(".comment-form button[type=submit]").click();
  await page.waitForSelector(".comment-list li", { timeout: 10000 });
  ok("comentário da equipe aparece no pedido", (await page.locator(".comment-list").innerText()).includes("Conferir o tamanho"));
  await snap(page, "computador-pedido-revisao");
  await page.locator(".review-card .btn-primary", { hasText: "Aprovar e liberar" }).click();
  await page.waitForFunction(() => !document.querySelector(".review-card.is-review"), null, { timeout: 15000 });
  ok("revisão aprovada libera o projeto", (await page.locator(".detail-head").innerText()).includes("Pendente"));
  const viewer = await newPage(PHONE);
  await viewer.page.goto(textLink);
  await viewer.page.waitForSelector("text=Aprovar projeto", { timeout: 30000 });
  await wait(viewer.page, 3000);
  await snap(viewer.page, "celular-cliente-texto-girado");
  await viewer.context.close();
  await page.locator(".rail-item", { hasText: "Editor" }).click();
  await wait(page, 1200);

  // Outras áreas com o visual novo
  await page.locator(".rail-item", { hasText: "Aprovações" }).click();
  await wait(page, 1500);
  await snap(page, "computador-aprovacoes");
  await page.locator(".order-row").first().click();
  await wait(page, 1500);
  await snap(page, "computador-pedido");
  await page.locator(".rail-item", { hasText: "Ajustes" }).click();
  await wait(page, 1000);
  await snap(page, "computador-configuracoes");

  // Pesquisa global: Ctrl+K acha projetos, clientes e configurações e abre com Enter
  await page.locator(".rail-item", { hasText: "Início" }).click();
  await wait(page, 1200);
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".search-palette");
  await page.waitForSelector(".search-item >> text=Camisa Interclasse", { timeout: 15000 });
  ok("pesquisa abre com Ctrl+K e lista projetos recentes reais", (await page.locator(".search-group", { hasText: "Projetos recentes" }).count()) === 1);
  await page.keyboard.type("esperanca");
  await wait(page, 300);
  const found = await page.locator(".search-item strong").allInnerTexts();
  ok("pesquisa ignora acento e acha projeto e cliente", found.includes("Camisa Interclasse") && found.includes("Escola Esperança"), found.join(","));
  await snap(page, "computador-pesquisa");
  await page.keyboard.press("Enter");
  await wait(page, 1500);
  ok("Enter abre o projeto encontrado", /#\/aprovacoes\/[0-9a-f-]+/.test(page.url()) && (await page.locator(".search-palette").count()) === 0);
  await page.locator(".rail-search").click();
  await page.keyboard.type("medidas");
  await wait(page, 300);
  await page.keyboard.press("Enter");
  await wait(page, 1200);
  ok("pesquisa leva às configurações", page.url().endsWith("#/configuracoes/medidas"));

  // Convite já com o papel
  await page.goto(`${SITE}/#/configuracoes/equipe`);
  await page.waitForSelector(".invite-row", { timeout: 15000 });
  await page.fill(".invite-row input[type=email]", "revisora@exemplo.com");
  await page.selectOption(".invite-row select", "reviewer");
  await page.locator(".invite-row button[type=submit]").click();
  await page.waitForSelector(".team-list li.is-invite", { timeout: 15000 });
  ok("convite já sai com o papel de Revisor", (await page.locator(".team-list li.is-invite", { hasText: "revisora@exemplo.com" }).innerText()).includes("entra como Revisor"));
  await snap(page, "computador-convite-papel");

  // Biblioteca: envia logo e fonte, filtra, pesquisa, usa a imagem no editor e a fonte no texto
  await page.locator(".rail-item", { hasText: "Biblioteca" }).click();
  await page.waitForSelector(".lib-drop", { timeout: 15000 });
  ok("biblioteca começa vazia e convida a enviar", (await page.locator(".lib-drop").innerText()).includes("vazia"));
  const libInput = page.locator("input[aria-label='Escolher arquivos para a biblioteca']");
  await libInput.setInputFiles(join(root, "public/brand/aval-check.png"));
  await page.waitForSelector("#lib-tags");
  await page.fill("#lib-name", "Escudo Aval");
  await page.fill("#lib-tags", "escudo, verde");
  await page.locator(".modal button[type=submit]").click();
  await page.waitForSelector(".lib-card", { timeout: 15000 });
  await libInput.setInputFiles(join(root, "node_modules/@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2"));
  await page.waitForSelector("#lib-tags");
  ok("fonte é reconhecida pelo arquivo", (await page.locator(".lib-kinds [aria-checked='true']").innerText()) === "Fonte");
  await page.fill("#lib-name", "Montserrat do time");
  await page.locator(".modal button[type=submit]").click();
  await page.waitForFunction(() => document.querySelectorAll(".lib-card").length === 2, null, { timeout: 15000 });
  await wait(page, 1200);
  ok("biblioteca mostra a imagem enviada", await page.locator(".lib-card img").first().evaluate((img) => img.complete && img.naturalWidth > 0));
  ok("prévia da fonte usa a própria fonte", (await page.locator(".lib-font-preview").getAttribute("style") || "").includes("aval-lib-"));
  await snap(page, "computador-biblioteca");
  await page.locator(".lib-filter button", { hasText: "Fontes" }).click();
  ok("filtro por tipo", (await page.locator(".lib-card").count()) === 1);
  await page.locator(".lib-filter button", { hasText: "Tudo" }).click();
  await page.fill("input[aria-label='Pesquisar na biblioteca']", "verde");
  ok("pesquisa por etiqueta", (await page.locator(".lib-card").count()) === 1);
  await page.locator(".lib-card .btn-primary", { hasText: "Usar no editor" }).click();
  await page.locator(".modal .lib-parts button", { hasText: "Costas" }).click();
  await page.waitForFunction(() => location.hash === "#/" || location.hash === "", null, { timeout: 15000 });
  await wait(page, 1500);
  await page.locator(".tab", { hasText: "Artes" }).first().click();
  await wait(page, 600);
  ok("imagem da biblioteca entra na parte escolhida do editor", (await page.locator(".art-card", { has: page.locator(".art-text strong", { hasText: /^Costas/ }) }).locator(".art-status").innerText()).includes("Escudo Aval"));
  await page.locator("button[aria-label='Escrever texto em Costas']").click();
  await wait(page, 1500);
  ok("fonte da biblioteca aparece na ferramenta de texto", (await page.locator(".text-art select option", { hasText: "Montserrat do time" }).count()) === 1);
  await page.locator(".text-art button", { hasText: "Cancelar" }).click();
  await page.locator("button[aria-label='Escolher da biblioteca para Frente']").click();
  await page.waitForSelector(".lib-pick-item", { timeout: 15000 });
  ok("editor abre a biblioteca sem as fontes", (await page.locator(".lib-pick-item").count()) === 1);
  await snap(page, "computador-editor-biblioteca");
  await page.keyboard.press("Escape");
  await page.locator(".rail-item", { hasText: "Biblioteca" }).click();
  await page.waitForSelector(".lib-card", { timeout: 15000 });
  ok("biblioteca conta o uso", (await page.locator(".lib-card", { hasText: "Escudo Aval" }).innerText()).includes("Usado 1×"));

  // Barra lateral: recolhe, abre de novo e, no editor, abre por cima do 3D
  await page.locator(".rail-toggle").click();
  await wait(page, 400);
  ok("barra lateral recolhe só nos ícones", !(await page.locator(".rail").evaluate((el) => el.classList.contains("is-open"))) && (await page.locator(".rail").boundingBox()).width < 100);
  await snap(page, "computador-barra-recolhida");
  await page.locator(".rail-toggle").click();
  await wait(page, 400);
  ok("barra lateral aberta tem ~296px", Math.abs((await page.locator(".rail").boundingBox()).width - 296) < 4);
  await page.locator(".rail-item", { hasText: "Editor" }).click();
  await wait(page, 1500);
  const stageBefore = (await page.locator(".app-editor .stage").boundingBox()).width;
  await page.locator(".rail-toggle").click();
  await wait(page, 500);
  const stageAfter = (await page.locator(".app-editor .stage").boundingBox()).width;
  const railOpen = (await page.locator(".rail").boundingBox()).width;
  ok("no editor a barra abre por cima sem diminuir o 3D", Math.abs(stageAfter - stageBefore) < 1 && railOpen > 280, `${stageBefore} ${stageAfter} ${railOpen}`);
  await snap(page, "computador-editor-barra-aberta");
  await page.keyboard.press("Escape");
  await wait(page, 300);
  ok("Esc fecha a barra no editor", !(await page.locator(".rail").evaluate((el) => el.classList.contains("is-open"))));
  await page.goto(`${SITE}/#/crm`);
  await wait(page, 2500);
  await snap(page, "computador-crm");
  await page.goto(`${SITE}/#/studio`);
  await wait(page, 2500);
  await snap(page, "computador-studio");

  // Celular: mesma conta
  const state = await context.storageState();
  const phone = await browser.newContext({ storageState: state, viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const mobile = await phone.newPage();
  mobile.on("pageerror", (error) => errors.push(`celular: ${error.message}`));
  for (const [hash, name] of [["#/inicio", "inicio"], ["#/producao", "producao"], ["#/", "editor"], ["#/aprovacoes", "aprovacoes"]]) {
    await mobile.goto(`${SITE}/${hash}`);
    await mobile.waitForSelector(".topbar >> visible=true", { timeout: 30000 });
    await wait(mobile, 2000);
    ok(`celular · ${name}: sem barra lateral e sem rolagem lateral`, !(await mobile.locator(".rail").isVisible()) && !(await sideways(mobile)));
    await snap(mobile, `celular-${name}`);
  }
  await mobile.locator(".area-menu-btn >> visible=true").click();
  await mobile.waitForSelector(".area-drawer .area-menu");
  await wait(mobile, 400);
  ok("celular: áreas abrem numa gaveta lateral", (await mobile.locator(".area-menu").boundingBox()).x === 0);
  await snap(mobile, "celular-gaveta");
  await mobile.locator(".area-menu .admin-nav-item", { hasText: "Produção" }).click();
  await wait(mobile, 1200);
  ok("celular: gaveta navega e fecha", mobile.url().includes("#/producao") && (await mobile.locator(".area-drawer").count()) === 0);
  await phone.close();
  await context.close();
} catch (error) {
  ok("roteiro completo", false, error.stack);
} finally {
  await browser.close();
  site.close();
  supa.server.close();
}

ok("sem erros de JavaScript", errors.length === 0, errors.join(" | "));
results.forEach(([state, name]) => console.log(state, name));
const failed = results.filter(([state]) => state !== "OK ").length;
console.log(`\n${results.length - failed} OK, ${failed} com problema. Capturas em ${OUT}`);
process.exit(failed ? 1 : 0);
