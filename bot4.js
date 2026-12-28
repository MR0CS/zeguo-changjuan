/* 新规则（随机出生 + 辖域 + 迷雾）下的界面全流程自动游玩：bot4 */
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  const ORIGIN = process.env.ORIGIN || 'rice';
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(400);
  await page.click(`.origin[data-origin="${ORIGIN}"]`);
  await page.click('#btnStart');
  await page.waitForTimeout(600);

  const choose = () => page.evaluate(() => {
    const g = window.__ZEGUO__.state, S = Sim;
    if (!g || g.ended) return null;
    const owned = g.tiles.filter(t => S.isOwned(g, t));
    const ownedWild = owned.filter(t => t.use === 'wild');
    const info = owned.map(t => ({ t, a: S.analyzeTile(g, t) }));
    const settledRegs = g.regions.filter(r => g.tiles.some(t => t.region === r.id && t.settle > 0));
    const surveySum = S.surveySum(g);
    const actTile = (t, id) => ({ kind: 'act', id, tile: t.id });
    // A 危堤
    const bad = g.tiles.find(t => t.use === 'polder' && (t.breached || t.dike < 32));
    if (bad && g.gp >= 2 && S.canRegionAct(g, bad.region, 'maintain').ok) return { kind: 'region', reg: bad.region, id: 'maintain' };
    // B 调查
    if (surveySum < 10 && g.turn >= 6 && (g.gp === 1 || (g.turn >= 10 && g.gp >= 2))) {
      const reg = settledRegs.filter(r => r.survey < 2).sort((a, b) => a.survey - b.survey)[0];
      if (reg && S.canRegionAct(g, reg.id, 'survey').ok) return { kind: 'region', reg: reg.id, id: 'survey' };
    }
    // C 围圩
    const polders = g.tiles.filter(t => t.use === 'polder').length;
    if (g.turn >= 20 && polders < 7 && g.gp >= 4) {
      const c = info.filter(x => ['D', 'W', 'B'].includes(x.t.terrain)).filter(x => S.canAct(g, x.t, 'polder').ok)
        .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'polder') })).filter(x => x.pv.y - x.a.y > 0.3)
        .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
      if (c.length) return actTile(c[0].t, 'polder');
    }
    // D 水田
    if (g.gp >= 2) {
      const c = info.filter(x => x.t.use === 'wild' || (x.t.use === 'forage' && x.t.settle === 0))
        .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'paddy') })).filter(x => x.pv.y > 0.46 && x.pv.h < 0.5)
        .sort((a, b) => b.pv.y - a.pv.y);
      if (c.length) return actTile(c[0].t, 'paddy');
    }
    // E 升格
    if (g.gp >= 2) {
      const lows = g.tiles.filter(t => t.settle >= 1 && t.settle < 3).sort((a, b) => a.settle - b.settle);
      const needUp = lows.length && (ownedWild.filter(t => ['P', 'D', 'H', 'E', 'B'].includes(t.terrain)).length <= 1 || g.gp >= 4);
      if (needUp && S.canAct(g, lows[0], 'settle').ok) return actTile(lows[0], 'settle');
    }
    // F 陂塘
    if (g.gp >= 2) {
      const c = info.filter(x => x.t.use === 'paddy' && !x.t.pond && x.a.hD > 0.06 && x.t.settle === 0)
        .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'pond') })).filter(x => x.pv.y - x.a.y > 0.02)
        .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
      if (c.length) return actTile(c[0].t, 'pond');
    }
    // G 立邑（先补空白之区）
    if (g.gp >= 3) {
      const c = g.tiles.filter(t => (t.use === 'wild' || t.use === 'forage') && S.canAct(g, t, 'found').ok)
        .map(t => ({ t, sc: (t.proxRiver + t.proxLake) + (t.terrain === 'P' || t.terrain === 'D' || t.terrain === 'B' ? 0.6 : t.terrain === 'H' ? 0.2 : 0.35) }))
        .sort((a, b) => b.sc - a.sc);
      const openRegs = new Set(g.tiles.filter(t => t.settle > 0).map(t => t.region));
      const spread = c.filter(x => !openRegs.has(x.t.region));
      const pool = spread.length ? spread : c;
      const wantFound = pool.length && (ownedWild.filter(t => ['P', 'D', 'H', 'E', 'B'].includes(t.terrain)).length <= 2 || g.gp >= 5 || spread.length > 0);
      if (wantFound) return actTile(pool[0].t, 'found');
    }
    // H 旱地
    if (g.gp >= 2) {
      const c = info.filter(x => x.t.use === 'wild').map(x => ({ ...x, pv: S.previewAct(g, x.t, 'dry') }))
        .filter(x => x.pv.y > 0.34 && x.pv.h < 0.55).sort((a, b) => b.pv.y - a.pv.y);
      if (c.length) return actTile(c[0].t, 'dry');
    }
    // I 升格兜底
    if (g.gp >= 2) {
      const lows = g.tiles.filter(t => t.settle >= 1 && t.settle < 3).sort((a, b) => a.settle - b.settle);
      if (lows.length && S.canAct(g, lows[0], 'settle').ok) return actTile(lows[0], 'settle');
    }
    // J 富余岁修
    if (g.gp >= 4) {
      const reg = g.regions.find(r => g.tiles.some(t => t.region === r.id && t.dike > 0 && t.dike < 70));
      if (reg && S.canRegionAct(g, reg.id, 'maintain').ok) return { kind: 'region', reg: reg.id, id: 'maintain' };
    }
    // K 余力渔采
    if (g.gp >= 1 && g.gp <= 2) {
      const c = info.filter(x => x.t.use === 'wild' && S.canAct(g, x.t, 'forage').ok);
      if (c.length) return actTile(c[0].t, 'forage');
    }
    return null;
  });

  const posOf = (tileId) => page.evaluate((tileId) => {
    const g = window.__ZEGUO__.state; const t = g.tiles[tileId];
    const wrap = document.querySelector('#mapWrap'), cvs = document.querySelector('#map');
    const rect = cvs.getBoundingClientRect(); const W = wrap.clientWidth, H = wrap.clientHeight;
    const mapW = Sim.HEXW * (Sim.COLS + 0.5), mapH = Sim.ROWSTEP * (Sim.ROWS - 1) + 2 * Sim.SIZE;
    const sc = Math.min(1.16, (W - 14) / mapW, (H - 10) / mapH);
    const ox = (W - mapW * sc) / 2 + Sim.HEXW * sc / 2, oy = (H - mapH * sc) / 2 + Sim.SIZE * sc;
    return { x: rect.left + ox + t.x * sc, y: rect.top + oy + t.y * sc };
  }, tileId);
  const deselect = async () => { const x = page.locator('#side .x-btn'); if (await x.count()) { await x.click(); await page.waitForTimeout(50); } };

  async function doPick(pk) {
    if (pk.kind === 'region') {
      await deselect();
      const b = page.locator(`#side button[data-regact="${pk.id}"][data-reg="${pk.reg}"]:not([disabled])`);
      if (!(await b.count())) return false;
      await b.first().click(); await page.waitForTimeout(80); return true;
    }
    const p = await posOf(pk.tile);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(70);
    const b = page.locator(`#side button.act[data-act="${pk.id}"]:not([disabled])`);
    if (!(await b.count())) return false;
    await b.first().click(); await page.waitForTimeout(80); return true;
  }
  async function settleModals() {
    for (let i = 0; i < 8; i++) {
      if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(180); continue; }
      if (await page.locator('.modal.event .opt').count()) {
        const opts = page.locator('.modal.event .opt'); const n = await opts.count();
        const title = await page.locator('.modal.event .m-title').innerText().catch(() => '');
        const evName = await page.locator('.modal.event .m-kicker').innerText().catch(() => '');
        if (/铸鼎/.test(title) && !page['shot_bronze']) { page['shot_bronze'] = 1; await page.screenshot({ path: 'shots/110-bronze.png' }); }
        await opts.nth((/舍南保北|铁器|铸鼎/.test(title)) && n > 1 ? 1 : 0).click(); await page.waitForTimeout(200); continue;
      }
      break;
    }
  }

  let shots = { t8: 0, t20: 0 };
  for (let step = 0; step < 40; step++) {
    if (await page.locator('.modal.ending').count()) break;
    let s = await page.evaluate(() => { const g = window.__ZEGUO__.state; return { turn: g.turn, ended: g.ended, gp: g.gp, pop: g.pop, settled: g.tiles.filter(t => t.settle > 0).length, owned: g.tiles.filter(t => Sim.isOwned(g, t)).length, visible: g.tiles.filter(t => Sim.isVisible(g, t)).length }; });
    if (s.ended) break;
    // 第 17 幕刷新续卷
    if (s.turn === 17 && !page._reloaded) {
      page._reloaded = 1;
      await page.reload(); await page.waitForTimeout(500);
      const cb = page.locator('#btnContinue');
      console.log('RELOAD@17 continue:', await cb.count() ? await cb.innerText() : 'MISSING');
      if (await cb.count()) { await cb.click(); await page.waitForTimeout(500); }
    }
    let guard = 0;
    while (guard++ < 30) {
      const pk = await choose();
      if (!pk) break;
      const ok = await doPick(pk);
      if (!ok) { console.log('  action failed', JSON.stringify(pk)); await deselect(); break; }
    }
    if (s.turn === 7 && !shots.t8) { shots.t8 = 1; await page.screenshot({ path: 'shots/111-mid-t8.png' }); }
    if (s.turn === 20 && !shots.t20) { shots.t20 = 1; await page.screenshot({ path: 'shots/112-mid-t20.png' }); }
    if (await page.locator('#btnEnd').isEnabled()) { await page.click('#btnEnd'); await page.waitForTimeout(180); }
    await settleModals();
    if (await page.locator('.modal.ending').count()) break;
    await page.waitForTimeout(50);
  }
  await settleModals();
  const fin = await page.evaluate(() => {
    const g = window.__ZEGUO__.state;
    return { turn: g.turn, ended: g.ended, pop: +g.pop.toFixed(1), survey: g.regions.map(r => r.survey), settlements: g.tiles.filter(t => t.settle > 0).map(t => Sim.REGIONS[t.region].short + t.settle), owned: g.tiles.filter(t => Sim.isOwned(g, t)).length, visible: g.tiles.filter(t => Sim.isVisible(g, t)).length, counts: g.tiles.reduce((o, t) => { o[t.use] = (o[t.use] || 0) + 1; return o; }, {}) };
  });
  console.log('FINAL STATE:', JSON.stringify(fin));
  if (await page.locator('.modal.ending').count()) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/113-bot4-ending.png' });
    console.log('TITLE:', await page.locator('.end-title').innerText(), '|', await page.locator('.end-sub').innerText());
    console.log('SEAL:', (await page.locator('.seal').innerText()).replace(/\n/g, ' '));
    console.log('STATS:', await page.locator('.end-stats').innerText());
    console.log('STORY:', (await page.locator('.end-story').innerText()).slice(0, 260));
  } else if (await page.locator('.modal').count()) {
    console.log('STUCK at modal:', (await page.locator('.modal').innerText()).slice(0, 120));
  }
  console.log('errors:', errors);
  await browser.close();
})();
