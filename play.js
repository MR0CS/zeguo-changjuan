/* 逻辑层多策略试玩器：play.js
 * 用法：node play.js [profile] [origin] [seed] [verbose]
 * profile: balanced（稳健均衡，默认） | tall（守着一邑精耕） | wide（广土众邑） | idle（不作为） | farmer（只种田不调查）
 * 环境变量 QUIET=1 只输出终局行；EVENT=0/1/2 选择史事第几项（默认 1=第二项，0=第一项，9=按偏好）
 */
const Sim = require('./src/sim.js');

function run(opts) {
  const { profile = 'balanced', origin = 'rice', seed = 777, verbose = false, eventPick = null, ecoTarget = 12 } = opts;
  const g = Sim.createGame(origin, seed);
  const log = [];
  let evPick = eventPick;
  while (!g.ended) {
    const ev = Sim.eventForTurn(g.turn);
    if (ev) {
      let pick = 0;
      if (evPick) pick = evPick(ev, g);
      else if (ev.id === 'evbronze') pick = profile === 'wide' ? 0 : 1;
      else if (ev.id === 'evempire') pick = (profile === 'tall' || profile === 'wide' || profile === 'empire') ? 1 : 0;
      else if (ev.id === 'evpolder') pick = (profile === 'wide' || profile === 'empire') ? 1 : 0;
      else if (ev.id === 'evjing') pick = 0;
      else if (ev.id === 'evseain') pick = (profile === 'wide' || profile === 'farmer') ? 1 : 0;
      else if (ev.id === 'evsouth') pick = (profile === 'wide' || profile === 'empire') ? 0 : 1;
      Sim.applyEvent(g, ev.id, pick);
    }
    let guard = 0, spent = 0;
    while (guard++ < 80) {
      const act = choose(g, profile, ecoTarget);
      if (!act) break;
      let r;
      if (act.kind === 'region') r = Sim.regionAct(g, act.reg, act.id);
      else r = Sim.act(g, act.tile, act.id);
      if (!r.ok) break;
      spent++;
    }
    const rep = Sim.endTurn(g);
    log.push({ t: rep.turn, pop: rep.popAfter, ratio: rep.ratio, events: rep.events.map(e => e.type + (e.deaths ? (-e.deaths).toFixed(0) : '')).join(','), settled: g.tiles.filter(t => t.settle > 0).length, owned: g.tiles.filter(t => Sim.isOwned(g, t)).length });
    if (verbose) {
      console.log(`t${String(rep.turn).padStart(2)} pop ${Math.round(rep.popBefore)}→${Math.round(rep.popAfter)} ratio ${rep.ratio.toFixed(2)} supply ${rep.supply.toFixed(1)} need ${rep.need.toFixed(1)} 邑${g.tiles.filter(t => t.settle > 0).length} 域${g.tiles.filter(t => Sim.isOwned(g, t)).length} 圩${g.tiles.filter(t => t.use === 'polder').length} 还${Sim.wetlandCount(g)} [${log[log.length - 1].events}]`);
    }
  }
  return { g, log, f: Sim.finalScore(g) };
}

