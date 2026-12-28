/* e2e_p1.js：体验优化第二批回归 —— 图例折叠与水险 0–50% 色标 / 帮助两页签与目录 / 「幕」用语统一 / 开局起步清单 */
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

  // 0) 用语统一：底栏按钮写「一幕」（封面遮罩下 innerText 为空，读 textContent）
  const endTxt = (await page.locator('#btnEnd').textContent()).trim();
  console.log('[0] btnEnd:', JSON.stringify(endTxt), '| 含下一时代:', /下一时代/.test(endTxt));

  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(750);
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const fsInfo = () => page.evaluate(() => {
    const el = document.querySelector('#side .first-steps');
    if (!el) return null;
    return {
      head: el.querySelector('.fs-head b').innerText,
      note: el.querySelector('.fs-head span').innerText,
      items: [...el.querySelectorAll('.fs-item')].map(x => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), done: x.classList.contains('done') }))
    };
  });

  // 1) 起步三事：开局可见、三项皆未完成
  const fs0 = await fsInfo();
  await page.screenshot({ path: 'shots/180-first-steps.png' });
  console.log('[1] first-steps:', JSON.stringify(fs0));

  const lgInfo = () => page.evaluate(() => {
    const el = document.querySelector('#legend');
    const body = el.querySelector('.lg-body');
    const tg = document.querySelector('#lgToggle');
    return {
      collapsed: el.classList.contains('collapsed'),
      bodyShown: !!(body && body.offsetParent !== null),
      toggle: tg ? tg.innerText.replace(/\s+/g, '') : '',
      expanded: tg ? tg.getAttribute('aria-expanded') : '',
      key: (() => { try { return localStorage.getItem('zeguo.changjuan.legend.v1'); } catch (e) { return 'ERR'; } })(),
      togglePE: tg ? getComputedStyle(tg).pointerEvents : ''
    };
  });

  // 2) 图例折叠：点击「图例 ▾」收起，正文不可见、状态写入 localStorage
  const lg0 = await lgInfo();
  await page.click('#lgToggle'); await page.waitForTimeout(220);
  const lg1 = await lgInfo();
  await page.screenshot({ path: 'shots/181-legend-collapsed.png' });
  console.log('[2] legend before:', JSON.stringify(lg0));
  console.log('    after collapse:', JSON.stringify(lg1));

  // 3) 起步清单可「收起」
  await page.click('#side .fs-hide'); await page.waitForTimeout(200);
  const fsHidden = await page.locator('#side .first-steps').count();
  console.log('[3] after 收起 count:', fsHidden);

  // 4) 刷新续卷：图例仍保持收起；起步清单在新会话重新出现（未完成前不消失）
  await page.waitForTimeout(350);
  await page.reload(); await page.waitForTimeout(650);
  const cont = await page.locator('#btnContinue').count();
  if (cont) { await page.click('#btnContinue'); await page.waitForTimeout(550); }
  const lg2 = await lgInfo();
  const fsBack = await fsInfo();
  await page.click('#lgToggle'); await page.waitForTimeout(200);
  const lg3 = await lgInfo();
  console.log('[4] resume:', cont, '| legend collapsed after reload:', lg2.collapsed, '| bodyShown:', lg2.bodyShown, '| key:', lg2.key);
  console.log('    checklist back after resume:', !!fsBack, '| expand again -> collapsed:', lg3.collapsed, 'bodyShown:', lg3.bodyShown, 'key:', lg3.key);

  // 5) 垦田 → 第 1 项打勾；调查 → 第 2 项打勾
  const paddy = page.locator('#side button.act[data-act="paddy"]:not([disabled])').first();
  if (await paddy.count()) { await paddy.click(); await page.waitForTimeout(330); }
  const fsA = await fsInfo();
  const sv = page.locator('#side .reg-actions button[data-regact="survey"]:not([disabled])').first();
  if (await sv.count()) { await sv.click(); await page.waitForTimeout(330); }
  const fsB = await fsInfo();
  console.log('[5] after paddy :', fsA ? fsA.items.map(i => (i.done ? '✓' : '·')).join('') : 'none', '| after survey:', fsB ? fsB.items.map(i => (i.done ? '✓' : '·')).join('') : 'none', '|', fsB ? fsB.note : '');
  await page.screenshot({ path: 'shots/185-first-steps-progress.png' });

  // 6) 演进：余力确认 → 结算弹窗（标题「本幕结算」、按钮「进入下一幕」）→ 下一幕，清单三项皆成自动消失
  const gpNow = await page.evaluate(() => window.__ZEGUO__.state.gp);
  await page.click('#btnEnd'); await page.waitForTimeout(280);
  const cTitle = await page.locator('.modal.confirm .m-title').count() ? await page.locator('.modal.confirm .m-title').innerText() : '';
  if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(430); }
  const rep = {
    kicker: await page.locator('.modal.report .m-kicker').count() ? await page.locator('.modal.report .m-kicker').innerText() : '',
    next: await page.locator('#repNext').count() ? await page.locator('#repNext').innerText() : ''
  };
  if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(380); }
  const fsEnd = await page.locator('#side .first-steps').count();
  const endTxt2 = await page.locator('#btnEnd').innerText();
  console.log('[6] gp before end:', gpNow, '| confirm:', JSON.stringify(cTitle), '| report:', JSON.stringify(rep), '| checklist after advance:', fsEnd, '| btnEnd:', JSON.stringify(endTxt2));

  // 7) 水险层：0–50% 拉伸色带 + 六档刻度 + 与地图同一套色值
  await page.click('.layer-btn[data-layer="flood"]'); await page.waitForTimeout(320);
  const haz = await page.evaluate(() => {
    const el = document.querySelector('#legend');
    const grad = el.querySelector('.haz-grad');
    return {
      head: el.querySelector('.lg-haz-head') ? el.querySelector('.lg-haz-head').innerText.replace(/\s+/g, ' ') : '',
      ticks: [...el.querySelectorAll('.lg-ticks span')].map(x => x.innerText),
      grad: grad ? getComputedStyle(grad).backgroundImage.slice(0, 120) : '',
      hasStop50: grad ? /232,\s*58,\s*44/.test(getComputedStyle(grad).backgroundImage) : false,
      hasStop0: grad ? /26,\s*58,\s*72/.test(getComputedStyle(grad).backgroundImage) : false,
      note: el.querySelector('.lg-note') ? el.querySelector('.lg-note').innerText.replace(/\s+/g, ' ').slice(0, 70) : ''
    };
  });
  await page.screenshot({ path: 'shots/182-hazard-scale.png' });
  console.log('[7] hazard legend:', JSON.stringify(haz));
  await page.click('.layer-btn[data-layer="terrain"]'); await page.waitForTimeout(200);

  // 8) 帮助：两页签；「三分钟上手」六步；「机制详解」左目录七章，点「终卷三维」滚到该节并高亮
  await page.click('#btnHelp'); await page.waitForTimeout(350);
  const h0 = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll('.help-tab')].map(b => b.innerText + (b.classList.contains('on') ? '*' : '')),
    steps: document.querySelectorAll('.help-step').length,
    lead: (document.querySelector('.help-lead') || {}).innerText
  }));
  await page.screenshot({ path: 'shots/183-help-quick.png' });
  await page.click('.help-tab[data-htab="detail"]'); await page.waitForTimeout(320);
  const h1 = await page.evaluate(() => ({
    toc: [...document.querySelectorAll('.help-toc-btn')].map(b => b.innerText),
    secs: document.querySelectorAll('.help-sec').length,
    active: (document.querySelector('.help-toc-btn.on') || {}).innerText,
    paneScrollable: (() => { const p = document.querySelector('#helpPane'); return p.scrollHeight > p.clientHeight + 40; })()
  }));
  await page.screenshot({ path: 'shots/184-help-detail.png' });
  await page.click('.help-toc-btn[data-hsec="ending"]'); await page.waitForTimeout(850);
  const h2 = await page.evaluate(() => {
    const p = document.querySelector('#helpPane');
    const sec = document.querySelector('#hsec-ending');
    return {
      active: (document.querySelector('.help-toc-btn.on') || {}).innerText,
      secTopRel: Math.round(sec.getBoundingClientRect().top - p.getBoundingClientRect().top),
      scrollTop: Math.round(p.scrollTop)
    };
  });
  // 再点中间一节（三条反馈链）
  await page.click('.help-toc-btn[data-hsec="numbers"]'); await page.waitForTimeout(800);
  const h3 = await page.evaluate(() => {
    const p = document.querySelector('#helpPane');
    const sec = document.querySelector('#hsec-numbers');
    return { active: (document.querySelector('.help-toc-btn.on') || {}).innerText, secTopRel: Math.round(sec.getBoundingClientRect().top - p.getBoundingClientRect().top) };
  });
  await page.screenshot({ path: 'shots/186-help-toc.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(260);
  const modalAfterEsc = await page.locator('.modal').count();
  console.log('[8] help quick:', JSON.stringify(h0));
  console.log('    help detail:', JSON.stringify(h1));
  console.log('    jump ending:', JSON.stringify(h2), '| jump numbers:', JSON.stringify(h3), '| Esc closes:', modalAfterEsc === 0);

  console.log('errors:', errors);
  await browser.close();
})();
