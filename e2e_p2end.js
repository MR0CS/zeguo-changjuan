/* e2e_p2end.js：体验优化第三批（叙事类）—— 史事「现场」（移镜 / 子区现况 / 橙圈标出将没之地 / 选后成泽）/ 终卷过程回顾（曲线 + 关键事件）/ 品题图鉴 */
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
  await page.click('.origin[data-origin="forage"]');
  await page.click('#btnStart');
  await page.waitForTimeout(700);
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const firstEvent = { seen: 0, sceneCls: '', scBox: '', sceneTiles: -1, camMoved: false };
  let jing = null, jingFlooded = false, injected = null;

  for (let step = 0; step < 260; step++) {
    const s = await page.evaluate(() => {
      const g = window.__ZEGUO__.state;
      const m = document.querySelector('.modal');
      const cam = window.__ZEGUO__.cam;
      return { turn: g.turn, ended: g.ended, cls: m ? m.className : '', root: document.querySelector('#modalRoot').className, btnDis: document.querySelector('#btnEnd').disabled, cam: { x: cam.x, y: cam.y, zoom: cam.zoom } };
    });
    if (s.cls.indexOf('ending') >= 0) break;
    if (s.cls.indexOf('confirm') >= 0) { await page.click('#endConfirmGo'); await page.waitForTimeout(110); continue; }
    if (s.cls.indexOf('report') >= 0) { await page.click('#repNext'); await page.waitForTimeout(120); continue; }
    if (s.cls.indexOf('event') >= 0) {
      const title = await page.locator('.modal.event .m-title').innerText();
      const info = await page.evaluate(() => {
        const z = window.__ZEGUO__;
        const t = z.sceneTiles.map(id => z.state.tiles[id]);
        const cx = t.length ? t.reduce((a, x) => a + x.x, 0) / t.length : null;
        return {
          root: document.querySelector('#modalRoot').className,
          scBox: (document.querySelector('.sc-box') || {}).innerText ? document.querySelector('.sc-box').innerText.replace(/\n+/g, ' | ') : '',
          warn: (document.querySelector('.sc-warn') || {}).innerText || '',
          tiles: z.sceneTiles, cam: { x: +z.cam.x.toFixed(1), y: +z.cam.y.toFixed(1), zoom: +z.cam.zoom.toFixed(2) }, cx: cx && +cx.toFixed(1)
        };
      });
      if (!firstEvent.seen) {
        firstEvent.seen = 1; firstEvent.title = title; firstEvent.sceneCls = info.root; firstEvent.scBox = info.scBox; firstEvent.sceneTiles = info.tiles.length; firstEvent.cam = info.cam;
        await page.screenshot({ path: 'shots/197-event-generic.png' });
      }
      if (/舍南保北/.test(title)) {
        await page.waitForTimeout(420);
        await page.screenshot({ path: 'shots/195-event-scene.png' });
        jing = { title, root: info.root, scBox: info.scBox, warn: info.warn, tiles: info.tiles, cam: info.cam, cx: info.cx };
        // 选「舍南保北」，两块低地应没入湖中
        await page.locator('.modal.event .opt').nth(0).click();
        await page.waitForTimeout(260);
        jingFlooded = await page.evaluate((ids) => ids.length > 0 && ids.every(id => { const t = window.__ZEGUO__.state.tiles[id]; return t.terrain === 'W' && t.use === 'wetland'; }), info.tiles);
        await page.screenshot({ path: 'shots/196-event-flood.png' });
        continue;
      }
      await page.locator('.modal.event .opt').nth(0).click();
      await page.waitForTimeout(140);
      continue;
    }
    if (s.ended) break;
    // 第 27 幕前：在洞庭湖滨两格低地上先立两邑，验证「舍南保北」会点名即将没入湖中的城邑
    if (!s.cls && !s.btnDis && !injected && s.turn === 26) {
      injected = await page.evaluate(() => {
        const g = window.__ZEGUO__.state;
        const tg = Sim.dongtingTargets(g).slice(0, 2);
        return tg.map((t, i) => { t.settle = 1; t.dike = 90; t.sname = i === 0 ? '湘阴邑' : '罗汭邑'; if (t.use === 'wild') t.use = 'forage'; return t.sname; });
      });
      await page.waitForTimeout(60);
    }
    if (!s.btnDis) { await page.click('#btnEnd'); await page.waitForTimeout(120); }
  }

  // 终卷
  await page.waitForTimeout(700);
  const fin = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const cv = document.querySelector('#endChart');
    let inkPx = 0;
    if (cv) { const c = cv.getContext('2d'); const d = c.getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 10) inkPx++; }
    const gal = [];
    try { JSON.parse(localStorage.getItem('zeguo.changjuan.gallery.v1') || '[]').forEach(x => gal.push(x)); } catch (e) {}
    return {
      ending: document.querySelectorAll('.modal.ending').length,
      title: (document.querySelector('.end-title') || {}).innerText,
      hist: g.history.length,
      chart: cv ? { w: cv.width, h: cv.height, inkPx } : null,
      keys: [...document.querySelectorAll('.er-key')].map(x => x.innerText.replace(/\s+/g, ' ').slice(0, 46)),
      eg: document.querySelectorAll('.eg-item').length,
      egGot: [...document.querySelectorAll('.eg-item.got b')].map(x => x.innerText),
      egCur: [...document.querySelectorAll('.eg-item.cur b')].map(x => x.innerText),
      md: document.querySelectorAll('.end-medals .md-item').length,
      mdGot: document.querySelectorAll('.end-medals .md-item.got').length,
      mdTitle: (document.querySelector('.end-medals .er-title') || {}).innerText || '',
      gal
    };
  });
  await page.screenshot({ path: 'shots/198-ending-top.png' });
  await page.evaluate(() => { const m = document.querySelector('.modal.ending'); m.scrollTop = 560; });
  await page.waitForTimeout(280);
  await page.screenshot({ path: 'shots/199-ending-review.png' });
  await page.evaluate(() => { const m = document.querySelector('.modal.ending'); m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(280);
  await page.screenshot({ path: 'shots/200-ending-gallery.png' });

  console.log('[1] first event:', JSON.stringify(firstEvent));
  console.log('[2] evjing:', jing ? JSON.stringify({ root: jing.root, tiles: jing.tiles, cam: jing.cam, cx: jing.cx, scBox: jing.scBox.slice(0, 110) }) : 'NOT REACHED');
  console.log('    evjing warn:', jing ? jing.warn : '', '| injected:', JSON.stringify(injected));
  console.log('    flooded after 舍南保北:', jingFlooded);
  console.log('[3] ending:', JSON.stringify({ ending: fin.ending, title: fin.title, hist: fin.hist, chart: fin.chart }));
  console.log('    keys:', fin.keys.length, JSON.stringify(fin.keys.slice(0, 3)));
  console.log('    gallery:', fin.eg, 'cards | got:', JSON.stringify(fin.egGot), '| cur:', JSON.stringify(fin.egCur), '| ls:', JSON.stringify(fin.gal));
  console.log('    medals:', fin.md, 'items | got:', fin.mdGot, '| title:', JSON.stringify(fin.mdTitle));
  console.log('errors:', errors);
  await browser.close();
})();
