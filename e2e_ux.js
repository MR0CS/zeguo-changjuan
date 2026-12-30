/* e2e_ux.js：体验优化回归 —— 预计余粮 / 辖域与要素 / 演进确认 / 回退上幕 / 编年史 / 城邑名录 / 禁用原因 */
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
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(700);
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const G = () => page.evaluate(() => {
    const g = window.__ZEGUO__.state; if (!g) return null;
    return { turn: g.turn, gp: g.gp, gpMax: g.gpMax, pop: g.pop, ended: g.ended };
  });

  // 1) 预计余粮：顶栏带「预」标，悬浮提示含「本幕预计」
  const food0 = { txt: await page.locator('#hudFood').innerText(), cls: await page.locator('#hudFood').getAttribute('class') };
  const pf0 = await page.evaluate(() => Sim.projectedFood(window.__ZEGUO__.state));
  await page.locator('.stat[data-tip="food"]').hover(); await page.waitForTimeout(220);
  const tip0 = (await page.locator('#hudTip').innerText()).replace(/\n+/g, ' ');
  await page.mouse.move(720, 500); await page.waitForTimeout(120);
  console.log('[1] hudFood:', JSON.stringify(food0), '| pf:', (pf0.supply / pf0.need).toFixed(3), '| tip has 本幕预计:', /本幕预计/.test(tip0), '| has 上一幕实收:', /上一幕实收/.test(tip0));

  // 2) 聚落格：升格聚落排在最后；禁用管理按钮直书原因；区域按钮为深色样式且带原因
  const spawnPt = await page.evaluate(() => { const z = window.__ZEGUO__; const t = z.state.tiles.find(t => t.settle > 0); z.focus(t.id, 1.0); const p = z.screenOf(t.id); return { id: t.id, x: p.x, y: p.y }; });
  await page.mouse.click(spawnPt.x, spawnPt.y); await page.waitForTimeout(320);
  const order = await page.evaluate(() => [...document.querySelectorAll('#side button.act')].map(b => b.dataset.act));
  const dis = await page.evaluate(() => { const b = [...document.querySelectorAll('#side button.act')].find(x => x.disabled); if (!b) return null; const sub = b.querySelector('.sub'); return { lab: b.querySelector('.lab').innerText, sub: sub ? sub.innerText : '', op: getComputedStyle(b).opacity, colon: getComputedStyle(sub).color }; });
  const regb = await page.evaluate(() => { const b = document.querySelector('#side .reg-actions .regbtn'); if (!b) return null; const cs = getComputedStyle(b); const sm = b.querySelector('small'); return { text: b.innerText.replace(/\n/g, ' / '), bg: cs.backgroundColor, dis: b.disabled, small: sm ? sm.innerText : '', radius: cs.borderRadius }; });
  console.log('[2] acts order:', order.join(','), '| last is settle:', order[order.length - 1] === 'settle');
  console.log('    disabled act:', JSON.stringify(dis));
  console.log('    regbtn:', JSON.stringify(regb));
  await page.screenshot({ path: 'shots/170-ux-spawn-actions.png' });

  // 3) 做一笔垦田，预计余粮随动
  const paddy = page.locator('#side button.act[data-act="paddy"]:not([disabled])');
  let foodAfterAct = food0.txt;
  if (await paddy.count()) { await paddy.first().click(); await page.waitForTimeout(320); foodAfterAct = await page.locator('#hudFood').innerText(); }
  console.log('[3] food before/after action:', JSON.stringify(food0.txt), '->', JSON.stringify(foodAfterAct));

  // 4) 仍有余力点「演进」→ 先确认；Enter 默认“再想想”
  const gBefore = await G();
  await page.click('#btnEnd'); await page.waitForTimeout(300);
  const confirmShown = await page.locator('.modal.confirm').count();
  const reportShown = await page.locator('.modal.report').count();
  await page.screenshot({ path: 'shots/171-end-confirm.png' });
  await page.keyboard.press('Enter'); await page.waitForTimeout(280);
  const afterEnter = { modal: await page.locator('.modal').count(), turn: (await G()).turn };
  console.log('[4] gp before end:', gBefore.gp, '| confirm:', confirmShown, 'report:', reportShown, '| Enter cancels:', afterEnter.modal === 0 && afterEnter.turn === gBefore.turn);

  // 5) 确认演进 → 报告弹窗含「回退此幕」；余粮提示出现「上一幕实收」
  await page.click('#btnEnd'); await page.waitForTimeout(250);
  await page.click('#endConfirmGo'); await page.waitForTimeout(420);
  const repInfo = { repNext: await page.locator('#repNext').count(), repUndo: await page.locator('#repUndo').count() };
  await page.screenshot({ path: 'shots/172-report-rewind.png' });
  console.log('[5] report repUndo:', repInfo.repUndo);

  // 6) 回退此幕：回到上一幕，gp 复原
  await page.click('#repUndo'); await page.waitForTimeout(450);
  const back1 = await G();
  console.log('[6] rewind from report:', JSON.stringify({ before: gBefore, after: back1 }), '| modal:', await page.locator('.modal').count());

  // 7) 再演进一次并前进 → 侧栏「回退上幕」；行动后消失
  await page.click('#btnEnd'); await page.waitForTimeout(250);
  if (await page.locator('#endConfirmGo').count()) await page.click('#endConfirmGo');
  await page.waitForTimeout(400);
  if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(350); }
  // 若弹出史事/其它，不在此测试处理（第 1 幕无史事）
  const turnNow = (await G()).turn;
  await page.locator('.stat[data-tip="food"]').hover(); await page.waitForTimeout(240);
  const tip1 = (await page.locator('#hudTip').innerText()).replace(/\n+/g, ' ');
  await page.mouse.move(720, 520); await page.waitForTimeout(120);
  console.log('[5b] tip after settle: has 上一幕实收:', /上一幕实收/.test(tip1), '| has 预计:', /预计/.test(tip1), '| has 本幕预计:', /本幕预计/.test(tip1));
  const rewindBtnSide = await page.locator('#side [data-turnundo]').count();
  if (rewindBtnSide) { await page.click('#side [data-turnundo]'); await page.waitForTimeout(450); }
  const back2 = await G();
  console.log('[7] side rewind btn:', rewindBtnSide, '| turn before', turnNow, '-> after', back2.turn, '| undo btn restored:', await page.locator('#side [data-undo]').count());

  // 8) 回退后再行动：undo 正常，且「回退上幕」消失；行动后预计余粮刷新
  const p2 = page.locator('#side button.act[data-act="paddy"]:not([disabled])');
  if (!(await p2.count())) { await page.mouse.click(spawnPt.x, spawnPt.y); await page.waitForTimeout(250); }
  const p2b = page.locator('#side button.act[data-act="paddy"]:not([disabled])');
  if (await p2b.count()) { await p2b.first().click(); await page.waitForTimeout(300); }
  const rewindAfterAct = await page.locator('#side [data-turnundo]').count();
  const undoCount = await page.locator('#side [data-undo]').count();
  console.log('[8] after action: turn-rewind btn count:', rewindAfterAct, '| undo btn:', undoCount);
  if (undoCount) { await page.click('#side [data-undo]'); await page.waitForTimeout(300); }

  // 9) 史录 · 编年（含分类筛选）
  await page.click('#btnChronicle'); await page.waitForTimeout(320);
  const chron = { modal: await page.locator('.modal.chronicle').count(), rows: await page.locator('.modal.chronicle .chron-row').count(), hasKai: /开卷/.test(await page.locator('.modal.chronicle').innerText()) };
  const visRows = () => page.evaluate(() => [...document.querySelectorAll('#chronScroll .chron-row')].filter(r => r.style.display !== 'none').length);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.chron-tab')].map(b => b.innerText.replace(/\s+/g, ' ')));
  await page.click('.chron-tab[data-ck="other"]'); await page.waitForTimeout(160);
  const fOther = { vis: await visRows(), sub: (await page.locator('.modal.chronicle .chron-sub').innerText()).slice(0, 14) };
  await page.screenshot({ path: 'shots/220-chronicle-filter.png' });
  await page.click('.chron-tab[data-ck="event"]'); await page.waitForTimeout(160);
  const fEvent = { vis: await visRows(), sub: (await page.locator('.modal.chronicle .chron-sub').innerText()).slice(0, 14) };
  await page.click('.chron-tab[data-ck="all"]'); await page.waitForTimeout(160);
  const fAll = await visRows();
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  console.log('[9] chronicle:', JSON.stringify(chron), '| Esc closes:', (await page.locator('.modal').count()) === 0);
  console.log('    filter tabs:', JSON.stringify(tabs), '| 纪事:', JSON.stringify(fOther), '| 史事:', JSON.stringify(fEvent), '| 全部:', fAll);

  // 10) 城邑名录 → 跳转
  await page.click('#btnTowns'); await page.waitForTimeout(320);
  const townsInfo = { modal: await page.locator('.modal.towns').count(), rows: await page.locator('.modal.towns .town-row').count() };
  await page.screenshot({ path: 'shots/174-towns.png' });
  if (townsInfo.rows) {
    const tid = await page.locator('.modal.towns .town-row').first().getAttribute('data-town');
    await page.locator('.modal.towns .town-row').first().click(); await page.waitForTimeout(400);
    const sel = await page.evaluate((tid) => { const g = window.__ZEGUO__.state; const sp = g.tiles.find(t => t.settle > 0); return { modal: document.querySelectorAll('.modal').length, title: (document.querySelector('.tile-title') || {}).innerText, townId: tid, isSpawn: sp && sp.id === tid }; }, +tid);
    console.log('[10] towns:', JSON.stringify(townsInfo), '-> clicked', tid, 'sel:', JSON.stringify(sel));
  } else console.log('[10] towns:', JSON.stringify(townsInfo));

  // 11) 预计缺粮预警：拉高人口触发器后刷新界面（点击当前格），检查底栏预警与红色余粮
  await page.evaluate(() => { const g = window.__ZEGUO__.state; const pf = Sim.projectedFood(g); g.pop = Math.ceil((pf.supply / 0.12) * 1.25 * 10) / 10; });
  await page.mouse.click(spawnPt.x, spawnPt.y); await page.waitForTimeout(350);
  const famine = { warn: await page.locator('#warn').innerText(), foodCls: await page.locator('#hudFood').getAttribute('class'), foodTxt: await page.locator('#hudFood').innerText() };
  await page.screenshot({ path: 'shots/175-famine-warn.png' });
  console.log('[11] famine warn:', JSON.stringify(famine));

  console.log('errors:', errors);
  await browser.close();
})();
