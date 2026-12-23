#!/usr/bin/env node
/**
 * 动漫少女壁纸离线生成脚本（不依赖任何 AI 服务）
 * 数据源：safebooru.org（Danbooru 风格安全向图库，SFW）
 * 用法：node fetch-anime.js [输出路径，默认 ./data.js]
 *
 * 流程：多标签抓取 -> 标签黑名单（裸露/性暗示/儿童/男角）/竖图/分辨率/md5 去重过滤 -> 构图打分 -> 抽 100 张
 *      -> 生成中文名/英文名/分类/标签 -> 写 data.js（window.WALLPAPERS）
 */

const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || './data.js';
const TARGET = 100;
const API = 'https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1';

const QUERIES = [
  '1girl solo white_dress flower outdoors',
  '1girl solo dress field outdoors',
  '1girl solo dress garden flower',
  '1girl solo dress facing_away outdoors',
  '1girl solo dress sunset outdoors',
  '1girl solo kimono flower',
  '1girl solo dress sitting grass',
  '1girl solo long_hair dress sky outdoors',
  '1girl solo dress tree sunlight',
  '1girl solo white_dress smile outdoors',
  '1girl solo dress flower field',
  '1girl solo sundress meadow',
  '1girl solo swimsuit beach',
  '1girl solo bikini ocean',
  '1girl solo white_swimsuit flower',
  '1girl solo swimsuit sunset',
  '1girl solo one-piece_swimsuit sea'
];

// 只排除：裸露 / 走光 / 性暗示 / 儿童 / 男角 / 极端擦边。
// 泳装、比基尼、内衣、露肩露背、露腰短裤等正常着装一律保留。
const BAD_TAGS = new Set([
  // 裸露
  'nude', 'topless', 'bottomless', 'nsfw', 'see-through', 'see_through', 'no_bra',
  'nipple', 'nipples', 'uncensored', 'pasties', 'wet_clothes', 'revealing_clothes',
  // 极端擦边 / 性暗示
  'cameltoe', 'pantyshot', 'spread_legs', 'skirt_lift', 'undressing', 'open_clothes',
  'underboob', 'sideboob', 'suggestive', 'cleavage', 'huge_breasts',
  'thong', 'g-string', 'string_bikini', 'micro_bikini', 'slingshot_swimsuit', 'pov',
  'large_breasts', 'breasts_out', 'between_breasts', 'ass', 'ass_focus', 'top_lift',
  'clothes_lift', 'bikini_pull', 'panty_pull', 'pussy', 'anus', 'spread_pussy', 'sweat',
  'sex', 'cum', 'ahegao', 'lactation', 'bdsm', 'bound', 'bondage',
  // 儿童
  'loli', 'child', 'chibi', 'aged_down', 'shota',
  // 男角 / 多人
  '1boy', 'male', '2girls', 'multiple_girls'
]);

const OUTFIT_TAGS = [
  'white_dress', 'dress', 'sundress', 'kimono', 'yukata',
  'swimsuit', 'bikini', 'one-piece_swimsuit', 'school_swimsuit',
  'underwear', 'lingerie', 'camisole', 'tank_top', 'shorts'
];
const SCENE_TAGS = ['flower', 'flowers', 'field', 'garden', 'grass', 'meadow', 'plant', 'petal',
  'beach', 'sea', 'ocean', 'water', 'sky', 'sunset'];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function todayCN() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

async function fetchJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (wallpaper-bot)' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      return JSON.parse(text);
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function collect() {
  const seen = new Set();
  const posts = [];
  for (const q of QUERIES) {
    for (const pid of [0, 1]) {
      const url = `${API}&limit=100&pid=${pid}&tags=${encodeURIComponent(q)}`;
      let list = [];
      try {
        list = await fetchJson(url);
      } catch (e) {
        console.error('[warn] fetch failed:', q, pid, e.message);
      }
      if (!Array.isArray(list)) list = [];
      for (const p of list) {
        if (!p || !p.id || seen.has(p.id)) continue;
        seen.add(p.id);
        posts.push(p);
      }
      console.error(`[info] ${q} pid=${pid} -> ${list.length} (total ${posts.length})`);
      await sleep(800);
    }
  }
  return posts;
}

function score(p) {
  const t = String(p.tags || '').split(' ');
  let s = 0;
  if (t.includes('white_dress')) s += 3;
  if (t.includes('dress')) s += 2;
  if (t.includes('flower') || t.includes('flowers')) s += 2;
  if (t.includes('garden')) s += 1;
  if (t.includes('sunflower')) s += 1;
  if (t.includes('from_behind') || t.includes('back') || t.includes('facing_away') || t.includes('from_side')) s += 2;
  if (t.includes('sunlight') || t.includes('sunset') || t.includes('sun')) s += 1;
  if (t.includes('swimsuit') || t.includes('bikini')) s += 1;
  s += Math.min(2, Math.round(p.height / 1000));
  return s;
}

