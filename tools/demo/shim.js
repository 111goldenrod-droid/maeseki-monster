// デモ版：サーバーの代わり。/api/ への通信を、このページの中の src/api.js に渡す。
// 先生の画面（親）と生徒のスマホ（iframe）の両方で最初に読み込む。
(function () {
  'use strict';
  // 親が別のサイト（claude.ai の枠など）のときは触れないので、このページを使う
  let top = window;
  try {
    if (window.parent && window.parent !== window && window.parent.__demo) top = window.parent;
  } catch (e) {}

  // ---- 保存できない環境（共有ビューアなど）では、親のメモリに保存する
  if (!top.__demoMem) top.__demoMem = { localStorage: new Map(), sessionStorage: new Map() };
  for (const name of ['localStorage', 'sessionStorage']) {
    let ok = true;
    try {
      const s = window[name];
      s.setItem('__t', '1');
      s.removeItem('__t');
    } catch (e) {
      ok = false;
    }
    if (ok) continue;
    const m = top.__demoMem[name];
    const mem = {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
      clear: () => m.clear(),
    };
    try {
      Object.defineProperty(window, name, { value: mem, configurable: true });
    } catch (e) {}
  }

  // ---- 絵はページに埋めこんだものを使う
  const IMG = top.DEMO_IMG;
  const imgFor = (stage, diet) => IMG[IMG[diet] ? diet : 'meat'][stage];
  if (window.Rules) window.Rules.stageImage = imgFor;
  // ビルドで <img> の絵のパスを data-img="<系統>:<段階>" に置きかえてある
  function fixImgs(root) {
    (root || document).querySelectorAll('img[data-img]').forEach((img) => {
      const [diet, stage] = img.dataset.img.split(':');
      img.src = imgFor(Number(stage), diet);
      img.removeAttribute('data-img');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => fixImgs());
  else fixImgs();

  // ---- fetch('/api/...') をページの中のAPIへ
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = async function (url, opts) {
    url = String(url);
    if (!url.startsWith('/api/')) return realFetch(url, opts);
    opts = opts || {};
    const u = new URL(url, 'https://demo.invalid');
    const h = (opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
    let token = h.startsWith('Bearer ') ? h.slice(7) : '';
    // 先生の画面はデモ用の合言葉で自動ログイン
    if (!token && u.pathname.startsWith('/api/host/')) token = top.__demo.hostToken;
    const out = await top.__demo.api.handle((opts.method || 'GET').toUpperCase(), u.pathname, {
      body: opts.body ? JSON.parse(opts.body) : {},
      token,
      origin: top.__demo.origin,
      query: u.searchParams,
    });
    // 本物の通信と同じくらいの、ほんの少しの待ち
    await new Promise((r) => setTimeout(r, 60));
    return new Response(JSON.stringify(out.data), { status: out.status, headers: { 'Content-Type': 'application/json' } });
  };
})();
