// デモ版：クラスを用意し、クラスメイトの動き（席QR→チェスト）を自動で再生する。
// 画面とゲームの中身は本番と同じ（public/host.js・public/app.js・src/api.js）。
(function () {
  'use strict';

  const HOST_TOKEN = 'demo-host-token';
  const ORIGIN = 'https://maeseki-monster.example';
  const api = MonsterApi.createApi({
    random: (n) => crypto.getRandomValues(new Uint8Array(n)),
    hashPassword: (pw, salt) => salt + ':' + pw,
    publicUrl: ORIGIN,
  });
  api.db.hostTokens[HOST_TOKEN] = Date.now() + 365 * 24 * 3600e3;
  window.__demo = { api, hostToken: HOST_TOKEN, origin: ORIGIN };

  const call = async (method, path, body, token) => {
    const r = await api.handle(method, path, { body: body || {}, token: token || HOST_TOKEN, origin: ORIGIN });
    if (r.status !== 200) throw new Error(r.data.error);
    return r.data;
  };
  const lvExp = (lv) => Math.round((lv - 1) * 10);

  // 名前・モンスター・いまのレベル・きょう座る列（null は座らない）
  const CLASS = [
    ['さくら', 'berry', 100, 1], // MAX（さいしゅう形態）
    ['ゆうと', 'meat', 72, 1],
    ['みお', 'berry', 59.9, 2], // 座ってチェストを開けると進化（ジュニアへ）
    ['そうた', 'meat', 100, 1], // MAX（さいしゅう形態）
    ['ひな', 'meat', 19.9, 2], // 進化（うまれたてへ）
    ['れん', 'berry', 22, 3],
    ['あおい', 'meat', 41, 3],
    ['はると', 'berry', 47, 2],
    ['こはる', 'meat', 8, 4],
    ['りく', 'berry', 3, 5],
    ['めい', 'meat', 63, 3],
    ['かいと', 'berry', 31, 4],
    ['たいが', null, 1, null], // まだカードを読んでいない子
  ];
  const D = (window.__demo.cast = { tokens: {}, cards: {}, plan: [] });

  window.DEMO_READY = (async () => {
    const room = await call('POST', '/api/host/rooms', { name: 'YBN2534 感性情報とメディアインタラクション演習（デモ）' });
    D.room = room.code;
    await call('POST', `/api/host/rooms/${room.code}/students`, { names: CLASS.map((c) => c[0]) });
    const { cards } = await call('GET', `/api/host/rooms/${room.code}/cards`);
    for (const c of cards) D.cards[c.name] = new URL(c.url).searchParams.get('card');
    for (const [name, diet, lv, row] of CLASS) {
      if (!diet) continue;
      const login = await call('POST', '/api/card-login', { card: D.cards[name] }, '-');
      D.tokens[name] = login.token;
      await call('POST', '/api/me/species', { diet }, login.token);
      api.db.users[login.user.id].exp = lvExp(lv);
      if (row) D.plan.push({ name, row });
    }
    const started = await call('POST', `/api/host/rooms/${room.code}/session/start`, { keyword: 'ケインズ', minutes: 300 });
    D.rows = started.rowTokens;
    try {
      localStorage.setItem('mdg_host_token', HOST_TOKEN);
      localStorage.setItem('mdg_host_room', room.code);
    } catch (e) {}
  })();

  // ------------------------------------------------------------ 画面
  const $ = (id) => document.getElementById(id);
  let timers = [];
  let playing = false;

  function setPlaying(on) {
    playing = on;
    $('demoPlay').textContent = on ? '⏸ 自動再生を止める' : '▶ クラスメイトが席につく（自動再生）';
  }
  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  // クラスメイトが1人ずつ席のQRを読み → チェストを開ける
  async function playStep(i) {
    const step = D.plan[i];
    if (!step) {
      setPlaying(false);
      return;
    }
    const tok = D.tokens[step.name];
    try {
      const { chest } = await call('POST', '/api/claim', { qr: D.rows[step.row] }, tok);
      timers.push(setTimeout(() => call('POST', `/api/chests/${chest.id}/open`, null, tok).catch(() => {}), 2600));
    } catch (e) {
      /* もう座っている */
    }
    timers.push(setTimeout(() => playStep(i + 1), 1500));
  }
  function play() {
    clearTimers();
    setPlaying(true);
    const next = D.plan.findIndex((p) => {
      const u = Object.values(api.db.users).find((x) => x.name === p.name);
      const s = api.db.sessions[api.db.rooms[D.room].sessionId];
      return !(s && s.claims[u.id]);
    });
    if (next < 0) {
      setPlaying(false);
      return;
    }
    playStep(next);
  }

  // ---- 生徒のスマホ（本物の生徒アプリ）
  function loadPhone(query) {
    window.__nextQuery = query || '';
    $('phoneFrame').srcdoc = window.STUDENT_HTML;
  }
  function openPhone() {
    $('demoPhone').hidden = false;
    if (!$('phoneFrame').srcdoc) loadPhone('');
  }

  async function init() {
    await window.DEMO_READY;
    $('demoPlay').addEventListener('click', () => {
      if (playing) {
        clearTimers();
        setPlaying(false);
      } else play();
    });
    $('demoReset').addEventListener('click', () => location.reload());
    $('demoPhoneBtn').addEventListener('click', () => ($('demoPhone').hidden ? openPhone() : ($('demoPhone').hidden = true)));
    $('phoneClose').addEventListener('click', () => ($('demoPhone').hidden = true));
    $('phoneRows').addEventListener('click', (e) => {
      const b = e.target.closest('[data-row]');
      if (b) loadPhone('?c=' + D.rows[b.dataset.row]);
    });
    setTimeout(play, 1800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
