/* 诊断用（辖域+迷雾版）：模拟认真玩的玩家，输出逐幕数据与终局，用于平衡调参 */
const Sim = require('./src/sim.js');
const fs = require('fs');

function play(originId, seed) {
  const g = Sim.createGame(originId, seed || 777);
  const spent = {};
  const add = k => { spent[k] = (spent[k] || 0) + 1; };
  const quiet = !!process.env.QUIET;
  while (!g.ended) {
    const ev = Sim.eventForTurn(g.turn);
    if (ev) Sim.applyEvent(g, ev.id, 0);
    let guard = 0, gpLeft = 0;
    while (guard++ < 60) {
      const owned = g.tiles.filter(t => Sim.isOwned(g, t));
      const ownedWild = owned.filter(t => t.use === 'wild');
      const info = owned.map(t => ({ t, a: Sim.analyzeTile(g, t) }));
      const settledRegs = g.regions.filter(r => g.tiles.some(t => t.region === r.id && t.settle > 0));
      const surveySum = Sim.surveySum(g);
      // A 危堤
      const bad = g.tiles.find(t => t.use === 'polder' && (t.breached || t.dike < 32));
      if (bad && g.gp >= 2 && Sim.canRegionAct(g, bad.region, 'maintain').ok) { Sim.regionAct(g, bad.region, 'maintain'); add('maintain'); continue; }
      // B 调查（余力 / 中后期余裕）
      if (surveySum < 10 && g.turn >= 6 && (g.gp === 1 || (g.turn >= 10 && g.gp >= 2))) {
        const reg = settledRegs.filter(r => r.survey < 2).sort((a, b) => a.survey - b.survey)[0];
        if (reg && Sim.canRegionAct(g, reg.id, 'survey').ok) { Sim.regionAct(g, reg.id, 'survey'); add('survey'); continue; }
      }
      // C 围圩
      const polders = g.tiles.filter(t => t.use === 'polder').length;
      if (g.turn >= 20 && polders < 7 && g.gp >= 4) {
        const cands = info.filter(x => ['D', 'W', 'B'].includes(x.t.terrain))
          .filter(x => Sim.canAct(g, x.t, 'polder').ok)
          .map(x => ({ ...x, pv: Sim.previewAct(g, x.t, 'polder') }))
          .filter(x => x.pv.y - x.a.y > 0.3)
          .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
        if (cands.length) { Sim.act(g, cands[0].t, 'polder'); add('polder'); continue; }
      }
      // D 辖域内开新田
      if (g.gp >= 2) {
        const cands = info.filter(x => x.t.use === 'wild' || (x.t.use === 'forage' && x.t.settle === 0))
          .map(x => ({ ...x, pv: Sim.previewAct(g, x.t, 'paddy') }))
          .filter(x => x.pv.y > 0.46 && x.pv.h < 0.5)
          .sort((a, b) => b.pv.y - a.pv.y);
        if (cands.length) { Sim.act(g, cands[0].t, 'paddy'); add('paddy'); continue; }
      }
      // E 升格聚落（无好田可开，或力有富余）
      if (g.gp >= 2) {
        const lows = g.tiles.filter(t => t.settle >= 1 && t.settle < 3).sort((a, b) => a.settle - b.settle);
        const needUp = lows.length && (ownedWild.filter(t => ['P', 'D', 'H', 'E', 'B'].includes(t.terrain)).length <= 1 || g.gp >= 4);
        if (needUp && Sim.canAct(g, lows[0], 'settle').ok) { Sim.act(g, lows[0], 'settle'); add('settle'); continue; }
      }
      // F 陂塘
      if (g.gp >= 2) {
        const cands = info.filter(x => x.t.use === 'paddy' && !x.t.pond && x.a.hD > 0.06 && x.t.settle === 0)
          .map(x => ({ ...x, pv: Sim.previewAct(g, x.t, 'pond') }))
          .filter(x => x.pv.y - x.a.y > 0.02)
          .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
        if (cands.length) { Sim.act(g, cands[0].t, 'pond'); add('pond'); continue; }
      }
      // G 立邑（视野内、辖域外的荒地）
      if (g.gp >= 3) {
        const cands = g.tiles.filter(t => (t.use === 'wild' || t.use === 'forage') && Sim.canAct(g, t, 'found').ok)
          .map(t => ({ t, sc: (t.proxRiver + t.proxLake) + (t.terrain === 'P' || t.terrain === 'D' || t.terrain === 'B' ? 0.6 : t.terrain === 'H' ? 0.2 : 0.35) }))
          .sort((a, b) => b.sc - a.sc);
        const openRegs = new Set(g.tiles.filter(t => t.settle > 0).map(t => t.region));
        const spread = cands.filter(x => !openRegs.has(x.t.region));
        const pool = spread.length ? spread : cands;
        const wantFound = pool.length && (ownedWild.filter(t => ['P', 'D', 'H', 'E', 'B'].includes(t.terrain)).length <= 2 || g.gp >= 5 || spread.length > 0);
        if (wantFound) { Sim.act(g, pool[0].t, 'found'); add('found'); continue; }
      }
      // H 旱地
      if (g.gp >= 2) {
        const cands = info.filter(x => x.t.use === 'wild')
          .map(x => ({ ...x, pv: Sim.previewAct(g, x.t, 'dry') }))
          .filter(x => x.pv.y > 0.34 && x.pv.h < 0.55)
          .sort((a, b) => b.pv.y - a.pv.y);
        if (cands.length) { Sim.act(g, cands[0].t, 'dry'); add('dry'); continue; }
      }
      // I 升格（兜底）
      if (g.gp >= 2) {
        const lows = g.tiles.filter(t => t.settle >= 1 && t.settle < 3).sort((a, b) => a.settle - b.settle);
        if (lows.length && Sim.canAct(g, lows[0], 'settle').ok) { Sim.act(g, lows[0], 'settle'); add('settle'); continue; }
      }
      // J 富余岁修
      if (g.gp >= 4) {
        const reg = g.regions.find(r => g.tiles.some(t => t.region === r.id && t.dike > 0 && t.dike < 70));
        if (reg && Sim.canRegionAct(g, reg.id, 'maintain').ok) { Sim.regionAct(g, reg.id, 'maintain'); add('maintain'); continue; }
      }
      // K 余 1 力：渔采
      if (g.gp >= 1 && g.gp <= 2) {
        const c = info.filter(x => x.t.use === 'wild' && Sim.canAct(g, x.t, 'forage').ok);
        if (c.length) { Sim.act(g, c[0].t, 'forage'); add('forage'); continue; }
      }
      break;
    }
    gpLeft = g.gp;
    if (process.env.SAVE && g.turn === +process.env.SAVE) {
      fs.writeFileSync(process.env.SAVEFILE || '.tmp_save.json', JSON.stringify({ state: Sim.serialize(g), sel: -1, lastRatio: 1.1, cam: null }));
    }
    const rep = Sim.endTurn(g);
    const settled = g.tiles.filter(t => t.settle > 0).length;
    const ownedN = g.tiles.filter(t => Sim.isOwned(g, t)).length;
    if (!quiet) {
      const evtxt = rep.events.map(e => e.type + (e.deaths ? `(-${e.deaths.toFixed(1)})` : '')).join(',');
      console.log(`t${String(rep.turn).padStart(2)} pop ${String(Math.round(rep.popBefore)).padStart(3)}→${String(Math.round(rep.popAfter)).padStart(3)} ratio ${rep.ratio.toFixed(2)} gpLeft ${gpLeft} supply ${rep.supply.toFixed(1)} need ${rep.need.toFixed(1)} 邑${settled} 域${ownedN} 圩${g.tiles.filter(t => t.use === 'polder').length} [${evtxt}]`);
    }
  }
  const f = Sim.finalScore(g);
  console.log('\nACTIONS:', JSON.stringify(spent));
  console.log(`FINAL pop ${f.pop.toFixed(0)} (${f.popScore}) res ${f.resilience} research ${f.research} overall ${f.overall} ${f.grade} | ${f.title}`);
  console.log('metrics:', JSON.stringify({ popLost: +f.metrics.popLost.toFixed(0), famines: f.metrics.famines, breaches: f.metrics.breaches, poldersBuilt: f.metrics.poldersBuilt, avgRatio: +f.avgRatio.toFixed(3), wet: f.wetlandTiles }));
  console.log('settlements:', g.tiles.filter(t => t.settle > 0).map(t => `${Sim.REGIONS[t.region].short}${t.settle}级`).join(' '), '| owned', g.tiles.filter(t => Sim.isOwned(g, t)).length, 'visible', g.tiles.filter(t => Sim.isVisible(g, t)).length);
  console.log('tiles:', JSON.stringify(g.tiles.reduce((o, t) => { o[t.use] = (o[t.use] || 0) + 1; return o; }, {})));
  return g;
}

play(process.env.ORIGIN || 'rice', +(process.env.SEED || 777));
