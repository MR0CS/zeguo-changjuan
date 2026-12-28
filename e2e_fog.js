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
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const findTile = (pred) => page.evaluate((predSrc) => {
    const g = window.__ZEGUO__.state; const pred = eval('(' + predSrc + ')');
    const t = g.tiles.find(pred); if (!t) return null;
    window.__ZEGUO__.focus(t.id);
    const p = window.__ZEGUO__.screenOf(t.id);
    return { id: t.id, x: p.x, y: p.y };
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
  // 0.5) 视角：滚轮缩放（锚点不动）、拖动平移、全图、缩略图跳转
  {
    const c0 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    const tk = await findTile(t => Sim.isVisible(window.__ZEGUO__.state, t) && t.settle > 0);
    await page.mouse.move(tk.x, tk.y);
    const before = await page.evaluate((id) => window.__ZEGUO__.screenOf(id), tk.id);
    await page.mouse.wheel(0, -420); await page.waitForTimeout(260);
    const c1 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    const afterZ = await page.evaluate((id) => window.__ZEGUO__.screenOf(id), tk.id);
    console.log('wheel: zoom', c0.zoom.toFixed(2), '->', c1.zoom.toFixed(2), '| anchor drift px', Math.abs(afterZ.x - before.x).toFixed(1), Math.abs(afterZ.y - before.y).toFixed(1));
    await page.mouse.move(600, 430); await page.mouse.down(); await page.mouse.move(460, 380, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(220);
    const c2 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    console.log('drag: dx', (c2.x - c1.x).toFixed(1), 'dy', (c2.y - c1.y).toFixed(1), '| sel:', (await st()).sel);
    await page.click('#zoomFit'); await page.waitForTimeout(220);
    const c3 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    console.log('fit: zoom', c3.zoom.toFixed(3), 'cam', c3.x.toFixed(0), c3.y.toFixed(0));
    await page.click('#zoomIn'); await page.waitForTimeout(200);
    const c4 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    await page.click('#zoomOut'); await page.waitForTimeout(200);
    const c5 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    console.log('buttons: + ->', c4.zoom.toFixed(2), '- ->', c5.zoom.toFixed(2));
    await page.click('#zoomIn'); await page.click('#zoomIn'); await page.click('#zoomIn'); await page.waitForTimeout(200);
    const mm = await page.locator('#minimap').boundingBox();
    await page.mouse.click(mm.x + mm.width * 0.25, mm.y + mm.height * 0.5); await page.waitForTimeout(350);
    const c6 = await page.evaluate(() => Object.assign({}, window.__ZEGUO__.cam));
    console.log('minimap jump: cam', c6.x.toFixed(0), c6.y.toFixed(0), 'zoom', c6.zoom.toFixed(2));
    await page.keyboard.press('0'); await page.waitForTimeout(200);
    await page.evaluate(() => { const z = window.__ZEGUO__; z.focus(z.state.tiles.find(t => t.settle > 0).id, 1.0); });
    await page.waitForTimeout(150);
  }
  // 0.7) 顶栏四项提示（悬停 / 聚焦）
  {
    const out = [];
    for (const k of ['pop', 'food', 'gp', 'survey']) {
      await page.locator('.stat[data-tip="' + k + '"]').hover();
      await page.waitForTimeout(170);
      const shown = await page.locator('#hudTip.show').count();
      const head = shown ? (await page.locator('#hudTip h4').innerText()).replace(/\n/g, ' ') : '';
      out.push(k + ':' + (shown ? 'on' : 'off') + '(' + head + ')');
      await page.mouse.move(640, 520); await page.waitForTimeout(90);
    }
    console.log('hud tips:', out.join(' | '), '| hidden after leave:', (await page.locator('#hudTip.show').count()) === 0);
    await page.locator('.stat[data-tip="gp"]').focus(); await page.waitForTimeout(140);
    const fshow = await page.locator('#hudTip.show').count();
    const ftxt = await page.locator('#hudTip').innerText();
    await page.locator('.stat[data-tip="gp"]').blur(); await page.waitForTimeout(100);
    console.log('hud tip focus:', fshow, '| has breakdown:', /时代基础/.test(ftxt), '| hidden after blur:', (await page.locator('#hudTip.show').count()) === 0);
    // 游戏目标？按钮（年份右侧）：悬停显示目标、计分与结局规则
    const gb = await page.locator('#btnGoal').boundingBox();
    const yb = await page.locator('#hudYear').boundingBox();
    await page.locator('#btnGoal').hover(); await page.waitForTimeout(180);
    const gOn = await page.locator('#hudTip.show').count();
    const gTxt = gOn ? (await page.locator('#hudTip').innerText()).replace(/\n+/g, ' ') : '';
    await page.mouse.move(640, 520); await page.waitForTimeout(110);
    console.log('goal tip:', gOn ? 'on' : 'off', '| right of year:', gb.x >= yb.x + yb.width, '| has scoring:', /生民 40%/.test(gTxt) && /永续 30%/.test(gTxt) && /文录 30%/.test(gTxt), '| has grade:', /甲 ≥ 82/.test(gTxt), '| has endings:', /鱼米之乡/.test(gTxt) && /圩田帝国/.test(gTxt) && /泽畔小邦/.test(gTxt), '| hidden after leave:', (await page.locator('#hudTip.show').count()) === 0);
  }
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
  if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(350); }
  for (let i = 0; i < 4; i++) {
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(220); continue; }
    if (await page.locator('.modal.event .opt').count()) { await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(220); continue; }
    break;
  }
  await page.evaluate(() => { const z = window.__ZEGUO__; z.focus(z.state.tiles.find(t => t.settle > 0).id, 1.37); });
  await page.waitForTimeout(450);
  const beforeReload = await st();
  await page.reload(); await page.waitForTimeout(600);
  console.log('continue btn:', await page.locator('#btnContinue').count(), await page.locator('#btnContinue').innerText().catch(() => ''));
  await page.click('#btnContinue'); await page.waitForTimeout(500);
  const afterReload = await st();
  console.log('resume match:', JSON.stringify({ turn: afterReload.turn === beforeReload.turn, owned: afterReload.owned === beforeReload.owned, visible: afterReload.visible === beforeReload.visible, survey: afterReload.survey === beforeReload.survey }));
  console.log('resume cam zoom:', await page.evaluate(() => +window.__ZEGUO__.cam.zoom.toFixed(2)));
  console.log('errors:', errors);
  await browser.close();
})();
