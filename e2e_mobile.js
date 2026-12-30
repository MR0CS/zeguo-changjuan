/* e2e_mobile.js：手机窄屏（390×844，触控）—— 封面、HUD 换行、底部抽屉侧栏（收起 / 展开 / 点地片自动展开）、触控行动、帮助弹窗适配 */
const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(500);
  const overflow0 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  await page.screenshot({ path: 'shots/201-mobile-start.png' });
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(800);
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const layout = await page.evaluate(() => {
    const r = el => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    const side = document.querySelector('#side'), handle = document.querySelector('#sideHandle'), app = document.querySelector('#app');
    return {
      sw: document.documentElement.scrollWidth, iw: window.innerWidth, appW: Math.round(app.getBoundingClientRect().width),
      handleDisp: getComputedStyle(handle).display, side: r(side), handle: r(handle),
      sidePos: getComputedStyle(side).position, sheetMin: document.body.classList.contains('sheet-min'),
      minW: getComputedStyle(app).minWidth, acts: document.querySelectorAll('#side button.act').length
    };
  });
  await page.screenshot({ path: 'shots/202-mobile-game.png' });

  // 收起抽屉
  await page.click('#sideHandle'); await page.waitForTimeout(260);
  const minState = await page.evaluate(() => {
    const side = document.querySelector('#side'), body = document.querySelector('.side-body');
    return { sheetMin: document.body.classList.contains('sheet-min'), sideH: Math.round(side.getBoundingClientRect().height), bodyShown: body ? getComputedStyle(body).display !== 'none' : null, handleText: document.querySelector('#sideHandle').innerText.replace(/\s+/g, ' ') };
  });
  await page.screenshot({ path: 'shots/203-mobile-sheet-min.png' });

  // 触控点选一个地片 → 抽屉自动展开，右侧行动可用
  const pt = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const sp = g.tiles.find(t => t.settle > 0);
    z.focus(sp.id, 1.0);
    const p = z.screenOf(sp.id);
    return { x: p.x, y: p.y, id: sp.id };
  });
  await page.touchscreen.tap(pt.x, pt.y);
  await page.waitForTimeout(420);
  // 触控模拟偶有一击不中（环境时序抖动）：未展开则再点一次
  if (await page.evaluate(() => document.body.classList.contains('sheet-min'))) { await page.touchscreen.tap(pt.x, pt.y); await page.waitForTimeout(420); }
  const afterTap = await page.evaluate(() => {
    const side = document.querySelector('#side');
    return { sheetMin: document.body.classList.contains('sheet-min'), bodyShown: getComputedStyle(document.querySelector('.side-body')).display !== 'none', selTitle: (document.querySelector('.tile-title') || {}).innerText, acts: document.querySelectorAll('#side button.act').length, sideH: Math.round(side.getBoundingClientRect().height) };
  });
  // 触控点「垦为水田」/「林泽渔采」等第一个可用行动
  const gp0 = await page.evaluate(() => window.__ZEGUO__.state.gp);
  const act = page.locator('#side button.act:not([disabled])').first();
  let acted = false;
  if (await act.count()) { await act.tap(); await page.waitForTimeout(320); acted = true; }
  const gp1 = await page.evaluate(() => window.__ZEGUO__.state.gp);
  await page.screenshot({ path: 'shots/204-mobile-tile.png' });

  // 帮助弹窗
  await page.evaluate(() => { const b = document.querySelector('#sideHandle'); if (b) b.click(); });
  await page.waitForTimeout(150);
  await page.click('#btnHelp'); await page.waitForTimeout(350);
  const helpBox = await page.evaluate(() => { const m = document.querySelector('.modal.help'); const b = m.getBoundingClientRect(); const pane = document.querySelector('#helpPane'); return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), fits: b.x >= 0 && b.right <= window.innerWidth + 1 && b.bottom <= window.innerHeight + 1, paneH: pane.clientHeight, paneScroll: pane.scrollHeight }; });
  await page.screenshot({ path: 'shots/205-mobile-help.png' });
  await page.click('.help-tab[data-htab="detail"]'); await page.waitForTimeout(280);
  const tocMode = await page.evaluate(() => { const t = document.querySelector('.help-toc'); return { pos: getComputedStyle(t).position, dir: getComputedStyle(t).flexDirection, w: Math.round(t.getBoundingClientRect().width) }; });
  await page.screenshot({ path: 'shots/206-mobile-help-detail.png' });
  await page.click('#helpClose'); await page.waitForTimeout(200);

  console.log('[start] overflow:', JSON.stringify(overflow0));
  console.log('[game] layout:', JSON.stringify(layout));
  console.log('[min] ', JSON.stringify(minState));
  console.log('[tap] ', JSON.stringify(afterTap));
  console.log('[act] gp', gp0, '->', gp1, '| acted:', acted);
  console.log('[help]', JSON.stringify(helpBox), '| toc:', JSON.stringify(tocMode));
  console.log('errors:', errors);
  await browser.close();
})();
