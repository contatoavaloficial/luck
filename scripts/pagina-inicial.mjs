/* eslint-env node */
// Confere a página inicial (#/) no navegador: menu, links, demonstrações, planos, falhas e celular.
//
// Preparo: VERCEL=1 VITE_SUPABASE_URL=https://supabase.test VITE_SUPABASE_ANON_KEY=k \
//          npx vite build --outDir /tmp/dist && python3 -m http.server 5191 -d /tmp/dist
// Uso: node scripts/pagina-inicial.mjs [http://localhost:5191/]
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const site = process.argv[2] || "http://localhost:5191/";
const PLANS = [
  { id: "fundador", name: "Fundador", price: 99, price_yearly: 990, seat_limit: 5, spots_left: 20, device_limit: 2, available_until: "2027-02-01T03:00:00+00:00" },
  { id: "essencial", name: "Essencial", price: 149, price_yearly: 1490, seat_limit: 2, max_active_orders: 40, device_limit: 2 },
  { id: "profissional", name: "Profissional", price: 249, price_yearly: 2490, seat_limit: 5, device_limit: 2 },
  { id: "equipe", name: "Equipe", price: 449, price_yearly: 4490, seat_limit: 15, device_limit: 2 },
];
const DESK = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

let failed = 0;
let total = 0;
const ok = (name, pass, detail = "") => {
  total += 1;
  if (!pass) failed += 1;
  console.log(`${pass ? "ok  " : "ERRO"} ${name}${pass || !detail ? "" : `: ${detail}`}`);
};

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(options, { plans = PLANS, init, hash = "" } = {}) {
  const context = await browser.newContext(options);
  const writes = [];
  const errors = [];
  await context.route("https://supabase.test/**", (route) => {
    const url = route.request().url();
    if (url.includes("list_plans")) return plans ? route.fulfill({ json: plans }) : route.abort();
    if (route.request().method() !== "GET" && !url.includes("log_events")) writes.push(url); // log_events é a contagem de visitas do CRM
    return route.fulfill({ json: [] });
  });
  await context.route("**/_vercel/**", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => entry.type() === "error" && errors.push(entry.text()));
  await page.goto(site + hash);
  await page.waitForSelector(hash ? "body" : ".lx-headline");
  return { page, context, writes, errors };
}
const settle = async (page) => {
  let last = -1;
  for (let i = 0; i < 40; i += 1) {
    const y = await page.evaluate(() => window.scrollY);
    if (y === last) return;
    last = y;
    await page.waitForTimeout(150);
  }
};

