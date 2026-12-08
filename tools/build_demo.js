// デモ版を「1つのHTML」にまとめる（リンクで共有する用・サーバー不要）
//   node tools/build_demo.js [出力先.html]   （初期値 dist/monster-desk-demo.html）
//
// 本番と同じ画面とゲームの中身を使う：
//   先生の画面 public/host.html + host.js、生徒のスマホ public/index.html + app.js（iframeの中）、
//   API は src/api.js をブラウザの中で動かす（tools/demo/shim.js が fetch('/api/…') を受けとる）。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const out = process.argv[2] || path.join(ROOT, 'dist', 'monster-desk-demo.html');

function patch(src, from, to, label) {
  if (!src.includes(from)) throw new Error('置き換え先が見つかりません: ' + label);
  return src.split(from).join(to);
}
const safeJs = (code) => code.replace(/<\/script/gi, '<\\/script');
const script = (file, code) => `<script>/* ${file} */\n${safeJs(code)}\n</script>`;
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// 絵は1か所（DEMO_IMG）にだけ埋めこみ、<img> は shim.js が差しかえる
const imgAttrs = (html) => html.replace(/src="\/img\/(meat|berry)\/stage(\d)\.webp"/g, `data-img="$1:$2" src="${BLANK}"`);

// ---- モンスターの絵
const img = {};
for (const line of ['meat', 'berry']) {
  img[line] = {};
  for (let i = 1; fs.existsSync(path.join(ROOT, `public/img/${line}/stage${i}.webp`)); i++) {
    img[line][i] = 'data:image/webp;base64,' + fs.readFileSync(path.join(ROOT, `public/img/${line}/stage${i}.webp`)).toString('base64');
  }
}

// ---- チェストとえさの絵（art.js が window.ART_IMG から使う）
const artImg = {};
for (const dir of ['chest', 'food']) {
  for (const f of fs.readdirSync(path.join(ROOT, 'public/img', dir)).filter((x) => x.endsWith('.webp'))) {
    artImg[`${dir}/${f.replace(/\.webp$/, '')}`] = 'data:image/webp;base64,' + fs.readFileSync(path.join(ROOT, 'public/img', dir, f)).toString('base64');
  }
}

// ---- 生徒のスマホ（iframe の中身）
let student = read('public/index.html');
student = student.replace(/<link rel="preload"[^>]*>\n?/g, '');
student = patch(student, '<link rel="stylesheet" href="/style.css">', `<style>\n${read('public/style.css')}\n</style>`, 'student css');
let app = read('public/app.js');
app = patch(app, 'const params = new URLSearchParams(location.search);', 'const params = new URLSearchParams(window.parent.__nextQuery || location.search);\n    window.parent.__nextQuery = \'\';', 'student query');
app = patch(app, "history.replaceState(null, '', location.pathname);", "try { history.replaceState(null, '', location.pathname); } catch (e) {}", 'student history');
student = patch(
  student,
  '<script src="/rules.js"></script>\n<script src="/vendor/jsQR.js"></script>\n<script src="/scanner.js"></script>\n<script src="/art.js"></script>\n<script src="/app.js"></script>',
  [
    script('src/rules.js', read('src/rules.js')),
    script('tools/demo/shim.js', read('tools/demo/shim.js')),
    // デモのスマホは iframe の中なのでカメラは使わない（読み取りボタンは下の道具を使う）
    '<script>window.MonsterScanner = null;</script>',
    '<script>try { window.ART_IMG = parent.ART_IMG; } catch (e) {}</script>',
    script('public/art.js', read('public/art.js')),
    script('public/app.js', app),
  ].join('\n'),
  'student scripts'
);
// デモでは先生の画面がとなりに出ているので、ホームの「先生の画面へ」は出さない
student = patch(student, '<a class="icon-btn round host-go" href="/host" aria-label="先生の画面へ">', '<a class="icon-btn round host-go" hidden aria-label="先生の画面へ">', 'home host link');
student = imgAttrs(student);

