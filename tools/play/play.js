// スマホだけで遊べる版：サーバーの代わりに、このページの中で src/api.js を動かす。
// 記録はこのスマホ（ブラウザ）の中に保存する。席のQRは「このページのURL#row-1〜5」。
(function () {
  'use strict';
  const KEY = window.PLAY_DB_KEY || 'mdg_play_db_v1';
  const ROOM = 'YBN2534';
  const ROOM_NAME = 'YBN2534 感性情報とメディアインタラクション演習';
  const HOST_TOKEN = 'play-host-token';

  let store = null;
  try {
    localStorage.setItem('__t', '1');
    localStorage.removeItem('__t');
    store = localStorage;
  } catch (e) {}
  let saved = null;
  try {
    saved = JSON.parse((store && store.getItem(KEY)) || 'null');
  } catch (e) {}

  let api = null;
  const save = () => {
    if (!api || !store) return;
    try {
      store.setItem(KEY, JSON.stringify(api.db));
    } catch (e) {}
  };
  api = MonsterApi.createApi({
    db: saved || undefined,
    save,
    random: (n) => crypto.getRandomValues(new Uint8Array(n)),
    hashPassword: (pw, salt) => salt + ':' + pw,
    publicUrl: window.PLAY_URL,
    openHost: true,
    // デモプレー：1列目＝最終形態（Lv100）、2列目 Lv80、3列目 Lv60、4列目 Lv40、5列目 Lv20 まで一気に育つ
    // QRなし版（--free）は、どの列でも Lv100 まで育つ
    demoBoost: window.PLAY_BOOST || { 1: 100, 2: 80, 3: 60, 4: 40, 5: 20 },
  });

  // クラスと席のQR（いつも同じ：row-1〜row-5）。毎回たしかめて、こわれていたら直す
  const db = api.db;
  function ensureRows() {
    if (!db.rooms[ROOM]) {
      db.rooms[ROOM] = { code: ROOM, name: ROOM_NAME, createdAt: Date.now(), sessionCount: 0, sessionId: null, rev: 0, events: [], rowTokens: {} };
    }
    const room = db.rooms[ROOM];
    room.rowTokens = room.rowTokens || {};
    for (let r = 1; r <= 5; r++) {
      const t = 'row-' + r;
      room.rowTokens[r] = t;
      db.qrIndex[t] = { room: ROOM, row: r };
    }
    // ほかのクラスに入っている人（前の版の記録）は、このクラスにうつす
    for (const u of Object.values(db.users || {})) if (u && u.room !== ROOM) u.room = ROOM;
    db.hostTokens[HOST_TOKEN] = db.hostTokens[HOST_TOKEN] || Date.now();
  }
  ensureRows();
  save();

  // QRの文字は、どんな形で来ても row-1〜5 にそろえる（例：row1、ROW-2、c=row-3）
  const rowOf = (v) => {
    const m = /row-?([1-5])/i.exec(String(v || ''));
    return m ? 'row-' + m[1] : null;
  };
  const rawHandle = api.handle;
  api.handle = function (method, pathname, ctx) {
    ensureRows();
    if (ctx && ctx.body && ctx.body.qr != null) ctx.body.qr = rowOf(ctx.body.qr) || ctx.body.qr;
    const m = /^\/api\/seat\/(.+)$/.exec(pathname);
    if (m && rowOf(decodeURIComponent(m[1]))) pathname = '/api/seat/' + rowOf(decodeURIComponent(m[1]));
    return rawHandle(method, pathname, ctx);
  };

  window.__playSave = save;
  window.__demo = { api, hostToken: HOST_TOKEN, origin: window.PLAY_URL };

  // URLの #row-1 などを、生徒アプリの ?c=row-1 として渡す
  window.__playQuery = function () {
    const r = rowOf(location.hash) || rowOf(location.search);
    return r ? 'c=' + r : '';
  };
  window.__playClearHash = function () {
    try {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {}
  };
})();
