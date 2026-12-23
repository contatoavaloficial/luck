// Fotografa as camisas da página inicial (public/landing/camisa-*.png) pelo próprio Aval Studio
// da página, com fundo transparente. Artes fictícias de src/showcase/arts.js.
//
// Uso: node scripts/camisas-pagina-inicial.mjs <endereço do site no ar ou local> [pasta]
// Depois: python3 scripts/telas-pagina-inicial-webp.py <pasta>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const [site, out = "capturas-inicial"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

// [arquivo, modelo (posição na lista), cor, arte, vista, nome, número]
const SHOTS = [
  ["time", 0, "Laranja", "Time", "Frente"],
  ["time-costas", 0, "Laranja", "Time", "Costas"],
  ["corrida", 0, "Azul-marinho", "Evento", "Frente"],
  ["empresa", 4, "Verde", "Empresa", "Frente"],
  ["basquete", 6, "Azul-marinho", "Time", "Frente", "LUCAS", "23"],
  ["longa", 2, "Amarelo", "Ciclismo", "Frente"],
  ["final", 0, "Preto", "Time", "Frente"],
];

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const shoot = async ([name, model, color, art, view, player, number]) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" });
  await page.route("**/rest/v1/**", (route) => route.abort()); // planos não aparecem na foto
  await page.goto(site);
  await page.locator("#studio").evaluate((el) => el.scrollIntoView());
  await page.locator(".ld-models button").nth(model).click();
  await page.locator(`.ld-controls button[aria-label='${color}']`).click();
  await page.locator(".ld-controls button", { hasText: art }).first().click();
  if (player) await page.locator(".ld-fields input").first().fill(player);
  if (number) await page.locator(".ld-fields input").nth(1).fill(number);
  await page.locator(".ld-controls button", { hasText: view }).click();
  await page.waitForSelector(".ld-studio-canvas canvas", { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector(".ld-studio-canvas .sc-loading"), null, { timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.locator(".ld-studio-canvas").screenshot({
    path: join(out, `camisa-${name}.png`),
    omitBackground: true,
    style: "html,body,.lx,.ld-section{background:transparent!important}.sc-studio,.lx-nav,.ld-studio-grid,.ld-head{opacity:0!important}",
  });
  console.log("ok", name);
  await page.close();
};
for (let i = 0; i < SHOTS.length; i += 3) await Promise.all(SHOTS.slice(i, i + 3).map(shoot));

// Uniformes completos da abertura (com menos de 1000 px de largura aparece uma camisa só)
const shootKit = async ([name, label]) => {
  const page = await browser.newPage({ viewport: { width: 980, height: 1100 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" });
  await page.route("**/rest/v1/**", (route) => route.abort());
  await page.goto(site);
  await page.locator(".lx-kits button", { hasText: label }).click();
  await page.locator(".lx-tools button", { hasText: "Frente" }).click();
  await page.waitForSelector(".lx-stage canvas", { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector(".lx-stage .sc-loading"), null, { timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.locator(".lx-stage").screenshot({
    path: join(out, `camisa-${name}.png`),
    omitBackground: true,
    style: "html,body,.lx,.lx-hero{background:transparent!important}.sc-studio,.lx-nav,.lx-hero-in{opacity:0!important}",
  });
  console.log("ok", name);
  await page.close();
};
await Promise.all([["goleiro", "Goleiro"], ["listrada", "Rubro-negra"]].map(shootKit));
await browser.close();
