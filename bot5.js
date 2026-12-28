/* bot5：真实界面整卷游玩，策略取自 play.js 的 balanced 策略（注入页面执行） */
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
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const { choose: chooseFn } = require('./play.js');
  const CHOOSE_SRC = chooseFn.toString();
  const PROFILE = process.env.PROFILE || 'balanced';
  const ECO = +(process.env.ECO || 12);
  const choose = () => page.evaluate(({ src, profile, ecoTarget }) => {
    const Sim = window.Sim;
    // eslint-disable-next-line no-eval
    const fn = eval('(' + src + ')');
    const pk = fn(window.__ZEGUO__.state, profile, ecoTarget);
    if (!pk) return null;
    return { kind: pk.kind, id: pk.id, reg: pk.reg, tile: pk.tile ? pk.tile.id : undefined };
  }, { src: CHOOSE_SRC, profile: PROFILE, ecoTarget: ECO });

  const posOf = (tileId) => page.evaluate((tileId) => {
    window.__ZEGUO__.focus(tileId);
    const p = window.__ZEGUO__.screenOf(tileId);
    return { x: p.x, y: p.y };
  }, tileId);
  // 若目标地片被图例/缩略图/缩放钮等浮层遮住，先拖动平移把它挪到视野中部再点
  const clickTile = async (tileId) => {
    let pos = await posOf(tileId);
    for (let k = 0; k < 4; k++) {
      const free = await page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return !!(el && el.id === 'map'); }, pos);
      if (free) break;
      const d = await page.evaluate(({ x, y }) => {
        const r = document.querySelector('#map').getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        let dx = cx - x, dy = cy - y; const L = Math.hypot(dx, dy) || 1; const mx = Math.min(300, r.width / 3, r.height / 3);
        dx = dx / L * mx; dy = dy / L * mx;
        return { sx: cx, sy: cy, ex: cx + dx, ey: cy + dy };
      }, pos);
      await page.mouse.move(d.sx, d.sy); await page.mouse.down(); await page.mouse.move(d.ex, d.ey, { steps: 8 }); await page.mouse.up();
      await page.waitForTimeout(150);
      pos = await page.evaluate((id) => window.__ZEGUO__.screenOf(id), tileId);
    }
    return pos;
  };
  const deselect = async () => { const x = page.locator('#side .x-btn'); if (await x.count()) { await x.click(); await page.waitForTimeout(50); } };

  async function doPick(pk) {
    if (pk.kind === 'region') {
      await deselect();
      const b = page.locator(`#side button[data-regact="${pk.id}"][data-reg="${pk.reg}"]:not([disabled])`);
      if (!(await b.count())) return false;
      await b.first().click(); await page.waitForTimeout(80); return true;
    }
    const p = await clickTile(pk.tile);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(70);
    const b = page.locator(`#side button.act[data-act="${pk.id}"]:not([disabled])`);
    if (!(await b.count())) return false;
    await b.first().click(); await page.waitForTimeout(80); return true;
  }
  async function settleModals() {
    for (let i = 0; i < 8; i++) {
      if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(220); continue; }
      if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(180); continue; }
      if (await page.locator('.modal.event .opt').count()) {
        const opts = page.locator('.modal.event .opt'); const n = await opts.count();
        const title = await page.locator('.modal.event .m-title').innerText().catch(() => '');
        const evName = await page.locator('.modal.event .m-kicker').innerText().catch(() => '');
        if (/铸鼎/.test(title) && !page['shot_bronze']) { page['shot_bronze'] = 1; await page.screenshot({ path: 'shots/150-bronze.png' }); }
        await opts.nth((/舍南保北|铁器|铸鼎|圩田时代|人与水/.test(title)) && n > 1 ? 1 : 0).click(); await page.waitForTimeout(200); continue;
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
    if (s.turn === 7 && !shots.t8) { shots.t8 = 1; await page.evaluate(() => window.__ZEGUO__.fit()); await page.waitForTimeout(260); await page.screenshot({ path: 'shots/151-mid-t8.png' }); }
    if (s.turn === 20 && !shots.t20) { shots.t20 = 1; await page.evaluate(() => window.__ZEGUO__.fit()); await page.waitForTimeout(260); await page.screenshot({ path: 'shots/152-mid-t20.png' }); }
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
    await page.screenshot({ path: 'shots/153-bot5-ending.png' });
    await page.evaluate(() => { const m = document.querySelector('.modal.ending'); if (m) m.scrollTop = 560; });
    await page.waitForTimeout(320);
    await page.screenshot({ path: 'shots/207-bot5-ending-review.png' });
    await page.evaluate(() => { const m = document.querySelector('.modal.ending'); if (m) m.scrollTop = m.scrollHeight; });
    await page.waitForTimeout(320);
    await page.screenshot({ path: 'shots/208-bot5-ending-gallery.png' });
    await page.evaluate(() => { const m = document.querySelector('.modal.ending'); if (m) m.scrollTop = 0; });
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
