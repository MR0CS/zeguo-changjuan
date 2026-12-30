/* e2e_roadmap.js：长卷年表（三十幕 天时 / 史事 / 已往）与「下一幕预告」—— HUD 年表按钮、更多菜单、确认框预告、已往记录、Esc、窄屏 */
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
  await page.click('.origin[data-origin="rice"]'); await page.click('#btnStart'); await page.waitForTimeout(760);
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(260); }

  // 1) 总览「天时预告」
  await page.click('#side .x-btn'); await page.waitForTimeout(300);
  const tp = await page.evaluate(() => { const e = document.querySelector('.turn-preview'); return e ? e.innerText.replace(/\n+/g, ' | ') : null; });
  await page.screenshot({ path: 'shots/214-overview-preview.png' });
  console.log('[1] overview preview:', tp);

  // 2) 点 HUD「年表」→ 年表弹窗
  const eraTxt = await page.locator('#hudEra').innerText();
  await page.click('#hudEra'); await page.waitForTimeout(320);
  const rm0 = await page.evaluate(() => {
    const m = document.querySelector('.modal.roadmap');
    if (!m) return null;
    const cells = [...m.querySelectorAll('.rm-cell')];
    return {
      eras: [...m.querySelectorAll('.rm-era-head b')].map(x => x.innerText),
      cells: cells.length, now: m.querySelectorAll('.rm-cell.now').length,
      nowTxt: (m.querySelector('.rm-cell.now') || {}).innerText.replace(/\s+/g, ' '),
      evs: m.querySelectorAll('.rm-cell.has-ev').length,
      evTitles: [...m.querySelectorAll('.rm-cell.has-ev')].map(x => x.title.split('\n').pop().slice(0, 18)),
      c1: cells[0].innerText.replace(/\s+/g, ' '), c2: cells[1].innerText.replace(/\s+/g, ' '),
      box: (() => { const b = m.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })(),
      scrollable: (() => { const s = m.querySelector('.rm-scroll'); return s.scrollHeight > s.clientHeight + 2; })()
    };
  });
  await page.screenshot({ path: 'shots/215-roadmap.png' });
  console.log('[2] hudEra:', JSON.stringify(eraTxt), '| roadmap:', JSON.stringify(rm0));
  await page.keyboard.press('Escape'); await page.waitForTimeout(220);
  const escClosed = (await page.locator('.modal').count()) === 0;

  // 3) 更多菜单 → 长卷年表；再关
  await page.click('#btnMore'); await page.waitForTimeout(140);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#hudMenu .hm-row')].map(x => x.innerText.replace(/\s+/g, ' ')));
  await page.click('#hmRoadmap'); await page.waitForTimeout(280);
  const openFromMenu = await page.locator('.modal.roadmap').count();
  await page.click('#roadmapClose'); await page.waitForTimeout(200);
  console.log('[3] menu rows:', JSON.stringify(rows), '| open from menu:', openFromMenu, '| Esc closed:', escClosed);

  // 4) 演进确认框里的「天时预告」；结算后年表出现「已往」
  await page.click('#btnEnd'); await page.waitForTimeout(260);
  const mNext = await page.evaluate(() => { const e = document.querySelector('.modal.confirm .m-next'); return e ? e.innerText.replace(/\s+/g, ' ') : null; });
  await page.screenshot({ path: 'shots/216-confirm-preview.png' });
  if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(360); }
  for (let i = 0; i < 3; i++) {
    if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(240); continue; }
    if (await page.locator('.modal.event .opt').count()) { await page.locator('.modal.event .opt').first().click(); await page.waitForTimeout(200); continue; }
    break;
  }
  const turnNow = await page.evaluate(() => window.__ZEGUO__.state.turn);
  await page.click('#hudEra'); await page.waitForTimeout(300);
  const rm1 = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.modal.roadmap .rm-cell')];
    return { now: cells.findIndex(c => c.classList.contains('now')) + 1, past: document.querySelectorAll('.modal.roadmap .rm-cell.past').length, c1: cells[0].innerText.replace(/\s+/g, ' '), c1cls: cells[0].className, cNow: (document.querySelector('.modal.roadmap .rm-cell.now') || {}).innerText.replace(/\s+/g, ' ') };
  });
  console.log('[4] confirm preview:', mNext, '| after turn', turnNow, '→ roadmap:', JSON.stringify(rm1));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.screenshot({ path: 'shots/217-roadmap-progress.png' }).catch(() => {});
  console.log('errors:', errors);
  await browser.close();
})();