function choose(g, profile, ecoTarget) {
  const S = Sim;
  if (profile === 'idle') return null;
  const base = (profile === 'careful' || profile === 'small') ? 'balanced' : profile;
  const towns = g.tiles.filter(t => t.settle > 0).length;
  const owned = g.tiles.filter(t => S.isOwned(g, t));
  const ownedWild = owned.filter(t => t.use === 'wild');
  const farmableOwned = ownedWild.filter(t => ['P', 'D', 'H', 'E', 'B'].includes(t.terrain));
  const info = owned.map(t => ({ t, a: S.analyzeTile(g, t) }));
  const settledRegs = g.regions.filter(r => g.tiles.some(t => t.region === r.id && t.settle > 0));
  const surveySum = S.surveySum(g);
  const turn = g.turn;
  const polders = g.tiles.filter(t => t.use === 'polder');
  const eraId = S.ERAS[S.eraOf(S.TURN_STARTS[Math.min(turn, S.TURNS.length - 1)])].id;
  const T = (tile, id) => ({ kind: 'act', tile, id });
  const R = (reg, id) => ({ kind: 'region', reg, id });

  // 1. 危堤
  const badThr = base === 'empire' ? 8 : 30;
  const bad = g.tiles.find(t => t.use === 'polder' && (t.breached || t.dike < badThr));
  if (bad && g.gp >= 2 && S.canRegionAct(g, bad.region, 'maintain').ok) return R(bad.region, 'maintain');

  // 2. 调查：只耗 1 力；余 1 力必查，或力有富余且进度落后时查
  if (base !== 'farmer' && surveySum < 10) {
    const cand = settledRegs.filter(r => r.survey < 2).sort((a, b) => a.survey - b.survey)[0];
    if (cand && S.canRegionAct(g, cand.id, 'survey').ok) {
      const want = g.gp === 1 || (g.gp >= 3 && surveySum < Math.min(10, Math.ceil(turn * 0.45)));
      if (want) return R(cand.id, 'survey');
    }
  }

  // 3. 主动岁修：有圩且余力 >= 4 时，堤低于 45 就先修（稳健/广土），wide 只在 < 35 时修，tall 同 balanced
  if (polders.length && base !== 'empire') {
    const weak = g.regions.find(r => g.tiles.some(t => t.region === r.id && (t.dike > 0 || t.breached) && (t.breached || t.dike < (profile === 'wide' ? 35 : 46))));
    if (weak && ((base === 'wide' && g.gp >= 6) || (base !== 'wide' && g.gp >= 4))) return R(weak.id, 'maintain');
  }

  // 4. 退田还湖（生态）：中后期把最低产的临水田亩还湖，凑足存留湿地 55 格（天然 43 + 12）；wide 不主动还
  if (base === 'balanced' && turn >= 12 && S.wetlandCount(g) < 43 + ecoTarget && g.gp >= 1) {
    const c = info.filter(x => x.t.use !== 'wetland' && ['D', 'W', 'B', 'E'].includes(x.t.terrain) && x.t.settle === 0 && S.canAct(g, x.t, 'restore').ok)
      .sort((a, b) => a.a.y - b.a.y);
    // 只在余力（1 力）或后期余裕（>=6 力）时还湖；挑最低产的田亩
    if (c.length && (g.gp <= 2 || g.gp >= 6) && c[0].a.y < 0.62) return T(c[0].t, 'restore');
  }

  // 5. 围圩：帝国水利之后，按策略上限
  const polderTarget = base === 'empire' ? 16 : base === 'tall' ? 6 : base === 'wide' ? 10 : 6;
  if (profile !== 'small' && eraId >= 4 && polders.length < polderTarget && g.gp >= 4) {
    const c = info.filter(x => ['D', 'W', 'B'].includes(x.t.terrain))
      .filter(x => S.canAct(g, x.t, 'polder').ok)
      .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'polder') }))
      .filter(x => x.pv.y - x.a.y > 0.30)
      .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
    if (c.length) return T(c[0].t, 'polder');
  }

  // 5.5 帝国：先占湖荡低地备围（若尚未到围圩之世，也先把 W/D/B 留下）
  // 6. 开垦：最优水田（含陂塘）
  if (g.pv !== 0 && g.gp >= 2 && base !== 'empire') {
    const c = info.filter(x => (x.t.use === 'wild' || (x.t.use === 'forage' && x.t.settle === 0)) && !x.t.restored)
      .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'paddy') }))
      .filter(x => x.pv.y > 0.44 && x.pv.h < 0.55)
      .sort((a, b) => b.pv.y - a.pv.y);
    if (c.length) return T(c[0].t, 'paddy');
  }

  // 6.5 筑堤护田（仅 careful）：给洪险高的水田筑堤，期望增收明显且力有富余时
  if (profile === 'careful' && g.gp >= 3) {
    const c = info.filter(x => x.t.use === 'paddy' && x.a.hR > 0.10 && x.t.dike < 40 && S.canAct(g, x.t, 'dike').ok)
      .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'dike') }))
      .filter(x => x.pv.y - x.a.y > 0.10)
      .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
    if (c.length) return T(c[0].t, 'dike');
  }
  // 7. 拓土：辖域内可垦荒地（不含山地）不足，或余力宽裕 → 升格/立邑
  const noSpace = farmableOwned.filter(t => t.use === 'wild' || t.use === 'forage').length <= (base === 'wide' ? 3 : 2);
  const wantsWide = base === 'wide' ? (g.gp >= 4 || noSpace) : (profile === 'small' ? noSpace : (g.gp >= 5 || noSpace));
  // 7a 升格：优先升有最多未开发邻域的邑，或最老的低级邑
  const upgradable = g.tiles.filter(t => t.settle >= 1 && t.settle < 3);
  if (wantsWide && upgradable.length && g.gp >= 2) {
    const cand = upgradable.sort((a, b) => a.settle - b.settle)[0];
    if (S.canAct(g, cand, 'settle').ok) return T(cand, 'settle');
  }
  // 7b 立邑：视野内的荒地（先补无邑之区，再挑近水好地）
  if (g.gp >= 3 && wantsWide && (profile !== 'small' || towns < 3)) {
    const c = g.tiles.filter(t => (t.use === 'wild' || t.use === 'forage') && S.canAct(g, t, 'found').ok)
      .map(t => ({ t, sc: (t.floodProx !== undefined ? t.floodProx : t.proxRiver) * 0.5 + t.proxLake * 0.4 + (['P', 'D', 'E', 'B'].includes(t.terrain) ? 0.5 : t.terrain === 'H' ? 0.15 : 0) }))
      .sort((a, b) => b.sc - a.sc);
    const openRegs = new Set(g.tiles.filter(t => t.settle > 0).map(t => t.region));
    const spread = c.filter(x => !openRegs.has(x.t.region));
    const pool = spread.length ? spread : c;
    if (pool.length) return T(pool[0].t, 'found');
  }

  // 8. 陂塘：给旱险较高的水田/旱地
  if (g.gp >= 2 && base !== 'empire') {
    const c = info.filter(x => (x.t.use === 'paddy' || x.t.use === 'dry') && !x.t.pond && x.a.hD > 0.055 && x.t.settle === 0)
      .map(x => ({ ...x, pv: S.previewAct(g, x.t, 'pond') }))
      .filter(x => x.pv.y - x.a.y > 0.025)
      .sort((a, b) => (b.pv.y - b.a.y) - (a.pv.y - a.a.y));
    if (c.length) return T(c[0].t, 'pond');
  }

  // 9. 升格兜底
  if (g.gp >= 2) {
    const cand = g.tiles.filter(t => t.settle >= 1 && t.settle < 3).sort((a, b) => a.settle - b.settle)[0];
    if (cand && S.canAct(g, cand, 'settle').ok) return T(cand, 'settle');
  }

  // 10. 旱地
  if (g.gp >= 2) {
    const c = info.filter(x => x.t.use === 'wild' && !x.t.restored).map(x => ({ ...x, pv: S.previewAct(g, x.t, 'dry') }))
      .filter(x => x.pv.y > 0.34 && x.pv.h < 0.55).sort((a, b) => b.pv.y - a.pv.y);
    if (c.length) return T(c[0].t, 'dry');
  }

  // 11. 余力：渔采 / 岁修
  if (g.gp >= 1 && g.gp <= 2) {
    const c = info.filter(x => x.t.use === 'wild' && !x.t.restored && S.canAct(g, x.t, 'forage').ok).map(x => ({ ...x, pv: S.previewAct(g, x.t, 'forage') })).sort((a, b) => b.pv.y - a.pv.y);
    if (c.length) return T(c[0].t, 'forage');
  }
  if (g.gp >= 4) {
    const reg = g.regions.find(r => g.tiles.some(t => t.region === r.id && t.dike > 0 && t.dike < 70));
    if (reg && S.canRegionAct(g, reg.id, 'maintain').ok) return R(reg.id, 'maintain');
  }
  if (g.gp >= 1) {
    const c = info.filter(x => x.t.use === 'wild' && S.canAct(g, x.t, 'forage').ok).map(x => ({ ...x, pv: S.previewAct(g, x.t, 'forage') })).sort((a, b) => b.pv.y - a.pv.y);
    if (c.length) return T(c[0].t, 'forage');
  }
  return null;
}