// ---- 先生の画面
let html = read('public/host.html');
html = patch(
  html,
  '<h2>🪪 QRカード（ログイン用）</h2>',
  '<h2>🪪 QRカード（ログイン用）</h2>\n        <p class="notice" style="margin:6px 0 10px">デモのカードのQRは、スマホのカメラで読んでも開けません（にせのアドレスです）。スマホで試すときは右上の「📱 生徒のスマホを開く」を使うか、本番のサーバーで印刷したカードを使ってください。</p>',
  'demo cards notice'
);
html = patch(html, '<title>まえせきモンスター 先生の画面</title>', '<title>まえせきモンスター（デモ）先生の画面＋生徒のスマホ</title>', 'title');
html = patch(
  html,
  '<link rel="stylesheet" href="/teacher.css">\n<link rel="stylesheet" href="/host.css">',
  `<style>\n${read('public/teacher.css')}\n${read('public/host.css')}\n${read('tools/demo/demo.css')}\n</style>`,
  'host css'
);
html = patch(
  html,
  '<body>\n',
  `<body>
<div class="demo-bar">
  <span><b>デモ版</b> このページの中だけで動いています（本番と同じ画面）。</span>
  <span class="sp"></span>
  <button id="demoPlay">▶ クラスメイトが席につく（自動再生）</button>
  <button id="demoPhoneBtn" class="primary">📱 生徒のスマホを開く</button>
  <button id="demoReset">↺ 最初から</button>
</div>
`,
  'demo bar'
);
html = patch(
  html,
  '<div class="toast" id="toast"',
  `<div class="demo-phone" id="demoPhone" hidden>
  <div class="frame"><iframe id="phoneFrame" title="生徒のスマホ（デモ）"></iframe></div>
  <div class="tools">
    <div class="head"><span>📱 あなたのスマホで試す</span><button id="phoneClose">閉じる</button></div>
    <span>🪑 席のQRを読む（はじめては自分の名前を入れる）</span>
    <div class="rowbtns" id="phoneRows">${[1, 2, 3, 4, 5].map((r) => `<button data-row="${r}">${r}列目</button>`).join('')}</div>
  </div>
</div>

<div class="toast" id="toast"`,
  'phone panel'
);
let host = read('public/host.js');
host = patch(host, '\n  boot();\n})();', '\n  (window.DEMO_READY || Promise.resolve()).then(boot);\n})();', 'host boot');
const scripts = [
  `<script>window.DEMO_IMG = ${JSON.stringify(img)}; window.ART_IMG = ${JSON.stringify(artImg)};</script>`,
  script('src/rules.js', read('src/rules.js')),
  script('src/api.js', read('src/api.js')),
  script('tools/demo/demo.js', read('tools/demo/demo.js')),
  script('tools/demo/shim.js', read('tools/demo/shim.js')),
  `<script>window.STUDENT_HTML = ${safeJs(JSON.stringify(student))};</script>`,
  script('public/vendor/qrcode.js', read('public/vendor/qrcode.js')),
  script('public/vendor/jsQR.js', read('public/vendor/jsQR.js')),
  script('public/scanner.js', read('public/scanner.js')),
  script('public/host.js', host),
].join('\n');
html = patch(
  html,
  '<script src="/rules.js"></script>\n<script src="/vendor/qrcode.js"></script>\n<script src="/vendor/jsQR.js"></script>\n<script src="/scanner.js"></script>\n<script src="/host.js"></script>',
  scripts,
  'host scripts'
);
html = imgAttrs(html);
const leftover = html.replace(/window\.STUDENT_HTML = .*<\/script>/, "").match(/(src|href)="\/(?!\/)[^"]*"/);
if (leftover) throw new Error("サーバーのファイルを参照したままの箇所があります: " + leftover[0]);

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`wrote ${path.relative(process.cwd(), out)} ${Math.round(Buffer.byteLength(html) / 1024)}KB`);
