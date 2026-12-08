// まえせきモンスター — サーバー
// 起動: npm start         同じWi-Fiのスマホから使う
//       npm run share     どのネットワークのスマホからでも使える一時的な https アドレスを作る（cloudflared が必要）
// （PORT, DATA_DIR, PUBLIC_URL, HOST_PASSWORD は環境変数で変更可）
// ゲームの中身は src/api.js。ここはファイル保存・通信・画面のファイル配信だけを持つ。
const http = require('http');
const { spawn } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createApi, emptyDb } = require('./src/api');
const qrcode = require('./public/vendor/qrcode.js');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ------------------------------------------------------------------ storage
let db = emptyDb();
if (fs.existsSync(DB_FILE)) db = Object.assign(emptyDb(), JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
// 旧版（メールでログイン）のスマホのログインは使えない形式なので消す
for (const [t, d] of Object.entries(db.devices)) if (!d || typeof d !== 'object') delete db.devices[t];

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(api.db));
    fs.renameSync(tmp, DB_FILE);
  }, 200);
}

const api = createApi({
  db,
  save,
  random: (n) => crypto.randomBytes(n),
  hashPassword: (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex'),
  safeEqual: (a, b) => {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  },
  hostPassword: process.env.HOST_PASSWORD || '',
  // 試作なので、先生の画面はパスワードなしで開く（HOST_PASSWORD を決めるとパスワードが必要になる）
  openHost: true,
  // Render などのホスティングでは、そのサービスのアドレスを使う
  publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '',
  // 最初から用意しておくクラス（SEED_ROOMS="クラスA|クラスB" で変えられる。空にすると作らない）
  seedRooms: (process.env.SEED_ROOMS !== undefined ? process.env.SEED_ROOMS : 'YBN2534 感性情報とメディアインタラクション演習').split('|'),
});

// ------------------------------------------------------------------ QR（SVG）
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const q = 4;
  const size = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q},${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// ------------------------------------------------------------------ static files
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};
const ALIASES = { '/': '/index.html', '/host': '/host.html', '/host/': '/host.html', '/cards': '/cards.html', '/demo': '/demo/index.html', '/demo/': '/demo/index.html' };

function serveStatic(req, res, pathname) {
  pathname = ALIASES[pathname] || pathname;
  // ルールは生徒・先生の画面でも同じものを使う
  const file =
    pathname === '/rules.js'
      ? path.join(__dirname, 'src', 'rules.js')
      : path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
  if (pathname !== '/rules.js' && !file.startsWith(PUBLIC_DIR + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.webp' ? 'public, max-age=86400' : 'no-cache',
    });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) {
        resolve({ __tooLarge: true });
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve({ __badJson: true });
      }
    });
    req.on('error', () => resolve({ __badJson: true }));
  });
}

const json = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    return serveStatic(req, res, url.pathname);
  }
  if (req.method === 'GET' && url.pathname === '/api/qr.svg') {
    const text = url.searchParams.get('text') || '';
    if (!text || text.length > 300) return json(res, 400, { error: 'bad text' });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
    return res.end(qrSvg(text));
  }
  try {
    const body = req.method === 'GET' ? {} : await readBody(req);
    if (body.__tooLarge) return json(res, 413, { error: 'too large' });
    if (body.__badJson) return json(res, 400, { error: 'bad json' });
    const h = req.headers.authorization || '';
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const out = await api.handle(req.method, url.pathname, {
      body,
      token: h.startsWith('Bearer ') ? h.slice(7) : '',
      origin: `${proto}://${req.headers.host}`,
      query: url.searchParams,
    });
    return json(res, out.status, out.data);
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'サーバーエラーが起きました' });
  }
});