async function desktop() {
  const { page, context, writes, errors } = await open(DESK);
  ok("título da aba e descrição", (await page.title()).includes("uniformes em 3D") && (await page.locator("meta[name=description]").getAttribute("content")).length > 60);
  ok("um único h1", (await page.locator("h1").count()) === 1);
  ok("imagens com alt e tamanho", await page.evaluate(() => [...document.querySelectorAll("img")].every((img) => img.hasAttribute("alt") && img.hasAttribute("width"))));
  ok("nenhum campo de senha na página", (await page.locator("input[type=password]").count()) === 0);

  for (const [label, id] of [["Plataforma", "plataforma"], ["Como funciona", "como-comecar"], ["Showcase", "showcase"], ["Recursos", "studio"], ["Planos", "planos"], ["FAQ", "perguntas"]]) {
    await page.locator("#lx-menu button", { hasText: label }).click();
    await page.waitForTimeout(200);
    await settle(page);
    const top = await page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top);
    ok(`menu ${label} leva à seção`, Math.abs(top) < 120, `topo em ${Math.round(top)}`);
  }
  await page.locator(".lx-logo").click();
  await page.waitForTimeout(200);
  await settle(page);
  ok("logo volta ao topo", (await page.evaluate(() => window.scrollY)) < 5);

  await page.waitForSelector(".lx-stage canvas", { timeout: 60000 });
  await page.locator(".lx-tools button", { hasText: "Costas" }).click();
  ok("vista Costas fica marcada", (await page.locator(".lx-tools button", { hasText: "Costas" }).getAttribute("aria-pressed")) === "true");
  const kit = page.locator(".lx-kits button", { hasText: "Rubro-negra" });
  await kit.click();
  ok("uniforme muda na abertura", (await kit.getAttribute("aria-pressed")) === "true" && (await page.locator(".lx-approval").innerText()).includes("rubro-negro"));
  await page.locator(".lx-approval button", { hasText: "Aprovar" }).click();
  ok("demonstração de aprovação responde", await page.locator(".lx-approval").getByText("Aprovado pelo cliente").isVisible());

  await page.locator("#studio").scrollIntoViewIfNeeded();
  const models = page.locator(".ld-models button");
  ok("Studio mostra os sete modelos", (await models.count()) === 7);
  await models.nth(4).click();
  ok("Studio troca de modelo", (await models.nth(4).getAttribute("aria-pressed")) === "true");
  await page.locator(".ld-controls input").first().fill("MARINA");
  ok("Studio aceita outro nome", (await page.locator(".ld-controls input").first().inputValue()) === "MARINA");

  const flow = page.locator("#flow");
  await flow.scrollIntoViewIfNeeded();
  await flow.getByRole("button", { name: "Aprovar" }).click();
  await page.waitForTimeout(400);
  ok("Flow atualiza o painel ao aprovar", /aprovad/i.test(await flow.locator(".ld-approval-side").innerText()));
  ok("Intelligence aparece como em desenvolvimento", await page.locator("#plataforma").getByText("Em desenvolvimento").isVisible());

  const cards = page.locator(".ld-plan");
  ok("quatro planos", (await cards.count()) === 4);
  ok("preço mensal", (await cards.nth(1).innerText()).includes("149"));
  await page.locator(".ld-cycle button", { hasText: "Anual" }).click();
  const yearly = await cards.nth(1).innerText();
  ok("anual com economia certa", yearly.includes("1.490") && yearly.includes("298"), yearly);
  ok("botão leva plano e ciclo", (await cards.nth(1).locator("a").getAttribute("href")) === "#/assinar?plano=essencial&ciclo=anual");

  const faq = page.locator("#perguntas details");
  ok("doze perguntas", (await faq.count()) === 12, String(await faq.count()));
  await faq.first().locator("summary").focus();
  await page.keyboard.press("Enter");
  ok("pergunta abre pelo teclado", await faq.first().evaluate((el) => el.open));

  await page.locator(".ld-footer button", { hasText: "Termos de uso" }).click();
  ok("termos abrem", await page.locator("dialog[open]").isVisible());
  await page.keyboard.press("Escape");
  ok("Esc fecha os termos", (await page.locator("dialog[open]").count()) === 0);

  ok("nada é gravado pela página", writes.length === 0, writes.join(" "));
  ok("sem erros no console", errors.length === 0, errors.join(" | "));

  for (const [name, selector, hash, sign] of [
    ["Entrar", ".lx-nav-login", "#/entrar", "input[type=email]"],
    ["Testar grátis do menu", ".lx-nav-trial", "#/teste", "input[type=email]"],
    ["Testar grátis por 3 dias", ".lx-cta", "#/teste", "input[type=email]"],
    ["Começar meu teste grátis", ".ld-final a", "#/teste", "input[type=email]"],
    ["Assinar", ".ld-plan a", "#/assinar", "text=Fundador"],
  ]) {
    await page.goto(site);
    await page.reload();
    await page.waitForSelector(selector);
    await page.locator(selector).first().click();
    const shown = await page.locator(sign).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
    ok(`${name} abre ${hash}`, shown && page.url().includes(hash), page.url());
  }
  await page.goBack();
  ok("voltar do navegador mostra a página inicial", await page.waitForSelector(".lx-headline", { timeout: 20000 }).then(() => true, () => false));
  ok("fundo da página inicial continua certo ao voltar", (await page.locator("h1").evaluate((el) => getComputedStyle(el).textTransform)) === "none");
  await context.close();
}

async function phone() {
  const { page, context, errors } = await open(PHONE);
  ok("celular: sem rolagem para o lado", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const cta = await page.locator(".lx-cta").boundingBox();
  ok("celular: botão de teste na primeira tela", cta.y + cta.height < 844 && cta.height >= 44);
  const toggle = page.locator(".lx-nav button[aria-expanded]");
  await toggle.click();
  ok("celular: menu abre", await page.locator("#lx-menu button", { hasText: "Planos" }).isVisible());
  await page.locator("#lx-menu button", { hasText: "Planos" }).click();
  await page.waitForTimeout(200);
  await settle(page);
  ok("celular: menu leva aos planos e fecha", (await toggle.getAttribute("aria-expanded")) === "false" && Math.abs(await page.locator("#planos").evaluate((el) => el.getBoundingClientRect().top)) < 120);
  ok("celular: sem erros no console", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function failures() {
  const noPlans = await open(DESK, { plans: null });
  await noPlans.page.locator("#planos").scrollIntoViewIfNeeded();
  ok("planos fora do ar: aviso com caminho", await noPlans.page.getByText("Não foi possível carregar os planos agora").waitFor({ timeout: 20000 }).then(() => true, () => false));
  await noPlans.context.close();

  const noGl = await open(DESK, { init: () => { HTMLCanvasElement.prototype.getContext = ((get) => function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); })(HTMLCanvasElement.prototype.getContext); } });
  ok("sem 3D no aparelho: aparece a foto", await noGl.page.locator(".lx-stage img").first().waitFor({ timeout: 20000 }).then(() => true, () => false));
  ok("sem 3D no aparelho: botões funcionam", await noGl.page.locator(".lx-cta").isVisible());
  await noGl.context.close();

  const calm = await open({ ...DESK, reducedMotion: "reduce" });
  ok("menos movimento: nada animado", await calm.page.evaluate(() => document.getAnimations().filter((item) => item.playState === "running").length === 0));
  await calm.context.close();
}

for (const run of [desktop, phone, failures]) await run().catch((error) => ok(run.name, false, error.message));
await browser.close();
console.log(`\n${total - failed} de ${total} verificações passaram.`);
process.exit(failed ? 1 : 0);
