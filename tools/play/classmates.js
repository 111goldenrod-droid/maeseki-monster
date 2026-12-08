// QR版：先生の画面を開くと、クラスメイトが1人ずつ席のQRを読んで机に座り、チェストを開けて進化していく。
// 動きは本物と同じ api（席QR → チェスト → 開ける）を通すので、先生の画面・ランキングにもそのまま出る。
(function () {
  'use strict';
  const D = window.__demo;
  const api = D.api;
  const db = api.db;
  const ROOM = 'YBN2534';
  const HOST = D.hostToken;

  // 名前・モンスター・はじめのレベル・座る列（QR版は列ごとのレベルまで一気に育つ）
  const CAST = [
    ['さくら', 'berry', 100, 1], // もう最終形態
    ['ゆうと', 'meat', 72, 1], //   → おとな → さいしゅう形態
    ['そうた', 'meat', 79, 2], //   → おとな
    ['はると', 'berry', 47, 2], //  → ジュニア → おとな
    ['めい', 'meat', 63, 2], //     → おとな
    ['みお', 'berry', 55, 3], //    → ジュニア
    ['あおい', 'meat', 41, 3], //   → ジュニア
    ['かいと', 'berry', 31, 3], //  → ベビー → ジュニア
    ['れん', 'berry', 22, 4], //    → ベビー
    ['りく', 'berry', 3, 4], //     → うまれたて → ベビー
    ['ひな', 'meat', 15, 5], //     → うまれたて
    ['こはる', 'meat', 8, 5], //    → うまれたて
  ];
  const expOf = (lv) => Math.round((lv - 1) * 10);
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

  // クラスメイトを用意（一度だけ。記録はこのスマホの中）
  function ensureCast() {
    db.playCast = db.playCast || {};
    let no = Object.values(db.users).filter((u) => u.room === ROOM).reduce((m, u) => Math.max(m, u.no || 0), 0);
    for (const [name, diet, lv] of CAST) {
      const c = db.playCast[name];
      if (c && db.users[c.user] && db.devices[c.token]) continue;
      const id = hex(12);
      const card = hex(12);
      db.users[id] = { id, room: ROOM, no: ++no, name, diet, card, cardIssuedAt: Date.now(), exp: expOf(lv), chests: [], createdAt: Date.now(), npc: true };
      const token = hex(16);
      db.devices[token] = { user: id, card, at: Date.now() };
      db.playCast[name] = { user: id, token };
    }
  }
  ensureCast();
  if (window.__playSave) window.__playSave();

  const call = async (method, path, body, token) => {
    const r = await api.handle(method, path, { body: body || {}, token, origin: D.origin, query: new URLSearchParams() });
    if (r.status !== 200) throw new Error(r.data && r.data.error);
    return r.data;
  };

  let timers = [];
  function stop() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  // 先生の画面を開くたびに：みんな席を立って、はじめのレベルにもどり、1人ずつ座りなおす
  async function play() {
    stop();
    ensureCast();
    const view = await call('GET', `/api/host/rooms/${ROOM}`, null, HOST);
    if (!view.session) await call('POST', `/api/host/rooms/${ROOM}/session/start`, { minutes: 120 }, HOST);
    const room = db.rooms[ROOM];
    const session = db.sessions[room.sessionId];
    for (const [name, , lv] of CAST) {
      const u = db.users[db.playCast[name].user];
      delete session.claims[u.id];
      u.exp = expOf(lv);
      u.chests = [];
    }
    room.rev = (room.rev || 0) + 1;
    if (window.__playSave) window.__playSave();

    const order = CAST.map((c, i) => ({ c, k: (i * 7) % CAST.length })).sort((a, b) => a.k - b.k).map((x) => x.c);
    order.forEach(([name, , , row], i) => {
      const token = db.playCast[name].token;
      timers.push(
        setTimeout(async () => {
          try {
            const { chest } = await call('POST', '/api/claim', { qr: 'row-' + row }, token);
            timers.push(setTimeout(() => call('POST', `/api/chests/${chest.id}/open`, null, token).catch(() => {}), 2400));
          } catch (e) {}
        }, 1500 + i * 1300)
      );
    });
  }

  window.__playClassmates = { play, stop };
})();
