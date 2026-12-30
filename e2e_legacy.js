/* e2e_legacy.js：历代长卷回归 —— 蓄洪读数 / 史事「此刻」与现场点名 / 本卷之政 / 岁修调查读数 / 三局合卷记录 · 对比 · 回退撤记 · 往卷已得 / 趋势与抉择录 / 手机适配 */
const { chromium } = require('playwright-core');
const path = require('path');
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

  const recs = () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('zeguo.changjuan.records.v1') || '[]'); } catch (e) { return []; } });
  const startGame = async (seed) => {
    await page.evaluate((s) => { Date.now = () => s; }, seed);
    await page.click('.origin[data-origin="rice"]');
    await page.click('#btnStart');
    await page.waitForTimeout(800);
    if (await page.locator('#introGo').count()) { await page.keyboard.press('Enter'); await page.waitForTimeout(340); }
  };
  // 从对局态推进一幕（无行动 → 必弹确认 → 结算 → 下一幕 / 史事取首项）
  const stepTurn = async (onEvent) => {
    await page.click('#btnEnd'); await page.waitForTimeout(170);
    if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(210); }
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(230); }
    if (await page.locator('.modal.event').count()) {
      const title = await page.locator('.modal.event .m-title').innerText().catch(() => '');
      if (onEvent) await onEvent(title);
      await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(240);
    }
  };
  // 切回总览，读「本卷之政」与区域按钮读数
  const readPolicy = async (shot) => {
    if (await page.locator('#side .x-btn').count()) { await page.click('#side .x-btn'); await page.waitForTimeout(280); }
    const info = await page.evaluate(() => ({
      policy: ((document.querySelector('.policy-box') || {}).innerText || '').replace(/\s+/g, ' '),
      flood: ((document.querySelector('.pb-flood') || {}).innerText || '').replace(/\s+/g, ' '),
      buff: ((document.querySelector('.pb-buff') || {}).innerText || '').replace(/\s+/g, ' '),
      regs: [...document.querySelectorAll('#side .regbtn')].map(x => x.innerText.replace(/\s+/g, ' '))
    }));
    if (shot) await page.screenshot({ path: shot });
    return info;
  };
  let pendingPolicy = null, policy1 = null, policyJing = null;
  const runToEnd = async (onEvent) => {
    for (let guard = 0; guard < 80; guard++) {
      const st = await page.evaluate(() => ({ turn: window.__ZEGUO__.state.turn, ended: window.__ZEGUO__.state.ended, modal: document.querySelectorAll('.modal').length }));
      if (st.ended && st.modal) break;
      await stepTurn(onEvent);
      if (pendingPolicy) { const tag = pendingPolicy; pendingPolicy = null; const info = await readPolicy(tag === 'jing' ? 'shots/229-policy-box.png' : null); if (tag === 'jing') policyJing = info; else policy1 = info; }
    }
    await page.waitForTimeout(700);
  };

  // ============ 第一局（种子 1001：蒲骚邑；空过整卷） ============
  await startGame(1001);

  // 1) 蓄洪读数（起步）：河滩邑选中的地片见全流域蓄洪现状；堤防读数仍在
  const baseStor = await page.evaluate(() => ({
    sname: window.__ZEGUO__.state.tiles.find(t => t.settle > 0).sname,
    storage: (document.querySelector('.storage-line') || {}).innerText || '',
    dike: (document.querySelector('.dike-line') || {}).innerText || ''
  }));

  // 2) 史事「此刻」与现场点名（首件史事「季风转弱」）；选「固守水乡」后切回总览读「本卷之政」与岁修 / 调查读数
  let echo = null;
  const onEvent1 = async (title) => {
    if (echo) return;
    echo = await page.evaluate(() => ({
      title: (document.querySelector('.modal.event .m-title') || {}).innerText,
      echo: ((document.querySelector('.ev-echo') || {}).innerText || '').replace(/\s+/g, ' '),
      regs: [...document.querySelectorAll('.sc-reg')].map(x => x.innerText.replace(/\s+/g, ' ')),
      scene: document.querySelector('#modalRoot').className
    }));
    await page.waitForTimeout(180);
    await page.screenshot({ path: 'shots/225-event-echo.png' });
    pendingPolicy = 'first';
  };
  for (let i = 0; i < 5 && !echo; i++) {
    await stepTurn(onEvent1);
    if (pendingPolicy) { const tag = pendingPolicy; pendingPolicy = null; const info = await readPolicy(null); if (tag === 'first') policy1 = info; }
  }
  await page.waitForTimeout(180);
  await page.screenshot({ path: 'shots/229-policy-box.png' });

  // 2c) 本卷之政 → 点史事行 → 「抉择回响」弹窗；Esc 可关
  await page.click('#side .pb-ev'); await page.waitForTimeout(320);
  const echoModal = await page.evaluate(() => ({
    modal: !!document.querySelector('.modal.echo'),
    kicker: ((document.querySelector('.modal.echo .m-kicker') || {}).innerText || '').replace(/\s+/g, ' '),
    title: (document.querySelector('.modal.echo .m-title') || {}).innerText,
    year: ((document.querySelector('.modal.echo .echo-year') || {}).innerText || '').replace(/\s+/g, ' '),
    what: ((document.querySelector('.modal.echo .echo-what') || {}).innerText || '').replace(/\s+/g, ' '),
    body: ((document.querySelector('.modal.echo .m-body') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  await page.screenshot({ path: 'shots/233-event-echo-modal.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(260);
  const echoClosed = (await page.locator('.modal.echo').count()) === 0;

  // 2d) 岁修反馈：给江汉一亩田筑起旧堤 60 并给足治理力 → 切回总览，岁修按钮见「堤均 60 → 86」；点下后该格飘出「堤 86」
  await page.evaluate(() => {
    const g = window.__ZEGUO__.state;
    const t = g.tiles.find(t => t.region === 0 && Sim.isOwned(g, t) && !t.breached);
    if (t) t.dike = 60;
    g.gp = Math.max(g.gp, 6);
  });
  await page.evaluate(() => { const z = window.__ZEGUO__; const t = z.state.tiles.find(t => t.region === 0 && t.dike >= 60); z.focus(t.id, 1.15); });
  await page.waitForTimeout(220);
  const dtPos = await page.evaluate(() => { const z = window.__ZEGUO__; const t = z.state.tiles.find(t => t.region === 0 && t.dike >= 60); return z.screenOf(t.id); });
  await page.mouse.click(dtPos.x, dtPos.y); await page.waitForTimeout(260);
  if (await page.locator('#side .x-btn').count()) { await page.click('#side .x-btn'); await page.waitForTimeout(280); }
  const maintBtn = await page.evaluate(() => { const b = document.querySelector('.regbtn[data-regact="maintain"][data-reg="0"]'); return { dis: b ? b.disabled : null, txt: b ? b.innerText.replace(/\s+/g, ' ') : '' }; });
  await page.click('.regbtn[data-regact="maintain"][data-reg="0"]'); await page.waitForTimeout(180);
  const maintRes = await page.evaluate(() => ({
    dike: Math.round(window.__ZEGUO__.state.tiles.filter(t => t.region === 0).reduce((a, t) => Math.max(a, t.dike), 0)),
    floaters: window.__ZEGUO__.floaterTexts,
    pulses: window.__ZEGUO__.pulses,
    gp: window.__ZEGUO__.state.gp,
    toast: (document.querySelector('#toast') || {}).innerText || ''
  }));
  await page.screenshot({ path: 'shots/234-maintain-feedback.png' });

  // 3) 快进到第 21 幕（帝国水利，可围圩），选一块可围圩之水田看「若在此围圩」与按钮副题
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

  // 4) 走完余下各幕（「舍南保北？」选后读江湖形势），到终卷
  const ok1 = await runToEnd(async (title) => { if (/舍南保北/.test(title)) pendingPolicy = 'jing'; });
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

  // 5) 再启一卷 → 封面「历代长卷」；点开看记录弹窗（1 卷时无走势）；Esc 关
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
    bars: document.querySelectorAll('.modal.records .rt-bar').length,
    choices: document.querySelectorAll('.modal.records .rc2-row').length,
    title: (document.querySelector('.modal.records .m-title') || {}).innerText,
    sub: ((document.querySelector('.modal.records .rec-sub') || {}).innerText || '').replace(/\s+/g, ' '),
    row0: ((document.querySelector('.modal.records .rec-row') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(240);
  const recModalClosed = (await page.locator('.modal.records').count()) === 0;

  // ============ 第二局（种子 2002）：注入「另立新邑」→ 得「开基拓邑」；较上一卷 ============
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

  // 8) 终卷 →「历代长卷」按钮 → 弹窗（最佳卷高亮 ◆ 最佳）→ Esc 回到终卷（不重复记档）
  await page.click('#btnEndRecords'); await page.waitForTimeout(320);
  const fromEnding = await page.evaluate(() => ({
    records: !!document.querySelector('.modal.records'),
    rows: document.querySelectorAll('.modal.records .rec-row').length,
    bestRows: document.querySelectorAll('.modal.records .rec-row.best').length,
    bestTag: ((document.querySelector('.rec-best') || {}).innerText || '').trim(),
    barBest: document.querySelectorAll('.modal.records .rt-bar.best').length,
    bestHover: (() => { const e = document.querySelector('.modal.records .rec-row.best'); return e ? (e.getAttribute('title') || '').slice(0, 32) : ''; })()
  }));
  await page.screenshot({ path: 'shots/235-records-best.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(420);
  const backToEnding = await page.evaluate(() => ({ ending: !!document.querySelector('.modal.ending'), recItems: document.querySelectorAll('.end-records .rec-item').length }));
  const recsAfterBack = (await recs()).length;

  // 7) 三卷后再看历代长卷：综合分走势 3 柱、史事抉择录 7 行
  await page.click('#btnAgain'); await page.waitForTimeout(420);
  await page.click('#btnRecords'); await page.waitForTimeout(320);
  const recTrend = await page.evaluate(() => ({
    rows: document.querySelectorAll('.modal.records .rec-row').length,
    bars: document.querySelectorAll('.modal.records .rt-bar').length,
    barHeights: [...document.querySelectorAll('.modal.records .rt-bar')].map(x => x.style.height),
    choiceRows: [...document.querySelectorAll('.modal.records .rc2-row')].map(x => x.innerText.replace(/\s+/g, ' ')),
    trendTitle: ((document.querySelector('.rec-trend-wrap .rt-h') || {}).innerText || '').replace(/\s+/g, ' ')
  }));
  recTrend.recs = recs4.map(r => ({ g: r.grade, o: r.overall, ch: (r.choices || []).length }));
  await page.screenshot({ path: 'shots/230-records-trend.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);

  console.log('[1] base:', JSON.stringify(baseStor));
  console.log('[2] event echo:', JSON.stringify(echo));
  console.log('[2b] policy after 1st event:', JSON.stringify(policy1));
  console.log('[2c] echo modal:', JSON.stringify(echoModal), '| Esc closed:', echoClosed);
  console.log('[2d] maintain btn:', JSON.stringify(maintBtn), '→', JSON.stringify(maintRes));
  console.log('[3] polder view:', JSON.stringify(polderView));
  console.log('[4] policy after 舍南保北:', JSON.stringify(policyJing && { flood: policyJing.flood, policy: policyJing.policy.slice(-70) }));
  console.log('[5] ending1:', JSON.stringify(ending1), '| recs:', recs1.length, JSON.stringify(recs1.map(r => ({ g: r.grade, o: r.overall, m: r.medals, ch: (r.choices || []).length }))));
  console.log('[6] startRecs:', JSON.stringify(startRecs), '| modal:', JSON.stringify(recModal), '| Esc closed:', recModalClosed);
  console.log('[7] ending2:', JSON.stringify(ending2), '| recs:', recs2.length, '| after undo:', JSON.stringify(afterUndo), '→ re-end recs:', recs3.length, JSON.stringify(endingAfter));
  console.log('[8] ending3:', JSON.stringify(ending3), '| recs:', recs4.length);
  console.log('[8b] ending→records→ending:', JSON.stringify(fromEnding), '| back:', JSON.stringify(backToEnding), '| recs after back:', recsAfterBack);
  console.log('[9] trend/choices:', JSON.stringify(recTrend));
  console.log('errors:', errors);
  await browser.close();

  // ============ 手机窄屏：封面战绩行与历代长卷弹窗（伪记录 3 卷） ============
  const b2 = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const mctx = await b2.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage();
  const merrs = []; mp.on('pageerror', e => merrs.push(e.message));
  await mp.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await mp.addInitScript(() => {
    try {
      if (!localStorage.getItem('zeguo.changjuan.records.v1')) {
        const mk = (o, g, t, m, ch) => ({ sig: 'seed' + o, d: new Date().toISOString(), origin: 'rice', originName: '稻作先民', title: t, grade: g, overall: o, pop: 300, medals: m, medalIds: [], choices: ch });
        localStorage.setItem('zeguo.changjuan.records.v1', JSON.stringify([
          mk(63, '丙', '水乡岁晚 · 半卷长歌', 4, [{ t: 3, id: 'ev8200', title: '季风转弱', label: '固守水乡，蓄水保稻' }]),
          mk(77, '乙', '鱼米之乡 · 泽国永续', 6, [{ t: 3, id: 'ev8200', title: '季风转弱', label: '广收山林，渔采为备' }]),
          mk(84, '甲', '鱼米之乡 · 泽国永续', 8, [{ t: 3, id: 'ev8200', title: '季风转弱', label: '固守水乡，蓄水保稻' }])
        ]));
      }
    } catch (e) {}
  });
  await mp.goto(URL); await mp.waitForTimeout(520);
  const mStart = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, line: ((document.querySelector('.start-records') || {}).innerText || '').replace(/\s+/g, ' '), btn: ((document.querySelector('#btnRecords') || {}).innerText || '').replace(/\s+/g, ' ').trim(), btnFits: (() => { const b = document.querySelector('#btnRecords'); if (!b) return false; const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })() }));
  await mp.screenshot({ path: 'shots/231-mobile-records-start.png' });
  await mp.tap('#btnRecords'); await mp.waitForTimeout(340);
  const mModal = await mp.evaluate(() => {
    const m = document.querySelector('.modal.records'); const r = m ? m.getBoundingClientRect() : null;
    return { modal: !!m, fits: r ? (r.left >= 0 && r.right <= innerWidth) : false, w: r ? Math.round(r.width) : 0, bars: document.querySelectorAll('.rt-bar').length, choiceRows: document.querySelectorAll('.rc2-row').length, sw: m ? m.scrollWidth : 0, cw: m ? m.clientWidth : 0 };
  });
  await mp.screenshot({ path: 'shots/232-mobile-records-modal.png' });
  await mp.keyboard.press('Escape'); await mp.waitForTimeout(220);
  console.log('[10] mobile records:', JSON.stringify({ start: mStart, modal: mModal, closed: (await mp.locator('.modal.records').count()) === 0, errs: merrs }));
  await b2.close();
})();