// 同じWi-Fiのスマホから開くためのアドレス
function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${PORT}`);
  }
  return out;
}

// ターミナルにQRコードを出す（スマホのカメラで読んで、つながるか確かめる用）
function terminalQr(text) {
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const dark = (r, c) => r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c);
  const lines = [];
  for (let r = -2; r < n + 2; r += 2) {
    let line = '  ';
    for (let c = -2; c < n + 2; c++) {
      const top = dark(r, c);
      const bottom = dark(r + 1, c);
      // 白地に黒のQR（暗い背景のターミナルでも読めるよう、明るい部分を文字で描く）
      line += top && bottom ? ' ' : top ? '▄' : bottom ? '▀' : '█';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// npm run share：Cloudflare の一時トンネル（アカウント不要）で https のアドレスを作る
function startShare() {
  console.log('\n  スマホから開けるアドレスを作っています（cloudflared）…');
  let child;
  try {
    child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return shareHelp();
  }
  let found = false;
  let log = '';
  const onData = (buf) => {
    const text = String(buf);
    log = (log + text).slice(-4000);
    const m = text.match(/https:\/\/[a-z0-9.-]+\.(trycloudflare\.com|cfargotunnel\.com)/i);
    if (!m || found) return;
    found = true;
    clearTimeout(waitTimer);
    const url = m[0].toLowerCase();
    api.setPublicUrl(url);
    console.log('\n  ✅ どのネットワークのスマホからでも開けます');
    console.log(`     生徒のスマホ： ${url}/`);
    console.log(`     先生の画面：   ${url}/host  （このPCでは http://localhost:${PORT}/host でもOK）`);
    console.log('\n  スマホのカメラでこのQRを読むと、つながるか確かめられます：\n');
    console.log(terminalQr(url + '/'));
    console.log('\n  ⚠ このアドレスは起動するたびに変わります（試し用）。カードは起動したあとに印刷してください。');
    console.log('     先生の画面の「教室」にも、生徒の画面を開くQRとURLが出ます。');
    console.log('     止めるときは control + C\n');
    openBrowser(`http://localhost:${PORT}/host`);
  };
  // 30秒たってもアドレスが出ないとき：cloudflared の出力を見せる
  const waitTimer = setTimeout(() => {
    if (found) return;
    console.log('\n  ⚠ 30秒たってもアドレスが出ません。cloudflared の出力（最後の部分）：\n');
    console.log(log.split('\n').slice(-15).map((l) => '    ' + l).join('\n'));
    console.log('\n  インターネットにつながっているか確認して、control + C で止めてから もう一度 npm run share を実行してください。');
    console.log(`  （このPCでは http://localhost:${PORT}/host で先生の画面を開けます）`);
  }, 30000);
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', () => {
    clearTimeout(waitTimer);
    found = true;
    shareHelp();
  });
  child.on('exit', (code) => {
    clearTimeout(waitTimer);
    if (!found && code !== null) {
      console.log(`\n  ❌ cloudflared が止まりました（code ${code}）。出力：\n`);
      console.log(log.split('\n').slice(-15).map((l) => '    ' + l).join('\n'));
    }
    if (found) console.log(`\n  共有トンネルが止まりました（code ${code}）。もう一度 npm run share を実行してください。`);
  });
  process.on('exit', () => child.kill());
  process.on('SIGINT', () => process.exit(0));
}
// Mac・Windows では先生の画面をブラウザで自動で開く
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : null;
  if (!cmd || process.env.NO_OPEN) return;
  try {
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch (e) {}
}

function shareHelp() {
  console.log(`
  ❌ cloudflared が見つかりませんでした。一度だけインストールしてください（無料・アカウント不要）：
     Windows： winget install --id Cloudflare.cloudflared
     Mac：     brew install cloudflared
     その他：  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
  インストールしたら、ターミナルを開き直して もう一度 npm run share を実行してください。
  （同じWi-Fiのスマホだけで使うなら npm start でも動きます）`);
}

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('まえせきモンスター を起動しました');
    console.log(`  このPCから：        http://localhost:${PORT}/host  （先生の画面）`);
    if (process.argv.includes('--share') || process.env.SHARE === '1') return startShare();
    for (const u of lanUrls()) console.log(`  同じWi-Fiのスマホ：  ${u}/      先生の画面：${u}/host`);
    console.log('  ※ 生徒のカードは、先生の画面を「同じWi-Fiのアドレス」で開いて印刷してください。');
    console.log('  ※ スマホからつながらないとき（学校のWi-Fiで端末どうしの通信が止められているなど）は npm run share を使ってください。');
  });
}

module.exports = { server, api };