module.exports = { run, choose };

if (require.main === module) {
  const profile = process.argv[2] || 'balanced';
  const origin = process.argv[3] || 'rice';
  const seed = +(process.argv[4] || 777);
  const verbose = process.argv[5] === 'v';
  const { g, f } = run({ profile, origin, seed, verbose });
  console.log('\nFINAL', profile, origin, seed, '| pop', f.pop.toFixed(0), '(' + f.popScore + ')', 'res', f.resilience, 'research', f.research, 'overall', f.overall, f.grade, '|', f.title);
  console.log('metrics:', JSON.stringify({ popLost: +f.metrics.popLost.toFixed(0), famines: f.metrics.famines, breaches: f.metrics.breaches, polders: f.metrics.poldersBuilt, polderNow: g.tiles.filter(t => t.use === 'polder').length, avgRatio: +f.avgRatio.toFixed(3), eco: f.wetlandTiles, restored: f.metrics.restored }));
  console.log('settlements:', g.tiles.filter(t => t.settle > 0).map(t => `${Sim.REGIONS[t.region].short}${t.settle}级`).join(' ') || '-', '| owned', g.tiles.filter(t => Sim.isOwned(g, t)).length, 'visible', g.tiles.filter(t => Sim.isVisible(g, t)).length, '| tiles', JSON.stringify(g.tiles.reduce((o, t) => { o[t.use] = (o[t.use] || 0) + 1; return o; }, {})));
}
