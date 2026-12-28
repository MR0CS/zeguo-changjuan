/* 批量试玩统计：node batch.js [profiles] [origins] [seeds...] */
const { run } = require('./play.js');
const profiles = (process.argv[2] || 'balanced,tall,wide,farmer,idle').split(',');
const origins = (process.argv[3] || 'rice,forage,millet').split(',');
const seeds = (process.argv[4] || '11,22,33,44,55,66').split(',').map(Number);
const verboseOut = process.env.V === '1';
for (const p of profiles) {
  const all = [];
  for (const o of origins) {
    for (const s of seeds) {
      const { g, f } = run({ profile: p, origin: o, seed: s });
      const row = { o, s, pop: Math.round(f.pop), popS: f.popScore, res: f.resilience, sch: f.research, all: f.overall, grade: f.grade, title: f.title, lost: f.metrics.popLost, fam: f.metrics.famines, br: f.metrics.breaches, pol: g.tiles.filter(t => t.use === 'polder').length, avgR: f.avgRatio, eco: f.wetlandTiles, owned: g.tiles.filter(t => Sim.isOwned(g, t)).length, ratio: f.avgRatio };
      all.push(row);
      if (verboseOut) console.log(`${p.padEnd(8)} ${o.padEnd(6)} s${String(s).padStart(2)} pop ${String(row.pop).padStart(3)}(${String(row.popS).padStart(3)}) res ${row.res} sch ${row.sch} all ${row.all} ${row.grade} | ${row.title} lost ${row.lost.toFixed(0)} fam ${row.fam} br ${row.br} pol ${row.pol} eco ${row.eco} owned ${row.owned}`);
    }
  }
  const grades = all.reduce((m, r) => (m[r.grade] = (m[r.grade] || 0) + 1, m), {});
  const avg = k => (all.reduce((s, r) => s + r[k], 0) / all.length).toFixed(1);
  const titles = all.reduce((m, r) => (m[r.title.split(' ')[0]] = (m[r.title.split(' ')[0]] || 0) + 1, m), {});
  console.log(`== ${p}: n=${all.length} pop ${Math.min(...all.map(r => r.pop))}-${Math.max(...all.map(r => r.pop))} avg ${avg('pop')} | score ${Math.min(...all.map(r => r.all))}-${Math.max(...all.map(r => r.all))} avg ${avg('all')} | grades ${JSON.stringify(grades)} | popLost avg ${avg('lost')} avgRatio ${avg('avgR')} eco ${avg('eco')} owned ${avg('owned')} polders ${avg('pol')}`);
  console.log('   titles:', JSON.stringify(titles));
}
