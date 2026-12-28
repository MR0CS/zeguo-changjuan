/* e2e_intro.js：新局开头「开卷指引」—— 弹窗内容（目标 + 四步操作 + 本卷立邑之地）、Enter 关闭、关闭后起步清单与演进按钮闪金边、更多菜单重看、细看玩法、勾选不再自动弹出、手机窄屏适配 */
const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const errors = [];
  const hook = (page) => {
    page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  };
  const URL = 'file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/');

  // ---------------------------------------------------------------- 桌面
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage(); hook(page);
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto(URL); await page.waitForTimeout(450);
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(720);

  const intro = await page.evaluate(() => {
    const m = document.querySelector('.modal.intro');
    if (!m) return null;
    return {
      modal: 1,
      title: m.querySelector('.m-title').innerText,
      kicker: m.querySelector('.m-kicker').innerText,
      scores: [...m.querySelectorAll('.ig-scores > div')].map(x => x.innerText.replace(/\s+/g, ' ')),
      grade: m.querySelector('.ig-grade').innerText.replace(/\s+/g, ' ').slice(0, 48),
      steps: [...m.querySelectorAll('.is-item')].map(x => x.innerText.replace(/\s+/g, ' ').slice(0, 26)),
      here: m.querySelector('.intro-here').innerText.replace(/\s+/g, ' '),
      never: m.querySelector('#introNever').checked,
      btns: [...m.querySelectorAll('.intro-foot button')].map(x => x.innerText),
      box: (() => { const b = m.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) }; })()
    };
  });
  await page.screenshot({ path: 'shots/211-intro.png' });
  console.log('[1] intro modal:', JSON.stringify(intro));

  // Enter 关闭（默认「开始经营」）；关闭后起步清单与演进按钮闪金边
  await page.keyboard.press('Enter'); await page.waitForTimeout(160);
  const afterEnter = await page.evaluate(() => ({
    modal: document.querySelectorAll('.modal').length,
    turn: window.__ZEGUO__.state.turn, gp: window.__ZEGUO__.state.gp,
    pulseSteps: !!document.querySelector('#side .first-steps.guide-pulse'),
    pulseEnd: !!document.querySelector('#btnEnd.guide-pulse')
  }));
  await page.screenshot({ path: 'shots/212-guide-pulse.png' });
  await page.waitForTimeout(430);
  console.log('[2] Enter closes:', JSON.stringify(afterEnter));

  // 更多 ▾ → 开卷指引 重看；「细看玩法」→ 三分钟上手
  await page.click('#btnMore'); await page.waitForTimeout(140);
  const menuRows = await page.evaluate(() => [...document.querySelectorAll('#hudMenu .hm-row')].map(x => x.innerText.replace(/\s+/g, ' ')));
  await page.click('#hmIntro'); await page.waitForTimeout(300);
  const reopen = await page.locator('.modal.intro').count();
  await page.click('#introHelp'); await page.waitForTimeout(320);
  const helpTab = await page.evaluate(() => ({ help: document.querySelectorAll('.modal.help').length, on: (document.querySelector('.help-tab.on') || {}).innerText }));
  await page.click('#helpClose'); await page.waitForTimeout(240);
  console.log('[3] menu rows:', JSON.stringify(menuRows), '| reopen intro:', reopen, '| 细看玩法 →', JSON.stringify(helpTab));

  // 勾选「以后开卷不再自动弹出」→ 落盘；重开新卷不再弹，只留 toast 与起步清单
  await page.click('#btnMore'); await page.waitForTimeout(120);
  await page.click('#hmIntro'); await page.waitForTimeout(280);
  await page.check('#introNever'); await page.waitForTimeout(100);
  const keyAfterCheck = await page.evaluate(() => localStorage.getItem('zeguo.changjuan.intro.v1'));
  await page.click('#introGo'); await page.waitForTimeout(220);
  await page.click('#btnRestart'); await page.waitForTimeout(240);
  await page.click('#restartGo'); await page.waitForTimeout(360);
  await page.click('.origin[data-origin="rice"]'); await page.click('#btnStart'); await page.waitForTimeout(820);
  const second = await page.evaluate(() => ({
    intro: document.querySelectorAll('.modal.intro').length,
    toast: (document.querySelector('#toast') || {}).innerText,
    steps: document.querySelectorAll('#side .first-steps').length,
    turn: window.__ZEGUO__.state.turn
  }));
  console.log('[4] opt-out key:', keyAfterCheck, '| new game after opt-out:', JSON.stringify(second));

  // 再开回来：更多 → 开卷指引 → 取消勾选 → Esc 关
  await page.click('#btnMore'); await page.waitForTimeout(120);
  await page.click('#hmIntro'); await page.waitForTimeout(280);
  await page.uncheck('#introNever'); await page.waitForTimeout(100);
  const keyAfterUncheck = await page.evaluate(() => localStorage.getItem('zeguo.changjuan.intro.v1'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(220);
  console.log('[5] uncheck key:', keyAfterUncheck, '| Esc closes intro:', (await page.locator('.modal').count()) === 0);
  await ctx.close();

  // ---------------------------------------------------------------- 手机
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage(); hook(mp);
  await mp.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await mp.goto(URL); await mp.waitForTimeout(450);
  await mp.click('.origin[data-origin="forage"]');
  await mp.click('#btnStart');
  await mp.waitForTimeout(820);
  const mob = await mp.evaluate(() => {
    const m = document.querySelector('.modal.intro');
    if (!m) return null;
    const b = m.getBoundingClientRect();
    return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y), fits: b.x >= 0 && b.right <= innerWidth + 1 && b.y >= 0 && b.bottom <= innerHeight + 1, scroll: m.scrollHeight > m.clientHeight + 4, sw: document.documentElement.scrollWidth, iw: innerWidth };
  });
  await mp.screenshot({ path: 'shots/213-intro-mobile.png' });
  if (mob) { await mp.tap('#introGo'); await mp.waitForTimeout(260); }
  const mobAfter = await mp.evaluate(() => ({ modal: document.querySelectorAll('.modal').length, steps: document.querySelectorAll('#side .first-steps').length }));
  console.log('[6] mobile intro:', JSON.stringify(mob), '| after tap:', JSON.stringify(mobAfter));
  await mctx.close();

  console.log('errors:', errors);
  await browser.close();
})();
