/* =========================================================================
 * 泽国长卷 · 界面 (ui.js)
 * ========================================================================= */
(function () {
  'use strict';
  const S = window.Sim;
  const $ = sel => document.querySelector(sel);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const TAU = Math.PI * 2;
  const RAD = Math.PI / 180;

  const APP_VERSION = '1.0.0';
  const SHARE_URL = 'https://zeguo-changjuan.app.workbuddy.host/?sharecode=PGWXUGOPF3';
  const cvs = $('#map');
  const ctx = cvs.getContext('2d');
  const wrap = $('#mapWrap');

  let G = null;
  let sel = -1, hover = -1, layer = 'terrain';
  let geo = null;               // {dpr, W, H, mapW, mapH, x0, y0}
  let cam = null;               // 视角：{ x, y, zoom }（地图坐标 + 每地图像素对应多少屏幕像素）
  let mini = null;              // 缩略图 { el, ctx, base, w, h, dpr, sc }
  let drag = null, pinch = null, saveTimer = 0;
  const pointers = new Map();
  const ZOOM_MAX = 2.6, MINI_W = 176;
  let fx = [];                  // flood/drought flashes（含行动时的金色脉动圈 ring）
  let floaters = [];            // 行动反馈飘字：{x,y,text,color,t0,big}
  let sceneMark = null;         // 史事现场：{ regions:[], tiles:Set }（橙圈脉动高亮）
  let rafId = 0;
  let modalOpen = false;
  let lastRatio = null;
  let toastTimer = 0;
  let chosenOrigin = null;
  let lastFinal = null;
  let lastReport = null;
  let undoStack = [];
  let lastTurnSnap = null;   // 上一幕结算前的快照（可回退上幕）
  let firstStepsHidden = false; // 开局「起步三事」清单：本卷是否已手动收起

  // ------------------------------------------------------------ 本地存档（续卷）
  const SAVE_KEY = 'zeguo.changjuan.save.v3';
  function saveNow() {
    if (!G || modalOpen) return;
    try {
      const c = cam ? { x: +cam.x.toFixed(1), y: +cam.y.toFixed(1), zoom: +cam.zoom.toFixed(4) } : null;
      localStorage.setItem(SAVE_KEY, JSON.stringify({ state: S.serialize(G), sel, lastRatio, cam: c }));
    } catch (e) { /* 忽略隐私模式等异常 */ }
  }
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      const st = S.deserialize(o.state);
      if (!st || st.ended) return null;
      return { st, sel: o.sel, lastRatio: o.lastRatio, cam: o.cam || null };
    } catch (e) { return null; }
  }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (G && !modalOpen) saveNow(); }, 200); }

  // ------------------------------------------------------------ 手动存档槽（三处）· 导出 / 导入存档文件
  const SLOTS_KEY = 'zeguo.changjuan.slots.v1';
  function loadSlots() {
    try {
      const a = JSON.parse(localStorage.getItem(SLOTS_KEY) || '[]');
      return [0, 1, 2].map(i => (Array.isArray(a) && a[i] && a[i].data) ? a[i] : null);
    } catch (e) { return [null, null, null]; }
  }
  function saveSlots(slots) { try { localStorage.setItem(SLOTS_KEY, JSON.stringify([0, 1, 2].map(i => slots[i] || null))); } catch (e) {} }
  function snapshotPayload() {
    const c = cam ? { x: +cam.x.toFixed(1), y: +cam.y.toFixed(1), zoom: +cam.zoom.toFixed(4) } : null;
    return { state: S.serialize(G), sel, lastRatio, cam: c };
  }
  function fmtSlotTime(ts) {
    const d = new Date(ts), p = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function slotSub(s) {
    return `${s.origin || '—'} · 第 ${Math.min(S.TURNS.length, (s.turn || 0) + 1)} 幕 · 人口 ${Number(s.pop || 0).toFixed(0)} 万 · 存于 ${fmtSlotTime(s.at)}`;
  }
  function saveToSlot(i) {
    if (!G || G.ended) return;
    const slots = loadSlots();
    slots[i] = { at: Date.now(), turn: G.turn, pop: G.pop, origin: G.origin.name, data: snapshotPayload() };
    saveSlots(slots);
    toast(`已存入槽 ${i + 1}（第 ${Math.min(S.TURNS.length, G.turn + 1)} 幕）`);
    if (document.querySelector('.modal.saves')) showSaves();
  }
  function readSlot(i) {
    const s = loadSlots()[i];
    if (!s || !s.data) return;
    const st = S.deserialize(s.data.state);
    if (!st || st.ended) { toast('此槽存档无法读取', true); return; }
    if (document.querySelector('.modal')) closeModal();
    resumeGame({ st, sel: s.data.sel, lastRatio: s.data.lastRatio, cam: s.data.cam });
    toast(`已读槽 ${i + 1}：第 ${Math.min(S.TURNS.length, st.turn + 1)} 幕`);
  }
  function deleteSlot(i) {
    const slots = loadSlots(); slots[i] = null; saveSlots(slots);
    toast(`已清空槽 ${i + 1}`);
    if (document.querySelector('.modal.saves')) showSaves();
  }
  function exportSave() {
    if (!G) return;
    const payload = snapshotPayload();
    const out = Object.assign({ app: 'zeguo-changjuan', kind: 'save', v: 1, savedAt: new Date().toISOString(), turn: G.turn, origin: G.origin.name, pop: G.pop }, payload);
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `泽国长卷-存档-第${Math.min(S.TURNS.length, G.turn + 1)}幕.json`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
    toast('已导出存档文件');
  }
  function importSaveFromText(txt) {
    let o = null;
    try { o = JSON.parse(txt); } catch (e) { o = null; }
    if (!o || typeof o !== 'object') { toast('存档文件无法识别', true); return; }
    const payload = (o.data && typeof o.data.state === 'string') ? o.data : (typeof o.state === 'string' ? o : null);
    if (!payload) { toast('存档文件无法识别', true); return; }
    const st = S.deserialize(payload.state);
    if (!st || st.ended) { toast('存档文件无法读取（或版本不符）', true); return; }
    if (document.querySelector('.modal')) closeModal();
    resumeGame({ st, sel: payload.sel, lastRatio: payload.lastRatio, cam: payload.cam });
    toast(`已导入存档：第 ${Math.min(S.TURNS.length, st.turn + 1)} 幕`);
  }

  // ------------------------------------------------------------ 调色板
  const WILD_COL = { M: '#2b3731', H: '#36432f', P: '#3d4b37', D: '#2a433e', W: '#17485a', E: '#1f4a50', B: '#5a5a40' };
  const WATER_COL = { R: '#1a4f66', T: '#1e5a70' };
  // 水险层色标：拉伸至 0–50%（HAZ_MAX），≥50% 一律深红；刻在 0 / 10% / … / 50%+
  const HAZ_MAX = 0.5;
  const HAZ_STOPS = [
    [0.00, [26, 58, 72]], [0.14, [40, 92, 88]], [0.30, [110, 122, 62]], [0.46, [176, 126, 54]],
    [0.62, [200, 100, 50]], [0.78, [206, 76, 48]], [1.00, [232, 58, 44]]
  ];
  const MOD_STOPS = [
    [0.00, [26, 40, 42]], [0.35, [38, 86, 82]], [0.65, [128, 140, 96]], [0.9, [217, 164, 65]], [1.2, [240, 205, 130]]
  ];

  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function scaleGrad(stops, v) {
    if (v <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (v <= stops[i][0]) {
        const t = (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
        return mixc(stops[i - 1][1], stops[i][1], t);
      }
    }
    return stops[stops.length - 1][1];
  }
  function rgb(c, a) { return a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  // 依 STOPS 生成与地图同一套的 CSS 渐变（图例用，避免两处色值走样）；位置按末档归一
  function gradCss(stops) {
    const max = stops[stops.length - 1][0] || 1;
    return 'linear-gradient(90deg,' + stops.map(s => `rgb(${s[1].join(',')}) ${(s[0] / max * 100).toFixed(1)}%`).join(',') + ')';
  }
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = clamp(r * f, 0, 255); g = clamp(g * f, 0, 255); b = clamp(b * f, 0, 255);
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }
  const pct = v => Math.round(v * 100) + '%';
  const f2 = v => (Math.round(v * 100) / 100).toFixed(2);

  // ------------------------------------------------------------ 界面偏好：字号 / 音效（记在 localStorage，「更多」菜单里切换）
  let fontLarge = false, soundOn = false, audioCtx = null, introOff = false;
  let ambientOn = true, flowPhase = 0;
  try {
    fontLarge = localStorage.getItem('zeguo.changjuan.font.v1') === '1';
    soundOn = localStorage.getItem('zeguo.changjuan.sound.v1') === '1';
    introOff = localStorage.getItem('zeguo.changjuan.intro.v1') === 'off';
    const fl = localStorage.getItem('zeguo.changjuan.flow.v1');
    ambientOn = fl === null ? !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) : fl === '1';
  } catch (e) { /* 忽略隐私模式 */ }
  function applyFont() { document.body.classList.toggle('font-lg', fontLarge); }
  function refreshMenu() {
    const fv = $('#hmFontVal'), sv = $('#hmSoundVal'), flv = $('#hmFlowVal');
    if (fv) fv.textContent = fontLarge ? '大号' : '标准';
    if (sv) sv.textContent = soundOn ? '开' : '关';
    if (flv) flv.textContent = ambientOn ? '开' : '关';
  }
  // 轻量 WebAudio 提示音（默认关；全部由振荡器合成，无外部音频文件）
  function sfx(kind) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime;
      const beep = (freq, dur, type, gain, delay) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        const at = t0 + (delay || 0);
        o.type = type || 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(at); o.stop(at + dur + 0.03);
      };
      if (kind === 'act') beep(520, 0.09, 'sine', 0.05);
      else if (kind === 'low') beep(270, 0.16, 'sine', 0.045);
      else if (kind === 'good') { beep(660, 0.1, 'sine', 0.045); beep(880, 0.15, 'sine', 0.04, 0.09); }
      else if (kind === 'bad') { beep(170, 0.3, 'triangle', 0.07); beep(118, 0.36, 'sine', 0.05, 0.07); }
      else if (kind === 'event') { beep(587, 0.14, 'sine', 0.045); beep(880, 0.22, 'sine', 0.04, 0.13); }
      else if (kind === 'end') { beep(440, 0.1, 'sine', 0.045); beep(587, 0.12, 'sine', 0.045, 0.1); beep(740, 0.2, 'sine', 0.04, 0.21); }
    } catch (e) { /* 忽略音频异常 */ }
  }

  // 风险视图：荒地 / 湿地按「若垦为水田」估算三险
  function riskOf(t) {
    if (!G) return { a: null, r: null, approx: false };
    const a = S.analyzeTile(G, t);
    if (t.use === 'wild' || t.use === 'wetland') {
      return { a, r: S.analyzeTile(G, S.simulateTile(t, 'paddy')), approx: true };
    }
    return { a, r: a, approx: false };
  }

  // ------------------------------------------------------------ 几何与视角
  // 地图内容盒：地片中心 x ∈ [0, HEXW*(COLS-0.5)]，外扩半格为边界
  function mapBox() {
    return { x0: -S.HEXW / 2, y0: -S.SIZE, w: S.HEXW * (S.COLS + 0.5), h: S.ROWSTEP * (S.ROWS - 1) + 2 * S.SIZE };
  }
  function fitZoom() { return Math.min((geo.W - 24) / geo.mapW, (geo.H - 24) / geo.mapH); }
  function zoomMin() { return fitZoom() * 0.94; }
  function clampCam(c) {
    const z = c.zoom, hw = geo.W / (2 * z), hh = geo.H / (2 * z);
    const b = mapBox(), pad = 26 / z;
    if (b.w <= 2 * (hw - pad)) c.x = b.x0 + b.w / 2;
    else c.x = clamp(c.x, b.x0 + hw - pad, b.x0 + b.w - hw + pad);
    if (b.h <= 2 * (hh - pad)) c.y = b.y0 + b.h / 2;
    else c.y = clamp(c.y, b.y0 + hh - pad, b.y0 + b.h - hh + pad);
    return c;
  }
  function computeGeo() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, wrap.clientWidth), H = Math.max(1, wrap.clientHeight);
    cvs.width = Math.max(1, Math.round(W * dpr));
    cvs.height = Math.max(1, Math.round(H * dpr));
    const b = mapBox();
    geo = { dpr, W, H, mapW: b.w, mapH: b.h, x0: b.x0, y0: b.y0 };
    if (!cam) cam = { x: b.x0 + b.w / 2, y: b.y0 + b.h / 2, zoom: fitZoom() };
    cam.zoom = clamp(cam.zoom, zoomMin(), ZOOM_MAX);
    clampCam(cam);
  }
  function frac(c, r) { // 地图内部坐标（与 tile.x / tile.y 同域）
    return { x: S.HEXW * (c + 0.5 * (Math.floor(r) & 1)), y: S.ROWSTEP * r };
  }
  // 把地片移入视野（若已在中央区域则不动）
  function ensureVisible(t) {
    if (!geo || !cam || !t) return;
    const hw = geo.W / (2 * cam.zoom), hh = geo.H / (2 * cam.zoom);
    const m = 0.62;
    if (Math.abs(t.x - cam.x) > hw * m || Math.abs(t.y - cam.y) > hh * m) { cam.x = t.x; cam.y = t.y; clampCam(cam); }
  }
  function centerOn(tile, zoom) {
    if (!tile || !geo) return;
    if (zoom) cam.zoom = clamp(zoom, zoomMin(), ZOOM_MAX);
    cam.x = tile.x; cam.y = tile.y; clampCam(cam);
  }
  // 以屏幕某点为锚缩放
  function zoomAt(clientX, clientY, nz) {
    if (!geo || !G) return;
    const rect = cvs.getBoundingClientRect();
    const sx = clientX - rect.left, sy = clientY - rect.top;
    const z0 = cam.zoom, z1 = clamp(nz, zoomMin(), ZOOM_MAX);
    if (Math.abs(z1 - z0) < 1e-6) return;
    const mx = (sx - geo.W / 2) / z0 + cam.x, my = (sy - geo.H / 2) / z0 + cam.y;
    cam.zoom = z1;
    cam.x = mx - (sx - geo.W / 2) / z1;
    cam.y = my - (sy - geo.H / 2) / z1;
    clampCam(cam);
    draw(); updateMinimap();
    scheduleSave();
  }
  function zoomCenter(f) {
    if (!geo) return;
    const r = cvs.getBoundingClientRect();
    zoomAt(r.left + geo.W / 2, r.top + geo.H / 2, cam.zoom * f);
  }
  function fitAll() {
    if (!geo) return;
    const b = mapBox();
    cam.zoom = fitZoom();
    cam.x = b.x0 + b.w / 2; cam.y = b.y0 + b.h / 2;
    clampCam(cam);
    if (G) { draw(); updateMinimap(); scheduleSave(); }
  }
  function tileAt(clientX, clientY) {
    if (!geo || !G) return -1;
    const rect = cvs.getBoundingClientRect();
    const mx = (clientX - rect.left - geo.W / 2) / cam.zoom + cam.x;
    const my = (clientY - rect.top - geo.H / 2) / cam.zoom + cam.y;
    let best = -1, bd = 1e9;
    for (const t of G.tiles) {
      const dx = t.x - mx, dy = t.y - my; const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = t.id; }
    }
    return bd <= S.SIZE * S.SIZE * 1.04 ? best : -1;
  }

  // ------------------------------------------------------------ 绘制：基础图元
  function hexPath(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (30 + 60 * i) * RAD;
      const px_ = x + Math.cos(a) * r, py_ = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px_, py_); else ctx.lineTo(px_, py_);
    }
    ctx.closePath();
  }
  function hexCorner(t, i, r) {
    const a = (30 + 60 * i) * RAD;
    return { x: t.x + Math.cos(a) * r, y: t.y + Math.sin(a) * r };
  }
  function smoothPath(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  }
  function rcTile(r, c) { return G.tiles[r * S.COLS + c]; }

  // ------------------------------------------------------------ 绘制：主函数
  function draw() {
    if (!geo || !G || !cam) return;
    const { dpr, W, H } = geo;
    const z = cam.zoom;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (W / 2 - cam.x * z), dpr * (H / 2 - cam.y * z));

    // 底纹：极淡的经纬网格（覆盖全图并外扩）
    const box = mapBox();
    ctx.save();
    ctx.strokeStyle = 'rgba(120,170,150,0.035)';
    ctx.lineWidth = 1;
    for (let gx = box.x0 - 236; gx < box.x0 + box.w + 236; gx += 118) {
      ctx.beginPath(); ctx.moveTo(gx, box.y0 - 120); ctx.lineTo(gx, box.y0 + box.h + 120); ctx.stroke();
    }
    for (let gy = box.y0 - 120; gy < box.y0 + box.h + 120; gy += 102) {
      ctx.beginPath(); ctx.moveTo(box.x0 - 120, gy); ctx.lineTo(box.x0 + box.w + 120, gy); ctx.stroke();
    }
    ctx.restore();

    const R = S.SIZE - 1;

    // 1. 地块填色
    for (const t of G.tiles) {
      const h = Math.abs(Math.sin(t.id * 12.9898 + 4.1) * 43758.5453) % 1;
      const f = 0.93 + 0.13 * h;
      const water = t.terrain === 'R' || t.terrain === 'T';
      let col = null;
      if (layer === 'terrain') {
        if (water) col = WATER_COL[t.terrain];
        else if (t.use === 'wetland') col = t.terrain === 'W' ? '#16465a' : '#1d4c52';
        else if (t.use === 'wild') col = WILD_COL[t.terrain];
        else if (t.use === 'paddy') col = t.terrain === 'D' ? '#4c8154' : t.terrain === 'W' ? '#3f7761' : t.terrain === 'H' ? '#436646' : t.terrain === 'B' ? '#55884f' : '#56854f';
        else if (t.use === 'dry') col = t.terrain === 'H' ? '#7c6f48' : t.terrain === 'B' ? '#8a7848' : '#8c794c';
        else if (t.use === 'polder') col = '#4a968c';
        else if (t.use === 'forage') col = '#5c7150';
        if (col) {
          ctx.fillStyle = shade(col, f);
          hexPath(t.x, t.y, R); ctx.fill();
        }
        if (t.breached) {
          ctx.fillStyle = 'rgba(190,60,45,0.26)';
          hexPath(t.x, t.y, R); ctx.fill();
        }
      } else if (layer === 'flood') {
        if (water) col = '#14445a';
        else {
          const rk = riskOf(t);
          const v = clamp(rk.r.h / HAZ_MAX, 0, 1);
          ctx.fillStyle = rgb(scaleGrad(HAZ_STOPS, v));
          hexPath(t.x, t.y, R); ctx.fill();
          if (t.use === 'wetland') {
            ctx.fillStyle = 'rgba(4,16,22,0.30)'; hexPath(t.x, t.y, R); ctx.fill();
          }
        }
      } else if (layer === 'mod') {
        if (water) col = '#143b4d';
        else {
          let v = 0;
          if (t.use !== 'wild' && t.use !== 'wetland') v += 0.32;
          if (t.use === 'polder') v += 0.35;
          v += (t.dike / 100) * 0.32 + (t.pond ? 0.14 : 0) + t.settle * 0.1;
          ctx.fillStyle = rgb(scaleGrad(MOD_STOPS, v));
          hexPath(t.x, t.y, R); ctx.fill();
        }
      } else if (layer === 'survey') {
        if (water) col = '#14445a';
        else {
          const lv = G.regions[t.region].survey;
          const base = lv === 0 ? [26, 44, 42] : lv === 1 ? [47, 94, 84] : [106, 168, 148];
          ctx.fillStyle = rgb(mixc(base, [base[0] + 14, base[1] + 12, base[2] + 8], h * 0.5));
          hexPath(t.x, t.y, R); ctx.fill();
          if (t.use === 'wetland' || t.terrain === 'W') {
            ctx.fillStyle = 'rgba(4,16,22,0.25)'; hexPath(t.x, t.y, R); ctx.fill();
          }
        }
      }
      if (col) {
        ctx.fillStyle = shade(col, water ? 1 : f);
        hexPath(t.x, t.y, R); ctx.fill();
      }
      // 地片描边
      ctx.strokeStyle = 'rgba(4,10,8,0.42)';
      ctx.lineWidth = 1;
      hexPath(t.x, t.y, R); ctx.stroke();
    }

    // 2. 地表纹理与作物标识（仅地貌层）
    if (layer === 'terrain') {
      for (const t of G.tiles) {
        drawTerrainGlyph(t);
        if (t.use === 'polder' && !t.breached) drawPolderHatch(t);
      }
    }

    // 3. 区域界线
    drawRegionBorders();

    // 4. 水系：江河水道（占格水域，水面相连并描岸线）与湖面
    drawWaterBodies();
    drawWaterFlow();
    drawLakeFeatures();

    // 5. 水域名（会被云雾遮住）
    drawWaterLabels();

    // 6. 工程与聚落（描边后再画，避免被覆盖）
    for (const t of G.tiles) drawWorksAndTrait(t);

    // 6.5 战争迷雾：未入视野之地覆以雾色；区域通名随后绘出
    const visSet = new Set();
    for (const t of G.tiles) if (S.isVisible(G, t)) visSet.add(t.id);
    drawFog(visSet);
    drawTerritoryBorders();
    drawRegionLabels();
    drawSettleNames();

    // 7. 选中 / 悬停
    if (sel >= 0 && G.tiles[sel]) {
      const t = G.tiles[sel];
      ctx.save();
      hexPath(t.x, t.y, R + 0.5);
      ctx.strokeStyle = '#f4d489'; ctx.lineWidth = 2.6;
      ctx.shadowColor = 'rgba(244,212,137,0.75)'; ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }
    if (hover >= 0 && hover !== sel && G.tiles[hover]) {
      const t = G.tiles[hover];
      hexPath(t.x, t.y, R + 0.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
    }

    // 7.5 史事现场：将受波及的地片以橙圈脉动标出（画在迷雾之上，未探明处亦能看见其位置）
    if (sceneMark && sceneMark.tiles && sceneMark.tiles.size) {
      const nowS = performance.now();
      const pulse = 0.5 + 0.5 * Math.sin(nowS / 260);
      for (const id of sceneMark.tiles) {
        const t = G.tiles[id];
        if (!t) continue;
        ctx.save();
        hexPath(t.x, t.y, R - 1.5);
        ctx.fillStyle = `rgba(240,150,70,${(0.14 + 0.10 * pulse).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(246,178,96,${(0.62 + 0.38 * pulse).toFixed(3)})`;
        ctx.lineWidth = 3 / cam.zoom + 0.8;
        ctx.setLineDash([5 / cam.zoom + 2, 3.4 / cam.zoom + 1.2]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8. 闪烁特效（灾情 / 行动脉动圈）
    const now = performance.now();
    for (let i = fx.length - 1; i >= 0; i--) {
      const f0 = fx[i];
      const k = 1 - (now - f0.t0) / (f0.ring ? 760 : 1500);
      if (k <= 0) { fx.splice(i, 1); continue; }
      const t = G.tiles[f0.id];
      if (!t) continue;
      ctx.save();
      if (f0.ring) {
        // 行动即时反馈：一圈向外扩散又收拢的金色脉动
        const rr = R + 3 + (1 - k) * 9;
        hexPath(t.x, t.y, rr);
        ctx.fillStyle = f0.color.replace('A', (0.20 * k * f0.k).toFixed(3));
        ctx.fill();
        ctx.strokeStyle = f0.color.replace('A', (0.95 * k).toFixed(3));
        ctx.lineWidth = 2.6 + (1 - k) * 1.6;
        ctx.stroke();
      } else {
        hexPath(t.x, t.y, R);
        ctx.fillStyle = f0.color.replace('A', (0.62 * k * f0.k).toFixed(3));
        ctx.fill();
        ctx.strokeStyle = f0.color.replace('A', (0.85 * k).toFixed(3));
        ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.restore();
    }

    // 9. 行动反馈飘字（屏幕坐标，不随缩放变形）
    if (floaters.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const nowF = performance.now();
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        const k = (nowF - f.t0) / 1250;
        if (k >= 1) { floaters.splice(i, 1); continue; }
        const ease = 1 - Math.pow(1 - k, 2.2);
        const sx = (f.x - cam.x) * z + W / 2, sy = (f.y - cam.y) * z + H / 2 - 10 - ease * 36;
        const a = k < 0.12 ? k / 0.12 : 1 - Math.pow((k - 0.12) / 0.88, 2.4);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, a));
        ctx.font = `${f.big ? '700 15px' : '600 12.5px'} "Noto Serif SC","SimSun",serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.6; ctx.strokeStyle = 'rgba(4,10,8,0.88)';
        ctx.strokeText(f.text, sx, sy);
        ctx.fillStyle = f.color || '#f0c76d';
        ctx.fillText(f.text, sx, sy);
        ctx.restore();
      }
    }

    updateMinimap();
  }

  function drawTerrainGlyph(t) {
    const x = t.x, y = t.y;
    ctx.save();
    if (t.terrain === 'B' && t.use === 'wild') {
      // 河滩沙洲：细碎砂点与水痕
      ctx.fillStyle = 'rgba(236,226,186,0.22)';
      for (const [dx, dy] of [[-9, 4], [-2, 9], [5, 3], [10, 9], [-6, 12], [3, -2]]) { ctx.beginPath(); ctx.arc(x + dx, y + dy, 1.15, 0, TAU); ctx.fill(); }
      ctx.strokeStyle = 'rgba(180,220,220,0.13)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(x - 11, y + 1); ctx.quadraticCurveTo(x - 4, y - 2, x + 3, y + 1); ctx.stroke();
    } else if (t.terrain === 'M' && t.use === 'wild') {
      ctx.fillStyle = 'rgba(255,255,255,0.075)';
      ctx.beginPath(); ctx.moveTo(x - 12, y + 10); ctx.lineTo(x - 3, y - 8); ctx.lineTo(x + 6, y + 10); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + 2, y + 12); ctx.lineTo(x + 9, y - 1); ctx.lineTo(x + 16, y + 12); ctx.closePath(); ctx.fill();
    } else if (t.terrain === 'H' && t.use === 'wild') {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x - 5, y + 8, 8, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 7, y + 11, 7, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else if (t.use === 'paddy') {
      ctx.strokeStyle = 'rgba(235,248,210,0.30)'; ctx.lineWidth = 1.2;
      for (const dx of [-6, 0, 6]) {
        ctx.beginPath(); ctx.moveTo(x + dx, y + 15); ctx.lineTo(x + dx, y + 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + dx, y + 8); ctx.lineTo(x + dx + (dx >= 0 ? 2 : -2), y + 5.5); ctx.stroke();
      }
    } else if (t.use === 'dry') {
      ctx.fillStyle = 'rgba(255,236,190,0.36)';
      for (const dx of [-6, 0, 6]) for (const dy of [8, 13]) { ctx.beginPath(); ctx.arc(x + dx, y + dy, 1.2, 0, TAU); ctx.fill(); }
    } else if (t.use === 'forage') {
      ctx.strokeStyle = 'rgba(230,250,220,0.24)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x - 5, y + 12); ctx.lineTo(x - 2, y + 6); ctx.moveTo(x + 1, y + 12); ctx.lineTo(x + 4, y + 5); ctx.stroke();
    } else if (t.use === 'wetland') {
      ctx.strokeStyle = 'rgba(170,225,240,0.22)'; ctx.lineWidth = 1.3;
      for (const dy of [6, 12]) {
        ctx.beginPath(); ctx.moveTo(x - 11, y + dy);
        ctx.quadraticCurveTo(x - 5, y + dy - 3, x, y + dy);
        ctx.quadraticCurveTo(x + 5, y + dy + 3, x + 11, y + dy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawPolderHatch(t) {
    ctx.save();
    hexPath(t.x, t.y, S.SIZE - 3);
    ctx.clip();
    ctx.strokeStyle = 'rgba(210,255,240,0.10)';
    ctx.lineWidth = 1;
    for (let d = -60; d < 60; d += 8) {
      ctx.beginPath(); ctx.moveTo(t.x + d - 40, t.y - 40); ctx.lineTo(t.x + d + 40, t.y + 40); ctx.stroke();
    }
    ctx.restore();
    // 内圈青边
    ctx.save();
    hexPath(t.x, t.y, S.SIZE - 5.5);
    ctx.strokeStyle = 'rgba(150,235,215,0.32)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  }

  const DIRS = [
    { k: 'E', e: [5, 0], de: [0, 1], do: [0, 1] },
    { k: 'SE', e: [0, 1], de: [1, 0], do: [1, 1] },
    { k: 'SW', e: [1, 2], de: [1, -1], do: [1, 0] },
    { k: 'W', e: [2, 3], de: [0, -1], do: [0, -1] },
    { k: 'NW', e: [3, 4], de: [-1, -1], do: [-1, 0] },
    { k: 'NE', e: [4, 5], de: [-1, 0], do: [-1, 1] }
  ];

  function drawRegionBorders() {
    ctx.save();
    ctx.strokeStyle = 'rgba(217,164,65,0.34)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 2;
    for (const t of G.tiles) {
      const odd = t.r & 1;
      for (const d of DIRS) {
        const nr = t.r + (odd ? d.do[0] : d.de[0]);
        const nc = t.c + (odd ? d.do[1] : d.de[1]);
        let border = false;
        if (nr < 0 || nc < 0 || nr >= S.ROWS || nc >= S.COLS) border = true;
        else { const n = rcTile(nr, nc); if (n.region !== t.region) border = true; }
        if (!border) continue;
        const a = hexCorner(t, d.e[0], S.SIZE - 1.2), b = hexCorner(t, d.e[1], S.SIZE - 1.2);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 聚落辖域边界：沿「辖域内 vs 辖域外」的边描金线，令领地一目了然
  function drawTerritoryBorders() {
    if (!G) return;
    const own = S.ownedIds(G);
    const R2 = S.SIZE - 1.4;
    ctx.save();
    ctx.lineCap = 'round';
    for (const t of G.tiles) {
      if (!own.has(t.id)) continue;
      const odd = t.r & 1;
      for (const d of DIRS) {
        const nr = t.r + (odd ? d.do[0] : d.de[0]);
        const nc = t.c + (odd ? d.do[1] : d.de[1]);
        let edge = false;
        if (nr < 0 || nc < 0 || nr >= S.ROWS || nc >= S.COLS) edge = true;
        else { const n = rcTile(nr, nc); if (!own.has(n.id)) edge = true; }
        if (!edge) continue;
        const a = hexCorner(t, d.e[0], R2), b = hexCorner(t, d.e[1], R2);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(5,11,9,0.68)'; ctx.lineWidth = 4.8; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(244,206,120,0.86)'; ctx.lineWidth = 2.2; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 江河水道：R/T 格的水面连成一体（覆掉格线），描出与陆地相接的岸线，再绘水纹
  function drawWaterBodies() {
    const isW = tt => tt.terrain === 'R' || tt.terrain === 'T';
    ctx.save();
    ctx.lineJoin = 'round';
    // 水面：干流略宽、支流略窄，相邻水道格交融为一体
    for (const t of G.tiles) {
      if (!isW(t)) continue;
      const h = Math.abs(Math.sin(t.id * 7.31 + 2.2) * 4375.5) % 1;
      const base = WATER_COL[t.terrain];
      ctx.fillStyle = shade(base, 0.94 + 0.12 * h);
      hexPath(t.x, t.y, S.SIZE - 1 + (t.terrain === 'R' ? 2.4 : 1.5));
      ctx.fill();
    }
    // 岸线：水道格与陆地格（或图外）相接的边
    for (const t of G.tiles) {
      if (!isW(t)) continue;
      const odd = t.r & 1;
      for (const d of DIRS) {
        const nr = t.r + (odd ? d.do[0] : d.de[0]);
        const nc = t.c + (odd ? d.do[1] : d.de[1]);
        let shore = false;
        if (nr < 0 || nc < 0 || nr >= S.ROWS || nc >= S.COLS) shore = true;
        else { const n = rcTile(nr, nc); shore = !(n.terrain === 'R' || n.terrain === 'T'); }
        if (!shore) continue;
        const R0 = S.SIZE - 0.6;
        const a = hexCorner(t, d.e[0], R0), b = hexCorner(t, d.e[1], R0);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(6,18,20,0.55)'; ctx.lineWidth = 3.4; ctx.stroke();
        ctx.strokeStyle = 'rgba(214,206,164,0.46)'; ctx.lineWidth = 1.3; ctx.stroke();
      }
    }
    // 水纹：干流长波、支流短波
    for (const t of G.tiles) {
      if (!isW(t)) continue;
      const main = t.terrain === 'R';
      ctx.strokeStyle = main ? 'rgba(206,240,250,0.20)' : 'rgba(196,232,244,0.19)';
      ctx.lineWidth = main ? 1.3 : 1.05;
      ctx.lineCap = 'round';
      const ph = ((t.id * 0.37) % 1) * 5 - 2.5;
      for (let k = 0; k < 2; k++) {
        const yy = t.y - 6 + k * 11 + Math.sin(t.id * 1.3 + k * 1.7) * 2.2;
        const half = main ? 19 : 13;
        ctx.beginPath();
        ctx.moveTo(t.x - half + ph, yy);
        ctx.quadraticCurveTo(t.x - half / 2 + ph, yy - 3.4, t.x + ph, yy);
        ctx.quadraticCurveTo(t.x + half / 2 + ph, yy + 3.4, t.x + half + ph, yy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawLakeFeatures() {
    // 湖面高光
    ctx.save();
    for (const t of G.tiles) {
      if (t.terrain !== 'W' && t.use !== 'wetland') continue;
      if (t.use !== 'wetland') continue;
      const h = Math.abs(Math.sin(t.id * 3.7) * 4375.5) % 1;
      ctx.fillStyle = `rgba(120,215,235,${(0.03 + 0.05 * h).toFixed(3)})`;
      hexPath(t.x, t.y, S.SIZE - 4); ctx.fill();
    }
    ctx.restore();
  }

  const REGION_LABELS = [
    { text: '江 汉 平 原', c: 4.2, r: 2.42, size: 14 },
    { text: '洞 庭 湖 平 原', c: 4.0, r: 17.42, size: 13 },
    { text: '鄱 阳 湖 — 赣 江 下 游', c: 12.8, r: 17.42, size: 12 },
    { text: '皖 江 — 巢 湖', c: 12.0, r: 7.42, size: 13 },
    { text: '太 湖 — 长 江 三 角 洲', c: 20.3, r: 5.5, size: 12 }
  ];
  const LAKE_LABELS = [
    { text: '洞庭湖', c: 6.05, r: 12.22, size: 12 },
    { text: '鄱阳湖', c: 13.72, r: 13.55, size: 12 },
    { text: '太湖', c: 19.52, r: 13.52, size: 12 },
    { text: '巢湖', c: 13.74, r: 4.52, size: 10 },
    { text: '洪湖', c: 3.66, r: 6.55, size: 9.5 }
  ];
  const RIVER_LABELS = [
    { text: '长  江', c: 16.55, r: 7.5, size: 12 },
    { text: '荆 江', c: 3.62, r: 9.55, size: 9.5 },
    { text: '汉 水', c: 6.38, r: 3.55, size: 10 },
    { text: '沅 水', c: 2.0, r: 15.55, size: 9.5 },
    { text: '资 水', c: 5.0, r: 16.55, size: 8.5 },
    { text: '湘 江', c: 6.72, r: 16.58, size: 9.5 },
    { text: '修 水', c: 11.2, r: 11.5, size: 8.5 },
    { text: '赣 江', c: 12.9, r: 16.55, size: 9.5 },
    { text: '抚 河', c: 16.82, r: 15.55, size: 8.5 },
    { text: '信 江', c: 18.15, r: 13.55, size: 8.5 },
    { text: '青弋江', c: 18.3, r: 10.55, size: 9 },
    { text: '吴淞江', c: 23.42, r: 12.55, size: 8 }
  ];

  // 江河水流的微光：沿干流与支流中心线描两列随 flowPhase 缓移的虚线（仅点缀，不改地情；画在雾下）
  function drawWaterFlow() {
    if (!ambientOn || !G || !S.RIVER_PATH) return;
    const pt = rc => { const r = rc[0], c = rc[1]; return { x: S.HEXW * (c + 0.5 * (r & 1)), y: S.ROWSTEP * r }; };
    const off = (flowPhase * 1.55) % 72;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 干流：宽缓的亮带 + 细碎疾行的小光点
    smoothPath(S.RIVER_PATH.map(pt));
    ctx.setLineDash([30, 42]); ctx.lineDashOffset = off;
    ctx.strokeStyle = 'rgba(200,235,247,0.28)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.setLineDash([6, 34]); ctx.lineDashOffset = off * 1.6 + 12;
    ctx.strokeStyle = 'rgba(232,249,255,0.55)'; ctx.lineWidth = 1.7; ctx.stroke();
    // 支流：更细更淡
    const trib = S.TRIBUTARIES || {};
    for (const k of Object.keys(trib)) {
      const pts = trib[k].map(pt);
      if (pts.length < 2) continue;
      smoothPath(pts);
      ctx.setLineDash([14, 28]); ctx.lineDashOffset = off * 1.2 + k.length * 7;
      ctx.strokeStyle = 'rgba(196,232,244,0.26)'; ctx.lineWidth = 1.7; ctx.stroke();
    }
    ctx.restore();
  }

  // 聚落名：镜头拉近时在邑徽上方挂一枚暗底金边小签，写出邑名（如「云梦邑」）
  function drawSettleNames() {
    if (!G || cam.zoom < 0.82) return;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '600 11.5px "Noto Serif SC","Songti SC","SimSun",serif';
    for (const t of G.tiles) {
      if (t.settle <= 0 || !t.sname) continue;
      if (!S.isVisible(G, t)) continue;
      const tw = ctx.measureText(t.sname).width;
      const w = tw + 12, h = 17, x = t.x, y = t.y - 29;
      const r = 3.5, l = x - w / 2, tp = y - h / 2;
      ctx.beginPath();
      ctx.moveTo(l + r, tp);
      ctx.lineTo(l + w - r, tp); ctx.quadraticCurveTo(l + w, tp, l + w, tp + r);
      ctx.lineTo(l + w, tp + h - r); ctx.quadraticCurveTo(l + w, tp + h, l + w - r, tp + h);
      ctx.lineTo(l + r, tp + h); ctx.quadraticCurveTo(l, tp + h, l, tp + h - r);
      ctx.lineTo(l, tp + r); ctx.quadraticCurveTo(l, tp, l + r, tp);
      ctx.closePath();
      ctx.fillStyle = 'rgba(6,13,11,0.76)'; ctx.fill();
      ctx.strokeStyle = t.settle >= 3 ? 'rgba(240,197,109,0.85)' : 'rgba(217,164,65,0.5)';
      ctx.lineWidth = t.settle >= 3 ? 1.3 : 1; ctx.stroke();
      ctx.fillStyle = t.settle >= 3 ? '#f6e3b0' : '#e8d7a8';
      ctx.fillText(t.sname, x, y + 0.6);
    }
    ctx.restore();
  }

  function drawRegionLabels() {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of REGION_LABELS) {
      const p = frac(l.c, l.r);
      ctx.font = `600 ${l.size}px "Noto Serif SC","Songti SC","SimSun",serif`;
      ctx.shadowColor = 'rgba(3,8,7,0.95)'; ctx.shadowBlur = 7;
      ctx.fillStyle = 'rgba(240,230,206,0.62)';
      ctx.fillText(l.text, p.x, p.y);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(5,12,10,0.55)';
      ctx.fillText(l.text, p.x + 1, p.y + 1.2);
      ctx.fillStyle = 'rgba(244,234,210,0.66)';
      ctx.fillText(l.text, p.x, p.y);
    }
    ctx.restore();
  }

  function drawWaterLabels() {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(3,10,12,0.85)'; ctx.shadowBlur = 5;
    for (const l of LAKE_LABELS) {
      const p = frac(l.c, l.r);
      ctx.font = `italic ${l.size}px "Noto Serif SC","Songti SC","SimSun",serif`;
      ctx.fillStyle = 'rgba(182,236,248,0.72)';
      ctx.fillText(l.text, p.x, p.y);
    }
    for (const l of RIVER_LABELS) {
      const p = frac(l.c, l.r);
      ctx.font = `italic ${l.size}px "Noto Serif SC","Songti SC","SimSun",serif`;
      ctx.fillStyle = 'rgba(192,240,250,0.78)';
      ctx.fillText(l.text, p.x, p.y);
    }
    ctx.restore();
  }

  // 战争迷雾：视野之外的格子覆以近不透明的雾色，只留淡云纹与「?」微记
  function drawFog(visSet) {
    const Rf = S.SIZE + 0.9;
    for (const t of G.tiles) {
      if (visSet.has(t.id)) continue;
      const h = Math.abs(Math.sin(t.id * 5.13 + 1.7) * 43758.5) % 1;
      ctx.fillStyle = h < 0.5 ? '#0a1412' : '#0b1614';
      hexPath(t.x, t.y, Rf); ctx.fill();
      ctx.strokeStyle = 'rgba(24,40,34,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.save();
      hexPath(t.x, t.y, Rf - 1); ctx.clip();
      ctx.strokeStyle = 'rgba(150,180,168,0.055)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      const ph = (t.id % 5) * 0.7;
      for (let k = 0; k < 2; k++) {
        const yy = t.y - 9 + k * 15 + Math.sin(t.id + k) * 3;
        ctx.beginPath();
        ctx.moveTo(t.x - 18 + ph, yy);
        ctx.quadraticCurveTo(t.x - 8 + ph, yy - 6, t.x + 2 + ph, yy);
        ctx.quadraticCurveTo(t.x + 12 + ph, yy + 6, t.x + 22 + ph, yy);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(170,190,178,0.16)';
      ctx.font = 'italic 12px "Noto Serif SC","SimSun",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('?', t.x + 13, t.y + 12);
      ctx.restore();
    }
  }

  function drawWorksAndTrait(t) {
    const x = t.x, y = t.y;
    // 堤防 / 圩堤：下缘弧
    if (t.dike > 0 || t.breached) {
      const cond = t.breached ? 0 : clamp(t.dike / 100, 0, 1);
      ctx.save();
      ctx.lineCap = 'round';
      if (t.breached) {
        ctx.strokeStyle = 'rgba(232,96,74,0.85)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(x, y, S.SIZE - 5, 28 * RAD, 152 * RAD); ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(10,18,14,0.55)'; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.arc(x, y, S.SIZE - 5, 30 * RAD, (30 + 120 * cond) * RAD); ctx.stroke();
        ctx.strokeStyle = t.dike >= 70 ? '#ecd08a' : t.dike >= 35 ? '#dcb25e' : '#cf9a4f';
        ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.arc(x, y, S.SIZE - 5, 30 * RAD, (30 + 120 * cond) * RAD); ctx.stroke();
      }
      ctx.restore();
    }
    // 陂塘
    if (t.pond) {
      ctx.save();
      ctx.fillStyle = '#3aa7c8';
      ctx.beginPath(); ctx.ellipse(x + 15, y - 6, 6.2, 4.1, -0.25, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(220,250,255,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(220,250,255,0.75)';
      ctx.beginPath(); ctx.arc(x + 13.2, y - 7.4, 1.1, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // 聚落
    if (t.settle > 0) {
      const sx = x, sy = y - 10;
      ctx.save();
      ctx.shadowColor = 'rgba(240,197,109,0.85)'; ctx.shadowBlur = 9;
      ctx.fillStyle = '#f0c56d';
      if (t.settle === 1) {
        ctx.beginPath(); ctx.arc(sx, sy, 3.6, 0, TAU); ctx.fill();
      } else if (t.settle === 2) {
        ctx.beginPath(); ctx.arc(sx, sy, 5, 0, TAU); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1d2718'; ctx.beginPath(); ctx.arc(sx, sy, 2.1, 0, TAU); ctx.fill();
      } else {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? 8.4 : 3.4, a = i * 45 * RAD - 90 * RAD;
          const px_ = sx + Math.cos(a) * r, py_ = sy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px_, py_); else ctx.lineTo(px_, py_);
        }
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1d2718'; ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, TAU); ctx.fill();
      }
      ctx.restore();
      if (t.settle === 2 || t.settle === 3) {
        ctx.save();
        ctx.strokeStyle = 'rgba(240,197,109,0.75)'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(sx, sy, t.settle === 2 ? 7.2 : 10.2, 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }
    // 决口警示
    if (t.breached) {
      ctx.save();
      ctx.fillStyle = '#d5533d';
      ctx.beginPath(); ctx.arc(x - 13, y - 10, 6.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff3e6'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', x - 13, y - 9.4);
      ctx.restore();
    } else if (t.use === 'polder' && t.dike < 26) {
      ctx.save();
      ctx.strokeStyle = 'rgba(236,170,90,0.85)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x - 13, y - 10, 5.2, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(236,170,90,0.95)'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('危', x - 13, y - 9.4);
      ctx.restore();
    }
    // 文录层：土性徽记
    if (layer === 'survey' && G.regions[t.region].survey >= 1 && t.trait && t.trait !== 'none' && t.terrain !== 'M' && t.terrain !== 'H') {
      const ch = t.trait === 'silt' ? '淤' : t.trait === 'clay' ? '黏' : '泥';
      const col = t.trait === 'silt' ? '#f0c56d' : t.trait === 'clay' ? '#e08a5a' : '#7fd0dd';
      ctx.save();
      ctx.fillStyle = 'rgba(8,16,13,0.82)';
      ctx.beginPath(); ctx.arc(x, y + 2, 8.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.fillStyle = col; ctx.font = '600 10px "Noto Serif SC","SimSun",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ch, x, y + 2.6);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------ 画布事件
  function waterName(t) {
    if (t.terrain !== 'R' && t.terrain !== 'T') return '';
    return (S.RIVER_NAMES && S.RIVER_NAMES[t.river]) || (t.terrain === 'R' ? '长江干流' : '支流河道');
  }

  function showTip(id, cx, cy) {
    const tip = $('#tip');
    if (id < 0 || !G) { tip.style.display = 'none'; return; }
    const t = G.tiles[id];
    const rect = wrap.getBoundingClientRect();
    let html = '';
    if (!S.isVisible(G, t)) {
      html = '<b>云雾未开</b><br><span class="t-sub">此地尚在聚落视野之外。<br>将聚落升格，或走近处「立邑」，方能探明四周。</span>';
    } else if (t.use === 'river') {
      const a0 = S.analyzeTile(G, t);
      html = `<b>${waterName(t)} · 江河水道</b><br><span class="t-sub">${S.REGIONS[t.region].name}　舟楫渔捞 岁入 <b style="font-family:var(--serif)">${f2(a0.y)}</b></span><br><span class="t-risk">水阔流急：不可垦殖、立邑或筑堤，不忧水旱。</span>`;
    } else {
      const a = S.analyzeTile(G, t);
      const rk = riskOf(t);
      const lake = t.lakeId && S.LAKE_CELLS[t.lakeId] ? ' · ' + S.LAKE_CELLS[t.lakeId].name : '';
      if (t.settle > 0 && t.sname) {
        html = `<b>${t.sname}</b> <span class="t-ename">${S.REGIONS[t.region].name} · ${S.TERRAIN_NAMES[t.terrain]}${lake} · ${'ⅠⅡⅢ'.charAt(clamp(t.settle - 1, 0, 2))} 级聚落</span><br><span class="t-sub">${S.USE_NAMES[t.use]}　岁入 <b style="font-family:var(--serif)">${f2(a.y)}</b></span>`;
      } else {
        html = `<b>${S.REGIONS[t.region].name} · ${S.TERRAIN_NAMES[t.terrain]}${lake}</b><br><span class="t-sub">${S.USE_NAMES[t.use]}　岁入 <b style="font-family:var(--serif)">${f2(a.y)}</b></span>`;
      }
      // 荒地不事生产：顺手给出「若垦为…约产几何」的预告（山野、湖荡不可直垦，不预告）
      if (t.use === 'wild' && ['P', 'D', 'E', 'B'].includes(t.terrain)) {
        const pv = S.analyzeTile(G, S.simulateTile(t, 'paddy'));
        html += `<br><span class="t-sub">若垦为水田约 <b style="font-family:var(--serif);color:#d7e6c0">${f2(pv.y)}</b> 粮/岁（潜力 ${f2(pv.pot)}）</span>`;
      } else if (t.use === 'wild' && t.terrain === 'H') {
        const pv = S.analyzeTile(G, S.simulateTile(t, 'dry'));
        html += `<br><span class="t-sub">丘陵不可种稻：若垦为旱地约 <b style="font-family:var(--serif);color:#d7e6c0">${f2(pv.y)}</b> 粮/岁</span>`;
      }
      html += `<br><span class="t-risk">${rk.approx ? '若垦为水田：' : ''}洪 <em>${pct(rk.r.hR)}</em>　涝 <em>${pct(rk.r.hW)}</em>　旱 <em>${pct(rk.r.hD)}</em></span>`;
      if (t.settle === 0 && !S.isOwned(G, t) && S.canAct(G, t, 'found').ok) html += `<br><span class="t-hint">辖域之外：点选后可在此「立邑」（3 力）</span>`;
      else if (S.isOwned(G, t) && t.use === 'wild' && t.terrain === 'M') html += `<br><span class="t-hint">山地不可开垦，可留作林泽渔采（1 力）</span>`;
    }
    tip.innerHTML = html;
    tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = cx - rect.left + 16, y = cy - rect.top + 16;
    if (x + w > rect.width - 8) x = cx - rect.left - w - 14;
    if (y + h > rect.height - 8) y = cy - rect.top - h - 12;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }

  // ------------------------------------------------------------ 缩略图
  function setupMinimap() {
    if (!geo || !G) return;
    const el = $('#minimap');
    if (!el) return;
    // 宽度随 CSS 而定（桌面 176px、窄屏 112px），高度按地图比例算出
    const cw = Math.round(el.getBoundingClientRect().width) || MINI_W;
    const w = cw, h = Math.round(cw * geo.mapH / geo.mapW);
    el.style.height = h + 'px';
    const dpr = 2;
    el.width = w * dpr; el.height = h * dpr;
    const mctx = el.getContext('2d');
    const sc = w / geo.mapW;
    const b = mapBox();
    const off = document.createElement('canvas'); off.width = el.width; off.height = el.height;
    const octx = off.getContext('2d');
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.fillStyle = '#07100d'; octx.fillRect(0, 0, w, h);
    octx.save();
    octx.translate(-b.x0 * sc, -b.y0 * sc); octx.scale(sc, sc);
    for (const t of G.tiles) {
      const water = t.terrain === 'R' || t.terrain === 'T';
      let col;
      if (water) col = WATER_COL[t.terrain];
      else if (t.use === 'wetland' || t.terrain === 'W') col = '#175070';
      else if (t.use === 'wild') col = WILD_COL[t.terrain];
      else if (t.use === 'paddy') col = '#4f8050';
      else if (t.use === 'dry') col = '#8c794c';
      else if (t.use === 'polder') col = '#4a968c';
      else col = '#5c7150';
      octx.fillStyle = col;
      octx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (30 + 60 * i) * RAD;
        const qx = t.x + Math.cos(a) * (S.SIZE - 0.4), qy = t.y + Math.sin(a) * (S.SIZE - 0.4);
        if (i === 0) octx.moveTo(qx, qy); else octx.lineTo(qx, qy);
      }
      octx.closePath(); octx.fill();
    }
    octx.restore();
    mini = { el, ctx: mctx, base: off, w, h, dpr, sc };
    updateMinimap();
  }

  function updateMinimap() {
    if (!mini || !G || !geo || !cam) return;
    const { ctx: m, base, w, h, dpr, sc } = mini;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, w * dpr, h * dpr);
    m.drawImage(base, 0, 0);
    m.setTransform(dpr, 0, 0, dpr, 0, 0);
    const b = mapBox();
    // 未探明之地压暗（迷雾）
    m.fillStyle = 'rgba(5,12,10,0.82)';
    const rr = Math.max(3.4, S.SIZE * sc * 1.05);
    for (const t of G.tiles) {
      if (S.isVisible(G, t)) continue;
      m.beginPath(); m.arc((t.x - b.x0) * sc, (t.y - b.y0) * sc, rr, 0, TAU); m.fill();
    }
    // 聚落金点
    for (const t of G.tiles) {
      if (t.settle <= 0) continue;
      m.fillStyle = '#f0c56d';
      m.beginPath(); m.arc((t.x - b.x0) * sc, (t.y - b.y0) * sc, 2.1, 0, TAU); m.fill();
    }
    // 当前视野框
    const vw = geo.W / cam.zoom, vh = geo.H / cam.zoom;
    const rx = (cam.x - vw / 2 - b.x0) * sc, ry = (cam.y - vh / 2 - b.y0) * sc;
    m.fillStyle = 'rgba(244,212,137,0.07)';
    m.fillRect(rx, ry, vw * sc, vh * sc);
    m.strokeStyle = 'rgba(244,212,137,0.95)'; m.lineWidth = 1.4;
    m.strokeRect(Math.round(rx) + 0.5, Math.round(ry) + 0.5, Math.round(vw * sc), Math.round(vh * sc));
  }

  function minimapJump(e) {
    if (!geo || !G || !mini) return;
    const rect = mini.el.getBoundingClientRect();
    const k = mini.w / rect.width;
    const px_ = (e.clientX - rect.left) * k / mini.sc;
    const py_ = (e.clientY - rect.top) * k / mini.sc;
    const b = mapBox();
    cam.x = b.x0 + px_; cam.y = b.y0 + py_;
    clampCam(cam); draw(); updateMinimap(); scheduleSave();
  }

  // ------------------------------------------------------------ 地图交互：拖动平移、滚轮缩放、悬停、点选
  cvs.addEventListener('pointerdown', e => {
    if (!G || modalOpen || !cam) return;
    try { cvs.setPointerCapture(e.pointerId); } catch (err) {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: cam.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      drag = null;
    }
  });
  cvs.addEventListener('pointermove', e => {
    if (!G || modalOpen || !cam) return;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.zoom * d / pinch.d);
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) {
        drag.moved = true; cvs.classList.add('dragging'); $('#tip').style.display = 'none'; hover = -1;
      }
      if (drag.moved) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY;
        cam.x -= dx / cam.zoom; cam.y -= dy / cam.zoom;
        clampCam(cam); draw(); updateMinimap();
        return;
      }
    }
    const id = tileAt(e.clientX, e.clientY);
    const vis = id >= 0 && S.isVisible(G, G.tiles[id]);
    const hv = vis ? id : -1;
    if (hv !== hover) { hover = hv; draw(); }
    showTip(id, e.clientX, e.clientY);
  });
  function endPointer(e) {
    if (pointers.has(e.pointerId)) pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (e.type === 'pointerup') {
      if (drag && !drag.moved && G && !modalOpen) {
        const id = tileAt(e.clientX, e.clientY);
        if (id >= 0) {
          if (!S.isVisible(G, G.tiles[id])) toast('云雾未开：须在聚落视野之内方可探明', true);
          else {
            sel = id;
            // 窄屏底部抽屉若已收起，点选地片后自动展开
            if (document.body.classList.contains('sheet-min') && window.matchMedia('(max-width: 820px)').matches) document.body.classList.remove('sheet-min');
            renderAll();
          }
        }
      }
      if (drag && drag.moved) scheduleSave();
      if (pointers.size === 0) { drag = null; cvs.classList.remove('dragging'); }
    } else {
      if (drag && drag.moved) scheduleSave();
      drag = null; cvs.classList.remove('dragging');
    }
  }
  cvs.addEventListener('pointerup', endPointer);
  cvs.addEventListener('pointercancel', endPointer);
  cvs.addEventListener('pointerleave', () => {
    if (drag) return;
    hover = -1; $('#tip').style.display = 'none'; if (G) draw();
  });
  cvs.addEventListener('wheel', e => {
    if (!G || modalOpen || !cam) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    const f = Math.exp(-dy * 0.0015);
    zoomAt(e.clientX, e.clientY, cam.zoom * f);
  }, { passive: false });

  // ------------------------------------------------------------ 渲染：HUD 与底栏  // ------------------------------------------------------------ 渲染：HUD 与底栏
  // ------------------------------------------------------------ 顶栏数据提示（悬停 / 键盘聚焦）
  let hudTipKind = null, hudTipEl = null;
  function hudTipHtml(kind) {
    if (!G) return '';
    if (kind === 'pop') {
      const need = G.pop * 0.12;
      const r = lastRatio;
      const rTxt = r === null ? '尚未结算' : Math.round(r * 100) + '%';
      const trend = r === null ? '演进一幕后方见分晓' : (r >= 1 ? '岁入足以养人，户口将随之滋长' : '岁入不足，将现缺口而致饥馑减员');
      return '<h4>人口<em>' + G.pop.toFixed(1) + ' 万口</em></h4>' +
        '<p>每万人每幕需口粮 <b>0.12</b> 粮——这一幕共需约 <b>' + need.toFixed(1) + '</b> 粮。当前余粮率 <b>' + rTxt + '</b>：' + trend + '。</p>' +
        '<p>余粮率 ≥ 100% 时，结算后人口按余粮之丰与口粮上限而增长（地广人稀时增得快，渐近上限则放缓）；余粮不足即按缺口成数饿殍减员。洪水、干旱、蝗蝻、疫病与聚落被毁，都会直接折损户口。</p>' +
        '<p>只计聚落辖域之内的生民。终卷「生民」以此为准：<b>850 万为满分</b>，占综合 40%。</p>';
    }
    if (kind === 'food') {
      const pf = S.projectedFood(G);
      const pr = pf.ratio;
      const pCls = pr >= 1.02 ? 't-ok' : pr >= 0.92 ? 't-warn' : 't-bad';
      let html = '<h4>余粮<em><span class="' + pCls + '">预计 ' + Math.round(pr * 100) + '%</span></em></h4>';
      html += '<p><b>本幕预计</b>：辖域岁入 <b>' + pf.supply.toFixed(1) + '</b> ÷ 口粮之需 <b>' + pf.need.toFixed(1) + '</b> = 余粮率 <b class="' + pCls + '">' + Math.round(pr * 100) + '%</b>。按当前田亩的期望岁入计，未计下笔行动与天时。</p>';
      if (pr < 0.97) html += '<p class="t-bad">按当前田亩，入不敷出约 <b>' + Math.max(0, pf.need - pf.supply).toFixed(1) + '</b> 粮；结算时将现缺口与饥馑减员——可垦田、凿塘，或暂缓还湖、围圩，先补口粮。</p>';
      else html += '<p>' + (pr >= 1.02 ? '仓有余粮，人口将随之增长。' : '勉强自给，余粮无多，遇灾则危。') + '</p>';
      if (lastRatio !== null) {
        const cls = lastRatio >= 1.02 ? 't-ok' : lastRatio >= 0.92 ? 't-warn' : 't-bad';
        const rep0 = lastReport || (G && G.lastReport) || null;
        if (rep0 && rep0.supply != null && rep0.need != null) {
          html += '<p><b>上一幕实收</b>：岁入 <b>' + Number(rep0.supply).toFixed(1) + '</b> ÷ 口粮之需 <b>' + Number(rep0.need).toFixed(1) + '</b> = <b class="' + cls + '">' + Math.round(lastRatio * 100) + '%</b>（已计当幕丰歉、灾伤与蝗蝻）。</p>';
        } else {
          html += '<p><b>上一幕实收</b>：<b class="' + cls + '">' + Math.round(lastRatio * 100) + '%</b>。</p>';
        }
      }
      html += '<p>余粮率 <b>≥100%</b> 人口增长（≥102% 绿、92–102% 黄）；不足 100% 则现缺口，化为饥荒减员（&lt;92% 红）。历年余粮率均值占终卷「永续」的四成半。</p>';
      return html;
    }
    if (kind === 'gp') {
      const ti = Math.min(G.turn, S.TURNS.length - 1);
      const era = S.ERAS[S.eraOf(S.TURN_STARTS[ti])];
      const bonus = G.mods.gpBonus || 0;
      const settleN = S.settleSum(G), surveyN = S.surveySum(G);
      const parts = [];
      parts.push('时代基础 <b>' + era.base + '</b>');
      if (bonus) parts.push('史事屯田 <b>+' + bonus + '</b>');
      parts.push('聚落 ' + Math.min(10, settleN) + ' 级 × 0.35 = <b>' + (0.35 * Math.min(10, settleN)).toFixed(2) + '</b>' + (settleN > 10 ? '（余 ' + (settleN - 10) + ' 级不计）' : ''));
      parts.push('调查 ' + surveyN + ' 级 × 0.2 = <b>' + (0.2 * surveyN).toFixed(2) + '</b>');
      return '<h4>治理力<em>本幕 ' + G.gp + ' / ' + G.gpMax + '</em></h4>' +
        '<p>每幕开始回满、<b>不累积</b>。今幕之额 = ' + parts.join(' + ') + '，取整得 <b>' + G.gpMax + '</b>。</p>' +
        '<p>用途：垦水田/旱地 2 · 林泽渔采 1 · 开凿陂塘 2 · 围圩为田 4 · 筑堤/加固 2 · 升格聚落 2 · 立邑 3 · 退田还湖 1；岁修 2 力、考古调查 1 力（须本区已有聚落）。</p>' +
        '<p>' + (G.ended ? '长卷已终。' : (G.gp === 0 ? '本幕治理力已用尽，可以「演进」了。' : '剩 1 力时不妨去做一次考古调查。')) + '</p>';
    }
    if (kind === 'survey') {
      const sum = S.surveySum(G);
      const pips = G.regions.map(function (r) {
        const hasTown = G.tiles.some(function (t) { return t.region === r.id && t.settle > 0; });
        const dots = [0, 1].map(function (i) { return '<i class="' + (i < r.survey ? 'on' : '') + '"></i>'; }).join('');
        return '<span class="t-pip' + (hasTown ? '' : ' off') + '" title="' + r.name + '">' + r.short + dots + '</span>';
      }).join('');
      const noTown = G.regions.filter(function (r) { return !G.tiles.some(function (t) { return t.region === r.id && t.settle > 0; }); }).map(function (r) { return r.short; });
      return '<h4>调查<em>' + sum + ' / 10 级</em></h4>' +
        '<div class="t-pips">' + pips + '</div>' +
        '<p style="margin-top:7px">五区各两级：<b>一级</b>普查（辨明隐伏土性：淤 +15% 岁入、黏 涝 +20%、泥 旱 −20%；堤防失修 −16%）；<b>二级</b>精查（失修共减 32%）。每级只耗 <b>1 治力</b>，但<b>本区须先有聚落</b>。</p>' +
        (noTown.length ? '<p>尚无聚落、无从调查之区：<b>' + noTown.join('、') + '</b>。</p>' : '') +
        '<p>终卷「文录」占三成：五区皆立邑、皆精查（10 级）方得满分。</p>';
    }
    if (kind === 'goal') {
      return '<h4>游戏目标<em>三十幕 · 六时代</em></h4>' +
        '<p>你以「流域治理者」之眼，在长江中下游 <b>432 格</b>山水上自距今 10,000 年经营至公元 1500 年（<b>30 幕 · 6 个时代</b>）。每幕以有限的<b>治理力</b>垦田、凿塘、围圩、筑堤、立邑、升格与考古调查；<b>只有聚落辖域之内可以开垦，只有聚落视野能揭开迷雾</b>。</p>' +
        '<p><b>终卷计分</b>：综合 = <b>生民 40%</b> + <b>永续 30%</b> + <b>文录 30%</b>。<br>' +
        '· <b>生民</b>：终卷人口，850 万满分；<br>' +
        '· <b>永续</b>：平均余粮 45% + 安危 30%（灾伤人口、决口次数、蓄洪损失）+ 存留湿地 25%（天然湖荡 43 格仅约两成；围湖则减、还田则增，55 格满分）；<br>' +
        '· <b>文录</b>：五区各两级考古调查，10 级满分。</p>' +
        '<p><b>等第</b>：<b>甲 ≥ 82</b> · 乙 ≥ 66 · 丙 ≥ 48 · 丁 &lt; 48（甲需三项俱高，偏废一项难达）。</p>' +
        '<p><b>结局品题</b>（依生民与永续、文录而定，共六种）：<br>' +
        '· 生民足（≥45 分，约 380 万口）而文录疏（&lt;40 分）：<b>富庶水乡 · 史笔未书</b>；<br>' +
        '· 生民足且永续足（≥62 分）：<b>鱼米之乡 · 泽国永续</b>；<br>' +
        '· 生民足而永续不足：<b>圩田帝国 · 水患危城</b>；<br>' +
        '· 生民不足而永续足：<b>泽畔小邦 · 与水共生</b>；<br>' +
        '· 两者俱蹙：<b>淤沙故道 · 长卷残章</b>（生民 &lt; 25 且永续 &lt; 45）；其余为 <b>水乡岁晚 · 半卷长歌</b>。</p>' +
        '<p>第 30 幕结算后长卷终，评出等第与品题，并生成《流域志》备导出留档。</p>';
    }
    return '';
  }
  function placeHudTip() {
    const tip = $('#hudTip');
    if (!tip || !hudTipEl) return;
    tip.classList.add('show');
    const r = hudTipEl.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.left + r.width / 2 - w / 2;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    let y = r.bottom + 10;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 10);
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(y) + 'px';
  }
  function showHudTip(el, kind) {
    if (!G || modalOpen) return;
    const tip = $('#hudTip'); if (!tip) return;
    const html = hudTipHtml(kind);
    if (!html) return;
    hudTipKind = kind; hudTipEl = el;
    tip.classList.toggle('wide', kind === 'goal');
    tip.innerHTML = html;
    placeHudTip();
  }
  function hideHudTip() {
    hudTipKind = null; hudTipEl = null;
    const tip = $('#hudTip'); if (tip) { tip.classList.remove('show', 'wide'); }
  }
  function bindHudTips() {
    document.querySelectorAll('[data-tip]').forEach(function (el) {
      const kind = el.dataset.tip;
      el.addEventListener('mouseenter', function () { showHudTip(el, kind); });
      el.addEventListener('mouseleave', hideHudTip);
      el.addEventListener('focus', function () { showHudTip(el, kind); });
      el.addEventListener('blur', hideHudTip);
      el.addEventListener('click', function () { showHudTip(el, kind); });
    });
  }

  function renderHUD() {
    if (!G) return;
    if (G.ended) {
      $('#hudYear').textContent = '公元 1500 年';
      $('#hudEra').innerHTML = '终卷 · 万古江流<i class="era-link">年表</i>';
    } else {
      const ti = Math.min(G.turn, S.TURNS.length - 1);
      const era = S.ERAS[S.eraOf(S.TURN_STARTS[ti])];
      $('#hudYear').textContent = S.bigYear(ti);
      $('#hudEra').innerHTML = `距今 ${S.TURNS[ti].startBP.toLocaleString('en-US')} 年 · ${era.name} · 第 ${ti + 1}/${S.TURNS.length} 幕<i class="era-link">年表</i>`;
    }
    $('#hudPop').innerHTML = `${G.pop.toFixed(1)}<small>万</small>`;
    const foodEl = $('#hudFood');
    const pfHud = S.projectedFood(G);
    if (G.ended && lastRatio !== null) {
      foodEl.innerHTML = `${Math.round(lastRatio * 100)}<small>%</small>`;
      foodEl.className = lastRatio >= 1.02 ? 'ok' : lastRatio >= 0.92 ? 'warn' : 'bad';
    } else if (pfHud.need > 0) {
      foodEl.innerHTML = `<em class="fore-tag" title="预计余粮率：按当前辖域田亩的期望岁入计">预</em>${Math.round(pfHud.ratio * 100)}<small>%</small>`;
      foodEl.className = pfHud.ratio >= 1.02 ? 'ok' : pfHud.ratio >= 0.92 ? 'warn' : 'bad';
    } else { foodEl.textContent = '—'; foodEl.className = ''; }
    const canSurvey = G.regions.some(r => r.survey < 2 && G.tiles.some(t => t.region === r.id && t.settle > 0));
    $('#hudGp').innerHTML = `${G.gp}<small>/${G.gpMax}</small>` + ((G.gp === 1 && canSurvey && !G.ended) ? '<em class="gp-hint">可调查</em>' : '');
    $('#hudSurvey').innerHTML = `${S.surveySum(G)}<small>/10</small>`;
    $('#btnEnd').disabled = G.ended || modalOpen;
    $('#btnEnd').textContent = G.ended ? '长卷已终' : '演进 · 下一幕 →';
    const last = G.log[G.log.length - 1];
    $('#tickText').textContent = last ? last.text : '—';
    const warnEl = $('#warn');
    if (warnEl) {
      const chips = [];
      const danger = G.tiles.filter(t => t.use === 'polder' && (t.breached || t.dike < 22));
      if (!G.ended && danger.length) {
        const broken = danger.filter(t => t.breached).length;
        chips.push(`<button class="warn-btn" id="warnBtn" title="点击定位到最危急的圩堤">⚠ ${danger.length} 处圩堤告急${broken ? `（${broken} 处决口）` : ''}</button>`);
      }
      if (!G.ended && pfHud.need > 0 && pfHud.ratio < 0.97) {
        chips.push(`<span class="warn-chip" title="按当前辖域田亩的期望岁入计，本幕入不敷出；结算时将现缺口与饥荒减员。可垦田、凿塘，或暂缓围圩、还湖。">⚠ 预计余粮 ${Math.round(pfHud.ratio * 100)}% · 恐闹饥荒</span>`);
      }
      warnEl.innerHTML = chips.join('');
    }
    // 顶栏提示若正展开，随数据刷新
    if (hudTipKind && hudTipEl) {
      const tip = $('#hudTip');
      if (tip) { tip.innerHTML = hudTipHtml(hudTipKind); placeHudTip(); }
    }
  }

  // ------------------------------------------------------------ 渲染：侧栏
  function actBtn(t, id) {
    const A = S.ACTIONS[id];
    const chk = S.canAct(G, t, id);
    const a = S.analyzeTile(G, t);
    let sub = '', tip = A.desc;
    if (chk.ok) {
      const p = S.previewAct(G, t, id);
      const d = p.y - a.y;
      if (id === 'dike') {
        const nd = S.simulateTile(t, 'dike').dike;
        sub = `<span class="sub ${p.mit > a.mit + 0.001 ? 'up' : ''}">堤 ${Math.round(nd)} · 御洪 −${Math.round(p.mit * 100)}%${Math.round((p.hR - a.hR) * 100) < 0 ? '（洪险 −' + Math.round((a.hR - p.hR) * 100) + ' 点）' : ''}</span>`;
      }
      else if (id === 'polder' || id === 'restore') {
        const before = S.storageOf({ tiles: [t] });
        const after = S.storageOf({ tiles: [S.simulateTile(t, id)] });
        const dAmp = S.FLOOD_AMP_K * (after - before) * (G.mods.storageWeight || 1);
        const yTxt = Math.abs(d) >= 0.005 ? `岁入 ${f2(p.y)}（${d > 0 ? '+' : ''}${d.toFixed(2)}）` : '岁入不变';
        const sTxt = Math.abs(dAmp) >= 0.0005 ? ` · 洪放大 ${dAmp >= 0 ? '+' : '−'}${(Math.abs(dAmp) * 100).toFixed(1)}%` : '';
        sub = `<span class="sub ${d < 0 ? 'down' : ''}">${yTxt}${sTxt}</span>`;
      }
      else if (Math.abs(d) >= 0.005) sub = `<span class="sub ${d > 0 ? 'up' : 'down'}">岁入 ${f2(p.y)}（${d > 0 ? '+' : ''}${d.toFixed(2)}）</span>`;
      else sub = `<span class="sub">岁入不变</span>`;
      tip += `\n\n若行此策 → 岁入 ${f2(p.y)}（现 ${f2(a.y)}）；洪 ${pct(p.hR)} · 涝 ${pct(p.hW)} · 旱 ${pct(p.hD)}`;
    } else {
      sub = `<span class="sub">${chk.reason}</span>`;
      tip += `\n\n不可行：${chk.reason}`;
    }
    return `<button class="act" data-act="${id}" ${chk.ok ? '' : 'disabled'} title="${tip}">
      <span class="ico">${A.icon}</span>
      <span class="txt"><span class="lab">${A.label}</span>${sub}</span>
      <span class="cost">${S.costOf(G, id)} 力</span>
    </button>`;
  }

  function pipsHtml(lv, max) {
    let s = '<span class="pips">';
    for (let i = 0; i < max; i++) s += `<i class="${i < lv ? 'on' : ''}"></i>`;
    return s + '</span>';
  }

  function regActBtn(regId, id) {
    const A = S.REGION_ACTIONS[id];
    const c = S.canRegionAct(G, regId, id);
    const tip = `${A.desc}${c.ok ? '' : '\n不可行：' + c.reason}`;
    // 可行时直接写收益：岁修后堤均多少、堵几处决口；调查后堤耗减多少、文录 +1
    let small = c.reason, cls = '';
    if (c.ok) {
      cls = ' class="rb-hint"';
      if (id === 'maintain') {
        const ds = G.tiles.filter(t => t.region === regId && (t.dike > 0 || t.breached));
        const br = ds.filter(t => t.breached).length;
        const avg0 = ds.reduce((a, t) => a + t.dike, 0) / ds.length;
        const avg1 = ds.reduce((a, t) => a + (t.breached ? Math.max(t.dike, 42) : Math.min(100, t.dike + 26)), 0) / ds.length;
        small = `堤均 ${Math.round(avg0)} → ${Math.round(avg1)}${br ? ` · 堵复 ${br} 处决口` : ''}`;
      } else {
        const lv = G.regions[regId].survey;
        small = lv === 0 ? '辨土性 · 堤耗 −16% · 文录 +1' : '精查 · 堤耗 −16%（共 −32%）· 文录 +1';
      }
    }
    return `<button class="regbtn" data-regact="${id}" data-reg="${regId}" ${c.ok ? '' : 'disabled'} title="${tip}"><b>${A.label} · ${A.cost} 力</b><small${c.ok ? cls : ''}>${small}</small></button>`;
  }

  function buildTileSide(t) {
    const a = S.analyzeTile(G, t);
    const owned = S.isOwned(G, t);
    const isRiver = t.use === 'river';
    const reg = G.regions[t.region];
    const regDef = S.REGIONS[t.region];
    const known = reg.survey >= 1;
    const lake = t.lakeId && S.LAKE_CELLS[t.lakeId] ? `<i></i>${S.LAKE_CELLS[t.lakeId].name}` : '';
    const rk = riskOf(t);
    const r = rk.r;
    // 堤防的御洪之效，直接写明（堤 X · 御洪 −Y%）
    let dikeLine = '';
    if (!isRiver && !rk.approx) {
      if (t.breached) dikeLine = `<div class="dike-line bad">决口未堵 · 堤防失效：须「筑堤」堵口，或于本区「岁修」复堤</div>`;
      else if (t.dike > 0) dikeLine = `<div class="dike-line">堤防 ${Math.round(t.dike)} · 御洪 −${Math.round(a.mit * 100)}%${t.dike < 30 ? ' · 将溃，宜岁修' : ''}</div>`;
      else if (t.terrain !== 'M' && t.terrain !== 'H' && (t.proxRiver + t.proxLake > 0.16 || t.elev < 50)) dikeLine = `<div class="dike-line dim">未筑堤防 · 筑堤（2 力）至 55，可御洪 −44%</div>`;
    }
    // 蓄洪反馈：此格若围圩 / 还湖，全流域蓄洪与洪水放大如何变（跨期反馈一眼可见）
    let storageLine = '';
    if (!isRiver) {
      const wgt = G.mods.storageWeight || 1;
      const storNow = S.storageOf(G);
      const ampNow = 1 + S.FLOOD_AMP_K * storNow * wgt;
      const sOf = tile => S.storageOf({ tiles: [tile] });
      const ampTxt = d => (d >= 0 ? '+' : '−') + (Math.abs(d) * 100).toFixed(1) + '%';
      if (t.use === 'polder') {
        storageLine = `<div class="storage-line">此圩占蓄洪 <b>${sOf(t).toFixed(1)}</b>（全流域 ${storNow.toFixed(1)}）→ 洪水放大 ×${ampNow.toFixed(2)}</div>`;
      } else {
        const before = sOf(t);
        if (S.canAct(G, t, 'polder').ok) {
          const d = sOf(S.simulateTile(t, 'polder')) - before;
          if (d > 0.01) {
            const dAmp = S.FLOOD_AMP_K * d * wgt;
            storageLine = `<div class="storage-line">若在此围圩：蓄洪 <b>+${d.toFixed(1)}</b> → 全流域洪水放大 <b>${ampTxt(dAmp)}</b>（×${ampNow.toFixed(2)} → ×${(ampNow + dAmp).toFixed(2)}）</div>`;
          }
        } else if (S.canAct(G, t, 'restore').ok) {
          const d = sOf(S.simulateTile(t, 'restore')) - before;
          if (d < -0.01) {
            const dAmp = S.FLOOD_AMP_K * d * wgt;
            storageLine = `<div class="storage-line good">若退田还湖：蓄洪 <b>${d.toFixed(1)}</b> → 全流域洪水放大 <b>${ampTxt(dAmp)}</b>（×${ampNow.toFixed(2)} → ×${(ampNow + dAmp).toFixed(2)}）</div>`;
          }
        }
      }
      if (!storageLine && ['D', 'B', 'E', 'W', 'P'].includes(t.terrain)) {
        storageLine = `<div class="storage-line dim">全流域蓄洪 ${storNow.toFixed(1)} → 洪水放大 ×${ampNow.toFixed(2)}（每围一圩则增，还湖则减）</div>`;
      }
    }
    const riskRows = isRiver ? `
      <div class="sec">
        <div class="sec-h">江 河 水 道</div>
        <div class="risk-note">水阔流急，不可垦殖、立邑或筑堤；舟楫渔捞自有微利，不忧水旱。江之利与江之患，皆在其滨的河滩地上。</div>
      </div>` : `
      <div class="sec">
        <div class="sec-h">${rk.approx ? '若 垦 为 水 田 · 三 险' : '岁 入 与 三 险'}</div>
        <div class="risk"><span class="rk">洪</span><div class="bar"><i style="width:${clamp(r.hR * 100, 0, 100)}%;background:#6b9fd8"></i></div><em>${pct(r.hR)}</em></div>
        <div class="risk"><span class="rk">涝</span><div class="bar"><i style="width:${clamp(r.hW * 100, 0, 100)}%;background:#49a7a8"></i></div><em>${pct(r.hW)}</em></div>
        <div class="risk"><span class="rk">旱</span><div class="bar"><i style="width:${clamp(r.hD * 100, 0, 100)}%;background:#d6a04c"></i></div><em>${pct(r.hD)}</em></div>
        <div class="risk-note">${rk.approx
          ? (t.use === 'wetland'
            ? '湖沼湿地：渔捞莲藕之利，不忧水旱，且为流域蓄洪之所。上面三险为「若垦为水田」之估算。'
            : (t.terrain === 'B'
              ? '河滩地：新淤沃土，最宜稻作；然地势低、紧邻河道，洪险为诸地形之最，旱损几可忽略。上面三险为「若垦为水田」之估算。'
              : '荒芜之地：草木蒙茸。上面三险为「若垦为水田」之估算；可垦为水田、旱地，或留作渔采。'))
          : `岁入 = 潜力 ${f2(a.pot)} ×（1 − 常年损减 ${pct(a.h)}）。已计入堤防之护；流域蓄洪 ${a.storage.toFixed(1)}，洪水放大 ×${a.floodAmp.toFixed(2)}。`}</div>
        ${dikeLine}${storageLine}
      </div>`;
    const snameShown = t.settle > 0 && !!t.sname;
    const chips = [];
    chips.push(`<span class="chip">${isRiver ? waterName(t) : S.TERRAIN_NAMES[t.terrain]}</span>`);
    if (!isRiver) chips.push(owned ? '<span class="chip gold">聚落辖域</span>' : '<span class="chip blue">辖域之外</span>');
    if (t.settle > 0 && !(t.sname && snameShown)) chips.push(`<span class="chip gold">聚落 ${'ⅠⅡⅢ'.charAt(clamp(t.settle - 1, 0, 2))} 级</span>`);
    if (t.pond) chips.push('<span class="chip blue">陂塘</span>');
    if (t.dike > 0) chips.push(`<span class="chip gold">堤防 ${Math.round(t.dike)}</span>`);
    if (t.breached) chips.push('<span class="chip red">决口待堵</span>');
    if (t.expanded) chips.push('<span class="chip blue">新没入湖</span>');

    const traitHtml = isRiver
      ? '大江奔流，无土性可辨。'
      : (known
        ? `<b>${S.TRAIT_NAMES[t.trait]}</b>　${S.TRAIT_DESC[t.trait]}`
        : (reg.survey === 0 ? '未明。此区开展「考古调查」一级后，可辨明隐伏土性。' : '此间无殊异。'));

    const regBtns = ['maintain', 'survey'].map(id => regActBtn(t.region, id)).join('');
    const regOwned = G.tiles.filter(x => x.region === t.region && S.isOwned(G, x)).length;
    const regSettled = G.tiles.some(x => x.region === t.region && x.settle > 0);

    let actHtml;
    if (isRiver) {
      actHtml = `<div class="sec">
        <div class="sec-h">行 动</div>
        <div class="risk-note">江河水道不设垦殖、水利与聚落之策；舟楫渔捞之利已自计入岁入。</div>
      </div>`;
    } else if (!owned) {
      actHtml = `<div class="sec">
        <div class="sec-h">立 邑 · 开 拓</div>
        <div class="trait-box" style="border-color:rgba(217,164,65,.5);margin-bottom:8px">此处尚在聚落辖域之外，只可择地立邑。新邑（一级）四周一格随即可垦，两格之内随即可见。</div>
        <div class="act-grid">${actBtn(t, 'found')}</div>
      </div>`;
    } else {
      const ids = ['paddy', 'dry', 'forage', 'pond', 'polder', 'dike', 'restore'];
      if (t.settle > 0) ids.push('settle');
      actHtml = `<div class="sec">
        <div class="sec-h">行 动 · 耗 治 理 力</div>
        <div class="act-grid">${ids.map(id => actBtn(t, id)).join('')}</div>
      </div>`;
    }

    return `
      <div class="tile-head">
        <div>
          <div class="tile-loc">${regDef.name}${isRiver ? ' · ' + waterName(t) : lake}</div>
          <div class="tile-title">${t.settle > 0 && t.sname ? t.sname : S.USE_NAMES[t.use]}</div>
          ${t.settle > 0 && t.sname ? `<div class="tile-sub">${S.USE_NAMES[t.use]} · 聚落 ${'ⅠⅡⅢ'.charAt(clamp(t.settle - 1, 0, 2))} 级</div>` : ''}
        </div>
        <button class="x-btn" data-unselect title="返回流域总览">✕</button>
      </div>
      <div class="yield-line"><span class="yv">${f2(a.y)}</span><span class="yp">${isRiver ? '渔利 / 岁' : `粮 / 岁　潜力 ${f2(a.pot)}`}</span></div>
      <div class="chips">${chips.join('')}</div>
      ${riskRows}
      <div class="sec">
        <div class="sec-h">隐 伏 土 性</div>
        <div class="trait-box">${traitHtml}</div>
      </div>
      ${actHtml}
      <div class="reg-box">
        <div class="reg-title"><b>${regDef.name}</b><span style="font-size:11px;color:var(--muted)">${regSettled ? '辖域 ' + regOwned + ' 格 · ' : ''}调查 ${pipsHtml(reg.survey, 2)}</span></div>
        <div class="reg-actions">${regBtns}</div>
      </div>`;
  }

  // 本卷之政：起源之利、历次史事抉择、江湖形势（洪险修正）与仍在生效的短期庇佑
  function policyHtml() {
    if (!G) return '';
    const evs = ((G.metrics && G.metrics.events) || []);
    const rows = [];
    rows.push(`<div class="pb-row"><b>起源</b><span>${G.origin.name} · ${G.origin.bonus}</span></div>`);
    evs.forEach((e, i) => { const tt = e.title.replace(/？$/, ''); rows.push(`<button type="button" class="pb-row pb-ev" data-echo="${i}" title="点开看当时的选择与回响"><b>${tt}</b><span>${e.label === tt ? '已行此策' : e.label}</span><i class="pb-arr">›</i></button>`); });
    const fr = G.floodReg || [1, 1, 1, 1, 1];
    const mods = [];
    for (let r = 0; r < 5; r++) if (Math.abs(fr[r] - 1) > 0.005) mods.push(`${S.REGIONS[r].short} ×${fr[r].toFixed(2)}`);
    if (mods.length) rows.push(`<div class="pb-row pb-flood"><b>江湖形势</b><span>洪险修正：${mods.join(' · ')}</span></div>`);
    const b = G.buffs || {};
    const bl = [];
    if (b.paddyShield > 0) bl.push(`水田抗旱（旱损 −50%）余 ${b.paddyShield} 幕`);
    if (b.forage > 0) bl.push(`渔采 +30% 余 ${b.forage} 幕`);
    if (b.mortShield > 0) bl.push(`灾伤减半 余 ${b.mortShield} 幕`);
    if (bl.length) rows.push(`<div class="pb-row pb-buff"><b>在效</b><span>${bl.join(' · ')}</span></div>`);
    if (!evs.length && !mods.length && !bl.length) rows.splice(1, 0, '<div class="pb-row pb-dim"><span>尚未逢史事抉择。</span></div>');
    return `<div class="policy-box"><div class="pb-h">本 卷 之 政</div>${rows.join('')}</div>`;
  }

  // 抉择回响：点「本卷之政」里的某条史事，回看当时的选择、效果与结果句
  function showEventEcho(idx) {
    const ev = ((G && G.metrics && G.metrics.events) || [])[idx];
    if (!ev) return;
    const turn = (typeof ev.t === 'number') ? ev.t : null;
    openModal(`
      <div class="modal echo">
        <div class="m-kicker">抉 择 回 响${turn != null ? ` · 第 ${turn + 1} / ${S.TURNS.length} 幕` : ''}</div>
        <h2 class="m-title">${ev.title}</h2>
        ${turn != null ? `<div class="echo-year">${S.yearLine(turn)} · ${S.ERAS[S.eraOf(S.TURN_STARTS[turn])].name}</div>` : ''}
        <div class="echo-what"><i>当 时 所 择</i><b>${ev.label}</b>${ev.effect ? `<span>${ev.effect}</span>` : ''}</div>
        ${ev.msg ? `<p class="m-body">${ev.msg}</p>` : ''}
        <div class="m-actions"><button class="btn-ghost2" id="echoClose">关闭</button></div>
      </div>`);
    $('#echoClose').addEventListener('click', closeModal);
  }

  function buildOverviewSide() {
    const stats = S.regionStats(G);
    const rows = stats.map(s => {
      const r = G.regions[s.id];
      const btns = ['maintain', 'survey'].map(id => regActBtn(s.id, id)).join('');
      return `<div class="reg-row">
        <div class="reg-row-top"><b>${S.REGIONS[s.id].name}</b><span class="lvl">调查 ${pipsHtml(r.survey, 2)}</span></div>
        <div class="reg-row-meta">${s.settled ? `辖域 ${s.owned} 格 · 田 ${s.farmed} 处 · 岁入 ${s.yield.toFixed(1)} · 人口约 ${s.pop.toFixed(0)} 万 · ${s.dikes ? '堤均 ' + Math.round(s.dikeCond) : '尚无堤堰'}` : '未详 · 此区尚无聚落。入其境立邑，方能探明。'}</div>
        <div class="reg-row-acts">${btns}</div>
      </div>`;
    }).join('');
    return `
      <div class="side-kicker">流 域 总 览</div>
      <div class="overview-intro">点选已探明的地片，可查看其岁入、三险与可行之策。未选地片时，可在此督导各区「岁修」与「考古调查」（调查须本区已有聚落）。</div>
      ${nextTurnPreview()}
      ${policyHtml()}
      <div class="sec"><div class="sec-h">五 区 大 势</div>${rows}</div>
      <div class="tips">
        <b>治理要诀</b><br>
        · 全图 18×24 共 432 格：长江干流 35 格，另有汉水、沅水、资水、湘江、修水、赣江、抚河、信江、青弋江、吴淞江十条支流各占格子。水道不可垦殖，只收舟楫渔捞之利；两岸河滩地最宜稻作，而洪险为诸地形之最。<br>
        · 地图可<em>拖动平移</em>、<em>滚轮缩放</em>（或键盘 + / − / 0）；点右下缩略图可跳转视角，「全」字按钮看全图。<br>
        · 聚落为根本：一级辖其周围 1 格（可开垦）、视野 2 格；二级辖 2 格、视野 3 格；三级辖 3 格、视野 4 格。辖域之外不可开垦。<br>
        · 欲拓土：在视野内、辖域外的荒地或田亩上「立邑建聚落」（3 力），或把旧邑「升格」（2 力）；邑之四周随之而明。<br>
        · 水田喜水亦畏水：近河湖则丰，遇洪涝则损；离水远者须凿陂塘方能保收。<br>
        · 每围一圩，蓄洪之水便少一分，洪水为之增高；堤防每岁失修，低至十五即溃，决口之圩一岁不堵便废弃为芦荡。<br>
        · 「考古调查」只耗 1 力，但须本区已有聚落；五区皆有邑、皆精查，文录方得满分。<br>
        · 「退田还湖」耗 1 力：天然湖荡 43 格仅约两成湿地之评，还湖成泽可添存留湿地、并减蓄洪损失——55 格方得满分。<br>
        · 聚落共前 10 级每级 +0.35 治力（至多 +3.5）；此后铺邑再多，治力亦不再增，只增田租 5% 与辖域。<br>
        · 洪水毁邑：聚落可能降级；若最后一处邑亦毁，遗民会在最高亢的已耕之地上结茅重建，不至无从措手。
      </div>`;
  }

  // 开局头三幕的「起步三事」清单：垦一块田 → 做一次调查 → 演进到下一幕
  // 完成一项勾一项；三项皆成、或过了第 3 幕、或手动收起，即不再显示。
  function firstStepsHtml() {
    if (!G || G.ended || G.turn >= 3 || firstStepsHidden) return '';
    const didFarm = (G.log || []).some(l => l.kind === 'act' && /垦为(水田|旱地)/.test(l.text));
    const didSurvey = S.surveySum(G) >= 1;
    const didAdvance = G.turn >= 1;
    if (didFarm && didSurvey && didAdvance) return '';
    const items = [
      [didFarm, '在邑郊选一块地，点「垦为水田」或「垦为旱地」（2 力）'],
      [didSurvey, '治理力只剩 1 时，做一次「考古调查」（1 力）'],
      [didAdvance, '点底栏「演进 · 下一幕」结算，进入下一幕（或按 Enter）']
    ];
    const rows = items.map((it, i) => `<div class="fs-item${it[0] ? ' done' : ''}"><i>${it[0] ? '✓' : i + 1}</i><span>${it[1]}</span></div>`).join('');
    const left = items.filter(it => !it[0]).length;
    return `<div class="first-steps">
      <div class="fs-head"><b>起步三事</b><span>余 ${left} 件 · 头三幕有效</span><button class="fs-hide" type="button" data-fshide title="收起这张清单">收起</button></div>
      ${rows}
    </div>`;
  }

  let sideShownSel = -2;
  function renderSide() {
    const side = $('#side');
    if (!G) { side.innerHTML = ''; sideShownSel = -2; return; }
    // 同一地片（如刚做完一次行动）保留滚动位置；换选另一地片则回到面板顶部，免得抬头不见其名
    const keepScroll = sideShownSel === sel ? side.scrollTop : 0;
    const undoParts = [];
    if (undoStack.length) undoParts.push(`<button data-undo title="撤销上一笔行动（Ctrl+Z）">↶ 撤销上一步</button><span>${undoStack[undoStack.length - 1].label}</span>`);
    if (lastTurnSnap && !G.ended) undoParts.push('<button data-turnundo title="回到上一幕结算之前，重新安排上一幕">↶ 回退上幕</button>');
    const undoHtml = (!G.ended && undoParts.length) ? `<div class="undo-bar">${undoParts.join('')}</div>` : '';
    const min = document.body.classList.contains('sheet-min');
    const handle = `<button id="sideHandle" type="button" title="展开 / 收起地片面版"><i></i><span>${min ? '展开地片与行动 ▴' : '收起地片面版 ▾'}</span></button>`;
    side.innerHTML = handle + '<div class="side-body">' + firstStepsHtml() + undoHtml + ((sel < 0 || !G.tiles[sel]) ? buildOverviewSide() : buildTileSide(G.tiles[sel])) + '</div>';
    side.scrollTop = keepScroll;
    sideShownSel = sel;
  }

  // 聚落被毁 / 湖区变迁后，原选中的地片可能已落回迷雾：此时回到总览，不再显示旧地情
  function ensureSelValid() {
    if (G && sel >= 0 && (!G.tiles[sel] || !S.isVisible(G, G.tiles[sel]))) sel = -1;
  }

  function renderAll() {
    ensureSelValid();
    renderHUD();
    renderSide();
    if (G) renderLegend();
    draw();
    saveNow();
  }

  // ------------------------------------------------------------ 提示
  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 2400);
  }

  // ------------------------------------------------------------ 行动
  function snapshotUndo(label) {
    if (!G) return;
    undoStack.push({ state: S.serialize(G), sel, lastRatio, label });
    if (undoStack.length > 8) undoStack.shift();
  }
  // 行动即时反馈：地格金色脉动圈 + 飘字（岁入增减或所成之事）
  function addPulse(tile, color, k) {
    if (!tile) return;
    fx.push({ id: tile.id, k: k || 0.9, color: color || 'rgba(244,212,137,A)', t0: performance.now(), ring: true });
    startFxLoop();
  }
  function addFloater(tile, text, color, big) {
    if (!tile) return;
    floaters.push({ x: tile.x, y: tile.y - 6, text, color: color || '#f0c76d', t0: performance.now(), big: !!big });
    if (floaters.length > 6) floaters.shift();
    startFxLoop();
  }
  function doAct(id) {
    if (!G || sel < 0) return;
    const tile = G.tiles[sel];
    const a0 = S.analyzeTile(G, tile);
    const wasBreached = !!tile.breached;
    snapshotUndo(`「${S.ACTIONS[id].label}」· ${S.tileLabel(tile)}`);
    const res = S.act(G, tile, id);
    if (!res.ok) { undoStack.pop(); toast(res.msg, true); return; }
    lastTurnSnap = null;
    const a1 = S.analyzeTile(G, tile);
    const d = a1.y - a0.y;
    let ftext = '', fcol = '#f0c76d';
    if (id === 'paddy' || id === 'dry' || id === 'forage' || id === 'polder' || id === 'restore') {
      ftext = Math.abs(d) >= 0.005 ? `岁入 ${d > 0 ? '+' : ''}${d.toFixed(2)}` : '岁入不变';
      if (d < -0.005) fcol = '#e7a58f';
    } else if (id === 'dike') ftext = wasBreached ? '堵口复堤' : `堤防 ${Math.round(tile.dike)}`;
    else if (id === 'pond') ftext = '陂塘已成';
    else if (id === 'settle') ftext = `升格 ${'ⅠⅡⅢ'.charAt(clamp(tile.settle - 1, 0, 2))} 级`;
    else if (id === 'found') ftext = `立邑 · ${tile.sname || '新邑'}`;
    addPulse(tile, fcol === '#f0c76d' ? 'rgba(244,212,137,A)' : 'rgba(224,122,95,A)', 0.95);
    addFloater(tile, ftext, fcol, true);
    sfx(id === 'restore' ? 'low' : 'act');
    toast(res.msg);
    renderAll();
  }
  function doRegAct(reg, id) {
    if (!G) return;
    snapshotUndo(`「${S.REGION_ACTIONS[id].label}」· ${S.REGIONS[reg].name}`);
    // 岁修前先记下本区各堤旧状，事成后逐处飘出新的堤高 / 「堵口复堤」
    const pre = id === 'maintain'
      ? G.tiles.filter(t => t.region === reg && (t.dike > 0 || t.breached)).map(t => ({ t: t, dike: t.dike, breached: !!t.breached }))
      : [];
    const res = S.regionAct(G, reg, id);
    if (!res.ok) { undoStack.pop(); toast(res.msg, true); return; }
    lastTurnSnap = null;
    const towns = G.tiles.filter(t => t.region === reg && t.settle > 0);
    if (id === 'survey') {
      const label = `调查 ${'ⅠⅡ'.charAt(clamp(G.regions[reg].survey - 1, 0, 1))} 级 · 文录 +1`;
      if (towns.length) {
        addFloater(towns[0], label, '#f0c76d', true);
        towns.forEach((t, i) => addPulse(t, 'rgba(244,212,137,A)', i === 0 ? 0.9 : 0.6));
      }
    } else {
      let n = 0, fixed = 0;
      for (const b of pre) {
        const t = b.t;
        if (b.breached) {
          if (!t.breached) { fixed++; n++; addFloater(t, '堵口复堤', '#f0c76d', false); addPulse(t, 'rgba(244,212,137,A)', 0.9); }
        } else if (t.dike > b.dike + 0.5) {
          n++; addFloater(t, `堤 ${Math.round(t.dike)}`, '#f0c76d', false); addPulse(t, 'rgba(244,212,137,A)', 0.8);
        }
      }
      if (!n && towns.length) addFloater(towns[0], '岁修 · 已完成', '#f0c76d', true);
    }
    sfx('act');
    toast(res.msg);
    renderAll();
  }
  function doUndo() {
    if (!G || !undoStack.length || modalOpen) return;
    const snap = undoStack.pop();
    const st = S.deserialize(snap.state);
    if (!st) { toast('撤销失败', true); return; }
    G = st; sel = snap.sel; lastRatio = snap.lastRatio; hover = -1; fx = []; floaters = [];
    toast(`已撤销：${snap.label}`);
    renderAll();
  }
  // 回退上幕：回到上一次结算之前（连随机数状态一并复原；仅在本幕尚未行动前可用）
  function doTurnUndo() {
    if (!G || !lastTurnSnap) return;
    const snap = lastTurnSnap;
    const st = S.deserialize(snap.state);
    if (!st) { toast('回退失败', true); return; }
    // 若刚从终卷回退：把刚才记下的那一笔「历代长卷」撤去
    if (lastRecordSig) {
      const rr = loadRecords();
      if (rr.length && rr[rr.length - 1].sig === lastRecordSig) { rr.pop(); saveRecords(rr); }
      lastRecordSig = null;
    }
    lastTurnSnap = null; lastReport = null; lastFinal = null;
    G = st;
    sel = (snap.sel != null && G.tiles[snap.sel]) ? snap.sel : -1;
    lastRatio = (snap.lastRatio === undefined ? null : snap.lastRatio);
    undoStack = (snap.undoStack || []).slice();
    hover = -1; fx = []; floaters = [];
    if (modalOpen) { modalOpen = false; $('#modalRoot').className = ''; $('#modalRoot').innerHTML = ''; }
    renderAll();
    toast(`已回退至第 ${Math.min(G.turn + 1, S.TURNS.length)} 幕`);
  }

  $('#side').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'sideHandle') { document.body.classList.toggle('sheet-min'); renderSide(); return; }
    if (b.dataset.echo !== undefined) { showEventEcho(+b.dataset.echo); return; }
    if (b.dataset.fshide !== undefined) { firstStepsHidden = true; renderSide(); return; }
    if (b.dataset.undo !== undefined) { doUndo(); return; }
    if (b.dataset.turnundo !== undefined) { doTurnUndo(); return; }
    if (b.dataset.act) { doAct(b.dataset.act); return; }
    if (b.dataset.regact) { doRegAct(+b.dataset.reg, b.dataset.regact); return; }
    if (b.dataset.unselect !== undefined) { sel = -1; renderAll(); }
  });

  // ------------------------------------------------------------ 图层栏
  const LAYERS = [
    { id: 'terrain', name: '地貌' },
    { id: 'flood', name: '水险' },
    { id: 'survey', name: '文录' },
    { id: 'mod', name: '圩迹' }
  ];
  function setLayer(id) {
    if (!LAYERS.some(l => l.id === id)) return;
    layer = id;
    document.querySelectorAll('.layer-btn').forEach(x => x.classList.toggle('on', x.dataset.layer === layer));
    renderLegend(); draw();
  }
  function buildLayerBar() {
    $('#layerBar').innerHTML = LAYERS.map(l => `<button class="layer-btn ${l.id === layer ? 'on' : ''}" data-layer="${l.id}">${l.name}</button>`).join('');
    $('#layerBar').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      setLayer(b.dataset.layer);
    });
  }
  // 图例收展状态：记在 localStorage，跨卷、跨刷新保留
  let legendCollapsed = false;
  try { legendCollapsed = localStorage.getItem('zeguo.changjuan.legend.v1') === '1'; } catch (e) { /* 忽略隐私模式 */ }
  function toggleLegend() {
    legendCollapsed = !legendCollapsed;
    try { localStorage.setItem('zeguo.changjuan.legend.v1', legendCollapsed ? '1' : '0'); } catch (e) { /* 忽略 */ }
    renderLegend();
  }
  function renderLegend() {
    const el = $('#legend');
    if (!el) return;
    el.classList.toggle('collapsed', legendCollapsed);
    const head = `<button class="lg-toggle" id="lgToggle" type="button" aria-expanded="${legendCollapsed ? 'false' : 'true'}" title="${legendCollapsed ? '展开图例' : '收起图例'}"><span>图例</span><i class="lg-caret">${legendCollapsed ? '▸' : '▾'}</i></button>`;
    let body = '';
    if (layer === 'terrain') {
      body = `<div class="lg-row">
        <span class="sw"><i style="background:#56854f"></i>水田</span>
        <span class="sw"><i style="background:#8c794c"></i>旱地</span>
        <span class="sw"><i style="background:#4a968c"></i>圩田</span>
        <span class="sw"><i style="background:#5c7150"></i>渔采</span>
        <span class="sw"><i style="background:#1a4f66"></i>江河水道</span>
        <span class="sw"><i style="background:#17485a"></i>湖沼</span>
        <span class="sw"><i style="background:#5a5a40"></i>河滩地</span>
        <span class="sw"><i style="background:#2b3731"></i>山野</span>
      </div><div class="lg-note">长江干流与十条支流各占一格；两岸<b>河滩地</b>最宜稻作而洪险最高。金弧为堤、蓝点陂塘、金徽聚落；红「!」决口、橙「危」将溃；<b>金线以内为聚落辖域</b>。</div>`;
    } else if (layer === 'flood') {
      const stor = G ? S.storageOf(G) : 0;
      const amp = 1 + S.FLOOD_AMP_K * stor * (G ? G.mods.storageWeight : 1);
      const cur = (G && stor > 0.01) ? `当前蓄洪损失 <b>${stor.toFixed(1)}</b>，洪水放大 <b>×${amp.toFixed(2)}</b>——围圩愈多，此数愈高。` : '';
      body = `<div class="lg-haz">
        <div class="lg-haz-head"><span>常年损减（洪 + 涝 + 旱）</span><span>0 → 50%+</span></div>
        <span class="grad haz-grad" style="background:${gradCss(HAZ_STOPS)}"></span>
        <div class="lg-ticks"><span>0</span><span>10%</span><span>20%</span><span>30%</span><span>40%</span><span>50%+</span></div>
        <div class="lg-note">色带拉伸至 <b>0–50%</b>：五成以上一律深红。${cur}水险已计入堤防（堤 55 御洪 −44%，堤 100 御洪 −80%）；荒地、湿地与河滩按「若垦为水田」估算，江河水道为水色。</div>
      </div>`;
    } else if (layer === 'mod') {
      body = `<div class="lg-row"><span>改造强度</span><span class="grad" style="background:${gradCss(MOD_STOPS)}"></span><span>原野 → 圩田</span></div>
        <div class="lg-note">人类改造之迹：田亩、堤防、陂塘、聚落与圩田层层累加。改造愈深，人与水之牵绊愈紧。</div>`;
    } else {
      body = `<div class="lg-row"><span class="sw"><i style="background:#1a2c2a"></i>未查</span><span class="sw"><i style="background:#2f5e54"></i>普查</span><span class="sw"><i style="background:#6aa894"></i>精查</span><span class="sw"><i style="background:#0a1410;border-color:#f0c56d"></i>淤 黏 泥</span></div>
        <div class="lg-note">「考古调查」一级可辨隐伏土性：<em>淤</em> 古河道淤沙（+15% 岁入）、<em>黏</em> 黏重低洼（涝 +20%）、<em>泥</em> 泥炭洼地（旱 −20%），并各减堤防失修 16%（两级共 32%）。</div>`;
    }
    el.innerHTML = head + `<div class="lg-body">${body}</div>`;
  }

  // ------------------------------------------------------------ 弹窗
  // rootCls 可给遮罩层加类（如 'scene'：史事弹窗让出地图一半、露出「现场」）
  function openModal(html, rootCls) {
    modalOpen = true;
    hideHudTip();
    // 让焦点回到页面本身，Enter 才会走弹窗默认钮（「再想想」/「关闭」），而不是再次触发刚点过的按钮
    try { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); } catch (e) { /* 忽略 */ }
    const mr = $('#modalRoot');
    mr.innerHTML = html;
    mr.className = 'show' + (rootCls ? ' ' + rootCls : '');
    renderHUD();
  }
  function closeModal() {
    modalOpen = false;
    const closedIntro = !!document.querySelector('.modal.intro');
    sceneMark = null;
    const mr = $('#modalRoot');
    mr.className = '';
    mr.innerHTML = '';
    renderHUD();
    if (closedIntro) pulseGuides();
  }

  function showReport(rep) {
    lastReport = rep;
    const dPop = rep.popAfter - rep.popBefore;
    const popCls = dPop > 0.05 ? 'up' : dPop < -0.05 ? 'down' : 'flat';
    const ratioCls = rep.ratio >= 1.02 ? 'up' : rep.ratio >= 0.92 ? 'flat' : 'down';
    const evHtml = rep.events.map(e => {
      const cls = (e.type === 'bounty' || e.type === 'migrants' || e.type === 'omenGood') ? 'good' : (e.type === 'flood' || e.type === 'drought' || e.type === 'famine' || e.type === 'plague' || e.type === 'locust' || e.type === 'omenBad') ? 'bad' : 'info';
      return `<li class="${cls}">${e.text}</li>`;
    }).join('');
    const notes = rep.notes.filter(n => !n.startsWith('时代更替'));
    const noteHtml = notes.map(n => `<li class="note">${n}</li>`).join('');
    const eraHtml = rep.eraChange ? `<div class="era-banner">时代更替 · ${rep.eraChange.to}——${rep.eraChange.full}</div>` : '';
    const yl = S.yearLine(rep.turn);
    const title = rep.ended ? '终章结算' : '本幕结算';
    openModal(`
      <div class="modal report">
        <div class="m-kicker">${title} · 第 ${rep.turn + 1} / ${S.TURNS.length} 幕 · ${rep.eraName}</div>
        <h2 class="m-title">${yl}</h2>
        <div class="delta-row">
          <div class="delta-card"><span>人 口</span><b class="${popCls}">${dPop >= 0 ? '+' : ''}${dPop.toFixed(1)} 万</b><em>现 ${rep.popAfter.toFixed(1)} 万</em></div>
          <div class="delta-card"><span>岁 入</span><b class="flat">${rep.supply.toFixed(1)} 粮</b><em>口粮需 ${rep.need.toFixed(1)}</em></div>
          <div class="delta-card"><span>余 粮 率</span><b class="${ratioCls}">${Math.round(rep.ratio * 100)}%</b><em>${rep.ratio >= 1.02 ? '仓廪有余' : rep.ratio >= 0.92 ? '勉强自给' : '仓廪不继'}</em></div>
          <div class="delta-card"><span>灾 伤</span><b class="${rep.deaths > 0.05 ? 'down' : 'flat'}">${rep.deaths > 0.05 ? '−' + rep.deaths.toFixed(1) + ' 万' : '无'}</b><em>洪水 · 旱魃 · 饥疫</em></div>
        </div>
        <ul class="m-events">${evHtml}${noteHtml}${notes.length === 0 && rep.events.length === 0 ? '<li class="note">四境无事，田庐如故。</li>' : ''}</ul>
        ${eraHtml}
        <div class="m-actions">${lastTurnSnap ? '<button class="btn-ghost2" id="repUndo" title="撤回这次结算，回到上一幕重新安排">↶ 回退此幕</button>' : ''}<button class="btn-main" id="repNext">${rep.ended ? '合卷 · 观终章' : '进入下一幕 →'}</button></div>
      </div>`);
    $('#repNext').addEventListener('click', () => {
      closeModal();
      if (rep.ended) { showEnding(rep.final); }
      else if (rep.event) { showEvent(S.eventForTurn(G.turn)); }
      else { renderAll(); }
    });
    const repUndoBtn = $('#repUndo');
    if (repUndoBtn) repUndoBtn.addEventListener('click', doTurnUndo);
  }

  // 史事「现场」：把镜头移到相关子区；有将被波及的地片则以橙圈标出
  function focusEventScene(sc) {
    if (!geo || !cam || !G) return;
    const targetIds = (sc.targets || []).slice();
    let pts = targetIds.map(id => G.tiles[id]).filter(Boolean);
    if (!pts.length && sc.regions && sc.regions.length) {
      const regSet = new Set(sc.regions);
      pts = G.tiles.filter(t => regSet.has(t.region) && S.isOwned(G, t));
      if (!pts.length) pts = G.tiles.filter(t => regSet.has(t.region));
    }
    if (!pts.length) return;
    const cx = pts.reduce((s, t) => s + t.x, 0) / pts.length;
    const cy = pts.reduce((s, t) => s + t.y, 0) / pts.length;
    cam.zoom = clamp(Math.max(cam.zoom, 0.95), zoomMin(), 1.4);
    cam.x = cx; cam.y = cy;
    // 弹窗落在下方：把现场挪到画面上半部，免得被弹窗遮住
    cam.y += (geo.H * (geo.W < 820 ? 0.2 : 0.13)) / cam.zoom;
    clampCam(cam);
    draw(); updateMinimap();
  }
  // 史事「此刻」：把玩家自己的邑名与家底写进现场，让抉择落在自己的长卷上
  function eventEcho(ev) {
    if (!G) return '';
    const towns = G.tiles.filter(t => t.settle > 0);
    const tNames = towns.map(t => t.sname || S.tileLabel(t));
    const townTxt = `${towns.length} 处聚落${tNames.length ? '（' + tNames.join('、') + '）' : ''}`;
    const owned = G.tiles.filter(t => S.isOwned(G, t));
    const cnt = use => owned.filter(t => t.use === use).length;
    const ponds = owned.filter(t => t.pond).length;
    const polders = G.tiles.filter(t => t.use === 'polder');
    const stor = S.storageOf(G), amp = 1 + S.FLOOD_AMP_K * stor * (G.mods.storageWeight || 1);
    const wet = S.wetlandCount(G);
    switch (ev.id) {
      case 'ev8200': return `你治下现有 ${townTxt}、水田 ${cnt('paddy')} 处、陂塘 ${ponds} 座。`;
      case 'evricefish': return `你治下现有水田 ${cnt('paddy')} 处、陂塘 ${ponds} 座、渔采 ${cnt('forage')} 处，存留湿地 ${wet} 格。`;
      case 'ev4200': return `你治下 ${townTxt}与 ${owned.filter(t => ['paddy', 'polder', 'dry'].includes(t.use)).length} 处田亩，正经受此番大旱的考验。`;
      case 'evbronze': return `你治下 ${townTxt}，共 ${S.settleSum(G)} 级。`;
      case 'evempire': return `你治下 ${townTxt}、水田 ${cnt('paddy')} 处、陂塘 ${ponds} 座。`;
      case 'evpolder': return `你已围圩 ${polders.length} 座，蓄洪损失 ${stor.toFixed(1)}、洪水放大 ×${amp.toFixed(2)}；水田 ${cnt('paddy')} 处，存留湿地 ${wet} 格。`;
      case 'evjing': {
        const st = S.regionStats(G);
        const part = r => st[r].settled ? `${S.REGIONS[r].short}有 ${G.tiles.filter(t => t.region === r && t.settle > 0).length} 邑（${G.tiles.filter(t => t.region === r && t.settle > 0).map(t => t.sname || '邑').join('、')}）、堤均 ${Math.round(st[r].dikeCond)}` : `${S.REGIONS[r].short}尚未立邑`;
        return `此刻江汉平原：${part(0)}；洞庭湖平原：${part(1)}。`;
      }
    }
    return '';
  }
  function showEvent(ev) {
    lastTurnSnap = null;
    const sc = (S.eventScene && S.eventScene(G, ev.id)) || { regions: [], tiles: [], targets: [] };
    sceneMark = { regions: sc.regions || [], tiles: new Set([].concat(sc.tiles || [], sc.targets || [])), targets: new Set(sc.targets || []) };
    focusEventScene(sc);
    startFxLoop();
    sfx('event');
    // 子区现况：让玩家看清「我在此区有多少田、多少邑」
    const stats = S.regionStats(G);
    const regChips = (sc.regions || []).map(r => {
      const s = stats[r];
      if (!s || !s.settled) return `<span class="sc-reg off"><b>${S.REGIONS[r].name}</b>尚未入此区立邑，其地待探</span>`;
      const rTowns = G.tiles.filter(t => t.region === r && t.settle > 0);
      const townNames = rTowns.map(t => t.sname || '邑').join('、');
      const ownedN = G.tiles.filter(t => t.region === r && S.isOwned(G, t)).length;
      return `<span class="sc-reg"><b>${S.REGIONS[r].name}</b>辖域 ${ownedN} 格 · 田 ${s.farmed} 处 · 邑 ${rTowns.length} 处${townNames ? '（' + townNames + '）' : ''} · 岁入 ${s.yield.toFixed(1)} · ${s.dikes ? '堤均 ' + Math.round(s.dikeCond) : '尚无堤堰'}</span>`;
    }).join('');
    let warnHtml = '';
    if (ev.id === 'evjing' && sc.targets && sc.targets.length) {
      const tg = sc.targets.map(id => G.tiles[id]).filter(Boolean);
      const cnt = {};
      tg.forEach(t => { const nm = t.settle > 0 && t.sname ? `『${t.sname}』（${S.REGIONS[t.region].short}·${S.TERRAIN_NAMES[t.terrain]}）` : `${S.REGIONS[t.region].short}·${S.TERRAIN_NAMES[t.terrain]}`; cnt[nm] = (cnt[nm] || 0) + 1; });
      const names = Object.keys(cnt).map(k => cnt[k] > 1 ? `${k} ×${cnt[k]}` : k).join('、');
      const inSight = tg.filter(t => S.isVisible(G, t)).length;
      const inUse = tg.filter(t => t.settle > 0 || ['paddy', 'dry', 'polder', 'forage'].includes(t.use)).length;
      const doomedTowns = tg.filter(t => t.settle > 0 && t.sname).map(t => '『' + t.sname + '』');
      warnHtml = `<div class="sc-warn">若行「舍南保北」，洞庭湖滨最低的 <b>${tg.length}</b> 格——${names}——将没入湖中：图中已用虚线橙圈标出（${inSight} 格在你的视野之内）${inUse ? `；其中 ${inUse} 格已有田庐${doomedTowns.length ? `，${doomedTowns.join('、')}亦在其中，城邑将毁` : ''}，将一并随波` : ''}。</div>`;
    }
    const echo = eventEcho(ev);
    const opts = ev.options.map((o, i) => `<button class="opt" data-opt="${i}"><b>${o.label}</b><span>${o.effect}</span></button>`).join('');
    openModal(`
      <div class="modal event">
        <div class="m-kicker">${ev.kicker}</div>
        <h2 class="m-title">${ev.title}</h2>
        <p class="m-body">${ev.body}</p>
        ${echo ? `<p class="ev-echo"><b>此 刻</b>${echo}</p>` : ''}
        <div class="sc-box"><div class="sc-title">现 场</div><div class="sc-regs">${regChips}</div>${warnHtml}</div>
        ${opts}
      </div>`, 'scene');
    document.querySelectorAll('.modal .opt').forEach(b => b.addEventListener('click', () => {
      const idx = +b.dataset.opt;
      // 「舍南保北」：把即将没入湖中的地片记下，选后以水蓝闪光示警
      const lost = (ev.id === 'evjing' && idx === 0 && sceneMark) ? [...sceneMark.targets] : [];
      const res = S.applyEvent(G, ev.id, idx);
      closeModal();
      if (lost.length) {
        const now = performance.now();
        lost.forEach(id => fx.push({ id, k: 1, color: 'rgba(110,205,235,A)', t0: now }));
        startFxLoop();
      }
      if (res.ok) toast(res.msg);
      renderAll();
    }));
  }

  // ------------------------------------------------------------ 终卷
  function storyText(f) {
    const m = f.metrics;
    const settleCnt = G.tiles.filter(t => t.settle > 0).length;
    const polderNow = G.tiles.filter(t => t.use === 'polder').length;
    const parts = [];
    parts.push(`一万年过去了。江水自西陵峡出，过荆江、汇洞庭、注鄱阳，终归于东海。`);
    const mainTown = G.tiles.filter(t => t.settle > 0).sort((a, b) => (b.settle - a.settle) || (b.id - a.id))[0];
    parts.push(settleCnt > 0 ? `公元 1500 年，你治下的这片土地上，${settleCnt} 处聚落散落田间${mainTown && mainTown.sname ? `（其中『${mainTown.sname}』最盛）` : ''}，炊烟所聚，生民约 ${f.pop.toFixed(0)} 万人。` : (f.pop >= 80 ? `公元 1500 年，你治下的这片土地上田畴纵横，却始终未兴土木筑邑，生民约 ${f.pop.toFixed(0)} 万人，散居于阡陌之间。` : `公元 1500 年，你治下的这片土地上村落零落，生民约 ${f.pop.toFixed(0)} 万人。`));
    if (m.poldersBuilt > 0) parts.push(`先后有 ${m.poldersBuilt} 座圩垸拔地而起，终卷时仍存 ${polderNow} 座；其间 ${m.breaches} 次决口，${m.restored ? `也有 ${m.restored} 处田亩退还湖泽。` : '从无一处主动还湖。'}`);
    else parts.push(`你未曾筑起一座圩垸，田畴与湖荡始终相安。`);
    if (f.avgRatio >= 1.05) parts.push(`历年余粮率平均 ${Math.round(f.avgRatio * 100)}%，仓廪常实，户口日滋。`);
    else parts.push(`历年余粮率平均 ${Math.round(f.avgRatio * 100)}%，岁有丰歉，民常艰食。`);
    parts.push(`对五个子区 ${S.surveySum(G)} 级的考古调查，让后人得以从淤泥与探铲之间，读出你当年的抉择。`);
    const close = {
      harmony: `水给了人田，人给水留了路。这是一卷人与泽相守的长卷。`,
      fragile: `田连阡陌，仓廪充实；可洪水一年高过一年，城下之堤，不知能守几世。`,
      unrecorded: `仓廪充实，而往事湮没于淤泥——后人只见田垄，不识其人。`,
      humble: `人不争水地，水亦不夺人田。小邦寡民，却有长久的安宁。`,
      ruin: `城邑数毁，田庐屡废。江水退去处，唯余淤沙与古河道，供后人辨认。`,
      bittersweet: `兴废相寻，盛衰无定。这一卷尚未写完，留待后来者续笔。`
    }[f.mood] || '';
    parts.push(close);
    return parts.join('');
  }

  // ------------------------------------------------------------ 终卷：过程回顾 × 品题图鉴
  const ENDING_LIST = [
    ['鱼米之乡 · 泽国永续', '生民足而永续足'],
    ['圩田帝国 · 水患危城', '生民足而永续不足'],
    ['富庶水乡 · 史笔未书', '生民足而文录疏'],
    ['泽畔小邦 · 与水共生', '生民不足而永续足'],
    ['淤沙故道 · 长卷残章', '生民与永续俱蹙'],
    ['水乡岁晚 · 半卷长歌', '其余诸卷']
  ];
  const GALLERY_KEY = 'zeguo.changjuan.gallery.v1';
  function loadGallery() {
    try { const a = JSON.parse(localStorage.getItem(GALLERY_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function addGallery(title) {
    const list = loadGallery();
    if (list.indexOf(title) < 0) { list.push(title); try { localStorage.setItem(GALLERY_KEY, JSON.stringify(list)); } catch (e) { /* 忽略 */ } }
    return list;
  }

  // ------------------------------------------------------------ 历代长卷（跨局战绩，记在本机）
  const RECORDS_KEY = 'zeguo.changjuan.records.v1';
  const RECORDS_MAX = 30;
  function loadRecords() {
    try { const a = JSON.parse(localStorage.getItem(RECORDS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveRecords(list) { try { localStorage.setItem(RECORDS_KEY, JSON.stringify(list.slice(-RECORDS_MAX))); } catch (e) { /* 忽略 */ } }
  function medalUnion(recs) { const u = new Set(); (recs || []).forEach(r => (r.medalIds || []).forEach(id => u.add(id))); return u; }
  function dateTag(d) { try { const t = d ? new Date(d) : new Date(); return String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); } catch (e) { return ''; } }
  let lastRecordSig = null;
  // 终卷「关键事件」：史事、重大灾变（决口 / 毁邑 / 没入湖 / 废圩）、时代更替、丰年
  function keyMoments() {
    const logs = G.log || [];
    const picked = [], seen = new Set();
    const add = (l, tag) => { if (l && !seen.has(l)) { seen.add(l); picked.push({ l, tag }); } };
    logs.filter(l => l.kind === 'event').forEach(l => add(l, 'event'));
    logs.filter(l => l.kind === 'bad' && /决口|毁于|没入湖|废弃|决口边缘/.test(l.text)).slice(0, 3).forEach(l => add(l, 'bad'));
    const bads = logs.filter(l => l.kind === 'bad' && !seen.has(l));
    if (bads.length) { add(bads[0], 'bad'); if (bads.length > 1) add(bads[bads.length - 1], 'bad'); }
    const eras = logs.filter(l => l.kind === 'era'); if (eras.length) add(eras[eras.length - 1], 'era');
    const goods = logs.filter(l => l.kind === 'good' && !seen.has(l)); if (goods.length) add(goods[Math.floor(goods.length / 2)], 'good');
    picked.sort((a, b) => (a.l.turn || 0) - (b.l.turn || 0));
    return picked.slice(0, 6);
  }
  // 小折线图：人口（金，面积+线）、余粮率（青，60%–130%，红点=低于 97%）、存留湿地（绿柱）
  function drawEndChart(hist) {
    const cv = $('#endChart');
    if (!cv || !hist || hist.length < 2) return;
    const box = cv.parentElement;
    const W = Math.max(260, Math.round(box.clientWidth - 2));
    const H = 166;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const padL = 34, padR = 10, padT = 10, padB = 20;
    const iw = W - padL - padR, ih = H - padT - padB;
    const n = hist.length;
    const xAt = i => padL + (n <= 1 ? iw / 2 : iw * i / (n - 1));
    const maxPop = Math.max(10, ...hist.map(h => h.pop || 0)) * 1.08;
    const yPop = v => padT + ih * (1 - clamp((v || 0) / maxPop, 0, 1));
    const yRatio = r => padT + ih * (1 - clamp(((r || 1) - 0.6) / 0.7, 0, 1));
    const maxWet = Math.max(50, ...hist.map(h => h.wet || 0)) + 4;
    // 存留湿地：底部半透明绿柱
    c.fillStyle = 'rgba(143,190,114,.24)';
    const bw = Math.max(2, iw / n * 0.56);
    hist.forEach((h, i) => { const hh = ih * 0.93 * clamp((h.wet || 0) / maxWet, 0, 1); c.fillRect(xAt(i) - bw / 2, padT + ih - hh, bw, hh); });
    // 网格与 100% 余粮线
    c.lineWidth = 1; c.strokeStyle = 'rgba(46,70,59,.6)'; c.setLineDash([3, 4]);
    for (let g = 0; g <= 2; g++) { const y = padT + ih * g / 2; c.beginPath(); c.moveTo(padL, y); c.lineTo(W - padR, y); c.stroke(); }
    c.strokeStyle = 'rgba(92,191,211,.4)'; c.beginPath(); c.moveTo(padL, yRatio(1)); c.lineTo(W - padR, yRatio(1)); c.stroke();
    c.setLineDash([]);
    // 人口：面积 + 折线
    c.beginPath();
    hist.forEach((h, i) => { const x = xAt(i), y = yPop(h.pop); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.lineTo(xAt(n - 1), padT + ih); c.lineTo(xAt(0), padT + ih); c.closePath();
    const grad = c.createLinearGradient(0, padT, 0, padT + ih);
    grad.addColorStop(0, 'rgba(240,199,109,.34)'); grad.addColorStop(1, 'rgba(240,199,109,.03)');
    c.fillStyle = grad; c.fill();
    c.beginPath();
    hist.forEach((h, i) => { const x = xAt(i), y = yPop(h.pop); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.strokeStyle = '#f0c76d'; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
    // 余粮率折线；低于 97% 的回合点红点
    c.beginPath();
    hist.forEach((h, i) => { const x = xAt(i), y = yRatio(h.ratio); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.strokeStyle = '#5cbfd3'; c.lineWidth = 1.7; c.lineJoin = 'round'; c.stroke();
    hist.forEach((h, i) => {
      if ((h.ratio || 1) < 0.97) { c.beginPath(); c.arc(xAt(i), yRatio(h.ratio), 2.4, 0, TAU); c.fillStyle = '#e07a5f'; c.fill(); }
    });
    // 刻度文字
    c.font = '10px "Microsoft YaHei","PingFang SC",sans-serif';
    c.fillStyle = 'rgba(148,167,156,.85)'; c.textBaseline = 'middle';
    c.textAlign = 'right'; c.fillText(String(Math.round(maxPop)), padL - 5, padT + 2); c.fillText('0', padL - 5, padT + ih);
    c.textAlign = 'left'; c.fillStyle = 'rgba(92,191,211,.92)';
    c.strokeStyle = 'rgba(7,14,12,.92)'; c.lineWidth = 3;
    c.strokeText('100%', W - padR - 34, yRatio(1) - 8); c.fillText('100%', W - padR - 34, yRatio(1) - 8);
    c.fillStyle = 'rgba(148,167,156,.85)'; c.textAlign = 'center'; c.textBaseline = 'top';
    c.fillText('第 1 幕', padL + 14, padT + ih + 6);
    const midI = Math.floor((n - 1) / 2);
    c.fillText('第 ' + (hist[midI].t + 1) + ' 幕', xAt(midI), padT + ih + 6);
    c.fillText('第 ' + (hist[n - 1].t + 1) + ' 幕', W - padR - 18, padT + ih + 6);
  }

  // 战绩文案与一键复制（Clipboard API 不可用时退回 textarea + execCommand）
  function shareText(f, rankN, gotMedals, medalTotal, wetlands) {
    const parts = [
      '《泽国长卷》v' + APP_VERSION,
      rankN ? '第 ' + rankN + ' 卷' : null,
      f.grade + '等 ' + f.overall + ' 分「' + f.title + '」',
      G.origin.name,
      '人口 ' + f.pop.toFixed(0) + ' 万',
      '存留湿地 ' + wetlands + ' 格',
      '五区调查 ' + S.surveySum(G) + ' 级',
      medalTotal ? '勋记 ' + gotMedals + '/' + medalTotal : null
    ].filter(Boolean);
    return parts.join(' · ') + '\n来试一局：' + SHARE_URL;
  }
  function legacyCopy(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      const ok = !!(document.execCommand && document.execCommand('copy'));
      document.body.removeChild(ta);
      if (ok) done(); else toast('复制未成——请手动抄录', true);
    } catch (e) { toast('复制未成——请手动抄录', true); }
  }
  function copyText(text, done) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, () => legacyCopy(text, done));
        return;
      }
    } catch (e) { /* 退回旧法 */ }
    legacyCopy(text, done);
  }

  function showEnding(f) {
    lastFinal = f;
    G.ended = true;
    clearSave();
    sfx(f.grade === '甲' || f.grade === '乙' ? 'good' : 'end');
    const reached = G.tiles.filter(t => t.settle > 0).length;
    const wetlands = f.wetlandTiles;
    // 品题图鉴：记入 localStorage，集满六种
    const gallery = addGallery(f.title);
    const gotCount = ENDING_LIST.filter(e => gallery.indexOf(e[0]) >= 0).length;
    const galleryHtml = ENDING_LIST.map(([name, cond]) => {
      const got = gallery.indexOf(name) >= 0;
      return `<div class="eg-item${got ? ' got' : ''}${name === f.title ? ' cur' : ''}" title="${cond}"><b>${name}</b><span>${got ? cond : '尚未得见 · ' + cond}</span></div>`;
    }).join('');
    const hist = Array.isArray(G.history) ? G.history : [];
    const keysHtml = keyMoments().map(m => `<div class="er-key ${m.tag}">${m.l.text}</div>`).join('');
    const medals = f.medals || [];
    const gotMedals = medals.filter(x => x.got).length;
    const gotIds = medals.filter(x => x.got).map(x => x.id);
    // 历代长卷：合卷即记一笔（同一结果只记一次；回退最后一幕会撤去此笔）
    const recsBefore = loadRecords();
    const evList = ((G.metrics && G.metrics.events) || []).map(e => ({ t: e.t, id: e.id, title: e.title, label: e.label, effect: e.effect || '', msg: e.msg || '' }));
    const sig = [G.seed, G.originId, f.overall, f.title, Math.round(f.pop), gotMedals, evList.map(e => e.label).join(',')].join('|');
    const lastRec = recsBefore[recsBefore.length - 1];
    let recs = recsBefore;
    if (!lastRec || lastRec.sig !== sig) {
      recs = recsBefore.concat([{
        sig, d: new Date().toISOString(), origin: G.originId, originName: G.origin.name,
        title: f.title, grade: f.grade, overall: f.overall, pop: +f.pop.toFixed(1),
        medals: gotMedals, medalIds: gotIds, choices: evList
      }]);
      saveRecords(recs);
    }
    lastRecordSig = sig;
    const union = medalUnion(recs);
    const rankN = recs.length;
    const prevRec = recs.length >= 2 ? recs[recs.length - 2] : null;
    const bestRec = recs.reduce((a, r) => (!a || r.overall > a.overall) ? r : a, null);
    const cmpTxt = prevRec
      ? `较上一卷（${prevRec.grade} ${prevRec.overall} 分「${prevRec.title.split(' · ')[0]}」）${f.overall >= prevRec.overall ? '+' : '−'}${Math.abs(f.overall - prevRec.overall)} 分`
      : '此为第一卷';
    const recsHtml = recs.slice(-6).reverse().map(r => `<span class="rec-item${r.sig === sig ? ' cur' : ''}" title="${r.title} · ${r.originName || ''}"><b>${r.grade} ${r.overall}</b><em>${r.title.split(' · ')[0]} · ${dateTag(r.d)}</em></span>`).join('');
    const medalsHtml = medals.map(x => {
      const ever = !x.got && union.has(x.id);
      return `<div class="md-item${x.got ? ' got' : ever ? ' ever' : ''}" title="${x.cond}"><b>${x.name}</b><span>${x.got ? x.note : (ever ? '往卷已得 · ' : '未得 · ') + x.note}</span></div>`;
    }).join('');
    openModal(`
      <div class="modal ending">
        <div class="seal">${f.grade}<small>终评</small></div>
        <div class="end-kicker">终 卷 · 公 元 1500 年 · 第 ${S.TURNS.length} 幕</div>
        <h1 class="end-title">${f.title}</h1>
        <div class="end-sub">${f.subtitle}</div>
        <p class="end-story">${storyText(f)}</p>
        <div class="end-metrics">
          <div class="metric"><span>生 民</span><b>${f.popScore}</b><em>终卷人口 ${f.pop.toFixed(0)} 万 · ${reached} 处聚落</em></div>
          <div class="metric"><span>永 续</span><b>${f.resilience}</b><em>余粮 ${Math.round(f.avgRatio * 100)}% · 灾伤 ${f.metrics.popLost.toFixed(0)} 万<br>存留湿地 ${wetlands} 处</em></div>
          <div class="metric"><span>文 录</span><b>${f.research}</b><em>五区调查 ${S.surveySum(G)} / 10 级</em></div>
        </div>
        <div class="end-stats">圩垸 ${f.metrics.poldersBuilt} 座 · 决口 ${f.metrics.breaches} 次 · 还湖 ${f.metrics.restored} 处 · 灾伤人口 ${f.metrics.popLost.toFixed(0)} 万 · 饥岁 ${f.metrics.famines} 次 · 综合 ${f.overall} 分</div>
        <div class="end-review">
          <div class="er-title">过 程 回 顾<em>三十幕 · 人口 / 余粮 / 湿地</em></div>
          <div class="er-chart-box">${hist.length >= 2 ? '<canvas id="endChart"></canvas>' : '<div class="er-none">本卷逐幕记录不全（旧版存档），略去曲线。</div>'}</div>
          ${hist.length >= 2 ? '<div class="er-legend"><span><i class="lg-pop"></i>人口（万）</span><span><i class="lg-ratio"></i>余粮率（%，红点 = 低于 97%）</span><span><i class="lg-wet"></i>存留湿地（格）</span></div>' : ''}
          <div class="er-keys">${keysHtml || '<div class="er-none">此卷平平无事，未留下值得特书之笔。</div>'}</div>
        </div>
        <div class="end-gallery">
          <div class="er-title">品 题 图 鉴<em>已集 ${gotCount} / ${ENDING_LIST.length} · 六种品题，各有其卷</em></div>
          <div class="eg-grid">${galleryHtml}</div>
        </div>
        <div class="end-medals">
          <div class="er-title">卷 中 勋 记<em>本卷所得 ${gotMedals} / ${medals.length}${union.size > gotMedals ? ` · 历代已集 ${union.size} / ${medals.length}` : ''}</em></div>
          <div class="md-grid">${medalsHtml}</div>
        </div>
        <div class="end-records">
          <div class="er-title">历 代 长 卷<em>合卷第 ${rankN} 卷${bestRec ? ` · 最佳 ${bestRec.grade} ${bestRec.overall}「${bestRec.title.split(' · ')[0]}」` : ''}</em></div>
          <div class="rec-strip">${recsHtml}</div>
          <div class="rec-cmp">本卷综合 <b>${f.overall}</b> 分（${f.grade} 级）· ${cmpTxt}</div>
        </div>
        <div class="end-actions">
          ${lastTurnSnap ? '<button class="btn-ghost2" id="btnEndUndo" title="回到最后一幕结算之前，再看看">↶ 回退最后一幕</button>' : ''}
          <button class="btn-ghost2" id="btnEndRecords" title="看历代合卷记录、综合分走势与史事抉择录">历代长卷</button>
          <button class="btn-ghost2" id="btnExport">导出《流域志》</button>
          <button class="btn-ghost2" id="btnCopy" title="复制本卷战绩，分享与人">复制战绩</button>
          <button class="btn-main" id="btnAgain">再启一卷</button>
        </div>
      </div>`);
    if (hist.length >= 2) setTimeout(() => drawEndChart(hist), 30);
    $('#btnAgain').addEventListener('click', () => { closeModal(); showStart(); });
    $('#btnExport').addEventListener('click', exportChronicle);
    $('#btnEndRecords').addEventListener('click', () => showRecords(() => showEnding(f)));
    $('#btnCopy').addEventListener('click', () => {
      const btn = $('#btnCopy');
      copyText(shareText(f, rankN, gotMedals, medals.length, wetlands), () => {
        toast('战绩已复制，可粘去与朋友共赏');
        if (btn) {
          btn.textContent = '已复制 ✓'; btn.classList.add('copied');
          clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = '复制战绩'; btn.classList.remove('copied'); }, 1800);
        }
      });
    });
    const eu = $('#btnEndUndo');
    if (eu) eu.addEventListener('click', doTurnUndo);
  }

  function exportChronicle() {
    if (!G || !lastFinal) return;
    const f = lastFinal;
    const lines = [];
    lines.push('《泽国长卷 · 流域志》');
    lines.push('长江中下游 · 距今 10,000 年 — 公元 1500 年');
    lines.push(`起源：${G.origin.name}（${G.origin.tag}）`);
    lines.push('');
    lines.push(`终卷品题：${f.title} —— ${f.subtitle}`);
    lines.push(`终评：${f.grade}（综合 ${f.overall} 分）｜ 生民 ${f.popScore} · 永续 ${f.resilience} · 文录 ${f.research}`);
    lines.push(`终卷人口 ${f.pop.toFixed(1)} 万；平均余粮率 ${Math.round(f.avgRatio * 100)}%；存留湿地 ${f.wetlandTiles} 处（含还湖 ${f.metrics.restored} 处）；圩垸 ${f.metrics.poldersBuilt} 座；决口 ${f.metrics.breaches} 次；灾伤 ${f.metrics.popLost.toFixed(1)} 万。`);
    const ms = f.medals || [];
    lines.push(`勋记：${ms.filter(x => x.got).map(x => x.name).join('、') || '无'}（${ms.filter(x => x.got).length} / ${ms.length}）`);
    lines.push(`诸邑：${G.tiles.filter(t => t.settle > 0).map(t => `${t.sname || S.tileLabel(t)}（${'ⅠⅡⅢ'.charAt(clamp(t.settle - 1, 0, 2))} 级）`).join('、') || '无'}`);
    const evCh = ((G.metrics && G.metrics.events) || []);
    if (evCh.length) lines.push(`抉择：${evCh.map(e => `${e.title.replace(/？$/, '')}→${e.label}`).join('；')}`);
    const recs0 = loadRecords();
    const bb0 = recs0.reduce((a, r) => (!a || r.overall > a.overall) ? r : a, null);
    if (recs0.length) lines.push(`历代：已合卷 ${recs0.length} 卷${bb0 ? `；最佳 ${bb0.grade} ${bb0.overall} 分「${bb0.title}」` : ''}。`);
    lines.push('');
    lines.push('—— 编年 ——');
    for (const l of G.log) lines.push(l.text);
    lines.push('');
    lines.push('（本志由《泽国长卷》自动生成；游戏机制取材于长江中下游长时段土地利用—水文反馈研究框架，非史学定论。）');
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '泽国长卷-流域志.txt';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }

  // ------------------------------------------------------------ 帮助（两页签：三分钟上手 / 机制详解）
  let helpTab = 'quick';
  const HELP_SECTIONS = [
    ['river', '山川水土'],
    ['settle', '聚落与迷雾'],
    ['ui', '界面与按键'],
    ['turn', '每一幕'],
    ['numbers', '数值怎么读'],
    ['chains', '三条反馈链'],
    ['ending', '终卷三维']
  ];

  function helpQuickHtml() {
    return `<div class="help-quick">
      <p class="help-lead">一局三十幕：每一幕先花<b>治理力</b>谋田、水利与调查，再点「演进」结算。头几幕照下面六条做，就上了手。</p>
      <div class="help-steps">
        <div class="help-step"><i>1</i><div><b>看账</b>　顶栏「人口 / 余粮 / 治理力 / 调查」与年份旁「游戏目标？」皆可悬停细读。余粮带「预」字，是<em>本幕预计</em>，随每一笔行动即时变。</div></div>
        <div class="help-step"><i>2</i><div><b>垦田</b>　点邑郊一块已探明的地片（<em>金线以内</em>），在右侧点「垦为水田」（2 力）。水田喜水也畏水：离河湖稍远的地，先凿「陂塘」（2 力）再种。</div></div>
        <div class="help-step"><i>3</i><div><b>调查</b>　治理力用到只剩 1 时，在右侧「本区」下点「考古调查」（1 力）：辨土性、减堤耗、增文录。五区各两级，须本区先有邑。</div></div>
        <div class="help-step"><i>4</i><div><b>演进</b>　点底栏「演进 · 下一幕」（或按 Enter）结算岁入、户口与天时。余力未用会先问一句；误点了可「回退此幕」。</div></div>
        <div class="help-step"><i>5</i><div><b>拓土</b>　想往别处开垦：在视野边缘的荒地「立邑建聚落」（3 力），或把旧邑「升格」（2 力）以扩辖域与视野。</div></div>
        <div class="help-step"><i>6</i><div><b>慎水</b>　围圩（4 力）田肥利厚，却减流域蓄洪、抬高洪水；堤成之后年年失修，记得「岁修」。留湿地、多调查，终卷才好看。</div></div>
      </div>
      <div class="help-foot-note">细则见「机制详解」。左上四钮切换 地貌 / 水险 / 文录 / 圩迹 四层视图；右上「图例」可点「▾」收起，状态自动记住；<span class="kbd">Esc</span> 随时关闭本窗。</div>
    </div>`;
  }

  function helpDetailHtml() {
    return `<div class="help-cols">
      <nav class="help-toc" aria-label="章节目录">${HELP_SECTIONS.map(([id, name]) => `<button type="button" class="help-toc-btn" data-hsec="${id}">${name}</button>`).join('')}</nav>
      <div class="help-content" id="helpContent">
        <section class="help-sec" id="hsec-river">
          <h3>山川：河道、河滩与湖泊</h3>
          <ul>
            <li>全图 <em>18×24 共 432 格</em>。长江干流与十条支流<em>各占一格</em>：干流自西向东 35 格（出三峡后的荆江曲流、城陵矶、武汉、九江、皖江、南京至河口）；支流有汉水、沅水、资水、湘江、修水、赣江、抚河、信江、青弋江、吴淞江；另有洞庭、鄱阳、太湖、巢湖、洪湖五片湖面。</li>
            <li><em>江河水道</em>：不可垦殖、立邑或筑堤；舟楫渔捞自有微利，不忧水旱。</li>
            <li><em>河滩地</em>：凡紧邻河道的冲积平原 / 低地自动化为河滩。水滨新淤，最宜稻作，旱损几可忽略；但地势低、紧贴河道，<em>洪险为诸地形之最</em>。可围圩、可立邑，亦宜退田还滩。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-settle">
          <h3>聚落：出生点、辖域与迷雾</h3>
          <ul>
            <li>每卷开局，先民会在五区之中<em>随机择一处水滨立邑</em>（一级聚落）。</li>
            <li><em>邑名</em>：每座聚落立邑时按所在地取一个邑名（如「云梦邑」「姑苏邑」「居巢邑」），镜头拉近时悬于邑徽之上，也见于侧栏、城邑名录与终卷志书。邑毁或随波而没，其名亦废。</li>
            <li><em>辖域</em>：一级聚落辖其周围 1 格，二级 2 格，三级 3 格。<em>只有辖域之内的地片</em>才能开垦、筑塘、筑堤、围圩——岁入也只计辖域之内的田亩。地图上沿辖域外缘描一圈<em>金线</em>。</li>
            <li><em>迷雾</em>：只有聚落的视野能揭开地图——视野比辖域多出一圈（一级 2 格、二级 3 格、三级 4 格）。遮在云雾里的格子既看不到地情，也不能点选行事。</li>
            <li>想在别处开垦，须先在<em>视野之内、辖域之外</em>的荒地或田亩上<em>「立邑建聚落」</em>（耗 3 力），或把旧邑<em>「升格」</em>（耗 2 力）以扩辖域与视野。若洪水毁去最后一处邑，遗民会在最高亢的已耕之地上结茅重建。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-ui">
          <h3>界面：视图、图例与按键</h3>
          <ul>
            <li><em>看地图</em>：按住地图拖动平移，滚轮缩放（以鼠标所在处为锚）；键盘 <span class="kbd">+</span> / <span class="kbd">−</span> 缩放、<span class="kbd">0</span> 看全图；右下 <span class="kbd">＋</span> <span class="kbd">－</span> <span class="kbd">全</span> 按钮亦可；缩略图显示全图、迷雾与当前视野框，点击或拖动即跳转视角。</li>
            <li><em>四层视图</em>：左上「地貌 / 水险 / 文录 / 圩迹」。「水险」层色带<em>拉伸至 0–50%</em>（0 / 10% / 20% / 30% / 40% / 50%+ 刻度），五成以上一律深红；图例并实时显示当前蓄洪损失与洪水放大倍数。</li>
            <li><em>图例可折叠</em>：地图右上「图例 ▾」点一下便收成小小的「图例 ▸」，把地图让出来；收展状态自动记住。</li>
            <li><em>本卷之政</em>：未选地片时，总览侧栏的「本卷之政」列出起源之利、历次史事抉择、江湖形势（如「舍南保北」后江汉 ×0.55 · 洞庭 ×1.55）与仍在生效的短期庇佑（余 N 幕）；只列已发生之事，不剧透未逢的史事。点任一条史事抉择可回看「**抉择回响**」——当幕年代、当时所择、效果与结果句。</li>
            <li><em>顶栏与底栏</em>：顶栏四项数据与「游戏目标？」悬停（或 Tab 聚焦、轻点）读明细；年份下的「<em>年表</em>」小标可点开长卷年表；「城邑」列出诸邑并跳到该处；「存档」有三处手动槽并可导出 / 导入存档文件；「更多 ▾」有 <em>长卷年表 / 开卷指引 / 字号（标准·大号）/ 音效（关·开）/ 江流微动（开·关）</em>；底栏「史录」查看全卷编年（可按 史事 / 灾伤 / 吉事 / 时代 / 纪事 筛选，标签上带条数）。</li>
            <li><em>按键</em>：<span class="kbd">1</span>–<span class="kbd">4</span> 切 地貌 / 水险 / 文录 / 圩迹；<span class="kbd">H</span> 或 <span class="kbd">?</span> 开玩法；<span class="kbd">Enter</span> 演进 / 弹窗默认钮（余力确认框默认「再想想」）；<span class="kbd">Esc</span> 关闭帮助、确认、编年、城邑、存档；<span class="kbd">Ctrl</span>+<span class="kbd">Z</span> 撤销上一步；<span class="kbd">+</span> <span class="kbd">−</span> <span class="kbd">0</span> 缩放与全图；<span class="kbd">C</span> 编年、<span class="kbd">T</span> 城邑、<span class="kbd">S</span> 存档。窄屏（手机）时侧栏改为底部抽屉，点把手可收起 / 展开。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-turn">
          <h3>每一幕</h3>
          <ul>
            <li><em>点选行事</em>：点选已探明的地片 → 在右侧查看<em>岁入</em>与<em>洪 / 涝 / 旱</em>三险，消耗<em>治理力</em>行事；点错了可按 <span class="kbd">Ctrl</span>+<span class="kbd">Z</span> 或侧栏「↶ 撤销上一步」回退（每幕内有效）。</li>
            <li><em>演进</em>：点底部「演进 · 下一幕」（或按 <span class="kbd">Enter</span>），结算岁入、户口、天时与灾伤，进入下一幕。三十幕之中只有六次真正的<em>时代更替</em>，届时结算卡会以金框标出；平日点的都是「下一幕」。</li>
            <li><em>史事</em>：每逢关键年代，会有史事请你在两条道路间抉择。弹窗会先把镜头带到<em>现场</em>——相关子区的辖域、田亩、邑数与岁入列在「现场」栏里；若某一选择会淹没地块（如「舍南保北」），将受波及的地片会以<em>虚线橙圈</em>标出。</li>
            <li><em>预计余粮</em>：顶栏「余粮」显示本幕<em>预计</em>余粮率（数字前标「预」），由当前辖域田亩的期望岁入算出；结算后以实收为准。低于 97% 时底栏预警「恐闹饥荒」。</li>
            <li><em>回退与编年</em>：尚有治理力未用就点「演进」会先请你确认；结算弹窗与侧栏可「回退上幕」（本幕尚未行动时有效，终卷亦可回退最后一幕）；底栏「史录」查编年；顶栏「城邑」列出诸邑。</li>
            <li><em>天时与年表</em>：总览顶部的「天时预告」写明本幕洪 / 旱压力（轻 · 中 · 重），并预告演进后的下一幕天时与将逢的史事；「仍要演进」确认框里也附同一句。点年份下的「<em>年表</em>」小标或「更多 ▾ → 长卷年表」，可看三十幕的六时代、每幕天时、◆ 史事与已往结算（余粮率 · 人口），「今」金框即当前幕。</li>
            <li><em>天时小记</em>：除九幕史事之外，寻常之幕约有一半会逢一件小小的天时人事——如「时雨知节」「江鱼大上」「秋雨连绵」「寒露早至」「江汛早至」「春旱少雨」。它们只动<em>本幕</em>的岁入或灾情轻重（多不过一成上下），结算卡与编年「纪事」里可见；正负相抵，不偏长局。</li>
            <li><em>历代长卷</em>　每合一卷，终卷末尾便记下一笔（品题、等第、综合、人口与所得勋记，存于本机，至多 30 卷）：「历代长卷」条列出近六卷并标出本卷，下方写「较上一卷 ±N 分」与历史最佳。封面可点「历代长卷 · 已合卷 N 卷」看全部记录；勋章未得者会写「往卷已得」或还差几步。回退最后一幕后重打，那一笔会随之撤去、重记。历代长卷里每卷旁有「抉择」钮，点开可回看该卷逐次史事所作的选择、效果与结果句。</li>
            <li><em>开卷指引</em>　每启新卷，落笔之后会先弹出「开卷指引」：一屏写明<em>目标</em>（三维计分、等第、六种品题）与<em>四步操作</em>（点地片 / 花治理力 / 看余粮 / 演进），并点出本卷立邑之地。按 <span class="kbd">Enter</span> 或「开始经营」即可开打，关闭后「起步三事」与「演进」各闪两下金边。勾选「以后开卷不再自动弹出」可免去，随时在「更多 ▾ → 开卷指引」重看。</li>
            <li><em>起步清单</em>：头三幕侧栏上方有一张「起步三事」小清单——垦一块田、做一次调查、演进到下一幕；做完一项勾一项，三项皆成即自动消失，也可点「收起」。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-numbers">
          <h3>数值怎么读</h3>
          <ul>
            <li><em>岁入</em> = 潜力 ×（1 − 常年损减）。三险条分别表示洪水、内涝、干旱所造成的期望损失比例，已计入堤防之护：堤防 55 约御洪 −44%，堤 100 约 −80%；侧栏「堤防」一行会写明当前御洪之效。</li>
            <li><em>余粮率</em> = 岁入 ÷ 口粮所需（每万人每回合耗粮 0.12）。余粮率长期低于 100%，人口便会因饥馑而减。</li>
            <li><em>治理力</em> 每回合回满，不累积；聚落每级 +0.35（至多计 10 级，+3.5 封顶），调查每级 +0.2。考古调查每级仅耗 <em>1 力</em>——若有 1 点余力，正好去做调查；但须本区已有聚落，且五区皆有邑、皆精查，文录方得满分。</li>
            <li><em>岁修 / 调查 的读数</em>：「岁修」按钮会写「堤均 62 → 88 · 堵复 1 处决口」（按本区堤防折算到岁修之后）；「考古调查」写「辨土性 · 堤耗 −16% · 文录 +1」或「精查 · 堤耗 −16%（共 −32%）· 文录 +1」——点之前就知道换来什么。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-chains">
          <h3>三条反馈链</h3>
          <ul>
            <li><em>围圩 → 蓄洪减少 → 洪水增高：</em>每座圩田都会减少流域蓄洪之量，抬高全流域的洪水放大系数，并令安危之评扣分。圩田越多，大家的水患都更重；退田还湖、蓄泄兼筹则能挽回。点选地片时，侧栏「蓄洪」一行与「围圩为田 / 退田还湖」按钮会直接写出这一格会令蓄洪与全流域洪水放大变多少（如「蓄洪 +0.6 → 洪水放大 +2.4%」）。</li>
            <li><em>堤防失修 → 决口 → 圩田废弃：</em>堤防每回合自然损耗；低至 15 即溃。用「岁修」可一举加固全区堤堰并堵复决口。决口之圩一回合内不堵，即废弃为芦荡。</li>
            <li><em>陂塘与调查：</em>陂塘显著抗旱，水田离水远时尤其要紧；「考古调查」可辨明隐伏土性（淤 / 黏 / 泥）、减缓堤耗，并决定终卷「文录」之绩。</li>
            <li><em>聚落与开拓：</em>立邑、升格、垦田都需要治理力——先扩辖域还是先精耕，是每一卷的取舍。</li>
          </ul>
        </section>
        <section class="help-sec" id="hsec-ending">
          <h3>终卷三维</h3>
          <ul>
            <li><em>生民</em>（人口，占四成；850 万满分）、<em>永续</em>（占三成：平均余粮 45% + 安危 30%〔灾伤、决口、蓄洪损失〕 + 存留湿地 25%）、<em>文录</em>（五区调查，占三成；10 级满分）。</li>
            <li>只求人口而不顾水与记载，或许能得「圩田帝国」或「富庶水乡·史笔未书」；人少而水安、泽存，则为「泽畔小邦」；城邑屡毁、人丁凋零，则成「淤沙故道」或「水乡岁晚」。</li>
            <li><em>过程回顾与图鉴</em>：终卷附三十幕的<em>人口 / 余粮率 / 存留湿地</em>曲线与至多六条关键事件；下方「品题图鉴」点亮已得品题（六种，记于本机），未得者列出条件留待再启一卷。</li>
            <li><em>复制战绩</em>：终卷按钮栏可「复制战绩」——一行写明卷次、等第、品题、人口、湿地、文录、勋记与试玩链接，方便贴给朋友或留作记录。</li>
          </ul>
        </section>
      </div>
    </div>`;
  }

  function setHelpTocActive(id) {
    document.querySelectorAll('.help-toc-btn').forEach(b => b.classList.toggle('on', b.dataset.hsec === id));
  }
  let helpTocPinned = null; // 点了目录跳转后钉住高亮，直到用户自己滚轮 / 拖动
  function updateHelpToc() {
    const pane = $('#helpPane');
    if (!pane || helpTab !== 'detail' || helpTocPinned) return;
    const top0 = pane.getBoundingClientRect().top;
    let cur = HELP_SECTIONS[0][0];
    pane.querySelectorAll('.help-sec').forEach(sec => { if (sec.getBoundingClientRect().top - top0 <= 40) cur = sec.id.replace('hsec-', ''); });
    setHelpTocActive(cur);
  }
  function renderHelpPane() {
    const pane = $('#helpPane');
    if (!pane) return;
    helpTocPinned = null;
    if (helpTab === 'quick') { pane.innerHTML = helpQuickHtml(); pane.scrollTop = 0; return; }
    pane.innerHTML = helpDetailHtml();
    pane.scrollTop = 0;
    pane.querySelectorAll('.help-toc-btn').forEach(btn => btn.addEventListener('click', () => {
      const sec = pane.querySelector('#hsec-' + btn.dataset.hsec);
      if (!sec) return;
      const top = sec.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 6;
      helpTocPinned = btn.dataset.hsec;
      setHelpTocActive(btn.dataset.hsec);
      pane.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }));
    ['wheel', 'touchmove', 'pointerdown'].forEach(ev => pane.addEventListener(ev, () => { helpTocPinned = null; }, { passive: true }));
    setHelpTocActive(HELP_SECTIONS[0][0]);
  }
  function showHelp(tab) {
    if (tab === 'quick' || tab === 'detail') helpTab = tab;
    openModal(`
      <div class="modal help">
        <div class="help-head">
          <div class="m-kicker">玩 法 与 机 制</div>
          <h2 class="m-title">泽国长卷</h2>
          <div class="help-tabs" role="tablist">
            <button type="button" class="help-tab ${helpTab === 'quick' ? 'on' : ''}" data-htab="quick" role="tab" aria-selected="${helpTab === 'quick'}">三分钟上手</button>
            <button type="button" class="help-tab ${helpTab === 'detail' ? 'on' : ''}" data-htab="detail" role="tab" aria-selected="${helpTab === 'detail'}">机制详解</button>
          </div>
        </div>
        <div class="help-pane" id="helpPane"></div>
        <div class="m-actions"><button class="btn-main" id="helpClose">知道了</button></div>
      </div>`);
    renderHelpPane();
    const pane = $('#helpPane');
    if (pane) pane.addEventListener('scroll', updateHelpToc, { passive: true });
    document.querySelectorAll('.help-tab').forEach(b => b.addEventListener('click', () => {
      if (helpTab === b.dataset.htab) return;
      helpTab = b.dataset.htab;
      document.querySelectorAll('.help-tab').forEach(x => {
        const on = x.dataset.htab === helpTab;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      renderHelpPane();
    }));
    $('#helpClose').addEventListener('click', closeModal);
  }

  // ------------------------------------------------------------ 史录 · 编年
  function showChronicle() {
    if (!G) return;
    const logs = G.log || [];
    const clsOf = k => k === 'bad' ? 'bad' : k === 'good' ? 'good' : k === 'event' ? 'event' : k === 'era' ? 'era' : k === 'act' ? 'act' : 'info';
    // 分类筛选：史事 / 灾伤 / 吉事 / 时代 / 纪事（政务与杂记）
    const FILTERS = [['all', '全部', () => true], ['event', '史事', k => k === 'event'], ['bad', '灾伤', k => k === 'bad'], ['good', '吉事', k => k === 'good'], ['era', '时代', k => k === 'era'], ['other', '纪事', k => k === 'act' || k === 'info']];
    const tabs = FILTERS.map(([id, name, fn]) => `<button type="button" class="chron-tab${id === 'all' ? ' on' : ''}" data-ck="${id}">${name}<em>${logs.filter(l => fn(l.kind)).length}</em></button>`).join('');
    const rows = logs.map(l => `<div class="chron-row ${clsOf(l.kind)}" data-ck="${l.kind}"><span class="chron-x">${l.text}</span></div>`).join('');
    openModal(`
      <div class="modal chronicle">
        <div class="m-kicker">史 录 · 编 年</div>
        <h2 class="m-title">全卷编年</h2>
        <div class="chron-sub">共 ${logs.length} 条 · 最新在下 · 欲导出全文可至终卷《流域志》</div>
        <div class="chron-tabs" id="chronTabs">${tabs}</div>
        <div class="chron-scroll" id="chronScroll">${rows || '<div class="note">尚无记事。</div>'}</div>
        <div class="m-actions"><button class="btn-ghost2" id="chronicleClose">关闭</button></div>
      </div>`);
    const sc = $('#chronScroll'); if (sc) sc.scrollTop = sc.scrollHeight;
    const matching = id => {
      if (id === 'all') return () => true;
      if (id === 'other') return k => k === 'act' || k === 'info';
      return k => k === id;
    };
    document.querySelectorAll('.chron-tab').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.ck, fn = matching(id);
      document.querySelectorAll('.chron-tab').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('#chronScroll .chron-row').forEach(r => { r.style.display = fn(r.dataset.ck) ? '' : 'none'; });
      const names = { all: '全部', event: '史事', bad: '灾伤', good: '吉事', era: '时代', other: '纪事' };
      const n = logs.filter(l => fn(l.kind)).length;
      const sub = document.querySelector('.modal.chronicle .chron-sub');
      if (sub) sub.textContent = id === 'all' ? `共 ${logs.length} 条 · 最新在下 · 欲导出全文可至终卷《流域志》` : `筛「${names[id]}」：${n} 条 / 共 ${logs.length} 条 · 最新在下`;
      if (sc) sc.scrollTop = sc.scrollHeight;
    }));
    $('#chronicleClose').addEventListener('click', closeModal);
  }

  // ------------------------------------------------------------ 城邑名录
  function showTowns() {
    if (!G) return;
    const towns = G.tiles.filter(t => t.settle > 0).sort((a, b) => (b.settle - a.settle) || (a.id - b.id));
    const own = S.ownedIds(G);
    const rows = towns.map(t => {
      const a = S.analyzeTile(G, t);
      const r = G.regions[t.region];
      const served = G.tiles.filter(x => { if (!own.has(x.id)) return false; const n = S.nearestSettle(G, x); return n && n.s.id === t.id; }).length;
      const lv = 'ⅠⅡⅢ'.charAt(clamp(t.settle - 1, 0, 2));
      const dike = t.breached ? ' · <i class="tr-bad">决口待堵</i>' : (t.dike > 0 ? ` · 堤 ${Math.round(t.dike)}` : '');
      const nm = t.sname || (S.REGIONS[t.region].short + '·' + S.TERRAIN_NAMES[t.terrain]);
      return `<button class="town-row" data-town="${t.id}" title="点击前往此处">
        <span class="town-nm"><b>${nm} <i style="font-style:normal;color:var(--gold2)">${lv} 级</i></b><em>${S.REGIONS[t.region].short}·${S.TERRAIN_NAMES[t.terrain]} · ${t.settle >= 3 ? '城邑' : t.settle === 2 ? '镇邑' : '村落'}${dike}</em></span>
        <span class="town-meta">岁入 ${f2(a.y)} · 辖域 ${served} 格 · 调查 ${pipsHtml(r.survey, 2)}</span>
      </button>`;
    }).join('');
    openModal(`
      <div class="modal towns">
        <div class="m-kicker">城 邑 名 录</div>
        <h2 class="m-title">邑落 ${towns.length} 处</h2>
        <div class="town-list">${rows || '<div class="note">尚无聚落。</div>'}</div>
        <div class="m-actions"><button class="btn-ghost2" id="townsClose">关闭</button></div>
      </div>`);
    $('#townsClose').addEventListener('click', closeModal);
    document.querySelectorAll('.modal.towns .town-row').forEach(b => b.addEventListener('click', () => {
      const id = +b.dataset.town;
      closeModal();
      if (!G.tiles[id]) return;
      sel = id; ensureVisible(G.tiles[id]); renderAll();
      const tt = G.tiles[id];
      toast(`已至 ${tt.sname || S.tileLabel(tt)}（${'ⅠⅡⅢ'.charAt(clamp(tt.settle - 1, 0, 2))} 级聚落 · ${S.tileLabel(tt)}）`);
    }));
  }

  // ------------------------------------------------------------ 长卷年表（三十幕：天时 / 史事 / 已往）与下一幕预告
  // 气候压力三档：洪 / 旱  轻 · 中 · 重
  function climateTags(t) {
    const c = S.climate(Math.max(0, Math.min(S.TURNS.length - 1, t)));
    const lv = (v, a, b) => v < a ? '轻' : v < b ? '中' : '重';
    return { flood: lv(c.floodPress, 0.74, 0.88), drought: lv(c.droughtPress, 0.28, 0.44), floodV: c.floodPress, droughtV: c.droughtPress };
  }
  // 总览顶部与「仍有余力」确认框共用：本幕天时 + 演进之后的天时与史事预告
  function nextTurnPreview(short) {
    if (!G || G.ended) return '';
    const t = G.turn, n = S.TURNS.length;
    const cur = climateTags(t);
    const era = S.ERAS[S.eraOf(S.TURN_STARTS[t])];
    let next;
    if (t + 1 >= n) next = '若演进 → <b>终卷结算</b>：生民 · 永续 · 文录三维定评。';
    else {
      const nx = climateTags(t + 1), nev = S.eventForTurn(t + 1);
      const nxEra = S.ERAS[S.eraOf(S.TURN_STARTS[t + 1])];
      next = `若演进 → 第 <b>${t + 2}</b> 幕（${S.bigYear(t + 1)} · ${nxEra.name}）：天时 洪<b>${nx.flood}</b> · 旱<b>${nx.drought}</b>${nev ? `；将逢史事「<em>${nev.title}</em>」` : ''}`;
    }
    if (short) return `<span class="tp-inline">本幕天时 洪<b>${cur.flood}</b> · 旱<b>${cur.drought}</b>；${next}</span>`;
    return `<div class="turn-preview">
      <div class="tp-head"><b>天 时 预 告</b><span>第 ${t + 1}/${n} 幕 · ${era.name}</span></div>
      <div class="tp-row"><span class="tp-tag">本幕</span><span class="tp-txt">洪压 <b class="cl-${cur.flood}">${cur.flood}</b> <i>${cur.floodV.toFixed(2)}</i> · 旱压 <b class="cl-${cur.drought}">${cur.drought}</b> <i>${cur.droughtV.toFixed(2)}</i></span></div>
      <div class="tp-row"><span class="tp-tag next">演进</span><span class="tp-txt">${next}</span></div>
    </div>`;
  }
  function showRoadmap() {
    if (!G) return;
    const T = S.TURNS.length;
    const hist = {};
    (G.history || []).forEach(h => { hist[h.t] = h; });
    const cur = G.ended ? -1 : G.turn;
    const eraTurns = {};
    for (let t = 0; t < T; t++) { const e = S.eraOf(S.TURN_STARTS[t]); (eraTurns[e] = eraTurns[e] || []).push(t); }
    const cell = t => {
      const ev = S.eventForTurn(t);
      const cl = climateTags(t);
      const h = hist[t];
      const st = t === cur ? ' now' : (t < G.turn || G.ended) ? ' past' : '';
      let yr = S.bigYear(t).replace('公元前 ', '前').replace('公元 ', '');
      const res = t === cur ? `预 ${Math.round(S.projectedFood(G).ratio * 100)}%` : (h ? `${Math.round((h.ratio || 0) * 100)}% · ${Math.round(h.pop || 0)}万` : '—');
      const tipLines = [`第 ${t + 1} 幕 · ${S.bigYear(t)} · ${S.ERAS[S.eraOf(S.TURN_STARTS[t])].name}`,
        `天时：洪${cl.flood}（${cl.floodV.toFixed(2)}）· 旱${cl.drought}（${cl.droughtV.toFixed(2)}）`];
      if (ev) tipLines.push(`史事：${ev.title}——${ev.kicker}`);
      if (h) tipLines.push(`结算：余粮率 ${Math.round(h.ratio * 100)}% · 人口 ${h.pop.toFixed(1)} 万`);
      return `<div class="rm-cell${st}${ev ? ' has-ev' : ''}" title="${tipLines.join('\n')}">
        <div class="rc-top"><span class="rc-n">${t + 1}</span>${ev ? '<i class="rc-ev">◆</i>' : ''}${t === cur ? '<em class="rc-now">今</em>' : ''}</div>
        <div class="rc-yr">${yr}</div>
        <div class="rc-cli"><span class="${cl.flood === '重' ? 'cl-hi' : ''}">洪${cl.flood}</span><span class="${cl.drought === '重' ? 'cl-hi' : ''}">旱${cl.drought}</span></div>
        <div class="rc-res">${res}</div>
      </div>`;
    };
    const blocks = Object.keys(eraTurns).map(k => {
      const e = +k, arr = eraTurns[k], era = S.ERAS[e];
      const first = S.TURNS[arr[0]], last = S.TURNS[arr[arr.length - 1]];
      const evs = arr.map(t => S.eventForTurn(t)).filter(Boolean).map(ev => `「${ev.title}」`).join('');
      return `<div class="rm-era">
        <div class="rm-era-head"><b>${era.name}</b><span>第 ${arr[0] + 1}–${arr[arr.length - 1] + 1} 幕 · 距今 ${first.startBP.toLocaleString('en-US')}–${last.endBP.toLocaleString('en-US')} 年</span><em>${era.full}${evs ? ' · 史事 ' + evs : ''}</em></div>
        <div class="rm-cells" style="grid-template-columns:repeat(${Math.min(8, Math.max(arr.length, 3))},1fr)">${arr.map(cell).join('')}</div>
      </div>`;
    }).join('');
    openModal(`
      <div class="modal roadmap">
        <div class="m-kicker">长 卷 年 表 · 三 十 幕 · 六 时 代</div>
        <h2 class="m-title">天时、史事与已往</h2>
        <div class="chron-sub">每格一幕：上为幕次与年代，中为天时（洪 / 旱的常年压力：轻 · 中 · 重），下为已往的结算（余粮率 · 人口）或当前幕的预计余粮。◆ 为史事之幕，金框「今」为当前幕。悬停可看明细。</div>
        <div class="rm-scroll">${blocks}</div>
        <div class="rm-foot"><span><i class="rc-ev">◆</i> 史事之幕</span><span><b class="rc-now">今</b> 当前幕</span><span>天时据本卷气候序列，逐年固定；丰歉、灾伤与决口仍由随机掷定。</span></div>
        <div class="m-actions"><button class="btn-ghost2" id="roadmapClose">关闭</button></div>
      </div>`);
    $('#roadmapClose').addEventListener('click', closeModal);
  }

  // ------------------------------------------------------------ 开卷指引（新局开始时的醒目弹窗：目标 + 简要操作）
  // 关闭指引后，起步清单与「演进 · 下一幕」各闪两下金边，把视线引到下一步
  function pulseGuides() {
    ['#side .first-steps', '#btnEnd'].forEach(sel => {
      const el = document.querySelector(sel);
      if (!el) return;
      el.classList.remove('guide-pulse');
      void el.offsetWidth; // 重启 CSS 动画
      el.classList.add('guide-pulse');
      setTimeout(() => el.classList.remove('guide-pulse'), 3400);
    });
  }
  function showIntro() {
    if (!G) return;
    const sp = G.tiles.find(t => t.settle > 0) || G.tiles[G.spawnId];
    const where = sp ? `${sp.sname ? '『' + sp.sname + '』 · ' : ''}${S.REGIONS[sp.region].name} · ${S.TERRAIN_NAMES[sp.terrain]}` : '水滨';
    const ringN = sp ? G.tiles.filter(t => S.isOwned(G, t)).length : 7;
    openModal(`
      <div class="modal intro">
        <div class="intro-head">
          <div class="intro-emblem">卷首</div>
          <div>
            <div class="m-kicker">开 卷 指 引 · 三 十 幕 · 六 时 代</div>
            <h2 class="m-title">先看这里：目标与操作</h2>
          </div>
        </div>
        <div class="intro-goal">
          <div class="ig-title">你 的 目 标</div>
          <p>经营长江中下游，从距今一万年走到公元 1500 年（<b>30 幕</b>）。让户口滋长、仓廪充实，同时守住堤防与湖泽、把五区考古调查做满——终卷按三维评等第：</p>
          <div class="ig-scores">
            <div><b>生民 40%</b><span>终卷人口 · 850 万满分</span></div>
            <div><b>永续 30%</b><span>余粮 45% · 安危 30% · 湿地 25%</span></div>
            <div><b>文录 30%</b><span>五区考古调查 · 10 级满分</span></div>
          </div>
          <p class="ig-grade">甲 ≥ 82　·　乙 ≥ 66　·　丙 ≥ 48　·　丁 ＜ 48　→　六种结局品题之一（鱼米之乡 / 圩田帝国 / 泽畔小邦 / 富庶水乡 / 淤沙故道 / 水乡岁晚）</p>
        </div>
        <div class="intro-steps">
          <div class="is-item"><i>1</i><div><b>点地片</b>　点地图上<b>金线以内</b>（你的辖域）已探明的地片，右侧列出可行之策与三险。</div></div>
          <div class="is-item"><i>2</i><div><b>花治理力</b>　每幕回满、不累积：垦田 2 · 渔采 1 · 陂塘 2 · 围圩 4 · 筑堤 2 · 立邑 3 · 升格 2 · 还湖 1；<b>考古调查只耗 1 力</b>，余 1 力正好去查。</div></div>
          <div class="is-item"><i>3</i><div><b>看余粮</b>　顶栏「余粮」带「预」字＝本幕<b>预计</b>余粮率，随行动即时变；低于 97% 底栏会报警。悬停顶栏四项与「游戏目标？」可读明细。</div></div>
          <div class="is-item"><i>4</i><div><b>演进</b>　点底栏「演进 · 下一幕」或按 <b>Enter</b> 结算岁入与天时；余力未用会先问一句，误点可「回退此幕」。</div></div>
        </div>
        <div class="intro-here"><b>此刻</b>　先民已在 <b>${where}</b> 立邑：金线以内 <b>${ringN} 格</b>可开垦；视野边缘的荒地可「立邑」（3 力）拓土。侧栏上方的「<b>起步三事</b>」会带你走完头三幕；年份下的「<b>年表</b>」可查三十幕的天时、史事与已往。</div>
        <div class="intro-foot">
          <label class="intro-never"><input type="checkbox" id="introNever"${introOff ? ' checked' : ''}><span class="nv-long">以后开卷不再自动弹出（可在「更多 ▾ → 开卷指引」重看）</span><span class="nv-short">以后开卷不再自动弹出</span></label>
          <div class="m-actions">
            <button class="btn-ghost2" id="introHelp">细看玩法</button>
            <button class="btn-main" id="introGo">开始经营 →</button>
          </div>
        </div>
      </div>`);
    $('#introGo').addEventListener('click', closeModal);
    $('#introHelp').addEventListener('click', () => showHelp('quick'));
    const cb = $('#introNever');
    if (cb) cb.addEventListener('change', () => {
      introOff = cb.checked;
      try { localStorage.setItem('zeguo.changjuan.intro.v1', introOff ? 'off' : 'on'); } catch (e) { /* 忽略 */ }
    });
  }

  // ------------------------------------------------------------ 存档 · 读档（手动三槽 + 导出 / 导入）
  function showSaves() {
    if (!G) return;
    const slots = loadSlots();
    const rows = [0, 1, 2].map(i => {
      const s = slots[i];
      if (s) {
        return `<div class="sv-row" data-slot="${i}">
          <div class="sv-info"><b>槽 ${i + 1}</b><span>${slotSub(s)}</span></div>
          <div class="sv-btns">
            <button class="sv-btn gold" data-svread="${i}">读取</button>
            <button class="sv-btn" data-svwrite="${i}">覆盖存入</button>
            <button class="sv-btn danger" data-svdel="${i}">删除</button>
          </div></div>`;
      }
      return `<div class="sv-row" data-slot="${i}">
        <div class="sv-info"><b>槽 ${i + 1}</b><span>空槽 · 可把当前第 ${Math.min(S.TURNS.length, G.turn + 1)} 幕存入此处</span></div>
        <div class="sv-btns"><button class="sv-btn gold" data-svwrite="${i}">存入此槽</button></div></div>`;
    }).join('');
    openModal(`
      <div class="modal saves">
        <div class="m-kicker">存 档 与 读 档</div>
        <h2 class="m-title">手动存档</h2>
        <div class="chron-sub">自动存档：${G.origin.name} · 第 ${Math.min(S.TURNS.length, G.turn + 1)} 幕 · 人口 ${G.pop.toFixed(1)} 万（每次行动自动写入，仅此一份）</div>
        ${rows}
        <div class="sv-io">
          <button class="sv-btn" id="svExport">导出存档文件</button>
          <button class="sv-btn" id="svImport">导入存档文件…</button>
        </div>
        <div class="sv-note">手动槽最多三处，与自动存档互不影响；导出文件可备份，也可在另一台设备的封面「导入存档文件」续玩。读档或导入后，回到所存那一幕的治理力与全部地片状态。</div>
        <div class="m-actions"><button class="btn-ghost2" id="savesClose">关闭</button></div>
      </div>`);
    $('#savesClose').addEventListener('click', closeModal);
    $('#svExport').addEventListener('click', exportSave);
    $('#svImport').addEventListener('click', () => { const fi = $('#fileImport'); if (fi) fi.click(); });
    document.querySelectorAll('.modal.saves [data-svwrite]').forEach(b => b.addEventListener('click', () => saveToSlot(+b.dataset.svwrite)));
    document.querySelectorAll('.modal.saves [data-svread]').forEach(b => b.addEventListener('click', () => readSlot(+b.dataset.svread)));
    document.querySelectorAll('.modal.saves [data-svdel]').forEach(b => b.addEventListener('click', () => deleteSlot(+b.dataset.svdel)));
  }

  // ------------------------------------------------------------ 回合推进
  function showEndConfirm() {
    const pf = S.projectedFood(G);
    const rPct = Math.round(pf.ratio * 100);
    const rCls = pf.ratio >= 1.02 ? 't-ok' : pf.ratio >= 0.92 ? 't-warn' : 't-bad';
    openModal(`
      <div class="modal confirm">
        <div class="m-kicker">尚 有 余 力</div>
        <h2 class="m-title">这就演进到下一幕？</h2>
        <p class="m-body">本幕还有 <b>${G.gp}</b> 点治理力未用——${G.gp <= 1 ? '若本区尚有未查之邑，余 1 力正好做一次考古调查；' : '垦田、凿塘、筑堤、围圩、升格、立邑或调查，皆须耗力；'}未用之数不累积到下一幕。</p>
        <p class="m-body">本幕预计余粮率 <b class="${rCls}">${rPct}%</b>（辖域岁入 ${pf.supply.toFixed(1)} ÷ 口粮之需 ${pf.need.toFixed(1)}）。</p>
        <p class="m-next">${nextTurnPreview(true)}</p>
        <div class="m-actions"><button class="btn-ghost2" id="endCancel">再想想</button><button class="btn-main" id="endConfirmGo">仍要演进 →</button></div>
      </div>`);
    $('#endCancel').addEventListener('click', closeModal);
    $('#endConfirmGo').addEventListener('click', () => { closeModal(); doEndTurn(); });
  }
  function endTurn() {
    if (!G || G.ended || modalOpen) return;
    if (G.gp > 0) { showEndConfirm(); return; }
    doEndTurn();
  }
  function doEndTurn() {
    if (!G || G.ended || modalOpen) return;
    const snap = { state: S.serialize(G), sel, lastRatio, undoStack: undoStack.slice() };
    undoStack = [];
    const rep = S.endTurn(G);
    if (!rep) return;
    lastTurnSnap = snap;
    lastRatio = rep.ratio;
    G.lastReport = rep;
    sfx((rep.deaths > 0.05 || (rep.events || []).some(e => e.breach > 0)) ? 'bad' : 'end');
    // 灾情闪烁
    if (rep.flash && rep.flash.length) {
      const now = performance.now();
      const COLORS = { flood: 'rgba(110,205,235,A)', drought: 'rgba(240,175,80,A)', settle: 'rgba(246,96,74,A)' };
      const seen = new Set();
      for (const f0 of rep.flash) {
        const kind = f0.kind || 'flood';
        const key = f0.id + ':' + kind;
        if (seen.has(key)) continue; seen.add(key);
        fx.push({ id: f0.id, k: f0.k, color: COLORS[kind] || COLORS.flood, t0: now });
      }
      startFxLoop();
    }
    floaters = [];
    renderAll();
    showReport(rep);
  }
  function startFxLoop() {
    if (rafId) return;
    const step = () => {
      rafId = 0;
      if (G) draw();
      if (fx.length || floaters.length || sceneMark) { rafId = requestAnimationFrame(step); }
    };
    rafId = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------ 开始界面
  // 历代长卷：全部合卷记录（最新在上）；可从终卷打开，关窗后回调重开终卷
  let recordsBack = null;
  function closeRecords() { const cb = recordsBack; recordsBack = null; closeModal(); if (cb) cb(); }
  let recEchoBack = null;
  // 某卷的抉择回响：回看该卷逐次史事的选择、效果与结果句
  function showRecEcho(r, rank) {
    const list = r.choices || [];
    const items = list.map(c => {
      const tt = String(c.title || '').replace(/？$/, '');
      const eb = c.msg || c.effect || '';
      return '<div class="ei-row"><b>' + tt + '</b><span>' + (c.label === tt ? '已行此策' : (c.label || '')) + '</span>' + (eb ? '<em>' + eb + '</em>' : '') + '</div>';
    }).join('');
    recEchoBack = () => { const cb = recordsBack; recEchoBack = null; showRecords(cb || undefined); };
    openModal(
      '<div class="modal echo rec-echo">' +
        '<div class="m-kicker">抉 择 回 响 · 第 ' + rank + ' 卷</div>' +
        '<h2 class="m-title">' + (r.title || '').split(' · ')[0] + '</h2>' +
        '<div class="echo-year">' + (r.originName || '') + ' · ' + r.grade + ' ' + r.overall + ' 分 · 人口 ' + Number(r.pop || 0).toFixed(0) + ' 万 · 合卷 ' + dateTag(r.d) + '</div>' +
        '<div class="echo-list">' + (items || '<div class="note">此卷未留下抉择之记。</div>') + '</div>' +
        '<div class="m-actions"><button class="btn-ghost2" id="echoClose">关闭</button></div>' +
      '</div>', 'over-start');
    $('#echoClose').addEventListener('click', () => { if (recEchoBack) recEchoBack(); else closeModal(); });
  }
  function showRecords(onBack) {
    recordsBack = typeof onBack === 'function' ? onBack : null;
    const recs = loadRecords().slice().reverse();
    const union = medalUnion(recs);
    const best = recs.reduce((a, r) => (!a || r.overall > a.overall) ? r : a, null);
    const isBest = r => !!(best && r.sig === best.sig);
    let galleryN = 0; try { galleryN = loadGallery().length; } catch (e) { /* 忽略 */ }
    const rows = recs.map((r, i) => {
      const chTxt = (r.choices || []).map(c => `${(c.title || '').replace(/？$/, '')}→${c.label}`).join('；');
      return `<div class="rec-row${isBest(r) ? ' best' : ''}" title="${chTxt ? '本卷抉择：' + chTxt : r.title}">
        <span class="rec-seal g-${r.grade}">${r.grade}</span>
        <span class="rec-main"><b>${r.title}${isBest(r) ? ' <i class="rec-best">◆ 最佳</i>' : ''}</b><em>${r.originName || ''} · 综合 ${r.overall} 分 · 人口 ${Number(r.pop || 0).toFixed(0)} 万 · 勋记 ${r.medals || 0} / 8</em></span>
        <span class="rec-date">第 ${recs.length - i} 卷<br>${dateTag(r.d)}</span>
        <button type="button" class="rec-choice" data-recho="${i}" title="回看此卷在史事中的抉择与回响">抉择</button>
      </div>`;
    }).join('');
    // 历卷综合分小柱（旧 → 新，满分 100）
    const chrono = recs.slice().reverse();
    const bMax = Math.max(40, best ? best.overall : 40);
    const barH = v => Math.round(Math.max(8, Math.min(100, (v || 0) / bMax * 100)));
    const trendHtml = chrono.length >= 2 ? `<div class="rec-trend-wrap"><div class="rt-h">历卷综合分走势<em>旧 → 新 · 柱高按最高卷归一 · 共 ${chrono.length} 卷</em></div><div class="rec-trend">${chrono.map((r, i) => `<span class="rt-bar g-${r.grade}${isBest(r) ? ' best' : ''}" style="height:${barH(r.overall)}%" title="第 ${i + 1} 卷 · ${r.grade} ${r.overall} 分「${r.title.split(' · ')[0]}」"></span>`).join('')}</div></div>` : '';
    // 史事抉择录：把历卷的抉择汇总——看看自己偏走哪条路
    const byEv = {};
    recs.forEach(r => (r.choices || []).forEach(c => {
      if (!byEv[c.id]) byEv[c.id] = { t: c.t || 0, title: c.title, counts: {} };
      byEv[c.id].counts[c.label] = (byEv[c.id].counts[c.label] || 0) + 1;
    }));
    const evIds = Object.keys(byEv).sort((a, b) => byEv[a].t - byEv[b].t);
    const choiceHtml = evIds.length ? `<div class="rec-choices"><div class="rt-h">史 事 抉 择 录<em>合计 ${recs.filter(r => (r.choices || []).length).length} 卷有记</em></div>${evIds.map(id => {
      const e = byEv[id];
      const opts = Object.keys(e.counts).map(l => `<span>${l === e.title.replace(/？$/, '') ? '循此策' : l} <b>×${e.counts[l]}</b></span>`).join('');
      return `<div class="rc2-row"><b>${e.title.replace(/？$/, '')}</b><span class="rc2-opts">${opts}</span></div>`;
    }).join('')}</div>` : '';
    openModal(`
      <div class="modal records">
        <div class="m-kicker">历 代 长 卷</div>
        <h2 class="m-title">已合卷 ${recs.length} 卷</h2>
        <div class="rec-sub">最佳：${best ? `${best.grade} ${best.overall} 分「${best.title}」` : '—'} · 品题已集 ${Math.min(galleryN, ENDING_LIST.length)} / ${ENDING_LIST.length} · 勋记已集 ${union.size} / 8</div>
        ${trendHtml}
        <div class="rec-list" id="recList">${rows || '<div class="note">尚无合卷记录。走完三十幕、看完终卷，此处便会记下一笔。</div>'}</div>
        ${choiceHtml}
        <div class="m-actions"><button class="btn-ghost2" id="recordsClose">关闭</button></div>
      </div>`, 'over-start');
    $('#recordsClose').addEventListener('click', closeRecords);
    document.querySelectorAll('#recList [data-recho]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.recho; showRecEcho(recs[i], recs.length - i); }));
  }

  function showStart() {
    document.body.classList.add('starting');
    G = null; sel = -1; hover = -1; fx = []; floaters = []; sceneMark = null; lastRatio = null; lastFinal = null; chosenOrigin = null; lastTurnSnap = null; lastReport = null; sideShownSel = -2; firstStepsHidden = false; lastRecordSig = null;
    cam = null; mini = null; drag = null; pinch = null; pointers.clear();
    hideHudTip();
    const sv = loadSave();
    let legacySave = false;
    try { legacySave = !sv && (!!localStorage.getItem('zeguo.changjuan.save.v1') || !!localStorage.getItem('zeguo.changjuan.save.v2')); } catch (e) { /* 忽略 */ }
    const legacyNote = legacySave ? '<br><span class="start-legacy">注：本机另有旧世界地图（117 / 204 格）留下的存档，与现行 432 格长卷不兼容，故未列出。</span>' : '';
    const slotBtns = loadSlots().map((s, i) => s ? `<button type="button" class="btn-slot" data-startslot="${i}">读档 · 槽 ${i + 1} · ${s.origin || ''} · 第 ${Math.min(S.TURNS.length, (s.turn || 0) + 1)} 幕 · 人口 ${Number(s.pop || 0).toFixed(0)} 万</button>` : '').join('');
    const sRecs = loadRecords();
    const sBest = sRecs.reduce((a, r) => (!a || r.overall > a.overall) ? r : a, null);
    const sUnion = medalUnion(sRecs);
    let sGallery = 0; try { sGallery = loadGallery().length; } catch (e) { /* 忽略 */ }
    const recsBtn = sRecs.length ? `<button type="button" class="btn-slot" id="btnRecords" title="查看历代合卷记录">历代长卷 · 已合卷 ${sRecs.length} 卷</button>` : '';
    const recsLine = sRecs.length ? `<div class="start-records">最佳 <b>${sBest.grade} ${sBest.overall}</b> 分「${sBest.title.split(' · ')[0]}」 · 品题已集 ${Math.min(sGallery, ENDING_LIST.length)}/${ENDING_LIST.length} · 勋记已集 ${sUnion.size}/8</div>` : '';
    const cards = S.ORIGINS.map(o => `
      <div class="origin" data-origin="${o.id}">
        <div class="o-ico">${o.id === 'rice' ? '禾' : o.id === 'forage' ? '渔' : '粟'}</div>
        <h3>${o.name}</h3>
        <div class="o-tag">${o.tag}</div>
        <p>${o.desc}</p>
        <div class="o-bonus">初始之利：${o.bonus}</div>
      </div>`).join('');
    $('#start').innerHTML = `
      <div class="start-inner">
        <div class="start-kicker">长 江 中 下 游 · 距 今 一 万 年 — 公 元 1500 年</div>
        <h1 class="start-title">泽国长卷</h1>
        <div class="start-sub">水 与 人 的 万 年 相 互 塑 造</div>
        <div class="start-ver" title="正式版 v1.0 · 三十幕 · 九幕史事 · 432 格长卷"><b>v${APP_VERSION}</b><span>正式版</span></div>
        <p class="start-lead">江水自西陵峡奔出，漫过荆江的曲流，汇洞庭、注鄱阳，在太湖与三角洲归海。一万年间，你的先民在洪水的间隙里种下第一株稻，又在湖滨筑起第一道堤。此后每一锹土，都会改变来年水往哪里去——水改了道，人又得重新学着与水相处。你将以「流域治理者」之眼，在三千年里安排垦殖、陂塘、圩田与聚落，看每一次抉择如何在后世回响。落笔之后，先民将在五区之中<strong style="color:var(--gold2);font-weight:500">随机择一处水滨立邑</strong>——四野皆在云雾之中，唯有聚落及其视野所及，方能探明、开垦。</p>
        <div class="origins">${cards}</div>
        <div class="start-foot">
          <span class="origin-hint" id="originHint">选择你的先民，落笔开卷</span>
          <button class="big" id="btnStart" disabled>落笔开卷</button>
        </div>
        ${sv ? `<div class="continue-row"><button class="btn-continue" id="btnContinue">继续上卷 · 第 ${Math.min(sv.st.turn + 1, S.TURNS.length)} 幕 · 人口 ${sv.st.pop.toFixed(0)} 万（${sv.st.origin.name}）</button></div>` : ''}
        <div class="start-slots"><div class="slot-row">${slotBtns}<button type="button" class="btn-slot" id="btnImportStart" title="从导出的存档文件续玩">导入存档文件…</button>${recsBtn}</div>${recsLine}</div>
        <div class="start-note">核心机制：水文约束（洪 · 涝 · 旱） × 人类改造（田 · 堤 · 塘 · 圩） × 跨期反馈（蓄洪减少、堤防失修、聚落兴废）<br>每卷出生点随机 · 聚落辖域之内方可开垦 · 唯有聚落视野能揭开迷雾<br>18×24 共 432 格 · 长江与十条支流占格 · 两岸河滩沃土而多洪<br>拖动平移 · 滚轮缩放 · 右下缩略图看全图${legacyNote}</div>
      </div>`;
    $('#start').classList.remove('hide');
    document.querySelectorAll('.origin').forEach(el => {
      el.addEventListener('click', () => {
        chosenOrigin = el.dataset.origin;
        document.querySelectorAll('.origin').forEach(o => o.classList.toggle('sel', o === el));
        $('#btnStart').disabled = false;
        const o = S.originById(chosenOrigin);
        $('#originHint').textContent = `已择：${o.name} · ${o.bonus}`;
      });
    });
    $('#btnStart').addEventListener('click', () => {
      if (!chosenOrigin) return;
      beginGame(chosenOrigin);
    });
    const cbtn = $('#btnContinue');
    if (cbtn && sv) cbtn.addEventListener('click', () => resumeGame(sv));
    document.querySelectorAll('#start [data-startslot]').forEach(b => b.addEventListener('click', () => readSlot(+b.dataset.startslot)));
    const ib = $('#btnImportStart');
    if (ib) ib.addEventListener('click', () => { const fi = $('#fileImport'); if (fi) fi.click(); });
    const rbtn = $('#btnRecords');
    if (rbtn) rbtn.addEventListener('click', () => showRecords());
    $('#modalRoot').className = '';
    $('#modalRoot').innerHTML = '';
    modalOpen = false;
    computeGeo();
    drawStartBackdrop();
  }

  function resumeGame(sv) {
    document.body.classList.remove('starting');
    undoStack = []; lastTurnSnap = null; lastReport = null; firstStepsHidden = false;
    G = sv.st; sel = (sv.sel != null && G.tiles[sv.sel]) ? sv.sel : -1; hover = -1;
    lastRatio = (sv.lastRatio === undefined ? null : sv.lastRatio); lastFinal = null; fx = []; floaters = []; sceneMark = null; layer = 'terrain';
    document.body.classList.remove('sheet-min');
    $('#start').classList.add('hide');
    computeGeo();
    cam = null;
    const sp = G.tiles.find(t => t.settle > 0) || G.tiles[0];
    const c = sv.cam;
    if (c && typeof c.x === 'number' && isFinite(c.x) && isFinite(c.y) && c.zoom) {
      const b = mapBox();
      cam = { x: clamp(c.x, b.x0, b.x0 + b.w), y: clamp(c.y, b.y0, b.y0 + b.h), zoom: clamp(c.zoom, zoomMin(), ZOOM_MAX) };
    } else {
      cam = { x: sp ? sp.x : geo.mapW / 2, y: sp ? sp.y : geo.mapH / 2, zoom: Math.max(1.0, zoomMin()) };
    }
    clampCam(cam);
    setupMinimap();
    document.querySelectorAll('.layer-btn').forEach(x => x.classList.toggle('on', x.dataset.layer === layer));
    renderLegend();
    renderAll();
    toast(`续卷：第 ${G.turn + 1} 幕`);
  }

  function beginGame(originId) {
    document.body.classList.remove('starting');
    $('#start').classList.add('hide');
    clearSave();
    undoStack = []; lastTurnSnap = null; lastReport = null; firstStepsHidden = false;
    G = S.createGame(originId, (Date.now() % 2147483647) || 20261228);
    sel = -1; hover = -1; layer = 'terrain'; fx = []; floaters = []; sceneMark = null; lastRatio = null; lastFinal = null;
    document.body.classList.remove('sheet-min');
    // 默认选中落邑之地
    const sp = G.tiles.find(t => t.settle > 0);
    if (sp) sel = sp.id;
    computeGeo();
    cam = { x: sp ? sp.x : geo.mapW / 2, y: sp ? sp.y : geo.mapH / 2, zoom: Math.max(1.0, zoomMin()) };
    clampCam(cam);
    setupMinimap();
    document.querySelectorAll('.layer-btn').forEach(x => x.classList.toggle('on', x.dataset.layer === layer));
    renderLegend();
    renderAll();
    if (sp) {
      const where = S.REGIONS[sp.region].name + '·' + S.TERRAIN_NAMES[sp.terrain];
      if (!introOff) {
        // 新局开头：稍候片刻（让镜头与地图先落定）弹出「开卷指引」
        setTimeout(() => { if (G && G.turn === 0 && !G.ended && !modalOpen) showIntro(); }, 340);
      } else {
        setTimeout(() => toast(`先民随机择地，立邑于 ${where}${sp.sname ? `，名『${sp.sname}』` : ''}：辖域内可开垦，视野边缘的荒地可「立邑」拓土`), 350);
      }
    }
  }

  // ------------------------------------------------------------ 事件绑定 & 启动
  function bind() {
    applyFont();
    refreshMenu();
    buildLayerBar();
    renderLegend();
    bindHudTips();
    $('#legend').addEventListener('click', e => { if (e.target.closest('#lgToggle')) toggleLegend(); });
    $('#btnEnd').addEventListener('click', endTurn);
    $('#btnHelp').addEventListener('click', () => { if (!$('#start').classList.contains('hide')) return; showHelp(); });
    $('#btnTowns').addEventListener('click', () => { if (!$('#start').classList.contains('hide')) return; showTowns(); });
    $('#btnChronicle').addEventListener('click', () => { if (!$('#start').classList.contains('hide')) return; showChronicle(); });
    $('#btnSaves').addEventListener('click', () => { if (!$('#start').classList.contains('hide')) return; showSaves(); });
    // 「更多」菜单：字号 / 音效
    const menu = $('#hudMenu');
    $('#btnMore').addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', e => { if (menu && !menu.hidden && !e.target.closest('#hudMenu') && !e.target.closest('#btnMore')) menu.hidden = true; });
    $('#hudEra').addEventListener('click', () => { if (G && !modalOpen) showRoadmap(); });
    $('#hmRoadmap').addEventListener('click', () => { menu.hidden = true; if (G) showRoadmap(); });
    $('#hmIntro').addEventListener('click', () => { menu.hidden = true; if (G) showIntro(); });
    $('#hmFont').addEventListener('click', () => {
      fontLarge = !fontLarge;
      try { localStorage.setItem('zeguo.changjuan.font.v1', fontLarge ? '1' : '0'); } catch (e) { /* 忽略 */ }
      applyFont(); refreshMenu();
    });
    $('#hmSound').addEventListener('click', () => {
      soundOn = !soundOn;
      try { localStorage.setItem('zeguo.changjuan.sound.v1', soundOn ? '1' : '0'); } catch (e) { /* 忽略 */ }
      refreshMenu();
      if (soundOn) sfx('act');
    });
    $('#hmFlow').addEventListener('click', () => {
      ambientOn = !ambientOn;
      try { localStorage.setItem('zeguo.changjuan.flow.v1', ambientOn ? '1' : '0'); } catch (e) { /* 忽略 */ }
      refreshMenu();
      if (G && !modalOpen) draw();
    });
    // 存档文件导入（隐藏的 file input，封面与存档弹窗共用）
    const fi = $('#fileImport');
    if (fi) fi.addEventListener('change', () => {
      const f = fi.files && fi.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { importSaveFromText(String(rd.result || '')); fi.value = ''; };
      rd.onerror = () => { toast('读取存档文件失败', true); fi.value = ''; };
      rd.readAsText(f);
    });
    $('#ticker').addEventListener('click', e => {
      if (!e.target.closest('#warnBtn') || !G) return;
      const danger = G.tiles.filter(t => t.use === 'polder' && (t.breached || t.dike < 22))
        .sort((a, b) => (a.breached ? 0 : a.dike) - (b.breached ? 0 : b.dike));
      if (danger.length) { sel = danger[0].id; ensureVisible(G.tiles[sel]); renderAll(); }
    });
    // 重开：自定义确认弹窗（不再用浏览器原生 confirm）
    $('#btnRestart').addEventListener('click', () => {
      if (!G || modalOpen) return;
      if (G.ended) { closeModal(); clearSave(); showStart(); return; }
      openModal(`
        <div class="modal confirm">
          <div class="m-kicker">重 开 一 卷</div>
          <h2 class="m-title">重开一卷？</h2>
          <p class="m-body">当前进度将不再保留——自动存档会被清去； <b>手动存档槽</b> 不受影响。若想留住这一卷，可先到顶栏「存档」里存入某个槽位，或「导出存档文件」。</p>
          <div class="m-actions"><button class="btn-ghost2" id="endCancel">再想想</button><button class="btn-main" id="restartGo">重开新卷</button></div>
        </div>`);
      $('#endCancel').addEventListener('click', closeModal);
      $('#restartGo').addEventListener('click', () => { closeModal(); clearSave(); showStart(); });
    });
    $('#zoomIn').addEventListener('click', () => zoomCenter(1.28));
    $('#zoomOut').addEventListener('click', () => zoomCenter(1 / 1.28));
    $('#zoomFit').addEventListener('click', fitAll);
    const mm = $('#minimap');
    let miniDrag = false;
    mm.addEventListener('pointerdown', e => { if (!G || modalOpen) return; miniDrag = true; try { mm.setPointerCapture(e.pointerId); } catch (err) {} minimapJump(e); });
    mm.addEventListener('pointermove', e => { if (miniDrag && G) minimapJump(e); });
    mm.addEventListener('pointerup', () => { if (miniDrag) { miniDrag = false; scheduleSave(); } });
    mm.addEventListener('pointercancel', () => { miniDrag = false; });
    window.addEventListener('resize', () => {
      computeGeo();
      if (G) { draw(); if (mini) updateMinimap(); }
      else drawStartBackdrop();
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (menu && !menu.hidden) { menu.hidden = true; return; }
        if (modalOpen) {
          if (document.querySelector('.modal.rec-echo') && recEchoBack) { e.preventDefault(); recEchoBack(); return; }
          if (document.querySelector('.modal.records')) { e.preventDefault(); closeRecords(); return; }
          if (document.querySelector('.modal.help, .modal.confirm, .modal.chronicle, .modal.towns, .modal.saves, .modal.intro, .modal.roadmap, .modal.echo')) { e.preventDefault(); closeModal(); return; }
        }
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        if (!modalOpen && G && undoStack.length) { e.preventDefault(); doUndo(); }
        return;
      }
      if (e.key === 'Enter' && document.activeElement === document.body) {
        if (modalOpen) {
          const cf = document.querySelector('.modal.confirm');
          const b = cf ? document.querySelector('#endCancel') : document.querySelector('#repNext, #helpClose, #chronicleClose, #townsClose, #savesClose, #introGo, #roadmapClose, #recordsClose, #echoClose');
          if (b) { e.preventDefault(); b.click(); }
        } else if (G && !G.ended) { e.preventDefault(); endTurn(); }
      }
      if (!modalOpen && G && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') { e.preventDefault(); setLayer(LAYERS[+e.key - 1].id); }
        else if (e.key === 'h' || e.key === 'H' || e.key === '?') { if ($('#start').classList.contains('hide')) { e.preventDefault(); showHelp(); } }
        else if (e.key === 'c' || e.key === 'C') { e.preventDefault(); showChronicle(); }
        else if (e.key === 't' || e.key === 'T') { e.preventDefault(); showTowns(); }
        else if (e.key === 's' || e.key === 'S') { if (G && !G.ended) { e.preventDefault(); showSaves(); } }
        else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomCenter(1.25); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomCenter(1 / 1.25); }
        else if (e.key === '0') { e.preventDefault(); fitAll(); }
      }
    });
    // 江流微光：约 11 帧/秒的轻量重绘（弹窗、封面或切走标签页时停；一次重绘约 4ms）
    setInterval(() => {
      if (!G || modalOpen || !ambientOn || document.hidden || document.body.classList.contains('starting')) return;
      flowPhase++;
      draw();
    }, 88);
    // 初始化画布尺寸
    computeGeo();
    drawStartBackdrop();
  }

  // 开始界面背后的淡地图（装饰）
  function drawStartBackdrop() {
    if (!geo) return;
    const tmp = S.createGame('rice', 20261228);
    const { dpr, W, H } = geo;
    const fit = Math.min((W - 24) / geo.mapW, (H - 24) / geo.mapH);
    const ox = (W - geo.mapW * fit) / 2 - geo.x0 * fit;
    const oy = (H - geo.mapH * fit) / 2 - geo.y0 * fit;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    ctx.setTransform(dpr * fit, 0, 0, dpr * fit, dpr * ox, dpr * oy);
    ctx.globalAlpha = 0.9;
    for (const t of tmp.tiles) {
      const water = t.terrain === 'R' || t.terrain === 'T';
      let col;
      if (water) col = WATER_COL[t.terrain];
      else if (t.use === 'wetland' || t.terrain === 'W') col = '#103746';
      else col = WILD_COL[t.terrain] || '#2b3731';
      ctx.fillStyle = col;
      hexPath(t.x, t.y, S.SIZE - 1); ctx.fill();
      ctx.strokeStyle = 'rgba(4,10,8,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // 江面连成一体
    for (const t of tmp.tiles) {
      if (t.terrain !== 'R' && t.terrain !== 'T') continue;
      ctx.fillStyle = shade(WATER_COL[t.terrain], 0.96);
      hexPath(t.x, t.y, S.SIZE - 1 + (t.terrain === 'R' ? 2 : 1.2)); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  bind();
  showStart();
  window.__ZEGUO__ = {
    version: APP_VERSION,
    get state() { return G; }, get layer() { return layer; }, get cam() { return cam; }, get geo() { return geo; },
    get floaters() { return floaters.length; }, get floaterTexts() { return floaters.map(f => f.text); }, get pulses() { return fx.filter(f => f.ring).length; },
    get sceneTiles() { return sceneMark ? [...sceneMark.tiles] : []; },
    get modalCls() { return $('#modalRoot').className; },
    screenOf(id) {
      const t = G && G.tiles[id]; if (!t || !geo || !cam) return null;
      const r = cvs.getBoundingClientRect();
      return { x: r.left + (t.x - cam.x) * cam.zoom + geo.W / 2, y: r.top + (t.y - cam.y) * cam.zoom + geo.H / 2 };
    },
    focus(id, zoom) {
      if (!G || !G.tiles[id] || !cam) return;
      if (zoom) cam.zoom = clamp(zoom, zoomMin(), ZOOM_MAX);
      cam.x = G.tiles[id].x; cam.y = G.tiles[id].y; clampCam(cam); draw(); updateMinimap(); scheduleSave();
    },
    fit() { fitAll(); }
  };
  window.addEventListener('resize', () => { if (!G) drawStartBackdrop(); });
})();