function pick(posts, n, seed) {
  const rand = rng(seed);
  const ok = [];
  const md5 = new Set();
  for (const p of posts) {
    const t = String(p.tags || '').split(' ');
    if (t.some(x => BAD_TAGS.has(x))) continue;
    if (!t.includes('1girl')) continue;
    if (!t.includes('solo')) continue; // 单人主体，避免只有风景或多人同框
    if (!OUTFIT_TAGS.some(x => t.includes(x))) continue;
    if (!SCENE_TAGS.some(x => t.includes(x))) continue;
    if (p.height < p.width) continue;
    if (p.width < 900 || p.height < 1200) continue;
    if (!p.file_url || !p.file_url.includes('safebooru.org/images/')) continue;
    if (md5.has(p.md5)) continue;
    md5.add(p.md5);
    ok.push(p);
  }
  ok.sort((a, b) => score(b) - score(a));
  const isWear = p => String(p.tags || '').split(' ').some(x =>
    x === 'swimsuit' || x === 'bikini' || x === 'one-piece_swimsuit' || x === 'school_swimsuit' ||
    x === 'underwear' || x === 'lingerie');
  const shuffle = arr => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  // 泳装 / 内衣单独留出配额，保证每天都有一点不同风格
  const wear = shuffle(ok.filter(isWear));
  const quota = Math.min(wear.length, Math.max(20, Math.round(n * 0.25)));
  const picked = wear.slice(0, quota);
  const pickedSet = new Set(picked.map(p => p.id));
  // 其余在高分池里打散，保证每天内容不同
  const rest = ok.filter(p => !pickedSet.has(p.id));
  const poolSize = Math.min(rest.length, Math.max((n - quota) * 2, 220));
  const pool = shuffle(rest.slice(0, poolSize));
  return picked.concat(pool.slice(0, n - quota));
}

const E1 = { '海': 'SEA', '夏': 'SUMMER', '水': 'WATER', '葵': 'SUNFLOWER', '白': 'WHITE', '草': 'STRAW', '长': 'LONG', '花': 'FLOWER', '晴': 'CLEAR', '林': 'WOODLAND', '落': 'SUNSET', '晨': 'MORNING', '野': 'WILD', '田': 'FIELD', '裙': 'DRESS', '月': 'MOON', '山': 'HILL' };
const E2 = { '浅滩': 'SHORE', '海岸': 'COAST', '沙滩': 'BEACH', '浪花': 'WAVE', '水光': 'GLOW', '晴沙': 'SAND', '花田': 'FIELD', '花海': 'BLOOM', '花园': 'GARDEN', '草坡': 'SLOPE', '小径': 'PATH', '花丛': 'BLOOM', '原野': 'MEADOW', '光影': 'LIGHT', '静立': 'STAND', '回眸': 'GLANCE', '远望': 'GAZE', '拾花': 'PICKING', '背影': 'WALK', '花间': 'BLOOM' };

