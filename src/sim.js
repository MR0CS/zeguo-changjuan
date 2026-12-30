/* =========================================================================
 * 泽国长卷 · 核心模拟 (sim.js)
 * 长江中下游长时段人—水反馈经营模拟：距今 10,000 年 → 公元 1500 年
 * 纯逻辑，无 DOM 依赖，可在 Node 中独立测试。
 * ========================================================================= */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ 基本常量
  const ROWS = 18, COLS = 24, SIZE = 34;
  const HEXW = Math.sqrt(3) * SIZE;       // 58.89 px
  const ROWSTEP = 1.5 * SIZE;             // 51 px
  const POP_NEED = 0.12;                  // 每万人每回合口粮
  const GMAX = 0.40;                      // 百年增长系数
  const FLOOD_AMP_K = 0.04;               // 每单位蓄洪损失抬升洪水的系数

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clamp01 = v => clamp(v, 0, 1);
  const lerp = (a, b, t) => a + (b - a) * t;

  function hash(r, c, salt) {
    const x = Math.sin(r * 127.1 + c * 311.7 + (salt || 0) * 74.7) * 43758.5453123;
    return x - Math.floor(x);
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    const f = function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.getState = () => a >>> 0;
    f.setState = v => { a = v >>> 0; };
    return f;
  }

  // ------------------------------------------------------------------ 地图数据
  // ------------------------------------------------------------------ 地图数据
  // 18×24 = 432 格六边形地图（odd-r 偏移）。TERR 只写基础地形：
  //   M 山地  H 丘陵  P 冲积平原  D 低洼湖沼地  E 河口三角洲
  // 河道（RIVER_PATH 长江干流 + TRIBUTARIES 十条支流）占格为 R / T；
  // 紧邻河道的 P / D 在 buildTiles 中自动化为 B（河滩地）；LAKE_CELLS 的格子化为 W（湖泊湿地）。
  const TERR = [
    'MMMMPHHMMMMMMMPPPPPPPPPP',
    'MMMMPHHMMMMMMHHPPPPPPPPP',
    'MMPPPPPHPHHHHHPHHPPDDDDP',
    'HHHHHHHPPPPHHHPHHPPDDDDP',
    'HHHHHHHPPPPPDDDDDPPPDDPP',
    'HPDDPPPPPPPPDDDDDHPPPPPP',
    'HPDDDPPPPPPPDDDDDHPPPPPP',
    'HPDDDPPPPPPPPPPPPPPPPPPP',
    'HPDDDPPPPPPPPPPPPPPPPPPP',
    'HHPPPPPHHHPPPPPPPPPPPPPE',
    'HHPDDDDDDHPPPPPPHHPPPPHE',
    'HHPPPPPPPPPDDDPPHHMDDDEE',
    'PPDDPPPPPPPPPPPPHHMMPPEE',
    'MMHHDDPPPPPPPPPPHMMMPPPE',
    'MMHHDDPPPPPPPPPPHHHPPPEE',
    'MMMHPPDDDHHPDDDDDHHDDMHH',
    'MMMHPPHHHDDDDDDDDHHDDMHH',
    'MMMHPPHHHPPHHHPPPHHMMMHH'
  ];

  // 长江干流（出三峡 → 荆江曲流 → 城陵矶 → 武汉 → 九江 → 皖江 → 南京 → 河口），共 35 格
  const RIVER_PATH = [[8, 0], [8, 1], [8, 2], [8, 3], [9, 3], [10, 4], [10, 5], [9, 5], [8, 6], [8, 7], [9, 7], [8, 8], [8, 9], [8, 10], [7, 10], [8, 11], [8, 12], [9, 12], [10, 13], [10, 14], [10, 15], [9, 15], [8, 16], [8, 17], [8, 18], [9, 18], [8, 19], [7, 19], [7, 20], [8, 21], [8, 22], [9, 22], [10, 22], [10, 23], [11, 23]];

  // 十条支流（占格，汇入干流或湖泊）
  const TRIBUTARIES = {
    han: [[0, 2], [0, 3], [0, 4], [1, 4], [2, 5], [2, 6], [3, 6], [4, 7], [4, 8], [5, 8], [6, 9], [7, 9]],
    yuan: [[17, 1], [16, 2], [16, 3], [15, 3], [14, 4], [14, 5]],
    zi: [[17, 4], [16, 5], [15, 5]],
    xiang: [[17, 5], [16, 6], [16, 7], [15, 7]],
    xiu: [[11, 10], [12, 11], [12, 12], [13, 12]],
    gan: [[17, 11], [17, 12], [17, 13], [17, 14], [16, 15]],
    fu: [[17, 17], [16, 17], [16, 16], [15, 16]],
    xin: [[16, 19], [15, 18], [14, 18], [14, 17]],
    qingyi: [[12, 18], [11, 18], [10, 18], [9, 17]],
    wusong: [[14, 23], [13, 23], [12, 23]]
  };
  const RIVER_NAMES = { chang: '长江干流', han: '汉水', yuan: '沅水', zi: '资水', xiang: '湘江', xiu: '修水', gan: '赣江', fu: '抚河', xin: '信江', qingyi: '青弋江', wusong: '吴淞江' };
  // 各河的洪泛权重：长江干流 1.0，汉水次之，大支流 0.7 上下，小支流 0.3–0.5；仅用于洪险（proxRiver 仍按水缘均等）
  const RIVER_WEIGHT = { chang: 1.0, han: 0.85, yuan: 0.70, xiang: 0.70, gan: 0.70, zi: 0.50, xiu: 0.45, fu: 0.50, xin: 0.50, qingyi: 0.45, wusong: 0.30 };

  const LAKE_CELLS = {
    dongting: { name: '洞庭湖', cells: [[11, 5], [11, 6], [11, 7], [12, 4], [12, 5], [12, 6], [12, 7], [12, 8], [13, 5], [13, 6], [13, 7], [13, 8], [14, 6], [14, 7]], labelAt: [6.05, 12.2] },
    poyang: { name: '鄱阳湖', cells: [[12, 14], [12, 15], [13, 13], [13, 14], [13, 15], [14, 13], [14, 14], [14, 15], [14, 16], [15, 14], [15, 15]], labelAt: [13.75, 13.55] },
    taihu: { name: '太湖', cells: [[12, 20], [12, 21], [13, 19], [13, 20], [13, 21], [13, 22], [14, 19], [14, 20], [14, 21], [15, 20], [15, 21]], labelAt: [20.1, 13.55] },
    chaohu: { name: '巢湖', cells: [[4, 13], [4, 14], [5, 13], [5, 14]], labelAt: [13.2, 4.62] },
    honghu: { name: '洪湖', cells: [[6, 3], [7, 3], [7, 4]], labelAt: [3.05, 6.62] }
  };

  const REGIONS = [
    { id: 0, name: '江汉平原', short: '江汉', labelAt: [3.6, 2.8] },
    { id: 1, name: '洞庭湖平原', short: '洞庭', labelAt: [3.4, 17.4] },
    { id: 2, name: '鄱阳湖—赣江下游', short: '鄱阳', labelAt: [12.3, 17.4] },
    { id: 3, name: '皖江—巢湖', short: '皖江', labelAt: [12.7, 1.55] },
    { id: 4, name: '太湖—长江三角洲', short: '太湖', labelAt: [20.3, 5.5] }
  ];

  function regionOf(r, c) {
    if (c <= 9) return r <= 8 ? 0 : 1;
    if (c <= 16) return r <= 8 ? 3 : 2;
    return r <= 3 ? 3 : 4;
  }

  // ------------------------------------------------------------------ 聚落命名
  // 每区一册邑名：立邑时按坐标散列取一未用之名，加「邑」字；存于 tile.sname，随存档保存。
  const SETTLE_NAMES = {
    0: ['云梦', '竟陵', '安陆', '江陵', '郢都', '沔阳', '夏口', '沙羡', '州陵', '西陵', '荆台', '章华', '乐乡', '槐市', '蒲骚', '长坂'],
    1: ['长沙', '益阳', '罗汭', '湘阴', '沅陵', '澧阳', '巴陵', '临湘', '茶陵', '零陵', '衡阳', '资阳', '龙阳', '武陵', '辰阳', '湘浦'],
    2: ['余汗', '南昌', '庐陵', '柴桑', '彭泽', '艾城', '海昏', '枭阳', '新淦', '南城', '雩都', '修水', '信安', '抚川', '南野', '南康'],
    3: ['皖口', '庐江', '居巢', '无为', '历阳', '丹阳', '宣城', '芜湖', '舒城', '桐城', '濡须', '枞阳', '池阳', '青阳', '陵阳', '石城'],
    4: ['姑苏', '会稽', '吴兴', '嘉兴', '松江', '毗陵', '阳羡', '余杭', '海盐', '由拳', '乌程', '华亭', '娄东', '震泽', '甬东', '剡溪']
  };
  function ensureSettleNames(state) {
    const used = new Set();
    const list = state.tiles.filter(t => t.settle > 0).sort((a, b) => a.id - b.id);
    for (const t of list) if (t.sname) used.add(t.sname);
    for (const t of list) {
      if (t.sname) continue;
      const pool = SETTLE_NAMES[t.region] || SETTLE_NAMES[0];
      const h = Math.abs(Math.sin((t.id + 1) * 12.9898 + t.region * 7.71 + (state.seed || 1) * 0.00037) * 43758.5453) % 1;
      const start = Math.floor(h * pool.length);
      let name = '';
      for (let k = 0; k < pool.length; k++) {
        const cand = pool[(start + k) % pool.length] + '邑';
        if (!used.has(cand)) { name = cand; break; }
      }
      if (!name) {
        const base = REGIONS[t.region].short;
        const alts = ['新邑', '别邑', '远邑', '外邑'];
        for (let i = 0; i < alts.length && !name; i++) { const cand = base + alts[i]; if (!used.has(cand)) name = cand; }
        if (!name) { let n = 2; while (used.has(base + '邑' + n)) n++; name = base + '邑' + n; }
      }
      t.sname = name; used.add(name);
    }
    return state;
  }
  function settleName(tile) { return (tile && tile.sname) || ''; }
  function clearSettleName(tile) { if (tile) delete tile.sname; }

  const TERRAIN_NAMES = { M: '山地', H: '丘陵', P: '冲积平原', D: '低洼湖沼地', W: '湖泊湿地', E: '河口三角洲', B: '河滩地', R: '大江河道', T: '支流河道' };

  const USE = {
    wild: { name: '荒芜', base: 0.00 },
    river: { name: '江河水道', base: 0.06 },
    wetland: { name: '湖沼湿地', base: 0.09 },
    forage: { name: '渔猎采集', base: 0.42 },
    paddy: { name: '水田', base: 1.20 },
    dry: { name: '旱地', base: 0.76 },
    polder: { name: '圩田', base: 1.95 }
  };

  // 河滩地（B）：水滨新淤，最宜稻作（paddy 1.06），然地势低、紧邻河道，洪险为诸地形之最；
  //              距水至近，旱损几可忽略；可围圩、可立邑、可还滩。
  const SUIT = {
    paddy: { M: 0, H: 0.30, P: 1.0, D: 1.0, W: 0.82, E: 0.86, B: 1.06 },
    dry: { M: 0, H: 0.82, P: 1.0, D: 0.78, W: 0.55, E: 0.72, B: 0.86 },
    polder: { M: 0, H: 0, P: 0.95, D: 1.0, W: 0.92, E: 0.82, B: 1.02 },
    forage: { M: 0.65, H: 0.9, P: 0.55, D: 0.95, W: 0, E: 0.7, B: 0.95 }
  };

  const WLOG_TOL = { paddy: 0.45, dry: 1.0, polder: 0.22, forage: 0.25, wetland: 0.12 };
  const DROUGHT_TOL = { paddy: 1.0, polder: 0.95, dry: 0.45, forage: 0.18, wetland: 0.05 };
  const CULT = { paddy: 1, dry: 1, polder: 1, forage: 1 };

  const TRAITS = ['none', 'silt', 'clay', 'peat'];
  const TRAIT_NAMES = { none: '寻常土性', silt: '古河道淤沙', clay: '黏重低洼', peat: '泥炭洼地' };
  const TRAIT_DESC = {
    none: '未见特殊土性。',
    silt: '古河道淤积的沃土：水田、圩田、旱地岁入 +15%。',
    clay: '黏土滞水：内涝风险 +20%。',
    peat: '泥炭保水：干旱损失 −20%。'
  };

  // ------------------------------------------------------------------ 时代与纪年
  const TURN_STARTS = [10000, 9500, 9000, 8500, 8000, 7500, 7000, 6500, 6000, 5500, 5000, 4500,
    4000, 3750, 3500, 3250, 3000, 2750, 2500, 2250, 2000, 1750, 1500, 1250,
    1000, 900, 800, 700, 600, 500];
  const END_BP = 450;

  const ERAS = [
    { id: 0, name: '稻作萌芽', full: '采集渔猎 · 稻作萌芽', base: 4, mult: 0.55 },
    { id: 1, name: '稻作扩张', full: '稻作扩张 · 聚落初兴', base: 4, mult: 0.72 },
    { id: 2, name: '筑城与分化', full: '筑城 · 礼仪 · 区域分化', base: 5, mult: 0.86 },
    { id: 3, name: '青铜与早期国家', full: '青铜 · 城邑 · 早期国家', base: 5, mult: 1.00 },
    { id: 4, name: '帝国水利', full: '铁器 · 陂塘 · 屯田', base: 6, mult: 1.18 },
    { id: 5, name: '圩田时代', full: '圩田 · 复种 · 围湖垦殖', base: 8, mult: 1.40 }
  ];

  function eraOf(bp) {
    return bp >= 7500 ? 0 : bp >= 5500 ? 1 : bp >= 4000 ? 2 : bp > 2000 ? 3 : bp >= 1000 ? 4 : 5;
  }

  const TURNS = TURN_STARTS.map((bp, i) => {
    const end = i + 1 < TURN_STARTS.length ? TURN_STARTS[i + 1] : END_BP;
    return { idx: i, startBP: bp, endBP: end, span: bp - end, era: eraOf(bp) };
  });

  function adOf(bp) { return 1950 - bp; }
  function turnLabel(t) {
    const T = TURNS[t]; const ad = adOf(T.startBP);
    return ad >= 1 ? `公元 ${ad} 年` : `公元前 ${1 - ad} 年`;
  }
  function yearLine(t) {
    const T = TURNS[t]; const ad = adOf(T.startBP), adEnd = adOf(T.endBP);
    const f = x => x >= 1 ? `公元 ${x} 年` : `公元前 ${1 - x} 年`;
    return `距今 ${T.startBP.toLocaleString('en-US')}—${T.endBP.toLocaleString('en-US')} 年（${f(ad)}—${f(adEnd)}）`;
  }
  function bigYear(t) {
    const bp = TURNS[t].startBP, ad = adOf(bp);
    return ad >= 1 ? `公元 ${ad} 年` : `公元前 ${1 - ad} 年`;
  }

  // ------------------------------------------------------------------ 气候序列
  const FLOOD_PRESS = [0.86, 0.86, 0.84, 0.80, 0.80, 0.76, 0.72, 0.70, 0.68, 0.65, 0.64, 0.66,
    0.68, 0.70, 0.72, 0.72, 0.74, 0.75, 0.76, 0.78, 0.80, 0.82, 0.85, 0.86,
    0.90, 0.94, 0.96, 1.00, 1.04, 1.08];
  const DROUGHT_PRESS = [0.18, 0.18, 0.20, 0.36, 0.22, 0.20, 0.20, 0.20, 0.22, 0.24, 0.26, 0.66,
    0.34, 0.30, 0.30, 0.32, 0.32, 0.34, 0.34, 0.36, 0.36, 0.38, 0.38, 0.40,
    0.40, 0.42, 0.42, 0.44, 0.46, 0.48];
  const WET_PRESS = [1.06, 1.06, 1.02, 0.96, 0.96, 0.92, 0.90, 0.88, 0.86, 0.84, 0.82, 0.82,
    0.86, 0.86, 0.88, 0.88, 0.90, 0.90, 0.92, 0.92, 0.94, 0.94, 0.96, 0.96,
    0.98, 1.00, 1.00, 1.02, 1.02, 1.04];
  // 海面（相对今日）：冰后期海侵自 10,000 BP 起回升，至 7,000 BP 前后接近今位，此后大体稳定。
  // 它影响的是三角洲与滨海低地的海潮/咸潮顶托之险。
  const SEA = [0.55, 0.68, 0.80, 0.90, 0.97, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00];

  function climate(t) {
    const fp = FLOOD_PRESS[t], dp = DROUGHT_PRESS[t], wp = WET_PRESS[t];
    return {
      floodPress: fp, droughtPress: dp, wetPress: wp,
      sea: t < SEA.length ? SEA[t] : 1.00,
      pFlood: clamp(0.12 + 0.32 * (fp - 0.70), 0.05, 0.34),
      pDrought: clamp(0.04 + 0.20 * dp, 0.03, 0.2)
    };
  }

  // ------------------------------------------------------------------ 起源
  const ORIGINS = [
    {
      id: 'rice', name: '稻作先民', tag: '水田为本',
      desc: '长江中下游最早的一批稻作村落。水田已开、陂塘初凿；深谙水之利，亦知水之患。',
      bonus: '水田旱损 −14%；陂塘抗旱之力 +15%',
      mods: { paddyDrought: 0.86, forageBonus: 1.0, dryDrought: 1.0, pondMult: 1.15 }, pop: 13
    },
    {
      id: 'forage', name: '渔猎泽民', tag: '泽畔为生',
      desc: '以湖荡为田园，以舟楫为耒耜。渔捞采集不惧水旱，江河湖荡之利尤厚，却难养众多人口。',
      bonus: '渔猎采集 +32%；江河湖荡渔利 +50%',
      mods: { paddyDrought: 1.0, forageBonus: 1.32, dryDrought: 1.0, waterBonus: 1.5 }, pop: 12
    },
    {
      id: 'millet', name: '旱作先民', tag: '岗地为田',
      desc: '先民在岗地高埠之上种粟栽麻，避开水泽之患；耐旱而薄收，宜于丘陵高埠。',
      bonus: '旱地旱损 −24%；旱地岁入 +18%',
      mods: { paddyDrought: 1.05, forageBonus: 1.0, dryDrought: 0.76, dryBonus: 1.18 }, pop: 13
    }
  ];

  // ------------------------------------------------------------------ 行动
  const ACTIONS = {
    found: { id: 'found', label: '立邑建聚落', cost: 3, group: '聚落', icon: '邑', desc: '在聚落视野之内、辖域之外的荒地或田亩上另立新邑（一级）。新邑自成一辖域：周围 1 格可开垦，2 格之内可探明；日后可升格以扩辖域。' },
    paddy: { id: 'paddy', label: '垦为水田', cost: 2, group: '垦殖', icon: '禾', desc: '引水种稻，岁入最厚。喜水亦畏水：近水才得丰稔，洪涝则损；旱时需陂塘。' },
    dry: { id: 'dry', label: '垦为旱地', cost: 2, group: '垦殖', icon: '粟', desc: '种粟、麦、麻。耐旱怕涝，宜岗地高处；产出仅为水田之六成。' },
    forage: { id: 'forage', label: '林泽渔采', cost: 1, group: '垦殖', icon: '渔', desc: '渔猎采集。岁入微薄，却旱涝保收，可作荒年之备。' },
    polder: { id: 'polder', label: '围圩为田', cost: 4, group: '垦殖', icon: '圩', desc: '筑堤、排水，把湖滨洼地围成圩田（湖田）。岁入远胜寻常水田，但堤防每年失修，须岁修；且每围一圩，流域蓄洪之水便少一分，洪水为之增高。' },
    dike: { id: 'dike', label: '筑堤 / 加固', cost: 2, group: '水利', icon: '堤', desc: '御洪护田。堤高则洪险递减；无人岁修则逐年颓圮——堤在，田安；堤溃，圩没。' },
    pond: { id: 'pond', label: '开凿陂塘', cost: 2, group: '水利', icon: '塘', desc: '蓄水抗旱。大降干旱损失，离河湖稍远的水田尤赖此塘。' },
    settle: { id: 'settle', label: '升格聚落', cost: 2, group: '聚落', icon: '城', desc: '扩建本地聚落一级（最高三级）：辖域与视野各外扩一圈，本地岁入 +5%；聚落共前 10 级每级 +0.35 治理力（至多 +3.5）。若毁于洪水，则前功尽弃。' },
    restore: { id: 'restore', label: '退田还湖', cost: 1, group: '垦殖', icon: '泽', desc: '废堤毁堰，还地于水。岁入归零，却恢复蓄洪之量、压低全流域洪势，并增添存留湿地（永续之评）；聚落所在之地不可还湖。' }
  };

  // ------------------------------------------------------------------ 聚落辖域、视野与战争迷雾
  const SETTLE_RADIUS = [0, 1, 2, 3];     // 聚落等级 → 辖域半径（格）
  const SIGHT_EXTRA = 1;                   // 视野比辖域多出的一圈

  function hexDistRC(r1, c1, r2, c2) {
    const x1 = c1 - ((r1 - (r1 & 1)) >> 1), z1 = r1, y1 = -x1 - z1;
    const x2 = c2 - ((r2 - (r2 & 1)) >> 1), z2 = r2, y2 = -x2 - z2;
    return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
  }
  function radiusOf(level) { return SETTLE_RADIUS[level] || 0; }
  function nearestSettle(state, tile) {
    let best = null, bd = 99;
    for (const s of state.tiles) {
      if (s.settle > 0) {
        const d = hexDistRC(s.r, s.c, tile.r, tile.c);
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best ? { s: best, d: bd, r: radiusOf(best.settle) } : null;
  }
  function isOwned(state, tile) { const n = nearestSettle(state, tile); return !!n && n.d <= n.r; }
  function isVisible(state, tile) { const n = nearestSettle(state, tile); return !!n && n.d <= n.r + SIGHT_EXTRA; }
  function ownedIds(state) { const o = new Set(); for (const t of state.tiles) if (isOwned(state, t)) o.add(t.id); return o; }
  function neighborTiles(state, tile) { return state.tiles.filter(x => hexDistRC(x.r, x.c, tile.r, tile.c) === 1); }

  // ------------------------------------------------------------------ 使能赛局
  function buildTiles(seed) {
    // 河道归属（chang / han / xiang / yuan / gan / xin / qingyi）
    const riverOwner = {};
    RIVER_PATH.forEach(([r, c]) => { riverOwner[r + ',' + c] = 'chang'; });
    for (const k of Object.keys(TRIBUTARIES)) for (const [r, c] of TRIBUTARIES[k]) riverOwner[r + ',' + c] = k;

    const riverCells = [];
    Object.keys(riverOwner).forEach(k => { const [r, c] = k.split(',').map(Number); if (r >= 0 && r < ROWS && c >= 0 && c < COLS) riverCells.push({ r, c, k: riverOwner[k] }); });
    const lakeCells = [], lakeCellKey = {};
    Object.keys(LAKE_CELLS).forEach(k => LAKE_CELLS[k].cells.forEach(([r, c]) => { lakeCells.push({ r, c, k }); lakeCellKey[r + ',' + c] = k; }));

    const tiles = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const terra = TERR[r][c];
        let dRiver = 99;
        for (const rc of riverCells) { const d = hexDistRC(r, c, rc.r, rc.c); if (d < dRiver) dRiver = d; }
        // 洪泛水缘：按河川规模加权（干流 1.0、大支流 0.7、小支流 0.3–0.5），衰减同 proxRiver
        let floodProx = 0;
        for (const rc of riverCells) {
          const d = hexDistRC(r, c, rc.r, rc.c);
          const w = RIVER_WEIGHT[rc.k] || 0.5;
          const v = d === 0 ? w : w * 0.95 * Math.pow(0.68, d - 1);
          if (v > floodProx) floodProx = v;
        }
        let terrain = terra;
        // 河滩地：紧邻河道的冲积平原 / 低洼地
        if (dRiver === 1 && (terra === 'P' || terra === 'D')) terrain = 'B';
        const riverKey = riverOwner[r + ',' + c] || null;
        if (riverKey) terrain = riverKey === 'chang' ? 'R' : 'T';
        const lakeId = lakeCellKey[r + ',' + c] || null;
        if (lakeId) terrain = 'W';

        let dLake = 99;
        for (const lc of lakeCells) { const d = hexDistRC(r, c, lc.r, lc.c); if (d < dLake) dLake = d; }
        const proxRiver = riverKey ? 1 : 0.95 * Math.pow(0.68, Math.max(0, dRiver - 1));
        const proxLake = terrain === 'W' ? 1 : 0.72 * Math.pow(0.68, Math.max(0, dLake - 1));

        const x = HEXW * (c + 0.5 * (r & 1)), y = ROWSTEP * r;
        const base = { M: 88, H: 68, P: 46, D: 24, W: 5, E: 12, B: 20, R: 8, T: 14 }[terrain];
        const vr = { M: 7, H: 6, P: 7, D: 5, W: 2, E: 3, B: 4, R: 2, T: 3 }[terrain];
        let elev = base + (hash(r, c, seed + 3) - 0.5) * 2 * vr;
        if (c >= COLS - 2 && !['W', 'M', 'R', 'T'].includes(terrain)) elev -= 4;
        elev = clamp(elev, 2, 96);

        const region = regionOf(r, c);

        // 隐伏土性（调查后可见）
        let trait = 'none';
        if (!lakeId && !['M', 'W', 'R', 'T'].includes(terrain)) {
          const th = hash(r, c, seed + 11);
          trait = th < 0.24 ? 'silt' : th < 0.45 ? 'clay' : th < 0.61 ? 'peat' : 'none';
        }

        const use = terrain === 'W' ? 'wetland' : (terrain === 'R' || terrain === 'T') ? 'river' : 'wild';
        tiles.push({
          id: tiles.length, r, c, x, y, region, terrain, lakeId, river: riverKey, elev: +elev.toFixed(1),
          proxRiver: +proxRiver.toFixed(3), proxLake: +proxLake.toFixed(3), floodProx: +floodProx.toFixed(3),
          dRiver, dLake, trait, use,
          pond: false, dike: 0, settle: 0, breached: false, breachTurn: -1, restored: false,
          lastAct: null
        });
      }
    }
    return tiles;
  }

  // ------------------------------------------------------------------ 创建
  function createGame(originId, seed) {
    seed = (seed === undefined ? 20261228 : seed) >>> 0;
    const origin = ORIGINS.find(o => o.id === originId) || ORIGINS[0];
    const tiles = buildTiles(seed);
    const state = {
      seed, _rng: mulberry32(seed), _ver: 0,
      originId: origin.id, turn: 0, ended: false,
      tiles,
      regions: REGIONS.map(r => ({ id: r.id, name: r.name, short: r.short, survey: 0 })),
      pop: origin.pop, gp: 0, gpMax: 0,
      mods: {
        paddyDrought: origin.mods.paddyDrought,
        forageBonus: origin.mods.forageBonus,
        dryDrought: origin.mods.dryDrought,
        dryBonus: origin.mods.dryBonus || 1,
        waterBonus: origin.mods.waterBonus || 1,
        pondMult: origin.mods.pondMult || 1,
        polderYield: 1.0, storageWeight: 1.0,
        riceBonus: 0, gpBonus: 0, settleDiscount: 0
      },
      buffs: { paddyShield: 0, forage: 0, mortShield: 0 },
      floodReg: [1, 1, 1, 1, 1],
      lakeExpanded: false,
      log: [],
      history: [],
      metrics: {
        ratioSum: 0, ratioN: 0, popLost: 0, maxPop: origin.pop, famines: 0,
        breaches: 0, poldersBuilt: 0, restored: 0, floodYears: 0, droughtYears: 0,
        floodDeaths: 0, famineDeaths: 0, tides: 0
      },
      origin
    };

    // 先民随机择一水滨立邑（出生点随机）
    // 每个子区各挑出几处「土宜足以养人」的水滨沃土，再随机择一区、择一地
    const regionCands = REGIONS.map(rg => {
      const list = tiles.filter(t => t.region === rg.id && ['P', 'D', 'E', 'B'].includes(t.terrain) && (t.proxRiver + t.proxLake) >= 0.28)
        .map(t => {
          const good = neighborTiles(state, t).filter(n => ['P', 'D', 'E', 'B'].includes(n.terrain) && n.use === 'wild');
          const ys = good.map(n => analyzeTile(state, simulateTile(n, 'paddy')).y).sort((a, b) => b - a);
          return { t, good: good.length, score: (ys[0] || 0) + (ys[1] || 0) + (ys[2] || 0) };
        })
        .filter(x => x.good >= 3)
        .sort((a, b) => b.score - a.score);
      return { rg, list };
    }).filter(x => x.list.length);
    const rng0 = state._rng;
    const pickR = regionCands.length ? regionCands[Math.floor(rng0() * regionCands.length)] : { list: [{ t: tiles.find(t => t.terrain === 'P') }] };
    const top = pickR.list.filter(x => x.score >= pickR.list[0].score * 0.86).slice(0, 8);
    const spawn = top[Math.floor(rng0() * top.length)].t;
    spawn.settle = 1;
    if (spawn.use === 'wild') spawn.use = 'forage';
    state.spawnId = spawn.id;
    ensureSettleNames(state);

    // 起始开发：只在邑郊第一圈（辖域）之内
    const ring = neighborTiles(state, spawn).filter(t => t.use === 'wild' && t.terrain !== 'M' && t.terrain !== 'W');
    const byWater = (a, b) => (b.proxRiver + b.proxLake) - (a.proxRiver + a.proxLake);
    if (origin.id === 'rice') {
      ring.slice().sort(byWater).slice(0, 3).forEach((t, i) => { t.use = 'paddy'; if (i === 0) t.pond = true; });
      ring.filter(t => t.use === 'wild').forEach(t => { t.use = 'forage'; });
    } else if (origin.id === 'forage') {
      ring.slice().sort((a, b) => b.proxLake - a.proxLake).slice(0, 3).forEach(t => { t.use = 'forage'; });
      const rest = ring.filter(t => t.use === 'wild').sort(byWater);
      rest.slice(0, 2).forEach((t, i) => { t.use = 'paddy'; if (i === 0) t.pond = true; });
      rest.slice(2).forEach(t => { t.use = 'forage'; });
    } else {
      ring.slice().sort((a, b) => b.elev - a.elev).slice(0, 3).forEach(t => { t.use = 'dry'; });
      const rest = ring.filter(t => t.use === 'wild').sort(byWater);
      rest.slice(0, 2).forEach((t, i) => { t.use = 'paddy'; if (i === 0) t.pond = true; });
    }

    // 果腹之垫：若开局岁入不足口粮的 1.08 倍，再把邑郊余下的荒地垦作水田 / 渔采
    let supply0 = 0;
    for (const t of tiles) if (isOwned(state, t)) supply0 += analyzeTile(state, t).y;
    const rest = ring.filter(t => t.use === 'wild').sort(byWater);
    for (const t of rest) {
      if (supply0 >= state.pop * POP_NEED * 1.08) break;
      if (['P', 'D', 'B', 'E'].includes(t.terrain)) t.use = 'paddy'; else t.use = 'forage';
      supply0 = 0;
      for (const x of tiles) if (isOwned(state, x)) supply0 += analyzeTile(state, x).y;
    }
    // 若土地实在瘠薄（如湖滨洼地），先民户数相应少些，以保证开局不至断炊
    supply0 = 0;
    for (const t of tiles) if (isOwned(state, t)) supply0 += analyzeTile(state, t).y;
    const need0 = state.pop * POP_NEED;
    if (supply0 < need0 * 1.05) {
      state.pop = Math.max(6, +(supply0 / POP_NEED / 1.05).toFixed(1));
      state.metrics.maxPop = state.pop;
    }
    state.gpMax = gpMaxOf(state);
    state.gp = state.gpMax;
    state._ver++;
    state.log.push({ turn: 0, kind: 'info', text: `开卷：${origin.name}立邑于${REGIONS[spawn.region].name}·${TERRAIN_NAMES[spawn.terrain]}，名『${spawn.sname}』；四野犹在云雾之中。` });
    return state;
  }

  function bump(state) { state._ver = (state._ver || 0) + 1; }

  // ------------------------------------------------------------------ 派生计算
  function storageOf(state) {
    let s = 0;
    for (const t of state.tiles) {
      if (t.use === 'polder') s += t.terrain === 'W' ? 1.0 : t.terrain === 'D' ? 0.75 : t.terrain === 'B' ? 0.6 : t.terrain === 'E' ? 0.45 : 0.3;
      else if (t.terrain === 'W' && t.use !== 'wetland') s += 0.5;
    }
    return s;
  }

  function storageLoss(state) { return storageOf(state) * (state.mods.storageWeight || 1); }

  function turnIdx(state) { return Math.min(state.turn, TURNS.length - 1); }

  function ctxOf(state) {
    if (state._ctx && state._ctxVer === state._ver) return state._ctx;
    const storage = storageOf(state);
    const ti = turnIdx(state);
    const ctx = {
      storage,
      floodAmp: 1 + FLOOD_AMP_K * storage * (state.mods.storageWeight || 1),
      clim: climate(ti),
      era: ERAS[eraOf(TURN_STARTS[ti])]
    };
    state._ctx = ctx; state._ctxVer = state._ver;
    return ctx;
  }

  // 旱损压力系数（与雨量、近水、陂塘、泥炭土性有关）——常年期望与实发旱灾共用
  function droughtPressOn(state, tile) {
    const waBase = Math.min(1, Math.max(tile.proxRiver, tile.proxLake));
    let f = clamp(0.62 - 0.50 * waBase - 0.30 * (state.mods.pondMult || 1) * (tile.pond ? 1 : 0), 0.06, 0.65);
    if (tile.trait === 'peat') f *= 0.8;
    return f;
  }
  // 各类利用方式对干旱的耐受系数（含起源差异、史事 buff 与陂塘之护）
  function userDroughtTol(state, tile) {
    let tol = DROUGHT_TOL[tile.use] || 0;
    if (tile.use === 'paddy') tol *= state.mods.paddyDrought * (state.buffs.paddyShield > 0 ? 0.5 : 1);
    if (tile.use === 'dry') tol *= state.mods.dryDrought;
    return tol;
  }
  // 洪水暴露度（0–1）：河川洪泛（按河道大小）+ 湖面高水 + 低洼地滞水 + 海潮
  function floodExpo(state, tile, clim) {
    const low = clamp01((100 - tile.elev) / 100);
    const coast = clamp01((tile.c - (COLS - 4)) / 3);
    const fp = tile.floodProx !== undefined ? tile.floodProx : tile.proxRiver;
    return clamp01(fp * (0.30 + 0.70 * low) + 0.45 * tile.proxLake * low + 0.30 * low + coast * clim.sea * 0.5);
  }

  function analyzeTile(state, tile) {
    const ctx = ctxOf(state);
    const clim = ctx.clim, era = ctx.era;
    const use = tile.use;
    if (use === 'wild') {
      const y = USE.wild.base * era.mult;
      return { y, pot: y, h: 0, hR: 0, hW: 0, hD: 0, wa: Math.max(tile.proxRiver, tile.proxLake), mit: 0, storage: ctx.storage, floodAmp: ctx.floodAmp };
    }
    if (use === 'river') {
      const y = USE.river.base * Math.pow(era.mult, 0.7) * (state.mods.waterBonus || 1);
      return { y, pot: y, h: 0, hR: 0, hW: 0, hD: 0, wa: 1, mit: 0, storage: ctx.storage, floodAmp: ctx.floodAmp };
    }
    if (use === 'wetland') {
      const tMul = tile.terrain === 'W' ? 1 : tile.terrain === 'D' ? 0.78 : tile.terrain === 'B' ? 0.8 : tile.terrain === 'E' ? 0.6 : 0.5;
      const y = USE.wetland.base * Math.pow(era.mult, 0.7) * tMul * (state.mods.waterBonus || 1);
      return { y, pot: y, h: 0, hR: 0, hW: 0, hD: 0, wa: 1, mit: 0, storage: ctx.storage, floodAmp: ctx.floodAmp };
    }

    const low = clamp01((100 - tile.elev) / 100);
    const proxR = tile.proxRiver, proxL = tile.proxLake;
    const pond = tile.pond ? 1 : 0;
    const waBase = Math.min(1, Math.max(proxR, proxL));
    const dike = clamp01(tile.dike / 100);

    let suit = (SUIT[use] && SUIT[use][tile.terrain]) || 0;
    if (use === 'paddy') {
      const waP = Math.min(1, waBase + (pond ? 0.2 : 0));
      if (waP < 0.45) suit *= 0.55 + 0.45 * (waP / 0.45);
    }

    let pot = USE[use].base * suit * era.mult * (1 + 0.05 * tile.settle);
    if (use === 'polder') pot *= state.mods.polderYield;
    if (use === 'paddy' || use === 'polder') pot *= 1 + (state.mods.riceBonus || 0);
    if (use === 'forage') pot *= state.mods.forageBonus * (state.buffs.forage > 0 ? 1.3 : 1);
    if (use === 'dry') pot *= (state.mods.dryBonus || 1);

    let yMul = 1;
    if ((use === 'paddy' || use === 'polder' || use === 'dry') && tile.trait === 'silt') yMul = 1.15;

    // 洪：河道漫溢 + 湖泊高水 + 海潮
    const freg = state.floodReg[tile.region];
    let hRiver = (tile.floodProx !== undefined ? tile.floodProx : proxR) * (0.10 + 0.46 * low) * clim.floodPress * ctx.floodAmp * freg;
    const coast = clamp01((tile.c - (COLS - 4)) / 3);
    hRiver += coast * clim.sea * 0.38 * low * freg;
    const mit = 0.8 * dike;
    const hR = clamp01(hRiver * (1 - mit));

    // 涝：低地滞水
    let hW0 = (0.55 * proxL + 0.12) * low * clim.wetPress * ((tile.terrain === 'D' || tile.terrain === 'W') ? 1.12 : 1.0);
    if (tile.trait === 'clay') hW0 *= 1.2;
    const tolW = (use === 'polder' && tile.dike < 30) ? 0.8 : WLOG_TOL[use];
    const hW = hW0 * tolW;

    // 旱（与实发旱灾共用同一套旱损系数）
    const hD = clim.droughtPress * droughtPressOn(state, tile) * userDroughtTol(state, tile);

    let h = clamp01(hR + hW + hD);
    if (use === 'polder' && (tile.breached || tile.dike <= 0)) h = Math.max(h, 0.86);
    if (use === 'paddy' && tile.terrain === 'W' && tile.dike <= 0) h = Math.max(h, 0.35);

    const potF = pot * yMul;
    const y = potF * (1 - h);
    return { y, pot: potF, h, hR, hW, hD, wa: waBase, mit, storage: ctx.storage, floodAmp: ctx.floodAmp };
  }

  function simulateTile(tile, id) {
    const t = Object.assign({}, tile);
    switch (id) {
      case 'found': t.settle = 1; if (t.use === 'wild') t.use = 'forage'; break;
      case 'paddy': t.use = 'paddy'; t.breached = false; break;
      case 'dry': t.use = 'dry'; t.breached = false; break;
      case 'forage': t.use = 'forage'; break;
      case 'polder': t.use = 'polder'; t.dike = Math.max(t.dike, 50); t.breached = false; break;
      case 'dike': if (tile.breached) { t.dike = 45; t.breached = false; } else t.dike = Math.min(100, t.dike === 0 ? 55 : t.dike + 50); break;
      case 'pond': t.pond = true; break;
      case 'settle': t.settle = Math.min(3, t.settle + 1); break;
      case 'restore': t.use = 'wetland'; t.dike = 0; t.pond = false; t.breached = false; break;
    }
    return t;
  }

  function previewAct(state, tile, id) { return analyzeTile(state, simulateTile(tile, id)); }

  function costOf(state, id) {
    const A = ACTIONS[id]; if (!A) return 0;
    let c = A.cost;
    if (id === 'found') c = Math.max(1, c - (state.mods.settleDiscount || 0));
    if (id === 'settle') c = Math.max(1, c - (state.mods.settleDiscount || 0));
    return c;
  }

  function surveySum(state) { return state.regions.reduce((s, r) => s + r.survey, 0); }
  // 生态湿地 = 现存所有湿地（天然湖荡 + 退田还湖 + 决口成泽）。天然湖荡 43 格仅约两成（(w-40)/15）；
  // 围圩占湖则减、退田还湖则增。40 格以下为 0 分，55 格及以上满分。
  function wetlandCount(state) { return state.tiles.reduce((n, t) => n + (t.use === 'wetland' ? 1 : 0), 0); }
  function settleSum(state) { return state.tiles.reduce((s, t) => s + t.settle, 0); }
  function gpMaxOf(state) {
    const era = ERAS[eraOf(TURN_STARTS[Math.min(state.turn, TURNS.length - 1)])];
    // 聚落之治力只计前 10 级（+3.5 封顶）：疆域既广，朝廷精力有限，新增小邑不再增益；调查另计各级 +0.2。
    return Math.floor(era.base + (state.mods.gpBonus || 0) + 0.35 * Math.min(10, settleSum(state)) + 0.2 * surveySum(state) + 0.4);
  }
  // 本幕预计余粮：按当前辖域内所有地片的期望岁入（analyzeTile）与口粮之需，不计未发生的天时与事件
  function projectedFood(state) {
    const owned = ownedIds(state);
    let supply = 0;
    for (const t of state.tiles) if (owned.has(t.id)) supply += analyzeTile(state, t).y;
    const need = state.pop * POP_NEED;
    return { supply: supply, need: need, ratio: need > 0 ? supply / need : 0 };
  }

  function regionStats(state) {
    const out = REGIONS.map(r => ({ id: r.id, name: r.name, short: r.short, tiles: 0, owned: 0, farmed: 0, yield: 0, pop: 0, dikes: 0, dikeCond: 0, survey: state.regions[r.id].survey, settled: false }));
    for (const s of state.tiles) if (s.settle > 0) out[s.region].settled = true;
    let total = 0;
    for (const t of state.tiles) {
      if (!isOwned(state, t)) continue;
      const o = out[t.region];
      o.owned++;
      if (CULT[t.use]) o.farmed++;
      const a = analyzeTile(state, t);
      o.yield += a.y; total += a.y;
      if (t.dike > 0) { o.dikes++; o.dikeCond += t.dike; }
    }
    out.forEach(o => {
      o.tiles = state.tiles.filter(t => t.region === o.id).length;
      o.pop = total > 0 ? state.pop * o.yield / total : (o.settled ? state.pop / 5 : 0);
      o.dikeCond = o.dikes ? o.dikeCond / o.dikes : 0;
    });
    return out;
  }

  // ------------------------------------------------------------------ 行动可用性
  function canAct(state, tile, id) {
    if (!tile) return { ok: false, reason: '未选中地片' };
    if (state.ended) return { ok: false, reason: '长卷已终' };
    const A = ACTIONS[id];
    if (!A) return { ok: false, reason: '未知行动' };
    const era = ERAS[eraOf(TURN_STARTS[Math.min(state.turn, TURNS.length - 1)])];
    const use = tile.use, terr = tile.terrain;
    let ok = true, reason = '';
    const need = (cond, msg) => { if (!cond && ok) { ok = false; reason = msg; } };

    // 开垦与营造之权，只在聚落辖域之内；唯一例外是「立邑」
    if (id !== 'found') need(isOwned(state, tile), '此处不在聚落辖域之内：可在视野内的荒地上「立邑」，或将附近聚落「升格」以扩辖域');

    switch (id) {
      case 'found':
        need(['wild', 'forage', 'paddy', 'dry'].includes(use), '只宜在荒地、田亩或渔采地上立邑（圩田除外）');
        need(terr !== 'M' && terr !== 'W' && terr !== 'R' && terr !== 'T', '山地、湖荡与江河水道不可立邑');
        need(isVisible(state, tile), '云雾未开，不可立邑');
        need(!isOwned(state, tile), '此处已在聚落辖域之内，无须另立新邑');
        break;
      case 'paddy':
        need(terr !== 'R' && terr !== 'T', '江河水道不可垦殖');
        need(use !== 'paddy', '已是水田');
        need(use !== 'polder', '圩田欲改水田，须先退田还湖');
        need(terr !== 'M', '山地不可开垦');
        need(terr !== 'W', '湖面不可直接垦稻：须待「帝国水利」时围圩成田，或任其成泽');
        break;
      case 'dry':
        need(use !== 'dry', '已是旱地');
        need(use !== 'polder', '圩田不宜改为旱地');
        need(['P', 'H', 'D', 'E', 'B'].includes(terr), '旱地只宜于平原、丘陵、河滩与高埠');
        need(use !== 'wetland', '湿地不可直接垦作旱地');
        break;
      case 'forage':
        need(use !== 'river', '江河水道不可另作渔采——舟楫渔捞之利已自计入');
        need(['wild', 'paddy', 'dry'].includes(use), use === 'polder' ? '圩田若弃耕，请用「退田还湖」' : '此处已是渔采或水面');
        break;
      case 'polder':
        need(era.id >= 4, `圩田之法尚未成熟（进入「帝国水利」后解锁）`);
        need(use !== 'polder', '已是圩田');
        need(['P', 'D', 'W', 'E', 'B'].includes(terr), '圩田只宜于湖滨低地、平原、河滩与洲渚');
        need(tile.proxRiver + tile.proxLake > 0.18 || terr === 'D', '需临水低地才能围圩');
        break;
      case 'dike':
        need(terr !== 'R' && terr !== 'T', '江河水道无须筑堤——堤防筑于河滩与田亩之上');
        need(terr !== 'M' && terr !== 'H', '山地丘陵无须筑堤');
        need(!(terr === 'W' && use === 'wetland'), '湖荡水面无从筑堤');
        need(tile.proxRiver + tile.proxLake > 0.16 || tile.elev < 50, '此处地势高亢，无洪水之虞');
        need(tile.dike < 99.5, '堤防已固若金汤');
        break;
      case 'pond':
        need(['paddy', 'dry', 'polder'].includes(use), '陂塘须依托田亩而凿');
        need(!tile.pond, '此处已有陂塘');
        need(terr !== 'M', '山地不可凿塘');
        break;
      case 'settle':
        need(tile.settle > 0, '此处尚无聚落，请先「立邑建聚落」');
        need(tile.settle < 3, '聚落已至城邑之制（最高三级）');
        break;
      case 'restore':
        need(tile.settle === 0, '聚落所在之地不可还湖');
        need(CULT[use] === 1, '此处本非田亩');
        need(terr === 'W' || terr === 'D' || terr === 'B' || (terr === 'P' && tile.elev < 40) || terr === 'E', '此处非低洼水滨，无需还湖');
        break;
      default: ok = false; reason = '未知行动';
    }
    if (ok && state.gp < costOf(state, id)) { ok = false; reason = `治理力不足（需 ${costOf(state, id)}）`; }
    return { ok, reason };
  }

  function tileLabel(tile) {
    return `${REGIONS[tile.region].short}·${TERRAIN_NAMES[tile.terrain]}`;
  }

  function pushLog(state, kind, text) {
    state.log.push({ turn: state.turn, kind, text });
    if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
  }

  // ------------------------------------------------------------------ 执行行动
  function act(state, tile, id) {
    const chk = canAct(state, tile, id);
    if (!chk.ok) return { ok: false, msg: chk.reason };
    state.gp -= costOf(state, id);
    let msg = '';
    const label = tileLabel(tile);
    switch (id) {
      case 'found':
        tile.settle = 1;
        if (tile.use === 'wild') tile.use = 'forage';
        ensureSettleNames(state);
        state.metrics.founds = (state.metrics.founds || 0) + 1;
        msg = `${label}立邑建聚落，名『${tile.sname}』（一级）：辖域及于四周一格，视野及于两格。`;
        break;
      case 'paddy':
        tile.use = 'paddy'; tile.breached = false;
        msg = `${label}垦为水田。`;
        break;
      case 'dry':
        tile.use = 'dry'; tile.breached = false;
        msg = `${label}垦为旱地。`;
        break;
      case 'forage':
        tile.use = 'forage';
        msg = `${label}转为林泽渔采。`;
        break;
      case 'polder':
        tile.use = 'polder'; tile.dike = Math.max(tile.dike, 50); tile.breached = false; tile.breachTurn = -1;
        state.metrics.poldersBuilt++;
        msg = `${label}围圩成田，堤成五十。蓄洪之水为之减少。`;
        break;
      case 'dike':
        if (tile.breached) {
          tile.dike = 45; tile.breached = false; tile.breachTurn = -1;
          msg = `${label}堵口复堤，圩田重光。`;
        } else {
          tile.dike = Math.min(100, tile.dike === 0 ? 55 : tile.dike + 50);
          msg = `${label}堤防加固至 ${Math.round(tile.dike)}。`;
        }
        state.metrics.dikes = (state.metrics.dikes || 0) + 1;
        break;
      case 'pond':
        tile.pond = true;
        state.metrics.ponds = (state.metrics.ponds || 0) + 1;
        msg = `${label}凿成陂塘，旱有所恃。`;
        break;
      case 'settle':
        tile.settle = Math.min(3, tile.settle + 1);
        state.metrics.upgrades = (state.metrics.upgrades || 0) + 1;
        msg = `${tile.sname || label}升格至 ${tile.settle} 级：辖域与视野各外扩一圈。`;
        break;
      case 'restore':
        tile.use = 'wetland'; tile.dike = 0; tile.pond = false; tile.breached = false; tile.restored = true;
        state.metrics.restored++;
        msg = `${label}退田还湖，复为芦荡；蓄洪之量稍复。`;
        break;
    }
    tile.lastAct = { id, turn: state.turn };
    pushLog(state, 'act', msg);
    bump(state);
    return { ok: true, msg };
  }

  // ------------------------------------------------------------------ 区域行动
  const REGION_ACTIONS = {
    maintain: { id: 'maintain', label: '岁修', cost: 2, desc: '疏浚沟洫、培土固堤：本区所有堤防 / 圩堤 +26，并堵复决口。' },
    survey: { id: 'survey', label: '考古调查', cost: 1, desc: '普查与钻探：揭示本区隐伏土性，减缓堤防失修（每级 −16%），并增益「文录」终评。只耗 1 力，余力即可为之。' }
  };

  function canRegionAct(state, regId, id) {
    if (state.ended) return { ok: false, reason: '长卷已终' };
    const A = REGION_ACTIONS[id];
    if (!A) return { ok: false, reason: '未知事务' };
    const reg = state.regions[regId];
    if (id === 'maintain') {
      const any = state.tiles.some(t => t.region === regId && (t.dike > 0 || t.breached));
      if (!any) return { ok: false, reason: '本区尚无堤防圩堰可修' };
      if (state.gp < A.cost) return { ok: false, reason: `治理力不足（需 ${A.cost}）` };
      return { ok: true, reason: '' };
    }
    if (id === 'survey') {
      if (!state.tiles.some(t => t.region === regId && t.settle > 0)) return { ok: false, reason: '本区尚无聚落，无从开展调查' };
      if (reg.survey >= 2) return { ok: false, reason: '本区已精查完毕' };
      if (state.gp < A.cost) return { ok: false, reason: `治理力不足（需 ${A.cost}）` };
      return { ok: true, reason: '' };
    }
    return { ok: false, reason: '未知事务' };
  }

  function regionAct(state, regId, id) {
    const chk = canRegionAct(state, regId, id);
    if (!chk.ok) return { ok: false, msg: chk.reason };
    const reg = state.regions[regId];
    state.gp -= REGION_ACTIONS[id].cost;
    let msg = '';
    if (id === 'maintain') {
      let n = 0;
      for (const t of state.tiles) {
        if (t.region !== regId) continue;
        if (t.breached) { t.dike = Math.max(t.dike, 42); t.breached = false; t.breachTurn = -1; n++; }
        else if (t.dike > 0) { t.dike = Math.min(100, t.dike + 26); n++; }
      }
      msg = `${reg.name}岁修：${n} 处堤堰加固。`;
    } else {
      reg.survey++;
      msg = `${reg.name}：考古调查至 ${'ⅠⅡ'.charAt(reg.survey - 1)} 级，隐伏土性渐明。`;
    }
    pushLog(state, 'act', msg);
    bump(state);
    return { ok: true, msg };
  }

  // ------------------------------------------------------------------ 史事（定点事件）
  const SCRIPTED = {
    3: {
      id: 'ev8200', turn: 3, kicker: '距今约 8,200 年 · 凉旱之世',
      title: '季风转弱',
      body: '季风退缩，长江中下游进入一段持续数百年的凉干气候。湖荡水浅，稻田易涸；山林之中，果实与鸟兽亦随气候变化而迁徙。村社当如何熬过这场寒旱？',
      options: [
        { label: '固守水乡，蓄水保稻', effect: '未来 2 回合水田旱损 −50%', msg: '村社疏浚沟渠、蓄水保稻。', apply(s) { s.buffs.paddyShield = Math.max(s.buffs.paddyShield, 2); } },
        { label: '广收山林，渔采为备', effect: '未来 2 回合渔猎采集产出 +30%', msg: '村社扩大渔采范围，以备荒年。', apply(s) { s.buffs.forage = Math.max(s.buffs.forage, 2); } }
      ]
    },
    6: {
      id: 'evricefish', turn: 6, kicker: '距今约 7,000 年 · 稻作扩张',
      title: '饭稻羹鱼',
      body: '湖荡之间，稻花与鱼跃并见。沼泽低地的稻作已渐成气候，舟楫往来于河湖之上——是继续筑埭蓄水、把水田向低地铺开，还是以舟楫渔捞为业，向湖荡求食？',
      options: [
        { label: '筑埭蓄水，广辟水田', effect: '陂塘抗旱之力永久 +25%', msg: '村社筑埭蓄水，陂塘之利渐广。', apply(s) { s.mods.pondMult *= 1.25; } },
        { label: '饭稻羹鱼，舟楫为业', effect: '渔采与江河湖荡渔利永久 +15%', msg: '族人操舟入湖，渔捞之利日增。', apply(s) { s.mods.forageBonus *= 1.15; s.mods.waterBonus *= 1.15; } }
      ]
    },
    9: {
      id: 'evseain', turn: 9, kicker: '距今约 5,500 年 · 海侵极盛',
      title: '海侵与稻乡',
      body: '气候暖湿，海面升至万年以来最高。咸潮沿江上溯，太湖与三角洲的滨海低地渐成卤泽，滨湖的稻田也受咸水顶托。是筑塘御咸、守住滨湖的水田，还是迁往高埠、广辟旱地？',
      options: [
        { label: '筑塘御咸，蓄淡洗卤', effect: '水田旱损 −15%，陂塘抗旱之力 +10%（永久）', msg: '村社筑塘御咸，蓄淡洗卤，滨湖水田得以保全。', apply(s) { s.mods.paddyDrought *= 0.85; s.mods.pondMult *= 1.10; } },
        { label: '迁垦高埠，广辟旱地', effect: '旱地旱损 −10%（永久）', msg: '族人迁上高埠，垦坡为旱地，避开卤泽。', apply(s) { s.mods.dryDrought *= 0.90; } }
      ]
    },
    11: {
      id: 'ev4200', turn: 11, kicker: '距今约 4,200 年 · 大旱之世',
      title: '旱魃与城邑的黄昏',
      body: '延续数百年的干旱席卷流域。曾经筑城立邦的古国在洪水与旱魃的交替中动摇，良渚式的玉琮沉入泥土。今年的旱情将格外酷烈——是全力保稻，还是散粮留人？',
      options: [
        { label: '凿塘汲水，全力保稻', effect: '本回合水田旱损 −50%，渔采产出 +30%', msg: '族人凿井汲水，力保稻田。', apply(s) { s.buffs.paddyShield = Math.max(s.buffs.paddyShield, 1); s.buffs.forage = Math.max(s.buffs.forage, 1); } },
        { label: '散粟赈饥，留人存社', effect: '本回合人口损失 −50%，未来 2 回合渔采产出 +30%', msg: '首领开窖散粟，流民得以存活。', apply(s) { s.buffs.mortShield = Math.max(s.buffs.mortShield, 1); s.buffs.forage = Math.max(s.buffs.forage, 2); } }
      ]
    },
    15: {
      id: 'evbronze', turn: 15, kicker: '距今约 3,250 年 · 青铜与城邑',
      title: '铸鼎之外',
      body: '青铜礼器照亮了祭坛，夯土城垣也在鼓声中隆起。铜可铸鼎，却难铸犁；真正改变田畴的，是筑城聚民以聚人力，还是深耕易耨以尽地力？',
      options: [
        { label: '筑城郭以聚民', effect: '聚落营造每级再减 1 治理力（最低 1 力）', msg: '版筑之声四起，邑落渐成。', apply(s) { s.mods.settleDiscount = 1; } },
        { label: '深耕易耨，精于稻作', effect: '水田与圩田岁入永久 +6%', msg: '农人深耕熟粪，稻作之法益精。', apply(s) { s.mods.riceBonus += 0.06; } }
      ]
    },
    20: {
      id: 'evempire', turn: 20, kicker: '距今约 2,000 年 · 帝国水利',
      title: '铁器、陂塘与屯田',
      body: '铁农具与牛耕渐行于江淮之间，国家编户齐民，劝农之令下达乡里。官府的力气，是花在沟洫陂塘之上，还是先用来把百姓编成户籍？',
      options: [
        { label: '修陂塘，广灌溉', effect: '陂塘抗旱之力 +40%，且水田旱损永久 −25%', msg: '郡县督修陂塘，蓄水之利遍及田塍。', apply(s) { s.mods.pondMult *= 1.4; s.mods.paddyDrought *= 0.75; } },
        { label: '置屯田，设农官', effect: '治理力永久 +1 / 幕', msg: '农都尉巡行阡陌，垦田之政有条不紊。', apply(s) { s.mods.gpBonus += 1; } }
      ]
    },
    22: {
      id: 'evsouth', turn: 22, kicker: '公元 450 年 · 衣冠南渡',
      title: '南渡之世',
      body: '中原板荡，北人扶老携幼、如潮南来。大江两岸的丘陵与湖滨处处新垦，旱地桑麻渐成阡陌，水滨膏腴亦待开掘。是听侨流垦山、广种旱地，还是兴修陂堰、把新附之民安在稻田里？',
      options: [
        { label: '侨置郡县，听民垦山', effect: '旱地岁入 +12%（永久）', msg: '侨置郡县，听民垦山，丘陵旱地岁入渐丰。', apply(s) { s.mods.dryBonus *= 1.12; } },
        { label: '兴修陂堰，安置稻田', effect: '水田岁入 +5%，陂塘抗旱之力 +15%（永久）', msg: '新附之民沿湖筑堰，辟为稻田，陂塘之利益广。', apply(s) { s.mods.riceBonus += 0.05; s.mods.pondMult *= 1.15; } }
      ]
    },
    24: {
      id: 'evpolder', turn: 24, kicker: '公元 950 年 · 圩田时代',
      title: '人与水的抉择',
      body: '人口日繁，太湖与湖滨的浅水洼地成了新的粮仓。筑堤围田，可向湖要地；可每围一圩，洪水便少一处去处。是蓄泄兼筹、留泽分洪，还是尽地力、广圩田？',
      options: [
        { label: '蓄泄兼筹，留泽分洪', effect: '圩田导致的洪水放大 −25%；「退田还湖」更见其效', msg: '朝廷诏令：围田不得尽占湖荡，留出泊湾以分洪水。', apply(s) { s.mods.storageWeight *= 0.75; } },
        { label: '尽地力，广圩田', effect: '圩田岁入 +10%', msg: '州县劝农：凡湖滨浅渚，皆可筑圩成田。', apply(s) { s.mods.polderYield *= 1.10; } }
      ]
    },
    27: {
      id: 'evjing', turn: 27, kicker: '公元 1250 年 · 荆江壅水',
      title: '舍南保北？',
      body: '江汉平原圩垸连片，北岸堤防日高一日；南岸洞庭湖滨亦成沃壤。若继续加固北堤，江水南趋之势既成，堤内可保无虞，南岸湖滨恐成泽国；若禁筑北堤，则北地时遭漫溢，而南境得为蓄洪之区。',
      options: [
        {
          label: '舍南保北', effect: '江汉洪险 ×0.55；洞庭洪险 ×1.55，湖水上涨，吞没洞庭 2 块低地',
          msg: '北岸大堤合龙，江水南趋，洞庭湖面为之扩张。', apply(s) {
            s.floodReg[0] *= 0.55; s.floodReg[1] *= 1.55; s.lakeExpanded = true;
            expandDongting(s);
          }
        },
        { label: '江湖两利', effect: '不筑北堤：江汉洪险 ×1.15，洞庭洪险 ×0.95', msg: '朝廷禁筑北堤，留南境为壑泽，江湖两利。', apply(s) { s.floodReg[0] *= 1.15; s.floodReg[1] *= 0.95; } }
      ]
    }
  };

  // 荆江壅水：洞庭湖滨最低的两块临湖之地（河滩、低地）——未淹没前先可作「现场」预告
  function dongtingTargets(state) {
    const lakeCells = state.tiles.filter(t => t.region === 1 && t.terrain === 'W');
    return state.tiles.filter(t => t.region === 1 && !['W', 'R', 'T'].includes(t.terrain) &&
        lakeCells.some(w => hexDistRC(w.r, w.c, t.r, t.c) === 1))
      .sort((a, b) => a.elev - b.elev).slice(0, 2);
  }

  function expandDongting(state) {
    // 荆江壅水：洞庭湖滨最低的两块临湖之地（河滩、低地）没入湖中（聚落与田亩一并随波）
    const cands = dongtingTargets(state);
    for (const t of cands) {
      t.terrain = 'W';
      t.elev = Math.min(t.elev, 6);
      const hadS = t.settle, oldName = t.sname;
      t.use = 'wetland'; t.dike = 0; t.pond = false; t.breached = false; t.settle = 0; t.lakeId = 'dongting';
      t.proxLake = 1; t.expanded = true;
      clearSettleName(t);
      pushLog(state, 'bad', `${tileLabel(t)}没入湖水，复成泽国。${hadS ? (oldName ? '『' + oldName + '』' : '聚落') + '随波而逝。' : ''}`);
    }
    bump(state);
  }

  // 史事「现场」：相关的子区、将被波及的地片（供界面移镜、高亮与子区现况）
  function eventScene(state, evId) {
    if (evId === 'evjing') {
      const tg = dongtingTargets(state);
      return { regions: [0, 1], tiles: tg.map(t => t.id), targets: tg.map(t => t.id) };
    }
    if (evId === 'evpolder') return { regions: [2, 4], tiles: [], targets: [] };
    const settled = [];
    for (let r = 0; r < REGIONS.length; r++) if (state.tiles.some(t => t.region === r && t.settle > 0)) settled.push(r);
    return { regions: settled.length ? settled : [0, 1, 2, 3, 4], tiles: [], targets: [] };
  }

  function eventForTurn(t) { return SCRIPTED[t] || null; }
  function applyEvent(state, evId, optIdx) {
    const ev = Object.values(SCRIPTED).find(e => e.id === evId);
    if (!ev) return { ok: false, msg: '无此史事' };
    const opt = ev.options[optIdx];
    if (!opt) return { ok: false, msg: '无此选择' };
    opt.apply(state);
    // 记下历次抉择（metrics 随存档 / 历代长卷保存，供「本卷之政」与「史事抉择录」回看）
    const m = state.metrics || (state.metrics = {});
    (m.events = m.events || []).push({ t: ev.turn, id: ev.id, title: ev.title, opt: optIdx, label: opt.label, effect: opt.effect, msg: opt.msg });
    pushLog(state, 'event', `${ev.title} · ${opt.label}：${opt.msg}`);
    bump(state);
    state.gpMax = gpMaxOf(state);
    return { ok: true, msg: opt.msg, effect: opt.effect };
  }

  // ------------------------------------------------------------------ 回合结算
  function weightedPick(rnd, w) {
    let s = 0; for (const x of w) s += x;
    let r = rnd() * s;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return w.length - 1;
  }

  // ------------------------------------------------------------------ 天时小记（气候节气）
  // 非史事之幕的小型天时人事：约半数是，正负相抵，只动本幕岁入或灾情轻重，不改长局。
  const OMEN_P = 0.5;
  const OMENS = [
    { id: 'rain', tone: 'good', w: 12, title: '时雨知节', text: '水田、圩田与旱地岁入 +7%', apply: c => { c.use('paddy', 1.07); c.use('polder', 1.07); c.use('dry', 1.07); } },
    { id: 'fish', tone: 'good', w: 10, title: '江鱼大上', text: '渔采与江河湖荡渔利 +14%', apply: c => { c.use('forage', 1.14); c.use('river', 1.14); c.use('wetland', 1.14); } },
    { id: 'warm', tone: 'good', w: 10, title: '日暖风和', text: '本幕百业岁入 +5%', apply: c => { c.use('all', 1.05); } },
    { id: 'floodearly', tone: 'bad', w: 10, title: '江汛早至', text: '上游雨多，江面见涨：本幕更易发洪水，且损减 ×1.15', apply: c => { c.addFlood(0.08); c.flood(1.15); } },
    { id: 'autumnrain', tone: 'bad', w: 9, title: '秋雨连绵', text: '湖沼、河滩与三角洲田亩岁入 −9%', apply: c => { c.terr('D', 0.91); c.terr('B', 0.91); c.terr('E', 0.91); c.terr('W', 0.91); } },
    { id: 'frost', tone: 'bad', w: 9, title: '寒露早至', text: '水田与圩田岁入 −8%', apply: c => { c.use('paddy', 0.92); c.use('polder', 0.92); } },
    { id: 'springdrought', tone: 'bad', w: 8, title: '春旱少雨', text: '本幕更易发旱灾，且旱损 ×1.12', apply: c => { c.addDrought(0.06); c.drought(1.12); } }
  ];

  function endTurn(state) {
    if (state.ended) return null;
    const t = state.turn, meta = TURNS[t], clim = climate(t), era = ERAS[meta.era];
    const rnd = state._rng;
    const m = state.metrics;
    const report = {
      turn: t, meta, eraName: era.name, events: [], notes: [], flash: [], ended: false,
      popBefore: state.pop
    };

    // 1. 基准产出与区域人口份额（只计聚落辖域之内的地片）
    const ownedSet = ownedIds(state);
    const ownedTiles = state.tiles.filter(x => ownedSet.has(x.id));
    const yields = new Map();
    const regYield = [0, 0, 0, 0, 0];
    for (const tile of ownedTiles) {
      const a = analyzeTile(state, tile);
      yields.set(tile.id, a.y);
      regYield[tile.region] += a.y;
    }
    const totalY = regYield.reduce((s, v) => s + v, 0) || 1;
    const share = regYield.map(v => v / totalY);
    const regPop = share.map(s => state.pop * s);
    const harv = new Map(yields);

    let deaths = 0;

    // 1.5 天时小记：非史事之幕，约半数会逢一场小小的风雨丰歉
    let omen = null;
    const omenUse = { all: 1, paddy: 1, polder: 1, dry: 1, forage: 1, river: 1, wetland: 1 };
    const omenTerr = { B: 1, D: 1, E: 1, W: 1 };
    let omenFloodMul = 1, omenDroughtMul = 1, pFloodAdj = clim.pFlood, pDroughtAdj = clim.pDrought;
    if (!SCRIPTED[t] && ownedTiles.length && rnd() < OMEN_P) {
      const def = OMENS[weightedPick(rnd, OMENS.map(o => o.w))];
      omen = def;
      def.apply({
        use: (k, v) => { if (k === 'all') omenUse.all *= v; else omenUse[k] = (omenUse[k] || 1) * v; },
        terr: (k, v) => { omenTerr[k] = (omenTerr[k] || 1) * v; },
        flood: v => { omenFloodMul *= v; },
        drought: v => { omenDroughtMul *= v; },
        addFlood: p => { pFloodAdj += p; },
        addDrought: p => { pDroughtAdj += p; }
      });
      report.omen = { id: def.id, tone: def.tone, title: def.title };
      report.events.push({ type: def.tone === 'good' ? 'omenGood' : 'omenBad', text: `天时｜${def.title}：${def.text}` });
    }

    // 2. 洪水（同幕若已发洪水，则不再叠加旱灾；只冲本邑辖域内的地片）
    let hadFlood = false;
    const floodW = REGIONS.map((rg, i) => ownedTiles.filter(x => x.region === i && !['M', 'H', 'R', 'T'].includes(x.terrain)).reduce((a, x) => a + floodExpo(state, x, clim), 0));
    const anyFloodable = floodW.reduce((a, b) => a + b, 0);
    if (anyFloodable > 0 && rnd() < pFloodAdj) {
      hadFlood = true;
      const reg = weightedPick(rnd, floodW);
      const sev = 0.55 + 0.45 * rnd() + 0.25 * Math.max(0, clim.floodPress - 0.8);
      const amp = 1 + FLOOD_AMP_K * storageLoss(state);
      let damaged = 0, breach = 0, settleLost = 0, d = 0;
      let impSum = 0, impN = 0;
      const notes = [];
      for (const tile of ownedTiles) {
        if (tile.region !== reg || ['M', 'H', 'R', 'T'].includes(tile.terrain)) continue;
        const expo = floodExpo(state, tile, clim);
        const rawImpact = expo * sev * amp * omenFloodMul * state.floodReg[reg];
        if (rawImpact < 0.16) continue;
        const mit = 0.8 * clamp01(tile.dike / 100);
        const doomed = tile.use === 'polder' && (tile.breached || tile.dike <= 0);
        const impact = doomed ? rawImpact : rawImpact * (1 - mit);
        if (CULT[tile.use] && impact >= 0.16) {
          harv.set(tile.id, (harv.get(tile.id) || 0) * Math.max(0.15, 1 - impact * 1.05));
          damaged++;
          impSum += impact; impN++;
          report.flash.push({ id: tile.id, k: Math.min(1, impact * 1.3), kind: 'flood' });
        }
        if (tile.dike > 0) tile.dike = Math.max(0, tile.dike - rawImpact * 26);
        if (tile.use === 'polder' && !tile.breached && tile.dike <= 15) {
          tile.dike = 0; tile.breached = true; tile.breachTurn = t; breach++;
          notes.push(`${tileLabel(tile)}堤溃决口，圩田尽没！`);
        }
        if (tile.settle > 0 && impact > 0.42 && rnd() < 0.35) {
          tile.settle--; settleLost++;
          let txt;
          if (tile.settle <= 0) { txt = `${tile.sname || tileLabel(tile)}毁于洪水，化为丘墟。`; clearSettleName(tile); }
          else txt = `${tile.sname || tileLabel(tile)}毁于洪水，降为 ${tile.settle} 级。`;
          notes.push(`${tileLabel(tile)}：${txt}`);
          report.flash.push({ id: tile.id, k: 1, kind: 'settle' });
          pushLog(state, 'bad', `${turnLabel(t)}｜${tileLabel(tile)}：${txt}`);
        }
      }
      if (damaged > 0 || breach > 0) {
        // 伤亡 = 区域人口 × min(20%, 平均受灾度 × 0.30)；堤固则受灾度减半，伤亡随之递减
        if (impN > 0) d = regPop[reg] * Math.min(0.20, (impSum / impN) * 0.30) * (state.buffs.mortShield > 0 ? 0.5 : 1);
        deaths += d; m.floodDeaths += d;
        if (breach > 0) m.breaches += breach;
        m.floodYears++;
        report.events.push({
          type: 'flood', region: reg, sev, damaged, breach, settleLost, deaths: d, notes,
          text: `洪水漫溢 ${REGIONS[reg].name}：${damaged} 处田亩被淹${breach ? `，${breach} 处圩堤决口` : ''}${settleLost ? `，${settleLost} 处聚落受损` : ''}；人口 −${d.toFixed(1)} 万。`
        });
      } else {
        report.events.push({ type: 'flood', region: reg, sev, damaged: 0, text: `${REGIONS[reg].name}汛情汹涌，所幸田庐无虞。` });
      }
    }

    // 3. 干旱
    if (!hadFlood && ownedTiles.length && rnd() < pDroughtAdj) {
      const sev = 0.5 + 0.5 * rnd() + (clim.droughtPress > 0.55 ? 0.25 : 0);
      let damaged = 0, d = 0;
      const ds = [0, 0, 0, 0, 0], dn = [0, 0, 0, 0, 0];
      for (const tile of ownedTiles) {
        if (!CULT[tile.use]) continue;
        const impact = clamp01(sev * droughtPressOn(state, tile) * userDroughtTol(state, tile) * omenDroughtMul);
        if (impact < 0.10) continue;
        harv.set(tile.id, (harv.get(tile.id) || 0) * Math.max(0.2, 1 - impact * 0.95));
        damaged++;
        ds[tile.region] += impact; dn[tile.region]++;
        report.flash.push({ id: tile.id, k: Math.min(1, impact * 1.2), kind: 'drought' });
      }
      for (let r = 0; r < 5; r++) {
        if (dn[r] > 0) d += regPop[r] * Math.min(0.12, (ds[r] / dn[r]) * 0.12) * (state.buffs.mortShield > 0 ? 0.5 : 1);
      }
      if (damaged > 0) {
        deaths += d;
        m.droughtYears++;
        report.events.push({ type: 'drought', damaged, deaths: d, text: `赤地千里：${damaged} 处田亩受旱，人口 −${d.toFixed(2)} 万。` });
      } else {
        report.events.push({ type: 'drought', damaged: 0, text: '旱情初显，赖沟洫陂塘之利，田亩无大损。' });
      }
    }

    // 3.5 蝗蝻（中晚期偶发；只啮本邑田稼）
    const locW = REGIONS.map((rg, i) => ownedTiles.filter(x => x.region === i && CULT[x.use]).length);
    if (state.turn >= 9 && locW.reduce((a, b) => a + b, 0) > 0 && rnd() < 0.055) {
      const reg = weightedPick(rnd, locW);
      let n = 0;
      for (const tile of ownedTiles) {
        if (tile.region !== reg || !CULT[tile.use]) continue;
        harv.set(tile.id, (harv.get(tile.id) || 0) * 0.90); n++;
      }
      if (n > 0) report.events.push({ type: 'locust', region: reg, text: `蝗蝻蔽野：${REGIONS[reg].name}田稼被啮，岁入减一成。` });
    }

    // 4. 丰年 / 疫病 / 流民
    let harvestMult = 1;
    if (rnd() < 0.12) {
      harvestMult = 1.08;
      report.events.push({ type: 'bounty', text: '风调雨顺，岁稔有余（本回合岁入 +8%）。' });
    }
    if (state.pop > 55 && regPop.some(v => v > 0.01) && rnd() < 0.045) {
      const reg = weightedPick(rnd, regPop.map(v => v + 1e-6));
      const d = regPop[reg] * 0.06 * (state.buffs.mortShield > 0 ? 0.5 : 1);
      deaths += d; m.tides++;
      report.events.push({ type: 'plague', region: reg, text: `疫疠流行于${REGIONS[reg].name}，人口 −${d.toFixed(1)} 万。` });
    }

    // 4.5 天时小记对本幕岁入的乘数（按利用方式与地形）
    if (omen) {
      for (const tile of ownedTiles) {
        const f = (omenUse.all || 1) * (omenUse[tile.use] || 1) * (omenTerr[tile.terrain] || 1);
        if (f !== 1) harv.set(tile.id, (harv.get(tile.id) || 0) * f);
      }
    }

    // 5. 岁入、缺口与人口（仅辖域之内）
    let supply = 0;
    for (const tile of ownedTiles) supply += harv.get(tile.id) || 0;
    supply *= harvestMult;
    const need = state.pop * POP_NEED;
    const ratio = need > 0 ? supply / need : 0;
    const spanF = clamp(meta.span / 100, 0.5, 5);

    let pop = Math.max(1, state.pop - deaths);
    let famineDeaths = 0, g = 0;
    const cap = supply / POP_NEED;
    if (state.turn >= 4 && pop < cap * 0.72 && pop > 22 && rnd() < 0.12) {
      const mg = pop * (0.03 + 0.02 * rnd());
      pop += mg;
      report.events.push({ type: 'migrants', text: `流民来归：邻境之民携幼扶老而至，人口 +${mg.toFixed(1)} 万。` });
    }
    if (ratio >= 1) {
      // 有余粮则户口滋生：地愈广、人愈稀则增愈速；一幕最多增至九成
      g = Math.min(0.9, GMAX * spanF * clamp(1 - pop / Math.max(cap, 0.1), 0.02, 1));
    } else {
      // 缺粮：户口缓降（一幕至多减两成有半），另计饿殍
      const short = 1 - ratio;
      g = Math.max(-0.22, 0.45 * GMAX * spanF * clamp(1 - pop / Math.max(cap, 0.1), -0.6, 0));
      famineDeaths = Math.min(pop * 0.14, pop * 0.10 * short * Math.min(spanF, 2.5));
      m.famines++;
    }
    pop = Math.max(1, pop * (1 + g) - famineDeaths);
    if (ratio < 0.97) report.events.push({ type: 'famine', ratio, text: `仓廪不继：岁入仅及口粮之 ${(ratio * 100).toFixed(0)}%，饿殍载道，人口 −${famineDeaths.toFixed(1)} 万。` });

    m.ratioSum += Math.min(ratio, 1.3); m.ratioN++;
    m.popLost += deaths + famineDeaths;

    // 6. 堤防岁久失修
    for (const tile of state.tiles) {
      if (tile.dike > 0) {
        const lv = state.regions[tile.region].survey;
        const dec = 10 * (1 - 0.16 * lv);
        tile.dike = Math.max(0, tile.dike - dec);
      }
    }
    for (const tile of state.tiles) {
      if (tile.use !== 'polder') continue;
      if (tile.breached && tile.dike <= 0 && tile.breachTurn < t) {
        const wasTerrain = tile.terrain;
        tile.use = wasTerrain === 'W' || wasTerrain === 'D' || wasTerrain === 'E' ? 'wetland' : 'wild';
        if (tile.use === 'wetland') tile.restored = true;
        const goneName = tile.sname;
        tile.dike = 0; tile.pond = false; tile.settle = 0; tile.breached = false; tile.breachTurn = -1;
        clearSettleName(tile);
        pushLog(state, 'bad', `${tileLabel(tile)}${goneName ? '『' + goneName + '』' : ''}失修既久，圩垸废弃，复为芦荡。`);
      } else if (!tile.breached && tile.dike <= 15) {
        tile.breached = true; tile.breachTurn = t; m.breaches++;
        pushLog(state, 'bad', `${tileLabel(tile)}堤防尽废，圩田至于决口边缘，须速堵筑！`);
      }
    }

    // 6.5 邑毁人存：若洪水毁去最后一处聚落（或最后一个邑因圩垸废弃而失所），
    //     遗民会在最高亢的已耕之地上重整茅舍，另行立邑——不会因失邑而从此无从措手。
    if (!state.tiles.some(t => t.settle > 0)) {
      const farmed = state.tiles.filter(t => CULT[t.use] && ['P', 'D', 'E', 'H', 'B'].includes(t.terrain));
      const pick = farmed.sort((a, b) => (b.elev - a.elev) || (b.settle - a.settle))[0] || state.tiles.find(t => t.id === state.spawnId) || state.tiles.find(t => t.settle > 0);
      if (pick) {
        if (pick.settle <= 0) {
          pick.settle = 1;
          if (pick.use === 'wild') pick.use = 'forage';
          ensureSettleNames(state);
          report.notes.push(`邑落毁尽，遗民于${tileLabel(pick)}高处结茅，重整为『${pick.sname}』。`);
          pushLog(state, 'info', `${turnLabel(t)}｜邑落毁尽，遗民于${tileLabel(pick)}高处结茅，重整为『${pick.sname}』。`);
        }
      }
    }

    // 7. 余粮与统计
    report.supply = supply; report.need = need; report.ratio = ratio;
    report.growth = g; report.famineDeaths = famineDeaths; report.deaths = deaths + famineDeaths;
    report.popAfter = pop;
    if (deaths > 0.05) report.notes.push(`灾伤人口 ${deaths.toFixed(1)} 万。`);
    if (ratio >= 1 && g > 0.001) report.notes.push(`户口滋生：岁入 ${supply.toFixed(1)} 粮，口粮 ${need.toFixed(1)} 粮，余粮率 ${(ratio * 100).toFixed(0)}%。`);
    else if (ratio >= 1) report.notes.push(`岁入 ${supply.toFixed(1)} 粮，口粮 ${need.toFixed(1)} 粮，人稠地狭，户口停滞。`);
    if (famineDeaths > 0.05) report.notes.push(`饥馑：饿殍 ${famineDeaths.toFixed(1)} 万。`);

    state.pop = +pop.toFixed(2);
    m.maxPop = Math.max(m.maxPop, state.pop);

    // 8. buffs 递减
    for (const k of Object.keys(state.buffs)) if (state.buffs[k] > 0) state.buffs[k]--;

    // 9. 进入下一回合
    state.turn = t + 1;
    if (state.turn >= TURNS.length) {
      state.ended = true; report.ended = true; report.final = finalScore(state);
    } else {
      const nextEra = ERAS[eraOf(TURN_STARTS[state.turn])];
      if (nextEra.id !== era.id) {
        report.eraChange = { from: era.name, to: nextEra.name, full: nextEra.full, mult: nextEra.mult };
        report.notes.push(`时代更替：步入「${nextEra.name}」——${nextEra.full}。田亩岁入倍率为旧世之 ${(nextEra.mult / era.mult).toFixed(2)} 倍。`);
      }
      if (state.turn === 21) {
        state.pop = +(state.pop * 1.10).toFixed(2);
        report.notes.push('永嘉南渡：北人携技南来，人口 +10%。');
      }
      if (state.turn === 26) {
        state.pop = +(state.pop * 1.08).toFixed(2);
        report.notes.push('靖康之后，南渡之潮再起，人口 +8%。');
      }
      state.gpMax = gpMaxOf(state);
      state.gp = state.gpMax;
      ensureSettleNames(state);
      const ev = eventForTurn(state.turn);
      if (ev) report.event = { id: ev.id, turn: ev.turn };
    }
    bump(state);

    // 10. 写入编年
    const tl = turnLabel(t);
    report.events.forEach(e => pushLog(state, (e.type === 'bounty' || e.type === 'migrants') ? 'good' : (e.type === 'flood' || e.type === 'drought' || e.type === 'famine' || e.type === 'plague' || e.type === 'locust') ? 'bad' : 'info', `${tl}｜${e.text}`));
    report.notes.forEach(n => { if (n.startsWith('时代更替') || n.includes('南渡')) pushLog(state, 'era', `${tl}｜${n}`); });
    // 逐幕记录（终卷「过程回顾」用）：人口 / 余粮率 / 存留湿地 / 聚落 / 调查
    const hist = state.history || (state.history = []);
    hist.push({
      t: t, pop: state.pop, ratio: +Math.min(ratio, 1.6).toFixed(3),
      wet: wetlandCount(state), settle: state.tiles.filter(x => x.settle > 0).length, survey: surveySum(state)
    });
    if (hist.length > TURNS.length) hist.splice(0, hist.length - TURNS.length);
    report.logStart = state.log.length;
    return report;
  }

  // ------------------------------------------------------------------ 终评
  function finalScore(state) {
    const m = state.metrics;
    const avgRatio = m.ratioN ? m.ratioSum / m.ratioN : 1;
    const pop = state.pop;
    const popScore = clamp01(pop / 850) * 100;
    const foodScore = clamp01(avgRatio / 1.10);
    const maxPop = Math.max(m.maxPop, 1);
    // 安危：灾伤人口、决口次数，以及蓄洪损失（围圩占去的水量，令洪水一年高过一年）
    const safetyScore = clamp01(1 - (m.popLost / maxPop) * 2.2 - m.breaches * 0.04 - storageLoss(state) * 0.025);
    const wetlandTiles = wetlandCount(state);
    const ecoScore = clamp01((wetlandTiles - 40) / 15);
    const resilience = Math.round(100 * (0.45 * foodScore + 0.30 * safetyScore + 0.25 * ecoScore));
    const research = Math.round(100 * surveySum(state) / (REGIONS.length * 2));
    const overall = Math.round(0.40 * popScore + 0.30 * resilience + 0.30 * research);

    let title, subtitle, mood;
    if (popScore >= 45 && research < 40) { title = '富庶水乡 · 史笔未书'; subtitle = '仓廪充实，而往事湮没于淤泥'; mood = 'unrecorded'; }
    else if (popScore >= 45 && resilience >= 62) { title = '鱼米之乡 · 泽国永续'; subtitle = '仓廪实而水患安，人与泽相守万年'; mood = 'harmony'; }
    else if (popScore >= 45) { title = '圩田帝国 · 水患危城'; subtitle = '田连阡陌，而洪水一年高过一年'; mood = 'fragile'; }
    else if (resilience >= 62) { title = '泽畔小邦 · 与水共生'; subtitle = '人不争水地，水亦不夺人田'; mood = 'humble'; }
    else if (popScore < 25 && resilience < 45) { title = '淤沙故道 · 长卷残章'; subtitle = '城邑数毁，田庐屡废，唯余淤沙与古河道'; mood = 'ruin'; }
    else { title = '水乡岁晚 · 半卷长歌'; subtitle = '兴废相寻，留待后人续写'; mood = 'bittersweet'; }

    let grade = overall >= 82 ? '甲' : overall >= 66 ? '乙' : overall >= 48 ? '丙' : '丁';

    // 卷中勋记：本卷所能得的八枚小章（只看本卷之事，随终卷一同评出）
    const townList = state.tiles.filter(t => t.settle > 0);
    const dikeTiles = state.tiles.filter(t => t.dike > 0).length;
    const townRegions = new Set(townList.map(t => t.region));
    const regionsWithTown = townRegions.size;
    const missingRegs = REGIONS.filter(r => !townRegions.has(r.id)).map(r => r.short);
    const nSurvey = surveySum(state);
    const nBreach = m.breaches || 0, nRestored = m.restored || 0, nPolder = m.poldersBuilt || 0, nFound = m.founds || 0;
    // note 写「现值 + 差多少」，未得者也能看出还差几步
    const medals = [
      { id: 'found', name: '开基拓邑', cond: '另立新邑 ≥ 1 处', got: nFound >= 1, note: `另立新邑 ${nFound} 处` },
      { id: 'five', name: '五区有邑', cond: '五个子区各有聚落', got: regionsWithTown === 5, note: missingRegs.length ? `${regionsWithTown}/5 区有邑（尚缺 ${missingRegs.join('、')}）` : '5/5 区有邑' },
      { id: 'million', name: '生民百万', cond: '终卷人口 ≥ 100 万', got: pop >= 100, note: pop >= 100 ? `终卷人口 ${pop.toFixed(0)} 万` : `终卷人口 ${pop.toFixed(0)} 万（差 ${Math.ceil(100 - pop)} 万）` },
      { id: 'survey', name: '文脉通达', cond: '五区调查 10 级', got: nSurvey >= 10, note: nSurvey >= 10 ? `五区调查 ${nSurvey} / 10 级` : `五区调查 ${nSurvey} / 10 级（差 ${10 - nSurvey} 级）` },
      { id: 'dike', name: '不溃之堤', cond: '决口 0 次，且终卷有堤 ≥ 4 处', got: nBreach === 0 && dikeTiles >= 4, note: nBreach > 0 ? `决口 ${nBreach} 次（需 0 次）` : (dikeTiles >= 4 ? `有堤 ${dikeTiles} 处 · 决口 0 次` : `有堤 ${dikeTiles} 处（需 ≥4 处）`) },
      { id: 'restore', name: '还泽于水', cond: '退田还湖 ≥ 3 处', got: nRestored >= 3, note: nRestored >= 3 ? `还湖 ${nRestored} 处` : `还湖 ${nRestored} 处（差 ${3 - nRestored} 处）` },
      { id: 'polder', name: '圩田大稔', cond: '围圩 ≥ 5 座，且决口 0 次', got: nPolder >= 5 && nBreach === 0, note: (nPolder >= 5 && nBreach === 0) ? `圩垸 ${nPolder} 座 · 决口 0 次` : (nPolder < 5 ? `圩垸 ${nPolder} 座（需 ≥5 座）${nBreach ? ' · 决口 ' + nBreach + ' 次' : ''}` : `圩垸 ${nPolder} 座 · 决口 ${nBreach} 次`) },
      { id: 'yumi', name: '泽国永续', cond: '品题为「鱼米之乡 · 泽国永续」', got: title === '鱼米之乡 · 泽国永续', note: title }
    ];

    return {
      overall, grade, title, subtitle, mood, medals,
      pop, popScore: Math.round(popScore), resilience, research,
      avgRatio, wetlandTiles, metrics: JSON.parse(JSON.stringify(m)),
      grades: [
        { key: '生民', val: Math.round(popScore), note: `终卷人口 ${pop.toFixed(1)} 万` },
        { key: '永续', val: resilience, note: `平均余粮率 ${(avgRatio * 100).toFixed(0)}%` },
        { key: '文录', val: research, note: `五区调查 ${surveySum(state)} / 10 级` }
      ]
    };
  }

  function originById(id) { return ORIGINS.find(o => o.id === id) || ORIGINS[0]; }

  // ------------------------------------------------------------------ 存档
  function serialize(state) {
    return JSON.stringify({
      v: 3, seed: state.seed, rng: state._rng.getState(), originId: state.originId, spawnId: state.spawnId,
      turn: state.turn, ended: state.ended, tiles: state.tiles,
      regions: state.regions.map(r => ({ id: r.id, survey: r.survey })),
      pop: state.pop, gp: state.gp, gpMax: state.gpMax,
      mods: state.mods, buffs: state.buffs, floodReg: state.floodReg, lakeExpanded: state.lakeExpanded,
      log: state.log, metrics: state.metrics, history: state.history || []
    });
  }
  function deserialize(json) {
    try {
      const d = JSON.parse(json);
      if (!d || d.v !== 3 || !Array.isArray(d.tiles) || d.tiles.length !== ROWS * COLS) return null;
      const state = {
        seed: d.seed, _rng: mulberry32(d.seed), originId: d.originId, turn: d.turn, ended: d.ended, spawnId: d.spawnId,
        tiles: d.tiles,
        regions: REGIONS.map(r => ({ id: r.id, name: r.name, short: r.short, survey: (d.regions && d.regions[r.id] && d.regions[r.id].survey) || 0 })),
        pop: d.pop, gp: d.gp, gpMax: d.gpMax,
        mods: Object.assign({ paddyDrought: 1, forageBonus: 1, dryDrought: 1, dryBonus: 1, waterBonus: 1, polderYield: 1, storageWeight: 1, riceBonus: 0, pondMult: 1, gpBonus: 0, settleDiscount: 0 }, d.mods), buffs: d.buffs,
        floodReg: d.floodReg, lakeExpanded: !!d.lakeExpanded, log: d.log || [], metrics: d.metrics,
        history: Array.isArray(d.history) ? d.history : [],
        origin: originById(d.originId), _ver: 1
      };
      if (typeof d.rng === 'number') state._rng.setState(d.rng);
      // 旧档兼容：若全图无聚落，则以第一块田为邑
      if (!state.tiles.some(t => t.settle > 0)) {
        const t0 = state.tiles.find(t => t.use === 'paddy' || t.use === 'dry' || t.use === 'polder' || t.use === 'forage');
        if (t0) t0.settle = 1;
      }
      ensureSettleNames(state);   // 旧档聚落无邑名者补名
      return state;
    } catch (e) { return null; }
  }

  const Sim = {
    ROWS, COLS, SIZE, HEXW, ROWSTEP, POP_NEED,
    TERRAIN_NAMES, USE, USE_NAMES: Object.keys(USE).reduce((o, k) => (o[k] = USE[k].name, o), {}),
    ACTIONS, REGION_ACTIONS, ORIGINS, REGIONS, ERAS, TURNS, TURN_STARTS, TRAIT_NAMES, TRAIT_DESC, LAKE_CELLS,
    RIVER_PATH, TRIBUTARIES, RIVER_NAMES, regionOf,
    createGame, analyzeTile, simulateTile, previewAct, canAct, act, canRegionAct, regionAct, serialize, deserialize, FLOOD_AMP_K,
    hexDistRC, nearestSettle, isOwned, isVisible, ownedIds, neighborTiles, radiusOf, SETTLE_RADIUS, SIGHT_EXTRA,
    endTurn, finalScore, applyEvent, eventForTurn, eventScene, dongtingTargets,
    gpMaxOf, costOf, surveySum, settleSum, regionStats, storageOf, tileLabel, wetlandCount, projectedFood,
    droughtPressOn, userDroughtTol, floodExpo, RIVER_WEIGHT, storageLoss,
    turnLabel, yearLine, bigYear, climate, eraOf, adOf, originById,
    SETTLE_NAMES, ensureSettleNames, settleName
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  root.Sim = Sim;
})(typeof window !== 'undefined' ? window : globalThis);
