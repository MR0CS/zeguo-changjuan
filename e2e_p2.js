/* e2e_p2.js：体验优化第三批（操作类）—— 行动即时反馈 / 荒地悬浮预览 / 快捷键 / 字号音效菜单 / 手动存档与导出导入 / 重开确认 */
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  let nativeDialogs = 0;
  page.on('dialog', d => { nativeDialogs++; d.dismiss().catch(() => {}); });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE: ' + m.text()); });
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await page.goto('file:///' + path.resolve(__dirname, '泽国长卷.html').replace(/\\/g, '/'));
  await page.waitForTimeout(450);
  await page.click('.origin[data-origin="rice"]');
  await page.click('#btnStart');
  await page.waitForTimeout(750);
  // 新局开头的「开卷指引」先关掉（专门回归见 e2e_intro.js）
  if (await page.locator('#introGo').count()) { await page.click('#introGo'); await page.waitForTimeout(240); }

  const G = () => page.evaluate(() => { const g = window.__ZEGUO__.state; return g ? { turn: g.turn, gp: g.gp, pop: +g.pop.toFixed(1), ended: g.ended } : null; });

  // 1) 行动即时反馈：地格金色脉动圈 + 飘字
  const gp0 = (await G()).gp;
  await page.locator('#side button.act[data-act="paddy"]:not([disabled])').first().click();
  await page.waitForTimeout(140);
  const fx1 = await page.evaluate(() => ({ floaters: window.__ZEGUO__.floaters, pulses: window.__ZEGUO__.pulses, gp: window.__ZEGUO__.state.gp }));
  await page.screenshot({ path: 'shots/190-act-feedback.png' });
  await page.keyboard.press('Control+z'); await page.waitForTimeout(260);
  const fx2 = await page.evaluate(() => ({ floaters: window.__ZEGUO__.floaters, pulses: window.__ZEGUO__.pulses, gp: window.__ZEGUO__.state.gp }));
  console.log('[1] action fx: gp', gp0, '->', fx1.gp, '| floaters', fx1.floaters, 'pulses', fx1.pulses, '| after undo:', JSON.stringify(fx2));

  // 2) 荒地悬浮预览「若垦为水田约 X」
  const wildPt = await page.evaluate(() => {
    const z = window.__ZEGUO__, g = z.state;
    const t = g.tiles.find(t => t.use === 'wild' && Sim.isVisible(g, t) && ['P', 'D', 'E', 'B'].includes(t.terrain));
    if (!t) return null;
    z.focus(t.id, 1.15);
    return Object.assign({ id: t.id }, z.screenOf(t.id));
  });
  let tipTxt = '';
  if (wildPt) { await page.mouse.move(wildPt.x, wildPt.y); await page.waitForTimeout(280); tipTxt = (await page.locator('#tip').innerText()).replace(/\s+/g, ' '); }
  console.log('[2] wild hover tip:', wildPt ? tipTxt.slice(0, 90) : 'no owned wild tile');
  await page.mouse.move(720, 120);

  // 3) 快捷键：2 水险 / 4 圩迹 / 1 地貌；H 开玩法、Esc 关
  const layerNow = () => page.evaluate(() => ({ layer: window.__ZEGUO__.layer, on: (document.querySelector('.layer-btn.on') || {}).innerText }));
  await page.keyboard.press('2'); await page.waitForTimeout(160); const k2 = await layerNow();
  await page.keyboard.press('4'); await page.waitForTimeout(160); const k4 = await layerNow();
  await page.keyboard.press('1'); await page.waitForTimeout(160); const k1 = await layerNow();
  await page.keyboard.press('h'); await page.waitForTimeout(220);
  const helpByH = await page.locator('.modal.help').count();
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  console.log('[3] keys: 2→', k2.layer, '/', k2.on, '4→', k4.layer, '/', k4.on, '1→', k1.layer, '/', k1.on, '| H help:', helpByH, 'Esc closed:', (await page.locator('.modal').count()) === 0);

  // 4) 「更多」菜单：字号 标准→大号（#legend 字号变大、落盘）；音效 关→开→关（落盘）；Esc 关菜单
  const fontBefore = await page.evaluate(() => getComputedStyle(document.querySelector('#legend')).fontSize);
  await page.click('#btnMore'); await page.waitForTimeout(160);
  const menuOpen = await page.evaluate(() => !document.querySelector('#hudMenu').hidden);
  await page.screenshot({ path: 'shots/191-hud-menu.png' });
  await page.click('#hmFont'); await page.waitForTimeout(160);
  const fontAfter = await page.evaluate(() => ({ px: getComputedStyle(document.querySelector('#legend')).fontSize, cls: document.body.classList.contains('font-lg'), key: localStorage.getItem('zeguo.changjuan.font.v1'), lab: document.querySelector('#hmFontVal').innerText }));
  await page.click('#hmSound'); await page.waitForTimeout(120);
  const snd1 = await page.evaluate(() => ({ lab: document.querySelector('#hmSoundVal').innerText, key: localStorage.getItem('zeguo.changjuan.sound.v1') }));
  await page.click('#hmSound'); await page.waitForTimeout(120);
  const snd0 = await page.evaluate(() => ({ lab: document.querySelector('#hmSoundVal').innerText, key: localStorage.getItem('zeguo.changjuan.sound.v1') }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  const menuClosed = await page.evaluate(() => document.querySelector('#hudMenu').hidden);
  // 还原为标准字号
  await page.click('#btnMore'); await page.waitForTimeout(120); await page.click('#hmFont'); await page.waitForTimeout(120); await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  const fontRestored = await page.evaluate(() => !document.body.classList.contains('font-lg'));
  console.log('[4] menu open:', menuOpen, '| font', fontBefore, '->', JSON.stringify(fontAfter), '| sound on:', JSON.stringify(snd1), 'off:', JSON.stringify(snd0), '| Esc closes menu:', menuClosed, '| font restored:', fontRestored);

  // 4b) 江流微动：默认开；点掉 → 关并落盘；再点开
  await page.click('#btnMore'); await page.waitForTimeout(120);
  const flow0 = await page.evaluate(() => document.querySelector('#hmFlowVal').innerText);
  await page.click('#hmFlow'); await page.waitForTimeout(150);
  const flow1 = await page.evaluate(() => ({ val: document.querySelector('#hmFlowVal').innerText, key: localStorage.getItem('zeguo.changjuan.flow.v1') }));
  await page.click('#hmFlow'); await page.waitForTimeout(150);
  const flow2 = await page.evaluate(() => ({ val: document.querySelector('#hmFlowVal').innerText, key: localStorage.getItem('zeguo.changjuan.flow.v1') }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  console.log('[4b] flow: default', flow0, '-> off', JSON.stringify(flow1), '-> on', JSON.stringify(flow2));

  // 5) 手动存档：存入槽 1 → 推进一幕 → 读槽 1 回到第 1 幕
  await page.click('#btnSaves'); await page.waitForTimeout(280);
  const sv0 = await page.evaluate(() => ({ modal: document.querySelectorAll('.modal.saves').length, rows: document.querySelectorAll('.modal.saves .sv-row').length, empty: document.querySelectorAll('.modal.saves [data-svwrite]').length }));
  await page.click('.modal.saves [data-svwrite="0"]'); await page.waitForTimeout(280);
  const sv1 = await page.evaluate(() => ({ info: document.querySelector('.modal.saves .sv-row[data-slot="0"] .sv-info').innerText.replace(/\s+/g, ' '), read: document.querySelectorAll('.modal.saves [data-svread="0"]').length }));
  await page.screenshot({ path: 'shots/192-saves.png' });
  await page.click('#savesClose'); await page.waitForTimeout(180);
  // 推进一幕
  await page.click('#btnEnd'); await page.waitForTimeout(220);
  if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(320); }
  if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(320); }
  const turnAfterEnd = (await G()).turn;
  // 读槽 1
  await page.click('#btnSaves'); await page.waitForTimeout(240);
  await page.click('.modal.saves [data-svread="0"]'); await page.waitForTimeout(480);
  const afterRead = { g: await G(), modal: await page.locator('.modal').count() };
  console.log('[5] saves modal:', JSON.stringify(sv0), '| slot1:', JSON.stringify(sv1));
  console.log('    after advance turn:', turnAfterEnd, '-> read slot1:', JSON.stringify(afterRead));

  // 6) 导出存档文件 → 解析校验；推进一幕 → 导入该文件 → 回到所存之幕
  await page.click('#btnSaves'); await page.waitForTimeout(240);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#svExport')]);
  const dlPath = await dl.path();
  const dlTxt = fs.readFileSync(dlPath, 'utf8');
  const dlObj = JSON.parse(dlTxt);
  const tmpFile = path.join(os.tmpdir(), 'zeguo-import-test.json');
  fs.writeFileSync(tmpFile, dlTxt);
  await page.click('#savesClose'); await page.waitForTimeout(160);
  await page.click('#btnEnd'); await page.waitForTimeout(220);
  if (await page.locator('#endConfirmGo').count()) { await page.click('#endConfirmGo'); await page.waitForTimeout(320); }
  if (await page.locator('#repNext').count()) { await page.click('#repNext'); await page.waitForTimeout(320); }
  const turnBeforeImport = (await G()).turn;
  await page.setInputFiles('#fileImport', tmpFile); await page.waitForTimeout(520);
  const afterImport = await G();
  console.log('[6] export:', dl.suggestedFilename(), '| kind', dlObj.kind, 'v', dlObj.v, 'turn', dlObj.turn, 'state.len', (dlObj.state || '').length, '| turn before import', turnBeforeImport, '-> after import', afterImport.turn, 'gp', afterImport.gp);

  // 7) 删除槽 1；重开确认用自定义弹窗（不触发原生 confirm）
  await page.click('#btnSaves'); await page.waitForTimeout(240);
  await page.click('.modal.saves [data-svdel="0"]'); await page.waitForTimeout(280);
  const svDel = await page.evaluate(() => ({ read: document.querySelectorAll('.modal.saves [data-svread="0"]').length, write: document.querySelectorAll('.modal.saves [data-svwrite="0"]').length }));
  await page.click('#savesClose'); await page.waitForTimeout(160);
  const turnNow = (await G()).turn;
  await page.click('#btnRestart'); await page.waitForTimeout(280);
  const rc0 = await page.evaluate(() => ({ modal: document.querySelectorAll('.modal.confirm').length, title: (document.querySelector('.modal.confirm .m-title') || {}).innerText || '' }));
  await page.screenshot({ path: 'shots/193-restart-confirm.png' });
  await page.keyboard.press('Enter'); await page.waitForTimeout(240);   // Enter 默认「再想想」
  const rc1 = { modal: await page.locator('.modal').count(), turn: (await G()).turn };
  await page.click('#btnRestart'); await page.waitForTimeout(240);
  if (await page.locator('#restartGo').count()) await page.click('#restartGo');
  await page.waitForTimeout(420);
  const rc2 = await page.evaluate(() => ({ startShown: !document.querySelector('#start').classList.contains('hide'), state: !!window.__ZEGUO__.state, cont: document.querySelectorAll('#btnContinue').length, nativeDialogs: 0 }));
  console.log('[7] slot delete:', JSON.stringify(svDel), '| restart confirm:', JSON.stringify(rc0), '| Enter cancels:', JSON.stringify(rc1), '| restartGo → start:', JSON.stringify({ startShown: rc2.startShown, state: rc2.state, cont: rc2.cont }), '| native dialogs:', nativeDialogs);
  await page.screenshot({ path: 'shots/194-start-slots.png' });

  console.log('errors:', errors);
  await browser.close();
})();