function buildRows(sel) {
  const usedN = new Set();
  const usedE = new Set();
  const ADJ = ['白裙', '草帽', '长发', '花间', '晴空', '林间', '葵花', '落霞', '晨光', '野花', '田埂', '裙摆'];
  const NOUN = ['花田', '花园', '草坡', '小径', '花丛', '原野', '光影', '静立', '回眸', '远望', '拾花', '背影'];
  const ADJ_SEA = ['海风', '晴沙', '白沙', '夏日', '水光'];
  const NOUN_SEA = ['浅滩', '海岸', '沙滩', '浪花'];
  const E1S = Object.keys(E1).map(k => E1[k]);
  const E2S = Object.keys(E2).map(k => E2[k]);

  function mkEn(n) {
    let a = E1[n[0]], b = E2[n.slice(2)] || E2[n.slice(-2)];
    if (!a) a = 'SOFT';
    if (!b) b = 'SCENE';
    let x = a + ' ' + b;
    if (usedE.has(x)) x = a + ' ' + b + ' II';
    if (usedE.has(x)) x = a + ' ' + b + ' III';
    if (usedE.has(x)) {
      for (const p of E1S) {
        for (const q of E2S) {
          const y = p + ' ' + q;
          if (!usedE.has(y)) { x = y; break; }
        }
      }
    }
    usedE.add(x);
    return x;
  }

  return sel.map(p => {
    const t = String(p.tags || '').split(' ');
    const back = t.includes('from_behind') || t.includes('facing_away');
    const garden = t.includes('garden');
    const sunf = t.includes('sunflower');
    const sunset = t.includes('sunset');
    const sun = t.includes('sunlight') || t.includes('sun') || t.includes('sky');
    const flower = t.includes('flower') || t.includes('flowers');
    const sea = t.includes('beach') || t.includes('sea') || t.includes('ocean');
    const hasDress = ['white_dress', 'dress', 'sundress', 'kimono', 'yukata'].some(x => t.includes(x));
    let c, tt;
    if (back) { c = '背影'; tt = ['背影', '清新']; }
    else if (sunf) { c = '阳光'; tt = ['阳光', '花园']; }
    else if (garden) { c = '花园'; tt = ['花园', '清新']; }
    else if (sunset) { c = '阳光'; tt = sea ? ['日落', '阳光'] : ['日落', '清新']; }
    else if (!hasDress) { c = flower ? '花园' : '阳光'; tt = flower ? ['花园', '阳光'] : ['阳光', '清新']; }
    else if (sea) { c = '阳光'; tt = ['阳光', '清新']; }
    else { c = '白裙'; tt = ['清新', '花园']; }

    const wear = !hasDress && ['swimsuit', 'bikini', 'one-piece_swimsuit', 'school_swimsuit', 'underwear', 'lingerie'].some(x => t.includes(x));
    const pref = [];
    if (wear) pref.push(['海风', '浅滩'], ['晴沙', '海岸'], ['夏日', '水光'], ['白沙', '沙滩'], ['水光', '浪花'], ['海风', '晴沙']);
    if (sunf) pref.push(['葵花', '花田'], ['葵花', '原野'], ['葵花', '花丛']);
    if (back) pref.push(['白裙', '背影'], ['长发', '背影'], ['花间', '背影']);
    if (garden) pref.push(['白裙', '花园'], ['花间', '花园'], ['草帽', '花园']);
    if (sunset) pref.push(['落霞', '光影'], ['落霞', '原野']);
    if (sun) pref.push(['白裙', '光影'], ['晴空', '光影'], ['晨光', '花田']);
    pref.push(['白裙', '花田'], ['白裙', '花丛'], ['白裙', '静立'], ['白裙', '回眸'], ['白裙', '远望'],
      ['草帽', '花田'], ['长发', '花田'], ['花间', '小径'], ['林间', '光影'], ['裙摆', '光影'],
      ['野花', '原野'], ['田埂', '花径']);
    const cart = (as, bs) => {
      const out = [];
      for (const a of as) for (const b of bs) out.push([a, b]);
      return out;
    };
    if (wear) pref.push(...cart(ADJ_SEA, NOUN_SEA));
    else pref.push(...cart(ADJ, NOUN));

    let n = null;
    for (const [a, b] of pref) {
      const x = a + b;
      if (!usedN.has(x)) { n = x; break; }
    }
    if (!n) {
      outer:
      for (const a of (wear ? ADJ_SEA.concat(ADJ) : ADJ.concat(ADJ_SEA))) {
        for (const b of (wear ? NOUN_SEA.concat(NOUN) : NOUN.concat(NOUN_SEA))) {
          const x = a + b;
          if (!usedN.has(x)) { n = x; break outer; }
        }
      }
    }
    if (!n) n = '白裙少女';
    usedN.add(n);

    return {
      path: p.file_url.replace('https://safebooru.org/images/', ''),
      n,
      en: mkEn(n),
      c,
      t: tt
    };
  });
}

function render(rows) {
  const codes = { '白裙': 'W', '花园': 'G', '背影': 'B', '阳光': 'S' };
  const tc = { '清新': 'Q', '花园': 'G', '背影': 'B', '阳光': 'S', '日落': 'D' };
  const payload = rows.map(r => [r.path, r.n, r.en, codes[r.c], r.t.map(x => tc[x]).join('')]);
  const head = '/* 壁纸数据：只收动漫少女（脸 / 背影），图片来自 safebooru 安全向图库，每日 07:00 由 GitHub Actions 离线生成（不依赖 AI）；泳装/内衣/露肤正常着装保留，仅排除裸露、走光、性暗示、儿童与男角 */\n'
    + '/* 格式：路径|中文名|英文名|分类码|标签码；分类码 W白裙 G花园 B背影 S阳光；标签码 Q清新 G花园 B背影 S阳光 D日落 */\n';
  return head
    + 'window.WALLPAPERS=(function(){var C={W:"白裙",G:"花园",B:"背影",S:"阳光"};'
    + 'var T={Q:"清新",G:"花园",B:"背影",S:"阳光",D:"日落"};'
    + 'var BASE="https://safebooru.org/images/";var A=' + JSON.stringify(payload) + ';'
    + 'return A.map(function(x){return {n:x[1],en:x[2],c:C[x[3]],t:x[4].split("").map(function(k){return T[k]}),u:BASE+x[0]};});})();';
}

(async () => {
  const posts = await collect();
  console.error('[info] unique posts:', posts.length);
  const sel = pick(posts, TARGET, parseInt(todayCN().replace(/-/g, ''), 10));
  console.error('[info] selected:', sel.length);
  if (sel.length < 80) {
    console.error('[error] 候选不足 80 张，跳过本次写入以保留旧数据');
    process.exit(1);
  }
  const rows = buildRows(sel);
  const js = render(rows);
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, js);
  console.error('[info] wrote', OUT, Buffer.byteLength(js), 'bytes,', rows.length, 'entries');
  console.log(rows.length);
})();
