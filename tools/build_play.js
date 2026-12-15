// スマホだけで遊べる版を「1つのHTML」にまとめる（サーバー不要。claude.ai・Netlify・GitHub Pages などに置く）
//   node tools/build_play.js [ページのURL | auto] [出力先.html]
//   auto（またはURLなし）：置いた場所のURLを、開いたときに自動で使う（GitHub Pages などはこれでよい）
//
// 生徒の画面 public/index.html + app.js がそのまま主役。ゲームの中身 src/api.js はページの中で動き、
// 記録はそのスマホに保存する。席のQRは「ページのURL#row-1〜#row-5」。
// 先生の画面（public/host.html）は付属：生徒の画面の「先生の画面へ」から開く。
//
//   --free をつけると「QRなし版」：リンクを開いてボタンを押すだけで遊べて、だれでも Lv100 まで育つ（発表・体験用）
//   node tools/build_play.js auto docs/free.html --free
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FREE = process.argv.includes('--free');
process.argv = process.argv.filter((a) => a !== '--free');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const arg = process.argv[2] && process.argv[2] !== 'auto' ? process.argv[2] : '';
const PLAY_URL = arg.replace(/[#?].*$/, '').replace(/\/+$/, '');
if (PLAY_URL && !/^https:\/\//.test(PLAY_URL)) throw new Error('ページのURL（https://…）か auto を指定してください');
const out = process.argv[3] || path.join(ROOT, 'dist', FREE ? 'maeseki-free.html' : 'maeseki-play.html');

function patch(src, from, to, label) {
  if (!src.includes(from)) throw new Error('置き換え先が見つかりません: ' + label);
  return src.split(from).join(to);
}
const safeJs = (code) => code.replace(/<\/script/gi, '<\\/script');
const script = (file, code) => `<script>/* ${file} */\n${safeJs(code)}\n</script>`;
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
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

// ---- 先生の画面（付属。生徒の画面の中に重ねて開く）
let host = read('public/host.html');
host = patch(host, '<link rel="stylesheet" href="/teacher.css">\n<link rel="stylesheet" href="/host.css">', `<style>\n${read('public/teacher.css')}\n${read('public/host.css')}\n</style>`, 'host css');
let hostJs = read('public/host.js');
hostJs = patch(hostJs, 'const url = (t) => `${baseUrl()}/?c=${t}`;', 'const url = (t) => `${baseUrl()}#${t}`;', 'seat url');
host = patch(
  host,
  '<script src="/rules.js"></script>\n<script src="/vendor/qrcode.js"></script>\n<script src="/vendor/jsQR.js"></script>\n<script src="/scanner.js"></script>\n<script src="/host.js"></script>',
  [
    script('src/rules.js', read('src/rules.js')),
    script('tools/demo/shim.js', read('tools/demo/shim.js')),
    script('public/vendor/qrcode.js', read('public/vendor/qrcode.js')),
    '<script>window.MonsterScanner = null;</script>',
    script('public/host.js', hostJs),
  ].join('\n'),
  'host scripts'
);
host = patch(
  host,
  '<div class="seat-qrs" id="seatQrs"></div>',
  '<p class="notice" style="margin:0 0 10px">QRはいつも同じです（スマホに保存した記録とは関係ありません）。claude.ai の中では印刷できないので、印刷用のPDF（B5六分割）を使ってください。</p>\n      <div class="seat-qrs" id="seatQrs"></div>',
  'seat notice'
);
// QR版の席QRは row-1〜5 で固定（作り直すと貼ったQRが使えなくなるので、ボタンを出さない）
host = patch(host, '<button id="regenSeats">', '<button id="regenSeats" hidden>', 'regen hidden');
host = imgAttrs(host);

// ---- 生徒の画面（主役）
let student = read('public/index.html');
student = student.replace(/<link rel="preload"[^>]*>\n?/g, '');
student = patch(student, '<link rel="stylesheet" href="/style.css">', `<style>\n${read('public/style.css')}\n${read('tools/play/play.css')}\n</style>`, 'student css');
student = patch(student, '<a class="btn btn-ghost teacher-link" href="/host">先生の画面へ（試作版）</a>', '<button class="btn btn-ghost teacher-link" id="openHost" type="button">先生の画面へ（試作版）</button>', 'teacher link');
student = patch(student, '<a class="icon-btn round host-go" href="/host" aria-label="先生の画面へ">', '<button class="icon-btn round host-go" data-open-host type="button" aria-label="先生の画面へ">', 'teacher link home');
student = patch(student, '<small>先生</small></a>', '<small>先生</small></button>', 'teacher link home close');
student = patch(student, '<a class="btn btn-ghost" href="/host">先生の画面へ（試作版）</a>', '<button class="btn btn-ghost" data-open-host type="button">先生の画面へ（試作版）</button>', 'teacher link 2');
let app = read('public/app.js');
app = patch(app, 'const params = new URLSearchParams(location.search);', 'const params = new URLSearchParams(window.__playQuery());', 'play query');
app = patch(app, "if (qr || card) history.replaceState(null, '', location.pathname);", 'if (qr || card) window.__playClearHash();', 'clear hash');
// ページを開いたまま、別の席のQRを読んだとき
app = patch(app, '\n  boot();\n})();', "\n  boot();\n  window.addEventListener('hashchange', () => {\n    if (window.__playQuery()) boot();\n  });\n})();", 'hashchange');
if (FREE) {
  // QRなし版：QRを読むかわりにボタンを押す（1列目の席QRを読んだのと同じ）。記録はQR版とまぜない
  app = patch(
    app,
    "  function openScan(kind) {\n",
    "  function openScan(kind) {\n    store.sset('mdg_pending_qr', 'row-1');\n    if (state.user) return claimPending();\n    return showPick('row-1');\n",
    'free scan'
  );
  app = app.replace(/'mdg_(?!host_)/g, "'mdg_free_");
  app = patch(app, '授業で席のQRコードを読み取ろう！', 'ホームの「えさをもらう」を押してね！', 'free inbox empty');
  app = patch(app, '（カードのQRコードを読めば、またつづきから遊べます）', '（同じ名前を入れれば、またつづきから遊べます）', 'free logout');
  student = patch(student, '<button class="btn btn-primary" id="scan-card">📷 カメラで席のQRを読む</button>', '<button class="btn btn-primary" id="scan-card">🥚 はじめる</button>', 'free start');
  student = patch(student, '<p>座った列の<b>机に貼ってある席のQRコード</b>を読みとってね。アプリは入れなくてOK。</p>', '<p><b>QRコードはいりません。</b>ボタンを押して名前を入れるだけで、モンスターが Lv100 まで育ちます。</p>', 'free how');
  student = patch(student, '<p class="hint">スマホのふつうのカメラで読んでもOK。出てきたリンクをタップすると、ここが開きます。</p>', '<p class="hint">体験版です。記録はこのスマホの中だけに残ります。</p>', 'free hint');
  student = patch(student, '<button class="btn btn-primary scan-seat" id="scan-seat">📷 席のQRを読む</button>', '<button class="btn btn-primary scan-seat" id="scan-seat">🍖 えさをもらう</button>', 'free feed');
  student = patch(student, '次からは席のQRを読むだけでOK。', '次からはボタンを押すだけでOK。', 'free pick hint');
  student = patch(student, '<p class="hint">はじめての人は、席のQRを読んだあとに自分の名前を入れます。スマホが覚えるので、次からは読むだけ。スマホを変えたときも、同じ名前を入れればつづきから遊べます。</p>', '<p class="hint">スマホが名前を覚えるので、次からはひらくだけ。スマホを変えたときも、同じ名前を入れればつづきから遊べます。</p>', 'free hint 2');
  student = patch(student, '席のQRコードを読み取ったときや、先生からほめられたときに', '「えさをもらう」を押したときや、先生からほめられたときに', 'free inbox sub');
  // 言語えらび（日本語 / English）：最初の画面と設定
  const langPick = '<div class="lang-pick" data-no-tr role="group" aria-label="Language"><button type="button" data-lang="ja">日本語</button><button type="button" data-lang="en">English</button></div>';
  student = patch(student, '<div class="welcome">\n', '<div class="welcome">\n      ' + langPick + '\n', 'free lang welcome');
  student = patch(student, '<dt>モンスター</dt><dd id="settings-diet"></dd>\n    </dl>', '<dt>モンスター</dt><dd id="settings-diet"></dd>\n      <dt>言語</dt><dd>' + langPick + '</dd>\n    </dl>', 'free lang settings');
}

student = patch(
  student,
  '<script src="/rules.js"></script>\n<script src="/vendor/jsQR.js"></script>\n<script src="/scanner.js"></script>\n<script src="/art.js"></script>\n<script src="/app.js"></script>',
  [
    `<script>window.PLAY_URL = ${JSON.stringify(PLAY_URL)} || (location.origin + location.pathname).split('#')[0].replace('/index.html', '').replace(new RegExp('/+$'), ''); window.DEMO_IMG = ${JSON.stringify(img)};${FREE ? " window.PLAY_FREE = true; window.PLAY_DB_KEY = 'mdg_free_db_v1'; window.PLAY_BOOST = { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100 };" : ''} window.ART_IMG = ${JSON.stringify(artImg)};</script>`,
    script('src/rules.js', read('src/rules.js')),
    script('src/api.js', read('src/api.js')),
    FREE ? script('tools/play/i18n.js', read('tools/play/i18n.js')) : '',
    script('tools/play/play.js', read('tools/play/play.js')),
    script('tools/play/classmates.js', read('tools/play/classmates.js')),
    script('tools/demo/shim.js', read('tools/demo/shim.js')),
    // claude.ai のページの中ではカメラが使えない。スマホのふつうのカメラで席のQRを読む
    '<script>window.MonsterScanner = null;</script>',
    script('public/art.js', read('public/art.js')),
    script('public/app.js', app),
    `<script>window.HOST_HTML = ${safeJs(JSON.stringify(host))};</script>`,
    script('tools/play/host-launcher.js', read('tools/play/host-launcher.js')),
  ].join('\n'),
  'student scripts'
);
student = student.replace('</title>', '</title>\n<meta name="claude:search" content="席のQRコードをスマホのカメラで読みとってモンスターを育てる授業用ゲーム。前の列に座るほどえさが多くもらえて早く進化する。草食（青）と肉食（赤）のモンスター。">');
student = imgAttrs(student);
const leftover = student.replace(/window\.HOST_HTML = .*<\/script>/, '').match(/(src|href)="\/(?!\/)[^"]*"/);
if (leftover) throw new Error('サーバーのファイルを参照したままの箇所があります: ' + leftover[0]);

fs.mkdirSync(path.dirname(out), { recursive: true });
// 埋めこんだスクリプトが文法エラーになっていないか（生徒の画面と、先生の画面の中身の両方）
function checkScripts(html, label) {
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  let i = 0;
  while ((m = re.exec(html))) {
    i++;
    try {
      new Function(m[1]); // eslint-disable-line no-new-func
    } catch (e) {
      throw new Error(`${label} の ${i} 番目のスクリプトが壊れています: ${e.message}`);
    }
  }
}
checkScripts(student, '生徒の画面');
checkScripts(host, '先生の画面');
fs.writeFileSync(out, student);
console.log(`wrote ${path.relative(process.cwd(), out)} ${Math.round(Buffer.byteLength(student) / 1024)}KB  (${PLAY_URL || '置いた場所のURL'}#row-1〜5)`);
