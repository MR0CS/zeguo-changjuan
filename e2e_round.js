/* e2e_round.js：本轮迭代回归 —— 聚落命名（邑名）/ 天时小记 / 堤防御洪读数与筑堤按钮 / 卷中勋记 */
const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(450);
  await page.evaluate(() => { Date.now = () => 1001; });   // 固定种子 1001：稻作·江汉·蒲骚邑；首幕天时小记「日暖风和」
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(800);

  // 0) 开卷指引「此刻」报出邑名
  const intro = await page.evaluate(() => ({ open: !!document.querySelector('.modal.intro'), here: (document.querySelector('.intro-here') || {}).innerText || '' }));
  await page.keyboard.press('Enter'); await page.waitForTimeout(360);

  // 1) 邑名：侧栏 / 编年 / 悬浮 / 地图小签（截图）
  const base = await page.evaluate(() => {
    const g = window.__ZEGUO__.state; const sp = g.tiles.find(t => t.settle > 0);
    return { sname: sp.sname, id: sp.id, title: (document.querySelector('.tile-title') || {}).innerText, sub: (document.querySelector('.tile-sub') || {}).innerText,
      chips: [...document.querySelectorAll('.chips .chip')].map(x => x.innerText), meta: (document.querySelector('.tile-meta') || {}).innerText || '', log: g.log[0].text };
  });
  await page.evaluate(() => { const z = window.__ZEGUO__; z.focus(z.state.spawnId, 1.3); });
  await page.waitForTimeout(260);
  const spPos = await page.evaluate(() => window.__ZEGUO__.screenOf(window.__ZEGUO__.state.spawnId));
  await page.mouse.move(spPos.x, spPos.y); await page.waitForTimeout(340);
  const tip = (await page.locator('#tip').innerText()).replace(/\s+/g, ' ');
  await page.mouse.move(620, 18); await page.waitForTimeout(200);
  await page.screenshot({ path: 'shots/221-settle-name.png' });
  console.log('[1] name:', JSON.stringify({ introHasName: intro.here.indexOf(base.sname) >= 0, sname: base.sname, title: base.title, sub: base.sub, meta: base.meta, chips: base.chips, logHasName: base.log.indexOf(base.sname) >= 0, tip: tip.slice(0, 56) }));

  // 2) 立邑得新名（并待撤销验证）
  const fp = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const t = g.tiles.find(t => Sim.isVisible(g, t) && Sim.canAct(g, t, 'found').ok);
    if (!t) return null;
    z.focus(t.id, 1.2); return Object.assign({ id: t.id }, z.screenOf(t.id));
  });
  await page.waitForTimeout(250);
  await page.mouse.click(fp.x, fp.y); await page.waitForTimeout(300);
  await page.locator('#side button.act[data-act="found"]').click(); await page.waitForTimeout(420);
  const found = await page.evaluate((id) => {
    const g = window.__ZEGUO__.state;
    return { sname: g.tiles[id].sname, founds: g.metrics.founds, gp: g.gp, towns: g.tiles.filter(t => t.settle > 0).length, toast: (document.querySelector('#toast') || {}).innerText || '', last: g.log[g.log.length - 1].text };
  }, fp.id);
  console.log('[2] found:', JSON.stringify(found));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(320);
  const undone = await page.evaluate((id) => { const g = window.__ZEGUO__.state; return { sname: g.tiles[id].sname || '', settle: g.tiles[id].settle, founds: g.metrics.founds, gp: g.gp, towns: g.tiles.filter(t => t.settle > 0).length }; }, fp.id);
  console.log('    after undo:', JSON.stringify(undone));

  // 3) 堤防：未筑 → 读数；筑堤按钮直书御洪之效；筑成后行内更新
  const dp = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const t = g.tiles.find(t => !t.dike && Sim.canAct(g, t, 'dike').ok);
    if (!t) return null;
    z.focus(t.id, 1.2); return Object.assign({ id: t.id }, z.screenOf(t.id));
  });
  await page.waitForTimeout(250);
  await page.mouse.click(dp.x, dp.y); await page.waitForTimeout(320);
  const dBefore = await page.evaluate(() => ({ line: (document.querySelector('.dike-line') || {}).innerText || '', sub: (document.querySelector('button.act[data-act="dike"] .sub') || {}).innerText || '' }));
  await page.locator('#side button.act[data-act="dike"]').click(); await page.waitForTimeout(420);
  const dAfter = await page.evaluate(() => ({ line: (document.querySelector('.dike-line') || {}).innerText || '', meta: (document.querySelector('.tile-meta') || {}).innerText || '', chips: [...document.querySelectorAll('.chips .chip')].map(x => x.innerText), gp: window.__ZEGUO__.state.gp }));
  await page.screenshot({ path: 'shots/222-dike-line.png' });
  console.log('[3] dike:', JSON.stringify({ before: dBefore, after: dAfter }));

  // 4) 天时小记：首幕（种子 1001）必逢「日暖风和」；结算卡首条为吉；编年「纪事」可见
  await page.click('#btnEnd'); await page.waitForTimeout(260);
  const cf = await page.evaluate(() => ({ confirm: !!document.querySelector('.modal.confirm'), text: (document.querySelector('.modal.confirm') || {}).innerText || '' }));
  await page.click('#endConfirmGo'); await page.waitForTimeout(420);
  const rep = await page.evaluate(() => ({
    modal: !!document.querySelector('.modal.report'),
    evs: [...document.querySelectorAll('.m-events li')].map(x => x.className + '|' + x.innerText),
    omen: window.__ZEGUO__.state.lastReport && window.__ZEGUO__.state.lastReport.omen
  }));
  await page.screenshot({ path: 'shots/223-omen-report.png' });
  await page.click('#repNext'); await page.waitForTimeout(360);
  if (await page.locator('.modal.event .opt').count()) { await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(300); }
  await page.click('#btnChronicle'); await page.waitForTimeout(300);
  const chron = await page.evaluate(() => ({
    has: [...document.querySelectorAll('.chron-row')].some(x => /天时｜日暖风和/.test(x.innerText)),
    tabs: [...document.querySelectorAll('.chron-tab')].map(x => x.innerText.replace(/\s+/g, ' '))
  }));
  await page.click('.chron-tab[data-ck="other"]'); await page.waitForTimeout(180);
  const chronOther = await page.evaluate(() => [...document.querySelectorAll('.chron-row')].filter(x => x.style.display !== 'none').map(x => x.innerText.slice(0, 30)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(220);
  console.log('[4] omen:', JSON.stringify({ confirmText: cf.confirm ? cf.text.slice(0, 40) : '', modal: rep.modal, omen: rep.omen, firstEv: rep.evs[0] || '', chronicleHas: chron.has, tabs: chron.tabs, otherRows: chronOther }));
  console.log('errors:', errors);
  await browser.close();

  // 5) 逻辑层：旧档补名（tiles 无 sname）、勋记八枚
  const Sim = require('./src/sim.js');
  const { choose } = require('./play.js');
  const g = Sim.createGame('rice', 777);
  while (!g.ended) {
    const ev = Sim.eventForTurn(g.turn); if (ev) Sim.applyEvent(g, ev.id, 0);
    let k = 0; while (k++ < 90) { const a = choose(g, 'balanced', 12); if (!a) break; const r = a.kind === 'region' ? Sim.regionAct(g, a.reg, a.id) : Sim.act(g, a.tile, a.id); if (!r.ok) break; }
    Sim.endTurn(g);
  }
  const f = Sim.finalScore(g);
  const medalNames = f.medals.map(m => m.name + (m.got ? '✓' : '✗'));
  const j = JSON.parse(Sim.serialize(g)); j.tiles.forEach(t => delete t.sname);
  const g2 = Sim.deserialize(JSON.stringify(j));
  const settled = g2.tiles.filter(t => t.settle > 0);
  const namesUnique = new Set(settled.map(t => t.sname)).size === settled.length && settled.every(t => t.sname && /邑$/.test(t.sname));
  console.log('[5] sim: medals', f.medals.length, JSON.stringify(medalNames), '| overall', f.overall, f.grade, '| old-save names restored:', settled.length, 'unique', namesUnique, '| sample', settled.slice(0, 4).map(t => t.sname).join('、'));
})();
