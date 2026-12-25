// 把新抓到的一批壁纸追加进现有 data.js：新图插最前，老图全部保留（不删），按链接去重，中文名全局唯一。
// 用法：node scripts/merge-wallpapers.js site/new.js site/data.js
// 可选：MAX_ENTRIES 限制总条数（默认不限制，只增不删）

const fs = require('fs');
const NEW = process.argv[2];
const OUT = process.argv[3];
const MAX = parseInt(process.env.MAX_ENTRIES || '0', 10) || 99999;

function load(p) {
  try {
    const code = fs.readFileSync(p, 'utf8');
    const fn = new Function('window', 'document', code + '\nreturn window.WALLPAPERS || [];');
    const list = fn({}, { hidden: true, getElementById: function () { return null; } });
    return Array.isArray(list) ? list : [];
  } catch (e) {
    console.error('[warn] 读取失败 ' + p + ': ' + e.message);
    return [];
  }
}

const fresh = load(NEW);
const old = load(OUT);

const PREFIX = ['白裙','晴空','林间','花间','葵花','落霞','晨光','草帽','长发','野花','晴沙','白沙','夏日','海风','水光','裙摆','暖阳','微风','午后','山野','林荫','花影','浅光','晴光'];
const SCENE = ['花田','花园','草坡','小径','花丛','原野','光影','静立','回眸','远望','拾花','背影','浅滩','海岸','沙滩','浪花'];
const ENT = {花田:'FIELD',花园:'GARDEN',草坡:'SLOPE',小径:'PATH',花丛:'BLOOM',原野:'MEADOW',光影:'LIGHT',静立:'STAND',回眸:'GLANCE',远望:'GAZE',拾花:'PICKING',背影:'WALK',浅滩:'SHORE',海岸:'COAST',沙滩:'BEACH',浪花:'WAVE'};
const PFX = {白裙:'WHITE',晴空:'CLEAR',林间:'WOODLAND',花间:'FLOWER',葵花:'SUNFLOWER',落霞:'SUNSET',晨光:'MORNING',草帽:'STRAW',长发:'LONG',野花:'WILD',晴沙:'CLEAR',白沙:'WHITE',夏日:'SUMMER',海风:'SEA',水光:'WATER',裙摆:'DRESS',暖阳:'WARM',微风:'BREEZE',午后:'AFTER',山野:'HILL',林荫:'SHADE',花影:'PETAL',浅光:'SOFT',晴光:'SUNNY'};

const usedUrl = new Set(), usedName = new Set(), usedEn = new Set(), out = [];

function pickName(e) {
  const n = String(e.n || '');
  if (n && !usedName.has(n)) return n;
  const scene = SCENE.filter(function (s) { return n.indexOf(s) >= 0; })[0] || '花田';
  for (let i = 0; i < PREFIX.length; i++) {
    const cand = PREFIX[i] + scene;
    if (!usedName.has(cand)) return cand;
  }
  let k = 2;
  while (usedName.has((n || '壁纸') + k)) k++;
  return (n || '壁纸') + k;
}

function pickEn(e, n) {
  const en = String(e.en || 'WALL').toUpperCase();
  if (!usedEn.has(en)) return en;
  const scene = SCENE.filter(function (s) { return n.indexOf(s) >= 0; })[0] || 'FIELD';
  const pref = PREFIX.filter(function (p) { return n.indexOf(p) === 0; })[0] || '白裙';
  let cand = PFX[pref] + ' ' + ENT[scene], k = 2;
  while (usedEn.has(cand)) { cand = PFX[pref] + ' ' + ENT[scene] + ' ' + k; k++; }
  return cand;
}

