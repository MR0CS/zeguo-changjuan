/* e2e_v1.js：正式版回归 —— 版本徽标与旧存档提示 / 新史事（第 10 幕「海侵与稻乡」、第 23 幕「南渡之世」）/ 快捷键 C·T·S / 终卷「复制战绩」/ 历代长卷整行可点、行内展开该卷抉择（不再弹第三层窗）/ 手机适配 */
const { chromium } = require('playwright-core');
const path = require('path');
const Sim = require('./src/sim.js');

// ---------- A. 逻辑层：新史事效果与记录 ----------
{
  const g = Sim.createGame('rice', 7);
  const e9 = Sim.eventForTurn(9), e22 = Sim.eventForTurn(22);
  console.log('[A] turns:', e9 && e9.id, e9 && e9.title, '|', e22 && e22.id, e22 && e22.title, '| opts', e9.options.length, e22.options.length);
  const before = { pd: g.mods.paddyDrought, pm: g.mods.pondMult, dd: g.mods.dryDrought, db: g.mods.dryBonus, rb: g.mods.riceBonus };
  Sim.applyEvent(g, 'evseain', 0);
  const a1 = { pd: g.mods.paddyDrought, pm: g.mods.pondMult };
  Sim.applyEvent(g, 'evseain', 1);
  const a2 = { dd: g.mods.dryDrought };
  Sim.applyEvent(g, 'evsouth', 0);
  const b1 = { db: g.mods.dryBonus };
  Sim.applyEvent(g, 'evsouth', 1);
  const b2 = { rb: g.mods.riceBonus, pm: g.mods.pondMult };
  console.log('    effects:', JSON.stringify({ before, afterSeainA: a1, afterSeainB: a2, afterSouthA: b1, afterSouthB: b2 }));
  console.log('    checks:', JSON.stringify({
    seainA: Math.abs(a1.pd - before.pd * 0.85) < 1e-9 && Math.abs(a1.pm - before.pm * 1.10) < 1e-9,
    seainB: Math.abs(a2.dd - 0.90) < 1e-9,
    southA: Math.abs(b1.db - 1.12) < 1e-9,
    southB: Math.abs(b2.rb - 0.05) < 1e-9 && Math.abs(b2.pm - a1.pm * 1.15) < 1e-9
  }));
  const evs = g.metrics.events;
  console.log('    recorded:', evs.length, '| has msg/effect:', evs.every(e => e.msg && e.effect), '| last:', evs[evs.length - 1].title, '/', evs[evs.length - 1].label);
  const g2 = Sim.deserialize(Sim.serialize(g));
  console.log('    roundtrip events:', g2.metrics.events.length, '| mods kept:', g2.mods.riceBonus === 0.05 && g2.mods.dryBonus === 1.12);
}

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  const URL = 'file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/');
  await page.goto(URL);
  await page.waitForTimeout(450);
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });

  // 1) 封面：版本徽标 + 旧地图存档提示
  await page.evaluate(() => localStorage.setItem('zeguo.changjuan.save.v2', '{"legacy":true}'));
  await page.reload(); await page.waitForTimeout(500);
  const start = await page.evaluate(() => ({
    ver: ((document.querySelector('.start-ver') || {}).innerText || '').replace(/\s+/g, ' '),
    legacy: ((document.querySelector('.start-legacy') || {}).innerText || ''),
    verNo: window.__ZEGUO__.version,
    desc: (document.querySelector('meta[name="description"]') || {}).content || '',
    og: !!document.querySelector('meta[property="og:title"]'),
    overflow: document.documentElement.scrollWidth > window.innerWidth
  }));
  await page.screenshot({ path: 'shots/236-start-v1.png' });
  console.log('[1] start:', JSON.stringify({ ver: start.ver, legacy: /旧世界地图/.test(start.legacy), verNo: start.verNo, desc: start.desc.slice(0, 18), og: start.og, overflow: start.overflow }));
  await page.evaluate(() => localStorage.removeItem('zeguo.changjuan.save.v2'));

  // 2) 开局（稻作 · 种子 1001）
  await page.evaluate(() => { Date.now = () => 1001; });
  await page.click('.origin[data-origin="rice"]'); await page.click('#btnStart'); await page.waitForTimeout(800);
  if (await page.locator('#introGo').count()) { await page.keyboard.press('Enter'); await page.waitForTimeout(340); }

  // 3) 快捷键 C / T / S
  const keys = {};
  for (const [k, sel, name] of [['c', '.modal.chronicle', 'chronicle'], ['t', '.modal.towns', 'towns'], ['s', '.modal.saves', 'saves']]) {
    await page.keyboard.press(k); await page.waitForTimeout(240);
    keys[name] = (await page.locator(sel).count()) > 0;
    await page.keyboard.press('Escape'); await page.waitForTimeout(220);
    keys[name + 'Closed'] = (await page.locator('.modal').count()) === 0;
  }
  console.log('[2] keys C/T/S:', JSON.stringify(keys));

  // 4) 空过整卷，途经九幕史事；「海侵与稻乡」选 A、「南渡之世」选 B
  const seen = [];
  let seain = null, south = null;
  for (let guard = 0; guard < 130; guard++) {
    const st = await page.evaluate(() => ({ turn: window.__ZEGUO__.state.turn, ended: window.__ZEGUO__.state.ended, modal: document.querySelectorAll('.modal').length }));
    if (st.ended && st.modal) break;
    await page.click('#btnEnd'); await page.waitForTimeout(140);
    if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(200); }
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(230); }
    if (await page.locator('.modal.event').count()) {
      const info = await page.evaluate(() => ({
        turn: window.__ZEGUO__.state.turn,
        title: (document.querySelector('.modal.event .m-title') || {}).innerText,
        kicker: (document.querySelector('.modal.event .m-kicker') || {}).innerText,
        opts: [...document.querySelectorAll('.modal.event .opt')].map(x => x.innerText.replace(/\s+/g, ' ')),
        echo: ((document.querySelector('.ev-echo') || {}).innerText || '').replace(/\s+/g, ' '),
        mods: (() => { const m = window.__ZEGUO__.state.mods; return { pd: +m.paddyDrought.toFixed(4), pm: +m.pondMult.toFixed(4), dd: +m.dryDrought.toFixed(4), db: +m.dryBonus.toFixed(4), rb: +m.riceBonus.toFixed(4) }; })()
      }));
      seen.push(info.title);
      if (info.title === '海侵与稻乡') {
        await page.waitForTimeout(260);
        await page.screenshot({ path: 'shots/237-event-seain.png' });
        seain = Object.assign({ beforeMods: info.mods }, info);
        await page.locator('.modal.event .opt').nth(0).click(); await page.waitForTimeout(240);
        seain['afterMods'] = await page.evaluate(() => { const m = window.__ZEGUO__.state.mods; return { pd: +m.paddyDrought.toFixed(4), pm: +m.pondMult.toFixed(4) }; });
      } else if (info.title === '南渡之世') {
        await page.waitForTimeout(260);
        await page.screenshot({ path: 'shots/238-event-south.png' });
        south = info;
        await page.locator('.modal.event .opt').nth(1).click(); await page.waitForTimeout(240);
        south['afterMods'] = await page.evaluate(() => { const m = window.__ZEGUO__.state.mods; return { rb: +m.riceBonus.toFixed(4), pm: +m.pondMult.toFixed(4) }; });
      } else {
        await page.locator('.modal.event .opt').nth(0).click(); await page.waitForTimeout(200);
      }
    }
  }
  await page.waitForTimeout(700);
  console.log('[3] events seen:', seen.length, JSON.stringify(seen));
  console.log('    seain:', JSON.stringify({ turn: seain && seain.turn, kicker: seain && seain.kicker, opts: seain && seain.opts.length, echo: seain && seain.echo.slice(0, 46), before: seain && seain.beforeMods, after: seain && seain.afterMods }));
  console.log('    south:', JSON.stringify({ turn: south && south.turn, kicker: south && south.kicker, opts: south && south.opts, before: south && south.mods, after: south && south.afterMods }));

  // 5) 终卷：按钮、复制战绩
  const endInfo = await page.evaluate(() => ({
    ending: !!document.querySelector('.modal.ending'),
    buttons: [...document.querySelectorAll('.end-actions button')].map(b => b.innerText.trim()),
    title: (document.querySelector('.end-title') || {}).innerText,
    grade: (document.querySelector('.seal') || {}).innerText.replace(/\s+/g, ' '),
    recs: JSON.parse(localStorage.getItem('zeguo.changjuan.records.v1') || '[]').length
  }));
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  });
  await page.click('#btnCopy'); await page.waitForTimeout(320);
  const copied = await page.evaluate(() => ({ text: window.__copied || '', toast: (document.querySelector('#toast') || {}).innerText || '', btn: (document.querySelector('#btnCopy') || {}).innerText || '', cls: (document.querySelector('#btnCopy') || {}).className || '' }));
  await page.screenshot({ path: 'shots/240-ending-copy.png' });
  console.log('[4] ending:', JSON.stringify(endInfo));
  console.log('    copied:', JSON.stringify({ text: copied.text.slice(0, 80), tail: copied.text.slice(-56), toast: copied.toast, btn: copied.btn, cls: copied.cls }));

  // 6) 历代长卷 → 点整行展开该卷抉择（行内展开，不再弹第三层窗）→ 再点收起 → Esc 回终卷
  await page.click('#btnEndRecords'); await page.waitForTimeout(320);
  const recList = await page.evaluate(() => ({
    modal: !!document.querySelector('.modal.records'),
    rows: document.querySelectorAll('.rec-row').length,
    rowTag: document.querySelector('.rec-row') ? document.querySelector('.rec-row').tagName : '',
    expanded0: document.querySelectorAll('.rec-row[aria-expanded="true"]').length,
    openDetail0: document.querySelectorAll('#recList .rec-detail:not([hidden])').length,
    rowTitle: (document.querySelector('.rec-row') || {}).getAttribute ? document.querySelector('.rec-row').getAttribute('title') : ''
  }));
  await page.click('#recList .rec-row'); await page.waitForTimeout(320);
  const recOpen = await page.evaluate(() => {
    const d = document.querySelector('#recList .rec-detail:not([hidden])');
    const m = document.querySelector('.modal.records');
    return {
      modalCount: document.querySelectorAll('.modal').length,
      expanded: document.querySelectorAll('.rec-row[aria-expanded="true"]').length,
      head: d ? d.querySelector('.rd-h').innerText.replace(/\s+/g, ' ') : '',
      rows: d ? [...d.querySelectorAll('.ei-row')].map(x => x.innerText.replace(/\s+/g, ' ')) : [],
      sw: m ? m.scrollWidth - m.clientWidth : null
    };
  });
  await page.screenshot({ path: 'shots/239-rec-echo.png' });
  await page.click('#recList .rec-row'); await page.waitForTimeout(240);
  const recClosed = await page.evaluate(() => ({ openDetails: document.querySelectorAll('#recList .rec-detail:not([hidden])').length, expanded: document.querySelectorAll('.rec-row[aria-expanded="true"]').length }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(380);
  const backToEnd = await page.evaluate(() => ({
    ending: !!document.querySelector('.modal.ending'), recs: !!document.querySelector('.modal.records'),
    recsLen: JSON.parse(localStorage.getItem('zeguo.changjuan.records.v1') || '[]').length,
    recItems: document.querySelectorAll('.end-records .rec-item').length
  }));
  console.log('[5] records:', JSON.stringify({ modal: recList.modal, rows: recList.rows, rowTag: recList.rowTag, expanded0: recList.expanded0, openDetail0: recList.openDetail0 }));
  console.log('    inline detail:', JSON.stringify({ modalCount: recOpen.modalCount, expanded: recOpen.expanded, head: recOpen.head, rows: recOpen.rows.length, sw: recOpen.sw }), '| collapsed:', JSON.stringify(recClosed));
  console.log('    echo rows:', JSON.stringify(recOpen.rows));
  console.log('    Esc → ending:', JSON.stringify(backToEnd));

  // 7) 手机 390×844：封面版本徽标；历代长卷 + 整行展开抉择适配
  const b2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p2 = await b2.newPage();
  const errs2 = [];
  p2.on('pageerror', e => errs2.push(e.message));
  await p2.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await p2.goto(URL); await p2.waitForTimeout(500);
  await p2.evaluate(() => {
    try { localStorage.clear(); } catch (e) {}
    const mk = (overall, grade, title, pop, choices) => ({ sig: 'm' + overall, d: new Date().toISOString(), origin: 'rice', originName: '稻作先民', title, grade, overall, pop, medals: 3, medalIds: ['found'], choices });
    const ch = [{ t: 3, id: 'ev8200', title: '季风转弱', label: '固守水乡，蓄水保稻', effect: '未来 2 回合水田旱损 −50%', msg: '村社疏浚沟渠、蓄水保稻。' }, { t: 9, id: 'evseain', title: '海侵与稻乡', label: '筑塘御咸，蓄淡洗卤', effect: '水田旱损 −15%，陂塘抗旱之力 +10%（永久）', msg: '村社筑塘御咸，蓄淡洗卤，滨湖水田得以保全。' }];
    localStorage.setItem('zeguo.changjuan.records.v1', JSON.stringify([mk(70, '乙', '鱼米之乡 · 泽国永续', 320, ch), mk(78, '乙', '鱼米之乡 · 泽国永续', 410, ch)]));
  });
  await p2.reload(); await p2.waitForTimeout(520);
  const mStart = await p2.evaluate(() => {
    const v = document.querySelector('.start-ver'); const r = v ? v.getBoundingClientRect() : null;
    return { overflow: document.documentElement.scrollWidth > window.innerWidth, ver: v ? v.innerText.replace(/\s+/g, ' ') : '', verIn: r ? (r.left >= 0 && r.right <= innerWidth) : false, recsBtn: !!document.querySelector('#btnRecords') };
  });
  await p2.screenshot({ path: 'shots/241-mobile-start-v1.png' });
  await p2.click('#btnRecords'); await p2.waitForTimeout(320);
  const mRecs = await p2.evaluate(() => { const m = document.querySelector('.modal.records'); const r = m.getBoundingClientRect(); return { rows: document.querySelectorAll('.rec-row').length, fits: r.left >= 0 && r.right <= innerWidth, sw: m.scrollWidth - m.clientWidth }; });
  await p2.click('#recList .rec-row'); await p2.waitForTimeout(320);
  const mOpen = await p2.evaluate(() => {
    const m = document.querySelector('.modal.records'); const d = document.querySelector('#recList .rec-detail:not([hidden])'); const r = m.getBoundingClientRect();
    return { expanded: document.querySelectorAll('.rec-row[aria-expanded="true"]').length, rows: d ? d.querySelectorAll('.ei-row').length : 0, fits: r.left >= 0 && r.right <= innerWidth, sw: m.scrollWidth - m.clientWidth };
  });
  await p2.screenshot({ path: 'shots/242-mobile-rec-echo.png' });
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(240);
  const mBack = await p2.evaluate(() => ({ modal: document.querySelectorAll('.modal').length, recs: !!document.querySelector('.modal.records') }));
  console.log('[6] mobile:', JSON.stringify({ start: mStart, recs: mRecs, open: mOpen, escCloses: mBack }));
  await b2.close();

  console.log('errors:', errors, '| mobile errors:', errs2);
  await browser.close();
})();
