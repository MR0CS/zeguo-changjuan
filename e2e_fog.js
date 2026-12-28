/* 验证新规则：随机出生、迷雾不可选、辖域内才可开垦、视野内立邑、升格扩域、撤销与续卷 */
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(400);
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(700);

  const findTile = (pred) => page.evaluate((predSrc) => {
    const g = window.__ZEGUO__.state; const pred = eval('(' + predSrc + ')');
    const t = g.tiles.find(pred); if (!t) return null;
    const wrap = document.querySelector('#mapWrap'), cvs = document.querySelector('#map');
    const rect = cvs.getBoundingClientRect(); const W = wrap.clientWidth, H = wrap.clientHeight;
    const mapW = Sim.HEXW * (Sim.COLS + 0.5), mapH = Sim.ROWSTEP * (Sim.ROWS - 1) + 2 * Sim.SIZE;
    const sc = Math.min(1.16, (W - 14) / mapW, (H - 10) / mapH);
    const ox = (W - mapW * sc) / 2 + Sim.HEXW * sc / 2, oy = (H - mapH * sc) / 2 + Sim.SIZE * sc;
    return { id: t.id, x: rect.left + ox + t.x * sc, y: rect.top + oy + t.y * sc };
  }, pred.toString());
  // 测试用：补足治理力（仅调整数值，按钮仍由界面刷新）
  const grantGp = async () => {
    await page.evaluate(() => { const g = window.__ZEGUO__.state; if (g) g.gp = Math.max(g.gp, 12); });
    const t = await findTile(t => window.__ZEGUO__.state && t.settle > 0);
    if (t) { await page.mouse.click(t.x, t.y); await page.waitForTimeout(220); }
  };
  const st = () => page.evaluate(() => {
    const g = window.__ZEGUO__.state;
    return { spawn: g.tiles.find(t => t.settle > 0) ? [g.tiles.find(t => t.settle > 0).r, g.tiles.find(t => t.settle > 0).c] : null, pop: g.pop, gp: g.gp, settled: g.tiles.filter(t => t.settle > 0).length, owned: g.tiles.filter(t => Sim.isOwned(g, t)).length, visible: g.tiles.filter(t => Sim.isVisible(g, t)).length, paddy: g.tiles.filter(t => t.use === 'paddy').length, survey: g.regions.reduce((s, r) => s + r.survey, 0), turn: g.turn, sel: document.querySelector('.tile-title') ? document.querySelector('.tile-title').innerText : '' };
  });
  console.log('start:', await st());
  // 0) 新图：河道与河滩格
  const geoInfo = await page.evaluate(() => { const g = window.__ZEGUO__.state; return { n: g.tiles.length, river: g.tiles.filter(t => t.terrain === 'R' || t.terrain === 'T').length, bank: g.tiles.filter(t => t.terrain === 'B').length, lake: g.tiles.filter(t => t.terrain === 'W').length }; });
  console.log('map: tiles', geoInfo.n, 'river', geoInfo.river, 'bank', geoInfo.bank, 'lake', geoInfo.lake);
  const rv = await findTile(t => (t.terrain === 'R' || t.terrain === 'T') && Sim.isVisible(window.__ZEGUO__.state, t));
  if (rv) {
    await page.mouse.click(rv.x, rv.y); await page.waitForTimeout(250);
    console.log('river tile acts:', await page.locator('#side button.act').count(), '| title:', (await st()).sel, '| note:', await page.locator('#side .risk-note').first().innerText().then(s => s.slice(0, 26)));
  } else console.log('no visible river tile at spawn');
  const bk = await page.evaluate(() => { const g = window.__ZEGUO__.state; const t = g.tiles.find(t => t.terrain === 'B' && Sim.isVisible(g, t)); if (!t) return null; const a = Sim.analyzeTile(g, Sim.simulateTile(t, 'paddy')); return { hr: +a.hR.toFixed(2), y: +a.y.toFixed(2) }; });
  console.log('bank paddy preview (visible bank):', bk);
  await grantGp();

  // 1) 点迷雾格：应提示且不选中
  const fog = await findTile(t => !Sim.isVisible(window.__ZEGUO__.state, t));
  await page.mouse.click(fog.x, fog.y); await page.waitForTimeout(350);
  console.log('fog click toast:', await page.locator('#toast').innerText(), '| sel:', (await st()).sel);
  await page.screenshot({ path: 'shots/102-fog-click.png' });

  // 2) 选辖域内的荒地 → 垦为水田
  const ownWild = await findTile(t => Sim.isOwned(window.__ZEGUO__.state, t) && (t.use === 'wild' || t.use === 'forage') && t.settle === 0 && t.terrain !== 'R' && t.terrain !== 'T');
  if (ownWild) {
    await page.mouse.click(ownWild.x, ownWild.y); await page.waitForTimeout(250);
    console.log('owned wild sidebar acts:', await page.locator('#side button.act').allInnerTexts().then(a => a.map(s => s.split('\n')[0]).join(',')));
    const before = await st();
    await page.click('#side button.act[data-act="paddy"]'); await page.waitForTimeout(280);
    console.log('paddy +:', (await st()).paddy - before.paddy, 'gp', before.gp, '→', (await st()).gp);
  } else console.log('no owned wild tile');

  // 3) 选视野内、辖域外的荒地 → 只能立邑
  const edge = await findTile(t => (t.use === 'wild' || t.use === 'forage') && Sim.isVisible(window.__ZEGUO__.state, t) && !Sim.isOwned(window.__ZEGUO__.state, t) && t.terrain !== 'W' && t.terrain !== 'M');
  if (edge) {
    await page.mouse.click(edge.x, edge.y); await page.waitForTimeout(250);
    console.log('edge tile acts:', await page.locator('#side button.act').allInnerTexts().then(a => a.map(s => s.split('\n')[0]).join(',')));
    await page.screenshot({ path: 'shots/103-found-prompt.png' });
    const b = await st();
    const fb = page.locator('#side button.act[data-act="found"]');
    console.log('found enabled:', await fb.isEnabled());
    if (await fb.isEnabled()) {
      await fb.click(); await page.waitForTimeout(320);
      const a = await st();
      console.log('after found: settled', b.settled, '→', a.settled, 'owned', b.owned, '→', a.owned, 'visible', b.visible, '→', a.visible, 'gp', a.gp);
      // 撤销
      await page.keyboard.press('Control+z'); await page.waitForTimeout(280);
      const c = await st();
      console.log('after ctrl+z: settled', c.settled, 'owned', c.owned, 'gp', c.gp);
    }
  } else console.log('no edge tile');

  // 4) 选邑 → 升格
  const sp = await findTile(t => t.settle > 0);
  await page.mouse.click(sp.x, sp.y); await page.waitForTimeout(250);
  console.log('spawn tile title:', (await st()).sel, '| acts:', await page.locator('#side button.act').allInnerTexts().then(a => a.map(s => s.split('\n')[0]).join(',')));
  const up = page.locator('#side button.act[data-act="settle"]');
  if (await up.isEnabled()) {
    const b = await st();
    await up.click(); await page.waitForTimeout(320);
    const a = await st();
    console.log('upgrade: owned', b.owned, '→', a.owned, 'visible', b.visible, '→', a.visible, 'gp', a.gp);
    await page.screenshot({ path: 'shots/104-after-upgrade.png' });
  }
  // 5) 区域调查（本区已有邑）
  const sv = page.locator('#side .reg-actions button[data-regact="survey"]:not([disabled])');
  if (await sv.count()) { await sv.first().click(); await page.waitForTimeout(280); }
  console.log('after survey:', (await st()).survey);
  // 6) 结算一幕并刷新续卷
  await page.click('#btnEnd'); await page.waitForTimeout(350);
  for (let i = 0; i < 4; i++) {
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(220); continue; }
    if (await page.locator('.modal.event .opt').count()) { await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(220); continue; }
    break;
  }
  const beforeReload = await st();
  await page.reload(); await page.waitForTimeout(600);
  console.log('continue btn:', await page.locator('#btnContinue').count(), await page.locator('#btnContinue').innerText().catch(() => ''));
  await page.click('#btnContinue'); await page.waitForTimeout(500);
  const afterReload = await st();
  console.log('resume match:', JSON.stringify({ turn: afterReload.turn === beforeReload.turn, owned: afterReload.owned === beforeReload.owned, visible: afterReload.visible === beforeReload.visible, survey: afterReload.survey === beforeReload.survey }));
  console.log('errors:', errors);
  await browser.close();
})();