[ fresh, old ].forEach(function (src) {
  if (out.length >= MAX) return;
  for (let i = 0; i < src.length; i++) {
    const e = src[i];
    if (!e || !e.u || usedUrl.has(e.u)) continue;
    if (out.length >= MAX) break;
    usedUrl.add(e.u);
    const n = pickName(e);
    usedName.add(n);
    const en = pickEn(e, n);
    usedEn.add(en);
    const t = (Array.isArray(e.t) ? e.t : []).filter(function (x) { return x; });
    out.push({ n: n, en: en, c: e.c, t: t.length ? t : ['清新'], u: e.u });
  }
});

let added = 0;
const oldUrls = new Set();
old.forEach(function (e) { if (e && e.u) oldUrls.add(e.u); });
fresh.forEach(function (e) { if (e && e.u && !oldUrls.has(e.u)) added++; });

const C = { 白裙: 'W', 花园: 'G', 背影: 'B', 阳光: 'S' };
const T = { 清新: 'Q', 花园: 'G', 背影: 'B', 阳光: 'S', 日落: 'D' };
const A = out.map(function (e) {
  const path = String(e.u).replace('https://safebooru.org/images/', '');
  let tt = e.t.map(function (x) { return T[x]; }).filter(Boolean).join('') || 'Q';
  return '["' + path + '","' + e.n + '","' + e.en + '","' + (C[e.c] || 'S') + '","' + tt + '"]';
});

const stamp = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

const head = '/* 壁纸数据：只收动漫少女（脸 / 背影），图片来自 safebooru 安全向图库，由 GitHub Actions 离线生成（不依赖 AI）；泳装/内衣/露肤正常着装保留，仅排除裸露、走光、性暗示、儿童与男角 */\n'
  + '/* 生成时间：' + stamp + '（北京时间）；本次新增 ' + added + ' 张，当前共 ' + out.length + ' 张（只增不删） */\n'
  + '/* 格式：路径|中文名|英文名|分类码|标签码；分类码 W白裙 G花园 B背影 S阳光；标签码 Q清新 G花园 B背影 S阳光 D日落 */\n';

const body = 'window.WALLPAPERS=(function(){var C={W:"白裙",G:"花园",B:"背影",S:"阳光"};var T={Q:"清新",G:"花园",B:"背影",S:"阳光",D:"日落"};var BASE="https://safebooru.org/images/";var A=[' + A.join(',') + '];return A.map(function(x){return {n:x[1],en:x[2],c:C[x[3]],t:x[4].split("").map(function(k){return T[k]}),u:BASE+x[0]};});})();';

const tail = ';(function(){var L=window.WALLPAPERS||[];for(var i=L.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),t=L[i];L[i]=L[j];L[j]=t;}'
  + 'function pick(){var a=window.WALLPAPERS;if(!a||!a.length)return null;return a[Math.floor(Math.random()*a.length)];}'
  + 'function rt(){if(document.hidden)return;var d=pick(),h=document.getElementById("heroImg");if(!d||!h)return;h.src=d.u;'
  + 'var t1=document.getElementById("heroTitle");if(t1)t1.textContent=d.n+" · "+d.en;'
  + 'var d1=document.getElementById("heroDesc");if(d1)d1.textContent="竖版"+d.c+"壁纸，点开即存。";}'
  + 'function rs(){if(document.hidden)return;var x=pick(),y=pick();if(!x||!y)return;'
  + 'var i1=document.getElementById("side1");if(i1){i1.src=x.u;var n1=document.getElementById("side1n");if(n1)n1.textContent=x.n;}'
  + 'var i2=document.getElementById("side2");if(i2){i2.src=y.u;var n2=document.getElementById("side2n");if(n2)n2.textContent=y.n;}}'
  + 'if(window.addEventListener){window.addEventListener("load",function(){setInterval(rt,6000);setInterval(rs,18000);});}})();\n';

fs.writeFileSync(OUT, head + body + tail);
console.log('[merge] 本批 ' + fresh.length + ' 张，新增 ' + added + ' 张，旧库保留 ' + old.length + ' 张，合并后共 ' + out.length + ' 张 -> ' + OUT);
