// Gera as miniaturas escuras da página inicial (public/showcase/*.webp) a partir dos
// modelos 3D reais. Uso: VERCEL=1 npm run build, sirva dist/ (ex.: npx serve dist) e rode
//   node scripts/vitrine-miniaturas.cjs http://localhost:3000/ /tmp/miniaturas
// Depois converta os PNG para WEBP 320x320 em public/showcase/ com o mesmo nome.
const { chromium } = require('playwright');
const fs = require('fs');
const [,, url, out] = process.argv;
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce' });
  await page.goto(url);
  // Usa o Aval Studio da página inicial, sem arte e com o tecido branco.
  await page.addStyleTag({ content: '.lx-nav,.ld-controls,.ld-studio .ld-head{visibility:hidden!important}' });
  await page.locator('#studio').evaluate((el) => el.scrollIntoView());
  await page.locator(".ld-controls button[aria-label='Branco']").evaluate((el) => el.click());
  await page.locator('.ld-controls button', { hasText: 'Sem arte' }).evaluate((el) => el.click());
  await page.locator('.ld-controls button', { hasText: 'Frente' }).evaluate((el) => el.click());
  const ids = await page.$$eval('.ld-models button', (els) => els.map((e, i) => i));
  for (const i of ids) {
    await page.locator('.ld-models button').nth(i).click();
    await page.waitForFunction(() => !document.querySelector('.ld-studio-canvas .sc-loading'), null, { timeout: 60000 });
    await page.waitForTimeout(9000);
    const box = await page.locator('.ld-studio-frame').boundingBox();
    const side = Math.min(box.width, box.height) * 0.9;
    const name = (await page.locator('.ld-models button').nth(i).locator('img').getAttribute('src')).split('/').pop().replace('.webp', '');
    await page.screenshot({ path: `${out}/${name}.png`, clip: { x: box.x + (box.width - side) / 2, y: box.y + (box.height - side) / 2 - side * 0.01, width: side, height: side } });
    console.log('ok', name);
  }
  await browser.close();
})();
