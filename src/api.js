// まえせきモンスター — API（ゲームの中身）
// ファイル保存や通信は持たない。server.js（本番）とデモ版（ブラウザ内）の両方がこれを使う。
//
//   const api = createApi({ db, save, random, hashPassword, hostPassword, publicUrl, now });
//   const { status, data } = await api.handle('POST', '/api/card-login', { body, token, origin });
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules'));
  else root.MonsterApi = factory(root.Rules);
})(typeof self !== 'undefined' ? self : this, function (rules) {
  'use strict';

  const DEFAULT_SESSION_MINUTES = 120;
  const EVENT_KEEP = 60;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const CARD_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789'; // まぎらわしい l, o, 0, 1 は使わない
  const CARD_LEN = 16;

  function emptyDb() {
    return { host: null, hostTokens: {}, rooms: {}, users: {}, devices: {}, sessions: {}, qrIndex: {} };
  }

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const fail = (status, message) => {
    throw new ApiError(status, message);
  };

  // キーワード比較用：全角半角・大小文字・カタカナ/ひらがなの違いを無視
  function normWord(w) {
    return String(w || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
      .replace(/\s+/g, '');
  }
  function cleanName(n) {
    const name = String(n || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
    if (!name) fail(400, '名前を入力してください');
    if ([...name].length > 16) fail(400, '名前は16文字までです');
    return name;
  }

  function createApi(opts) {
    const db = Object.assign(emptyDb(), opts.db || {});
    const save = opts.save || (() => {});
    const random = opts.random; // (n) => Uint8Array(n)
    const now = opts.now || (() => Date.now());
    const hashPassword = opts.hashPassword;
    const hostPassword = opts.hostPassword || '';
    // 試作：パスワードなしで先生の画面に入れる（HOST_PASSWORD を決めたときは使わない）
    const openHost = Boolean(opts.openHost) && !hostPassword;
    let publicUrl = String(opts.publicUrl || '').replace(/\/+$/, '');
    const safeEqual = opts.safeEqual || ((a, b) => a === b);
    // デモプレー用：席のQRを読むと、その列の目標レベルまで一気に上がるチェストが届く（何度でも読める）
    //   例 { 1: 100, 2: 80, 3: 60, 4: 40, 5: 20 }
    const demoBoost = opts.demoBoost || null;

    const randStr = (n, chars) => Array.from(random(n), (b) => chars[b % chars.length]).join('');
    const token = (n = 32) => randStr(n, CODE_CHARS + CARD_CHARS);

    function roomCode() {
      let c;
      do c = randStr(6, CODE_CHARS);
      while (db.rooms[c]);
      return c;
    }
    function newCard() {
      let c;
      do c = randStr(CARD_LEN, CARD_CHARS);
      while (findByCard(c));
      return c;
    }
    function findByCard(card) {
      const c = String(card || '').trim().toLowerCase();
      if (!c) return null;
      return Object.values(db.users).find((u) => u.card === c) || null;
    }
    const baseUrl = (origin) => publicUrl || String(origin || '').replace(/\/+$/, '');
    const cardUrl = (u, origin) => `${baseUrl(origin)}/?card=${u.card}`;

    // ---------------------------------------------------------------- views
    function userView(u) {
      const level = rules.levelFromExp(u.exp);
      const stage = rules.stageFromLevel(level).stage;
      const room = db.rooms[u.room];
      return {
        id: u.id,
        no: u.no,
        name: u.name,
        diet: u.diet || null,
        room: u.room,
        roomName: room ? room.name : '',
        exp: u.exp,
        level,
        stage,
        stageName: rules.stageName(stage, u.diet),
      };
    }
    function chestView(c) {
      return { id: c.id, source: c.source, kind: c.kind || null, row: c.row, receivedAt: c.receivedAt };
    }
    function activeSession(room) {
      const s = room.sessionId && db.sessions[room.sessionId];
      if (!s || s.endedAt || now() > s.endsAt) return null;
      return s;
    }
    const roomUsers = (code) =>
      Object.values(db.users)
        .filter((u) => u.room === code)
        .sort((a, b) => (a.no || 999) - (b.no || 999) || a.createdAt - b.createdAt);

    // 何か変わるたびに rev を進め、先生の画面に知らせる
    function touch(room, ev) {
      room.rev = (room.rev || 0) + 1;
      if (ev) {
        room.events = room.events || [];
        room.events.push(Object.assign({ rev: room.rev, at: now() }, ev));
        if (room.events.length > EVENT_KEEP) room.events.splice(0, room.events.length - EVENT_KEEP);
      }
      save();
    }
    const evUser = (u) => ({ user: u.id, name: u.name, diet: u.diet || null });

    function makeRowTokens(room) {
      for (const t of Object.values(room.rowTokens || {})) delete db.qrIndex[t];
      room.rowTokens = {};
      for (let row = 1; row <= 5; row++) {
        const t = token(12);
        room.rowTokens[row] = t;
        db.qrIndex[t] = { room: room.code, row };
      }
    }

    function giveChest(user, source, row, sessionId, table, kind) {
      const chest = {
        id: token(12),
        source,
        kind: kind || null,
        row,
        sessionId,
        receivedAt: now(),
        // 中身は受け取った時点で決めておき、開けるまでは見せない（えさの種類は開けたときのモンスターに合わせる）
        reward: rules.rollReward(table, user.diet, () => random(4).reduce((a, b) => a * 256 + b, 0) / 4294967296),
        openedAt: null,
      };
      user.chests.push(chest);
      return chest;
    }

    // チェストの中身を「目標レベルまで届く量のLサイズ」にする（まだ開けていないチェストの分も数える）
    function boostChest(user, chest, targetLevel) {
      const pending = user.chests.filter((c) => !c.openedAt && c !== chest).reduce((a, c) => a + c.reward.exp, 0);
      const need = Math.min(rules.MAX_EXP, (targetLevel - rules.MIN_LEVEL) * 10) - user.exp - pending;
      if (need <= 0) return;
      chest.reward.size = 'L';
      chest.reward.count = Math.ceil(need / rules.FOOD_EXP.L);
      chest.reward.exp = need;
    }

    function seat(user, room, session, row) {
      if (session.claims[user.id]) fail(409, `${user.name}さんはこの授業ではもう着席ずみです（${session.claims[user.id]}列目）`);
      session.claims[user.id] = row;
      session.seatedAt = session.seatedAt || {};
      session.seatedAt[user.id] = now();
      const chest = giveChest(user, 'seat', row, session.id, rules.ROW_TABLES[row]);
      if (demoBoost && demoBoost[row]) boostChest(user, chest, demoBoost[row]);
      touch(room, Object.assign({ type: 'seat', row }, evUser(user)));
      return chest;
    }

    // ---------------------------------------------------------------- auth
    function requireUser(ctx) {
      const d = db.devices[ctx.token];
      const user = d && db.users[d.user];
      // カードを再発行すると、古いカードで入ったスマホは使えなくなる
      if (!user || d.card !== user.card) fail(401, 'ログインが必要です。カードのQRコードを読みとってね');
      return user;
    }
    const hostConfigured = () => Boolean(hostPassword || db.host);
    function checkHostPassword(pw) {
      if (hostPassword) return safeEqual(String(pw), hostPassword);
      if (!db.host) return false;
      return safeEqual(hashPassword(String(pw), db.host.salt), db.host.hash);
    }
    function requireHost(ctx) {
      const created = db.hostTokens[ctx.token];
      if (!created || now() - created > 30 * 24 * 3600e3) fail(401, '先生用のログインが必要です');
    }
    function issueHostToken() {
      const t = token();
      db.hostTokens[t] = now();
      save();
      return t;
    }
    function hostRoom(ctx) {
      requireHost(ctx);
      const room = db.rooms[String(ctx.params.code).toUpperCase()];
      if (!room) fail(404, 'クラスが見つかりません');
      return room;
    }
    function hostStudent(ctx) {
      const room = hostRoom(ctx);
      const u = db.users[ctx.params.id];
      if (!u || u.room !== room.code) fail(404, 'その生徒は見つかりません');
      return { room, u };
    }

    // ---------------------------------------------------------------- routes
    const routes = [];
    const route = (method, pattern, handler) => {
      const keys = [];
      const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
      routes.push({ method, re, keys, handler });
    };

    route('GET', '/api/config', () => ({
      stages: rules.STAGES,
      maxLevel: rules.MAX_LEVEL,
      foodLevels: { S: 0.2, M: 2.2, L: 4 },
      tables: rules.publicTables(),
      diets: rules.DIETS,
      gifts: Object.fromEntries(Object.entries(rules.GIFTS).map(([k, g]) => [k, { label: g.label, tier: g.tier }])),
      publicUrl,
    }));

    // ---- 生徒：カードでログイン
    route('POST', '/api/card-check', ({ body }) => {
      const u = findByCard(body.card);
      if (!u) fail(404, 'このカードは使えません（新しいカードが出ているかもしれません）');
      const room = db.rooms[u.room];
      return { name: u.name, roomName: room ? room.name : '', hasMonster: Boolean(u.diet) };
    });

    route('POST', '/api/card-login', ({ body }) => {
      const u = findByCard(body.card);
      if (!u) fail(404, 'このカードは使えません（新しいカードが出ているかもしれません）');
      const t = token();
      db.devices[t] = { user: u.id, card: u.card, at: now() };
      save();
      return { token: t, user: userView(u), needsSpecies: !u.diet };
    });

    // ---- 生徒：席のQRだけで入る（試作。はじめては名前を入れる。スマホが覚えるので次からは読むだけ。なりすましは防げない）
    function seatRoom(qrToken) {
      const qr = db.qrIndex[String(qrToken || '')];
      const room = qr && db.rooms[qr.room];
      if (!room) fail(404, 'このQRコードは使えません（古いQRコードかもしれません）');
      return { qr, room };
    }
    route('GET', '/api/seat/:qr', (ctx) => {
      const { qr, room } = seatRoom(ctx.params.qr);
      return {
        roomName: room.name,
        row: qr.row,
      };
    });
    // はじめての人は名前を入れて入る。名簿に同じ名前があればその人、なければ名簿に足す
    route('POST', '/api/seat-join', ({ body }) => {
      const { room } = seatRoom(body.qr);
      const raw = String(body.name || '').normalize('NFKC').trim();
      if (!raw) fail(400, '名前を入れてね');
      if (raw.length > 20) fail(400, '名前は20文字までにしてね');
      const name = cleanName(raw);
      const key = (n) => String(n).normalize('NFKC').replace(/\s+/g, '');
      const users = roomUsers(room.code);
      let u = users.find((x) => !x.npc && key(x.name) === key(name)); // npc＝QR版のクラスメイト（なりかわらない）
      if (!u) {
        const no = users.reduce((m, x) => Math.max(m, x.no || 0), 0) + 1;
        u = { id: token(12), room: room.code, no, name, diet: null, card: newCard(), cardIssuedAt: now(), exp: 0, chests: [], createdAt: now() };
        db.users[u.id] = u;
        touch(room);
      }
      const t = token();
      db.devices[t] = { user: u.id, card: u.card, at: now() };
      save();
      return { token: t, user: userView(u), needsSpecies: !u.diet };
    });

    route('POST', '/api/me/species', (ctx) => {
      const u = requireUser(ctx);
      if (u.diet) fail(409, 'モンスターはもう決まっています');
      const diet = ctx.body.diet;
      if (!rules.DIETS[diet]) fail(400, '草食か肉食をえらんでね');
      u.diet = diet;
      const room = db.rooms[u.room];
      if (room) touch(room, Object.assign({ type: 'join' }, evUser(u)));
      else save();
      return { user: userView(u) };
    });

    route('POST', '/api/logout', (ctx) => {
      delete db.devices[ctx.token];
      save();
      return { ok: true };
    });

    route('GET', '/api/me', (ctx) => {
      const user = requireUser(ctx);
      const room = db.rooms[user.room];
      const session = room && activeSession(room);
      return {
        user: userView(user),
        needsSpecies: !user.diet,
        inbox: user.chests.filter((c) => !c.openedAt).map(chestView),
        keywordOpen: Boolean(session && session.keyword && !session.keywordClaims[user.id]),
      };
    });

    route('POST', '/api/claim', (ctx) => {
      const user = requireUser(ctx);
      if (!user.diet) fail(409, 'さきにモンスターをえらんでね');
      const qr = db.qrIndex[String(ctx.body.qr || '')];
      if (!qr) fail(404, 'このQRコードは使えません（古いQRコードかもしれません）');
      const room = db.rooms[qr.room];
      if (!room) fail(404, 'クラスが見つかりません');
      if (user.room !== room.code) fail(403, `このQRコードは「${room.name}」のものです。あなたのクラスとちがいます`);
      // 先生が「授業をはじめる」を押していなくても、その日はじめての席QRで授業がはじまる
      let session = activeSession(room) || autoStartSession(room);
      if (!session && demoBoost) session = startSession(room, DEFAULT_SESSION_MINUTES, null, true);
      if (!session) fail(409, 'きょうの受付はおわりました。次の授業で読みとってね');
      if (demoBoost) delete session.claims[user.id]; // デモでは何度でも読める
      if (session.claims[user.id]) fail(409, `この授業ではもう受け取りずみです（${session.claims[user.id]}列目）`);
      return { chest: chestView(seat(user, room, session, qr.row)) };
    });

    route('POST', '/api/keyword', (ctx) => {
      const user = requireUser(ctx);
      const room = db.rooms[user.room];
      const session = room && activeSession(room);
      if (!session || !session.keyword) fail(409, 'いまはキーワードを受け付けていません');
      if (session.keywordClaims[user.id]) fail(409, 'この授業のキーワードはもう入力ずみです');
      if (normWord(ctx.body.word) !== normWord(session.keyword)) fail(400, 'キーワードがちがうみたい…');
      session.keywordClaims[user.id] = true;
      const chest = giveChest(user, 'keyword', 0, session.id, rules.KEYWORD_TABLE);
      touch(room, Object.assign({ type: 'keyword' }, evUser(user)));
      return { chest: chestView(chest) };
    });

    route('POST', '/api/chests/:id/open', (ctx) => {
      const user = requireUser(ctx);
      const chest = user.chests.find((c) => c.id === ctx.params.id);
      if (!chest) fail(404, 'チェストが見つかりません');
      if (chest.openedAt) fail(409, 'このチェストはもう開けています');
      const before = userView(user);
      chest.openedAt = now();
      chest.reward.food = user.diet === 'meat' ? 'meat' : 'berry';
      user.exp = Math.min(rules.MAX_EXP, user.exp + chest.reward.exp);
      const after = userView(user);
      const levels = chest.reward.exp / 10;
      const room = db.rooms[user.room];
      if (room) {
        touch(room, Object.assign({ type: 'open', levels, level: after.level, source: chest.source }, evUser(user)));
        if (after.stage > before.stage) {
          touch(room, Object.assign({ type: 'evolve', stage: after.stage, stageName: after.stageName }, evUser(user)));
        }
      } else save();
      return {
        reward: Object.assign({}, chest.reward, { levels }),
        before: { level: before.level, stage: before.stage },
        user: after,
      };
    });

    route('GET', '/api/ranking', (ctx) => {
      const me = requireUser(ctx);
      const room = db.rooms[me.room];
      const members = roomUsers(me.room)
        .filter((u) => u.diet)
        .sort((a, b) => b.exp - a.exp || a.createdAt - b.createdAt);
      let rank = 0;
      let prev = null;
      return {
        room: room ? { code: room.code, name: room.name } : null,
        members: members.map((u, i) => {
          if (u.exp !== prev) rank = i + 1;
          prev = u.exp;
          const v = userView(u);
          return { rank, name: v.name, level: v.level, stage: v.stage, diet: v.diet, me: u.id === me.id };
        }),
      };
    });

    // ---------------------------------------------------------------- 先生
    route('GET', '/api/host/status', (ctx) => ({
      configured: hostConfigured(),
      loggedIn: Boolean(db.hostTokens[ctx.token]),
      open: openHost,
    }));

    route('POST', '/api/host/open', () => {
      if (!openHost) fail(403, '先生用のパスワードが必要です');
      return { token: issueHostToken() };
    });

    route('POST', '/api/host/setup', ({ body }) => {
      if (hostConfigured()) fail(409, 'パスワードはすでに設定されています');
      const pw = String(body.password || '');
      if (pw.length < 6) fail(400, 'パスワードは6文字以上にしてください');
      const salt = token(16);
      db.host = { salt, hash: hashPassword(pw, salt) };
      return { token: issueHostToken() };
    });

    let failedLogins = 0;
    route('POST', '/api/host/login', async ({ body }) => {
      if (!hostConfigured()) fail(409, '先にパスワードを設定してください');
      if (!checkHostPassword(body.password)) {
        failedLogins++;
        await new Promise((r) => setTimeout(r, Math.min(5000, 400 * failedLogins)));
        fail(401, 'パスワードがちがいます');
      }
      failedLogins = 0;
      return { token: issueHostToken() };
    });

    function studentView(u, s) {
      const v = userView(u);
      return {
        id: v.id,
        no: v.no,
        name: v.name,
        diet: v.diet,
        level: v.level,
        stage: v.stage,
        stageName: v.stageName,
        row: s ? s.claims[u.id] || null : null,
        seatedAt: s && s.seatedAt ? s.seatedAt[u.id] || null : null,
        joined: Boolean(u.diet),
      };
    }
    function sessionView(room) {
      const s = activeSession(room);
      if (!s) return null;
      return { id: s.id, number: s.number, startedAt: s.startedAt, endsAt: s.endsAt, keyword: s.keyword };
    }
    function hostRoomView(room) {
      const s = activeSession(room);
      return {
        code: room.code,
        name: room.name,
        rev: room.rev || 0,
        rowTokens: room.rowTokens,
        sessionCount: room.sessionCount || 0,
        session: sessionView(room),
        students: roomUsers(room.code).map((u) => studentView(u, s)),
      };
    }

    route('GET', '/api/host/rooms', (ctx) => {
      requireHost(ctx);
      return {
        rooms: Object.values(db.rooms)
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((r) => ({ code: r.code, name: r.name, members: roomUsers(r.code).length, active: Boolean(activeSession(r)) })),
      };
    });

    route('POST', '/api/host/rooms', (ctx) => {
      requireHost(ctx);
      const name = String(ctx.body.name || '').normalize('NFKC').trim().slice(0, 40);
      if (!name) fail(400, 'クラスの名前を入力してください');
      const room = { code: roomCode(), name, createdAt: now(), sessionCount: 0, sessionId: null, rev: 0, events: [] };
      makeRowTokens(room);
      db.rooms[room.code] = room;
      save();
      return hostRoomView(room);
    });

    route('GET', '/api/host/rooms/:code', (ctx) => hostRoomView(hostRoom(ctx)));

    route('PATCH', '/api/host/rooms/:code', (ctx) => {
      const room = hostRoom(ctx);
      const name = String(ctx.body.name || '').normalize('NFKC').trim().slice(0, 40);
      if (!name) fail(400, 'クラスの名前を入力してください');
      room.name = name;
      touch(room);
      return hostRoomView(room);
    });

    // 先生の画面の同期：変わっていなければ rev だけ返す
    route('GET', '/api/host/rooms/:code/live', (ctx) => {
      const room = hostRoom(ctx);
      const q = ctx.query.get('since');
      const since = q === null || q === '' ? -1 : Number(q);
      const rev = room.rev || 0;
      if (since === rev) return { rev };
      const view = hostRoomView(room);
      view.events = (room.events || []).filter((e) => e.rev > since);
      return view;
    });

    // ---- 名簿
    route('POST', '/api/host/rooms/:code/students', (ctx) => {
      const room = hostRoom(ctx);
      const names = (Array.isArray(ctx.body.names) ? ctx.body.names : [ctx.body.name])
        .map((n) => String(n || '').normalize('NFKC').trim())
        .filter(Boolean);
      if (!names.length) fail(400, '名前を入力してください');
      if (names.length > 200) fail(400, '一度に追加できるのは200人までです');
      let no = roomUsers(room.code).reduce((m, u) => Math.max(m, u.no || 0), 0);
      for (const n of names) {
        const u = { id: token(12), room: room.code, no: ++no, name: cleanName(n), diet: null, card: newCard(), cardIssuedAt: now(), exp: 0, chests: [], createdAt: now() };
        db.users[u.id] = u;
      }
      touch(room);
      return hostRoomView(room);
    });

    route('PATCH', '/api/host/rooms/:code/students/:id', (ctx) => {
      const { room, u } = hostStudent(ctx);
      if (ctx.body.name !== undefined) u.name = cleanName(ctx.body.name);
      if (ctx.body.no !== undefined) {
        const no = Number(ctx.body.no);
        if (!Number.isInteger(no) || no < 1 || no > 999) fail(400, '番号は1〜999で入力してください');
        u.no = no;
      }
      touch(room);
      return hostRoomView(room);
    });

    route('DELETE', '/api/host/rooms/:code/students/:id', (ctx) => {
      const { room, u } = hostStudent(ctx);
      delete db.users[u.id];
      for (const [t, d] of Object.entries(db.devices)) if (d && d.user === u.id) delete db.devices[t];
      touch(room);
      return hostRoomView(room);
    });

    route('POST', '/api/host/rooms/:code/students/:id/reissue', (ctx) => {
      const { room, u } = hostStudent(ctx);
      u.card = newCard();
      u.cardIssuedAt = now();
      for (const [t, d] of Object.entries(db.devices)) if (d && d.user === u.id) delete db.devices[t];
      touch(room);
      return { id: u.id, no: u.no, name: u.name, url: cardUrl(u, ctx.origin) };
    });

    route('GET', '/api/host/rooms/:code/cards', (ctx) => {
      const room = hostRoom(ctx);
      return {
        room: { code: room.code, name: room.name },
        cards: roomUsers(room.code).map((u) => ({ id: u.id, no: u.no, name: u.name, diet: u.diet || null, url: cardUrl(u, ctx.origin) })),
      };
    });

    // ---- 先生からのチェスト（プラスだけ）
    route('POST', '/api/host/rooms/:code/students/:id/gift', (ctx) => {
      const { room, u } = hostStudent(ctx);
      const gift = rules.GIFTS[ctx.body.kind];
      if (!gift) fail(400, 'そのチェストはありません');
      const s = activeSession(room);
      const chest = giveChest(u, 'teacher', gift.tier, s ? s.id : null, gift.table, ctx.body.kind);
      touch(room, Object.assign({ type: 'gift', kind: ctx.body.kind, label: gift.label }, evUser(u)));
      return { chest: chestView(chest) };
    });

    // ---- スマホを忘れた子：先生がカードを読んで代わりに着席
    route('POST', '/api/host/rooms/:code/checkin', (ctx) => {
      const room = hostRoom(ctx);
      const u = findByCard(ctx.body.card);
      if (!u) fail(404, 'このカードは使えません（古いカードかもしれません）');
      if (u.room !== room.code) fail(403, `${u.name}さんのカードは別のクラスのものです`);
      const row = Number(ctx.body.row);
      if (!(row >= 1 && row <= 5)) fail(400, '列を1〜5でえらんでください');
      const s = activeSession(room);
      if (!s) fail(409, '先に授業をはじめてください（受付開始）');
      seat(u, room, s, row);
      return { id: u.id, name: u.name, row };
    });

    // ---- 授業（席QRの受付）
    function startSession(room, minutes, keyword, auto) {
      const old = activeSession(room);
      if (old) old.endedAt = now();
      room.sessionCount = (room.sessionCount || 0) + 1;
      const s = {
        id: token(12),
        room: room.code,
        number: room.sessionCount,
        startedAt: now(),
        endsAt: now() + minutes * 60e3,
        endedAt: null,
        keyword: keyword || null,
        auto: Boolean(auto),
        claims: {},
        seatedAt: {},
        keywordClaims: {},
      };
      db.sessions[s.id] = s;
      room.sessionId = s.id;
      touch(room, { type: 'session-start', number: s.number, auto: Boolean(auto) });
      return s;
    }
    // 日本時間の日付（席QRで自動ではじまるのは1クラス1日1回まで）
    const jstDay = (t) => Math.floor((t + 9 * 3600e3) / 86400e3);
    function autoStartSession(room) {
      const last = room.sessionId && db.sessions[room.sessionId];
      if (last && jstDay(last.startedAt) === jstDay(now())) return null;
      return startSession(room, DEFAULT_SESSION_MINUTES, null, true);
    }

    route('POST', '/api/host/rooms/:code/session/start', (ctx) => {
      const room = hostRoom(ctx);
      const minutes = Math.max(10, Math.min(300, Number(ctx.body.minutes) || DEFAULT_SESSION_MINUTES));
      startSession(room, minutes, String(ctx.body.keyword || '').trim().slice(0, 40), false);
      return hostRoomView(room);
    });

    route('POST', '/api/host/rooms/:code/session/end', (ctx) => {
      const room = hostRoom(ctx);
      const s = activeSession(room);
      if (s) {
        s.endedAt = now();
        touch(room, { type: 'session-end', number: s.number });
      }
      return hostRoomView(room);
    });

    route('POST', '/api/host/rooms/:code/keyword', (ctx) => {
      const room = hostRoom(ctx);
      const s = activeSession(room);
      if (!s) fail(409, '先に授業をはじめてください');
      s.keyword = String(ctx.body.keyword || '').trim().slice(0, 40) || null;
      touch(room);
      return hostRoomView(room);
    });

    route('POST', '/api/host/rooms/:code/regenerate', (ctx) => {
      const room = hostRoom(ctx);
      makeRowTokens(room);
      touch(room);
      return hostRoomView(room);
    });

    // ---------------------------------------------------------------- 入口
    // ctx: { body, token, origin, query(URLSearchParams) }
    async function handle(method, pathname, ctx = {}) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = pathname.match(r.re);
        if (!m) continue;
        try {
          const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
          const data = await r.handler({
            params,
            body: ctx.body || {},
            token: ctx.token || '',
            origin: ctx.origin || '',
            query: ctx.query || new URLSearchParams(),
          });
          return { status: 200, data };
        } catch (e) {
          if (e instanceof ApiError) return { status: e.status, data: { error: e.message } };
          throw e;
        }
      }
      return { status: 404, data: { error: 'not found' } };
    }

    // スマホから開けるアドレスを、起動したあとに知ったとき（共有トンネルなど）
    function setPublicUrl(url) {
      publicUrl = String(url || '').replace(/\/+$/, '');
    }

    // はじめて起動したとき（クラスがまだ1つもない）だけ、決めておいたクラスを作っておく
    const seedRooms = (opts.seedRooms || []).map((n) => String(n).normalize('NFKC').trim().slice(0, 40)).filter(Boolean);
    if (seedRooms.length && !Object.keys(db.rooms).length) {
      for (const name of seedRooms) {
        const room = { code: roomCode(), name, createdAt: now(), sessionCount: 0, sessionId: null, rev: 0, events: [] };
        makeRowTokens(room);
        db.rooms[room.code] = room;
      }
      save();
    }

    return { handle, db, setPublicUrl };
  }

  return { createApi, emptyDb, ApiError };
});
