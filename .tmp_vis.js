const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message + ' @ ' + (e.stack || '').split('\n')[1]));
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(450);
  await page.click('.origin[data-origin="rice"]'); await page.click('#btnStart'); await page.waitForTimeout(780);
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(260); }
  // 拉近看邑名
  const sp = await page.evaluate(() => { const z = window.__ZEGUO__, g = z.state; const sp = g.tiles.find(t => t.settle > 0); z.focus(sp.id, 1.3); return { id: sp.id, name: sp.sname }; });
  await page.waitForTimeout(320);
  await page.screenshot({ path: 'shots/221-settle-name.png' });
  // 选一块可筑堤的田
  const pick = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const cand = g.tiles.filter(t => Sim.canAct(g, t, "dike").ok);
    const t = cand[0]; if (!t) return null;
    z.focus(t.id, 1.2); return { id: t.id, x: z.screenOf(t.id).x, y: z.screenOf(t.id).y };
  });
  await page.waitForTimeout(320);
  if (pick) {
    await page.mouse.click(pick.x, pick.y); await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({ line: (document.querySelector('.dike-line') || {}).innerText || '', sub: (document.querySelector('button.act[data-act="dike"] .sub') || {}).innerText || '' }));
    await page.click('button.act[data-act="dike"]'); await page.waitForTimeout(420);
    const after = await page.evaluate(() => ({ line: (document.querySelector('.dike-line') || {}).innerText || '', chip: [...document.querySelectorAll('.chips .chip')].map(x => x.innerText).join('|'), toast: document.querySelector('#toast').innerText }));
    console.log('dike before:', JSON.stringify(before), '| after:', JSON.stringify(after));
    await page.screenshot({ path: 'shots/224-dike-line.png' });
  } else console.log('no dike-able tile');
  // 演进找天时小记
  let found = null;
  for (let i = 0; i < 8 && !found; i++) {
    await page.click('#btnEnd'); await page.waitForTimeout(200);
    if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(220); }
    const rep = await page.evaluate(() => ({ omen: window.__ZEGUO__.state.lastReport && window.__ZEGUO__.state.lastReport.omen, evs: [...document.querySelectorAll('.m-events li')].map(x => x.className + ':' + x.innerText) }));
    if (rep.omen) { found = rep; await page.screenshot({ path: 'shots/225-omen-report.png' }); }
    // 关闭结算 / 史事
    for (let k = 0; k < 4; k++) {
      if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(260); }
      else if (await page.locator('.modal.event .opt').count()) { await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(260); }
      else break;
    }
  }
  console.log('omen found:', JSON.stringify(found && { omen: found.omen, evs: found.evs }));
  console.log('errs', errs);
  await browser.close();
})();
