/* e2e_legacy.js：本轮回归 —— 蓄洪读数（侧栏 + 围圩/还湖按钮）、史事「此刻」与现场点名、历代长卷（记录 / 封面摘要 / 对比 / 回退撤记 / 往卷已得） */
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
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });

  const recs = () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('zeguo.changjuan.records.v1') || '[]'); } catch (e) { return []; } });
  const startGame = async (seed) => {
    await page.evaluate((s) => { Date.now = () => s; }, seed);
    await page.click('.origin[data-origin="rice"]');
    await page.click('#btnStart');
    await page.waitForTimeout(800);
    if (await page.locator('#introGo').count()) { await page.keyboard.press('Enter'); await page.waitForTimeout(340); }
  };
  // 从对局态推进一幕（无行动，余力必弹确认 → 结算 → 下一幕 / 史事取首项）
  const stepTurn = async (onEvent) => {
    await page.click('#btnEnd'); await page.waitForTimeout(170);
    if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(210); }
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(230); }
    if (await page.locator('.modal.event').count()) {
      if (onEvent) await onEvent();
      await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(240);
    }
  };
  const runToEnd = async (onEvent, stopAt) => {
    for (let guard = 0; guard < 80; guard++) {
      const st = await page.evaluate(() => ({ turn: window.__ZEGUO__.state.turn, ended: window.__ZEGUO__.state.ended, modal: document.querySelectorAll('.modal').length }));
      if (st.ended && st.modal) break;
      if (stopAt && st.turn >= stopAt) return false;
      await stepTurn(onEvent);
    }
    await page.waitForTimeout(700);
    return true;
  };

  // ============ 第一局（种子 1001：蒲骚邑；草创） ============
  await startGame(1001);

  // 1) 蓄洪读数（起步）：河滩邑选中的地片见全流域蓄洪现状；且堤防读数仍在
  const baseStor = await page.evaluate(() => ({
    sname: window.__ZEGUO__.state.tiles.find(t => t.settle > 0).sname,
    storage: (document.querySelector('.storage-line') || {}).innerText || '',
    dike: (document.querySelector('.dike-line') || {}).innerText || ''
  }));
  await page.screenshot({ path: 'shots/224-storage-line.png' });

  // 2) 史事「此刻」与现场点名（第 3 幕末 → 第 4 幕初，首件史事「季风转弱」）
  let echo = null;
  const onEvent = async () => {
    if (echo) return;
    echo = await page.evaluate(() => ({
      title: (document.querySelector('.modal.event .m-title') || {}).innerText,
      echo: ((document.querySelector('.ev-echo') || {}).innerText || '').replace(/\s+/g, ' '),
      regs: [...document.querySelectorAll('.sc-reg')].map(x => x.innerText.replace(/\s+/g, ' ')),
      scene: document.querySelector('#modalRoot').className
    }));
    await page.waitForTimeout(180);
    await page.screenshot({ path: 'shots/225-event-echo.png' });
  };
  for (let i = 0; i < 5 && !echo; i++) await stepTurn(onEvent);
  await page.waitForTimeout(200);

  // 3) 快进到第 21 幕（帝国水利，可围圩），选一块可围圩之地看「若在此围圩」与按钮副题
  let polderView = null;
  for (let guard = 0; guard < 40; guard++) {
    const st = await page.evaluate(() => ({ turn: window.__ZEGUO__.state.turn, ended: window.__ZEGUO__.state.ended }));
    if (st.ended) break;
    if (st.turn >= 20) {
      const cand = await page.evaluate(() => {
        const z = window.__ZEGUO__, g = z.state;
        const t = g.tiles.find(t => Sim.canAct(g, t, 'polder').ok);
        if (!t) return null;
        z.focus(t.id, 1.2); return { id: t.id };
      });
      if (cand) {
        await page.waitForTimeout(240);
        const pos = await page.evaluate((id) => window.__ZEGUO__.screenOf(id), cand.id);
        await page.mouse.click(pos.x, pos.y); await page.waitForTimeout(300);
        polderView = await page.evaluate(() => ({
          title: (document.querySelector('.tile-title') || {}).innerText || '',
          storage: (document.querySelector('.storage-line') || {}).innerText || '',
          sub: (document.querySelector('button.act[data-act="polder"] .sub') || {}).innerText || ''
        }));
        await page.screenshot({ path: 'shots/224-storage-line.png' });
        break;
      }
    }
    await stepTurn(null);
  }

  // 4) 走完余下各幕，到终卷
  const ok1 = await runToEnd(null);
  const ending1 = await page.evaluate(() => ({
    ending: !!document.querySelector('.modal.ending'),
    title: (document.querySelector('.end-title') || {}).innerText,
    recItems: document.querySelectorAll('.end-records .rec-item').length,
    recCur: document.querySelectorAll('.end-records .rec-item.cur').length,
    recsTitle: ((document.querySelector('.end-records .er-title') || {}).innerText || '').replace(/\s+/g, ' '),
    recsCmp: ((document.querySelector('.rec-cmp') || {}).innerText || '').replace(/\s+/g, ' '),
    mdTitle: ((document.querySelector('.end-medals .er-title') || {}).innerText || '').replace(/\s+/g, ' '),
    mdGot: document.querySelectorAll('.md-item.got').length,
    mdEver: document.querySelectorAll('.md-item.ever').length,
    mdFirst: ((document.querySelector('.md-item') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  const recs1 = await recs();
  await page.evaluate(() => { const m = document.querySelector('.modal.ending'); if (m) m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(280);
  await page.screenshot({ path: 'shots/226-ending-records.png' });

  // 5) 再启一卷 → 封面「历代长卷」；点开看记录弹窗；Esc 关
  await page.click('#btnAgain'); await page.waitForTimeout(420);
  const startRecs = await page.evaluate(() => ({
    line: ((document.querySelector('.start-records') || {}).innerText || '').replace(/\s+/g, ' '),
    btn: ((document.querySelector('#btnRecords') || {}).innerText || '').trim()
  }));
  await page.screenshot({ path: 'shots/228-start-records.png' });
  await page.click('#btnRecords'); await page.waitForTimeout(300);
  const recModal = await page.evaluate(() => ({
    modal: !!document.querySelector('.modal.records'),
    rows: document.querySelectorAll('.modal.records .rec-row').length,
    title: (document.querySelector('.modal.records .m-title') || {}).innerText,
    sub: ((document.querySelector('.modal.records .rec-sub') || {}).innerText || '').replace(/\s+/g, ' '),
    row0: ((document.querySelector('.modal.records .rec-row') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  await page.screenshot({ path: 'shots/227-records-modal.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(240);
  const recModalClosed = (await page.locator('.modal.records').count()) === 0;

  // ============ 第二局（种子 2002）：注入一笔「另立新邑」，终卷得「开基拓邑」；比对上一卷 ============
  await startGame(2002);
  await page.evaluate(() => { const g = window.__ZEGUO__.state; g.metrics.founds = 1; });
  await runToEnd(null);
  const ending2 = await page.evaluate(() => ({
    recItems: document.querySelectorAll('.end-records .rec-item').length,
    recCur: document.querySelectorAll('.end-records .rec-item.cur').length,
    recsCmp: ((document.querySelector('.rec-cmp') || {}).innerText || '').replace(/\s+/g, ' '),
    mdGot: [...document.querySelectorAll('.md-item.got b')].map(x => x.innerText),
    mdTitle: ((document.querySelector('.end-medals .er-title') || {}).innerText || '').replace(/\s+/g, ' '),
    overall: ((document.querySelector('.rec-cmp b') || {}).innerText || '')
  }));
  const recs2 = await recs();

  // 6) 回退最后一幕：记录撤去一笔 → 重打终卷后补回（同一结果不重复）
  await page.click('#btnEndUndo'); await page.waitForTimeout(420);
  const afterUndo = { recs: (await recs()).length, modal: await page.locator('.modal').count(), ended: await page.evaluate(() => window.__ZEGUO__.state.ended) };
  await runToEnd(null);
  const recs3 = await recs();
  const endingAfter = await page.evaluate(() => ({
    ending: !!document.querySelector('.modal.ending'),
    recItems: document.querySelectorAll('.end-records .rec-item').length,
    recsCmp: ((document.querySelector('.rec-cmp') || {}).innerText || '').replace(/\s+/g, ' ')
  }));

  // ============ 第三局（种子 3003，不注入）：0 枚新勋记，但「开基拓邑」应显示「往卷已得」 ============
  await page.click('#btnAgain'); await page.waitForTimeout(420);
  await startGame(3003);
  await runToEnd(null);
  const ending3 = await page.evaluate(() => ({
    mdGot: document.querySelectorAll('.md-item.got').length,
    mdEver: document.querySelectorAll('.md-item.ever').length,
    everTexts: [...document.querySelectorAll('.md-item.ever')].map(x => x.innerText.replace(/\s+/g, ' ')),
    mdTitle: ((document.querySelector('.end-medals .er-title') || {}).innerText || '').replace(/\s+/g, ' '),
    recItems: document.querySelectorAll('.end-records .rec-item').length,
    recsCmp: ((document.querySelector('.rec-cmp') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  const recs4 = await recs();

  console.log('[1] base:', JSON.stringify(baseStor));
  console.log('[2] event echo:', JSON.stringify(echo));
  console.log('[3] polder view:', JSON.stringify(polderView));
  console.log('[4] ending1:', JSON.stringify(ending1), '| recs:', recs1.length, JSON.stringify(recs1.map(r => ({ g: r.grade, o: r.overall, t: r.title.slice(0, 6), m: r.medals }))));
  console.log('[5] startRecs:', JSON.stringify(startRecs), '| modal:', JSON.stringify(recModal), '| Esc closed:', recModalClosed);
  console.log('[6] ending2:', JSON.stringify(ending2), '| recs:', recs2.length, '| after undo:', JSON.stringify(afterUndo), '→ re-end recs:', recs3.length, JSON.stringify(endingAfter));
  console.log('[7] ending3:', JSON.stringify(ending3), '| recs:', recs4.length);
  console.log('errors:', errors);
  await browser.close();
})();
