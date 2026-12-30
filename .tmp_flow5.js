const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(450);
  await page.click('.origin[data-origin="forage"]'); await page.click('#btnStart'); await page.waitForTimeout(760);
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(260); }
  const info = await page.evaluate(() => {
    const z = window.__ZEGUO__; const g = z.state;
    const vis = g.tiles.filter(t => (t.terrain === 'R' || t.terrain === 'T') && Sim.isVisible(g, t));
    const t = vis[0];
    z.focus(t.id, 1.8);
    return { visWater: vis.length, tile: t.id };
  });
  await page.waitForTimeout(320);
  const snap = () => page.evaluate(() => { const c = document.querySelector('#map'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.reduce((a, v, i) => (i % 4 === 3 ? a : a + v), 0); });
  await page.screenshot({ path: 'shots/218-flow-a.png' });
  const s1 = await snap(); await page.waitForTimeout(430); const s2 = await snap();
  await page.screenshot({ path: 'shots/218-flow-b.png' });
  console.log(JSON.stringify(info), 'canvas sum changes:', s1 !== s2, Math.abs(s1 - s2));
  await browser.close();
})();
