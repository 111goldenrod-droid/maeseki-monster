// ゲームのルール（報酬テーブル・レベル計算）
// 数値を調整したいときはこのファイルだけを変更すればOK。
// サーバー（require）とブラウザ（window.Rules）の両方で使う。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// 経験値は「0.1レベル」を1とした整数で持つ（小数の誤差を避けるため）。
//   S = 0.2 Lv, M = 2.2 Lv, L = 4 Lv
const FOOD_EXP = { S: 2, M: 22, L: 40 };

const MIN_LEVEL = 1;
const MAX_LEVEL = 100;
const MAX_EXP = (MAX_LEVEL - MIN_LEVEL) * 10; // Lv1 → Lv100

// たまごから、20レベルごとに形が変わる（Lv20・40・60・80・100で進化。MAXはLv100）
// 絵は public/img/<肉食 meat｜草食 berry>/stage1〜6.webp（1＝たまご）
const STAGES = [
  { stage: 1, from: 1, name: 'たまご' },
  { stage: 2, from: 20, name: 'うまれたて' },
  { stage: 3, from: 40, name: 'ベビー' },
  { stage: 4, from: 60, name: 'ジュニア' },
  { stage: 5, from: 80, name: 'おとな' },
  { stage: 6, from: 100, name: 'さいしゅう形態' },
];

// 列ごとの報酬テーブル（1列目＝一番前）
//   size  : S / M / L が出る確率（%）
//   count : 個数 1〜10 それぞれの出やすさ（重み）
// 1列目ほど「個数が多く」「Lが出やすい」。
const ROW_TABLES = {
  1: { size: { S: 30, M: 45, L: 25 }, count: [4, 8, 12, 16, 18, 15, 11, 8, 5, 3] },
  2: { size: { S: 45, M: 42, L: 13 }, count: [10, 16, 20, 18, 13, 9, 6, 4, 2, 2] },
  3: { size: { S: 60, M: 34, L: 6 }, count: [18, 24, 20, 14, 9, 6, 4, 2, 2, 1] },
  4: { size: { S: 72, M: 25, L: 3 }, count: [60, 56, 36, 20, 12, 8, 4, 2, 1, 1] },
  5: { size: { S: 82, M: 17, L: 1 }, count: [90, 56, 26, 12, 6, 4, 2, 2, 1, 1] },
};

// モンスターの2系統（肉食＝赤・草食＝青）。絵は public/img/<key>/stage1〜6.webp
const DIETS = {
  meat: { key: 'meat', name: '肉食けい', food: '肉', stageNames: {} },
  berry: { key: 'berry', name: '草食けい', food: 'きのみ', stageNames: {} },
};

// 授業中のキーワード入力でもらえる小さなチェスト（席の報酬よりはっきり少ない）
const KEYWORD_TABLE = { size: { S: 100, M: 0, L: 0 }, count: [3, 2, 1, 0, 0, 0, 0, 0, 0, 0] };

// 先生からのチェスト（プラスだけ。マイナスはない）
const GIFTS = {
  participation: { label: '参加・発言', table: KEYWORD_TABLE, tier: 0 },
  great: { label: 'すばらしい', table: ROW_TABLES[2], tier: 2 },
};

function pickWeighted(entries, rnd) {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [value, w] of entries) {
    if ((r -= w) < 0) return value;
  }
  return entries[entries.length - 1][0];
}

function rollReward(table, diet, rnd = Math.random) {
  const size = pickWeighted(Object.entries(table.size), rnd);
  const count = pickWeighted(table.count.map((w, i) => [i + 1, w]), rnd);
  return {
    food: diet === 'meat' ? 'meat' : 'berry',
    size,
    count,
    exp: FOOD_EXP[size] * count,
  };
}

function levelFromExp(exp) {
  return MIN_LEVEL + Math.min(exp, MAX_EXP) / 10;
}

function stageFromLevel(level) {
  let s = STAGES[0];
  for (const st of STAGES) if (level >= st.from) s = st;
  return s;
}

function stageName(stage, diet) {
  const d = DIETS[diet];
  const st = STAGES.find((s) => s.stage === stage) || STAGES[0];
  return (d && d.stageNames[stage]) || st.name;
}

function stageImage(stage, diet) {
  return `/img/${DIETS[diet] ? diet : 'meat'}/stage${stage}.webp`;
}

function expectedPerChest(table) {
  const sizeTotal = Object.values(table.size).reduce((a, b) => a + b, 0);
  const sizeEv = Object.entries(table.size).reduce((a, [k, w]) => a + (FOOD_EXP[k] / 10) * (w / sizeTotal), 0);
  const cTotal = table.count.reduce((a, b) => a + b, 0);
  const countEv = table.count.reduce((a, w, i) => a + (i + 1) * (w / cTotal), 0);
  return { sizeEv, countEv, levelEv: sizeEv * countEv };
}

// クライアントに渡す確率表（%表示用）
function publicTables() {
  const rows = {};
  for (const [row, t] of Object.entries({ ...ROW_TABLES, keyword: KEYWORD_TABLE })) {
    const cTotal = t.count.reduce((a, b) => a + b, 0);
    const ev = expectedPerChest(t);
    rows[row] = {
      size: t.size,
      countAvg: Math.round(ev.countEv * 10) / 10,
      countMax: t.count.reduce((m, w, i) => (w > 0 ? i + 1 : m), 1),
      bigCountChance: Math.round((t.count.slice(5).reduce((a, b) => a + b, 0) / cTotal) * 100), // 6個以上
      levelAvg: Math.round(ev.levelEv * 10) / 10,
    };
  }
  return rows;
}

return {
  FOOD_EXP,
  DIETS,
  GIFTS,
  stageName,
  stageImage,
  MIN_LEVEL,
  MAX_LEVEL,
  MAX_EXP,
  STAGES,
  ROW_TABLES,
  KEYWORD_TABLE,
  rollReward,
  levelFromExp,
  stageFromLevel,
  expectedPerChest,
  publicTables,
};
});
