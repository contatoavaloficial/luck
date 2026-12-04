// Gera as miniaturas escuras da vitrine do login (public/showcase/*.webp) a partir dos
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
  await page.addStyleTag({ content: '.lx-stage-info,.lx-tools,.lx-hint,.lx-stage-glow{display:none!important}' });
  const ids = await page.$$eval('.lx-model', (els) => els.map((e, i) => i));
  for (const i of ids) {
    await page.locator('.lx-model').nth(i).click();
    await page.waitForFunction(() => !document.querySelector('.lx-loading'), null, { timeout: 60000 });
    await page.waitForTimeout(9000);
    const box = await page.locator('.lx-stage').boundingBox();
    const side = Math.min(box.width, box.height) * 0.9;
    const name = (await page.locator('.lx-model').nth(i).locator('img').getAttribute('src')).split('/').pop().replace('.webp', '');
    await page.screenshot({ path: `${out}/${name}.png`, clip: { x: box.x + (box.width - side) / 2, y: box.y + (box.height - side) / 2 - side * 0.01, width: side, height: side } });
    console.log('ok', name);
  }
  await browser.close();
})();
