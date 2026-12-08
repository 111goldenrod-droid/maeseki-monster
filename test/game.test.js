const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mdg-'));
delete process.env.HOST_PASSWORD;
delete process.env.PUBLIC_URL;
const rules = require('../src/rules');
const { server } = require('../server');

test('前の列ほど期待値が高く、キーワードは5列目より少ない', () => {
  const ev = [1, 2, 3, 4, 5].map((r) => rules.expectedPerChest(rules.ROW_TABLES[r]).levelEv);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i - 1] > ev[i], `row ${i} > row ${i + 1}`);
  assert.ok(ev[0] / ev[4] > 5, '1列目は5列目の5倍以上');
  assert.ok(rules.expectedPerChest(rules.KEYWORD_TABLE).levelEv < ev[4]);
});

test('レベルと進化段階', () => {
  assert.strictEqual(rules.levelFromExp(0), 1);
  assert.strictEqual(rules.levelFromExp(2 + 22 + 40), 7.4); // S+M+L = 0.2+2.2+4
  assert.strictEqual(rules.levelFromExp(99999), 100);
  assert.deepStrictEqual([1, 19.9, 20, 40, 60, 80, 99.9, 100].map((l) => rules.stageFromLevel(l).stage), [1, 1, 2, 3, 4, 5, 5, 6]);
});

test('草食（青）と肉食（赤）：段階の名前と絵', () => {
  assert.strictEqual(rules.stageName(2, 'berry'), 'うまれたて');
  assert.strictEqual(rules.stageName(2, 'meat'), 'うまれたて');
  assert.strictEqual(rules.stageName(6, 'berry'), 'さいしゅう形態');
  // 絵は各6枚（たまご＋5形態）がそろっている
  const fs = require('fs'), path = require('path');
  for (const d of ['meat', 'berry']) for (let s = 1; s <= 6; s++) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', rules.stageImage(s, d))));
  assert.strictEqual(rules.stageImage(3, 'berry'), '/img/berry/stage3.webp');
  assert.strictEqual(rules.stageImage(1, null), '/img/meat/stage1.webp');
  assert.deepStrictEqual(Object.keys(rules.DIETS), ['meat', 'berry']);
});

test('先生からのチェストはプラスだけ（マイナスはない）', () => {
  assert.deepStrictEqual(Object.keys(rules.GIFTS), ['participation', 'great']);
  for (const g of Object.values(rules.GIFTS)) {
    assert.ok(rules.expectedPerChest(g.table).levelEv > 0);
    assert.ok(Object.values(g.table.size).every((w) => w >= 0));
  }
  // すばらしい ＞ 参加・発言
  assert.ok(rules.expectedPerChest(rules.GIFTS.great.table).levelEv > rules.expectedPerChest(rules.GIFTS.participation.table).levelEv);
});

test('カードでログイン → 席QR → 先生の画面に同期（メールは使わない）', async (t) => {
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };

  // メールでの登録・ログインはもうない
  assert.strictEqual((await call('POST', '/api/register', { name: 'x', email: 'a@b.jp', diet: 'meat', room: 'X' })).status, 404);
  assert.strictEqual((await call('POST', '/api/login', { email: 'a@b.jp' })).status, 404);

  const host = (await call('POST', '/api/host/setup', { password: 'secret123' })).data.token;
  const room = (await call('POST', '/api/host/rooms', { name: 'テスト' }, host)).data;
  const R = `/api/host/rooms/${room.code}`;

  // 名簿に追加（まとめて）
  const added = await call('POST', `${R}/students`, { names: ['たろう', 'はなこ', ''] }, host);
  assert.strictEqual(added.status, 200);
  assert.deepStrictEqual(added.data.students.map((s) => [s.no, s.name]), [[1, 'たろう'], [2, 'はなこ']]);
  // 先生のログインなしでは見られない
  assert.strictEqual((await call('GET', `${R}/cards`)).status, 401);

  // 印刷用カード：ログイン用URL（16文字の合言葉。名前は入れない）
  const cards = (await call('GET', `${R}/cards`, null, host)).data.cards;
  assert.strictEqual(cards.length, 2);
  const taroCard = new URL(cards[0].url).searchParams.get('card');
  assert.match(taroCard, /^[a-z2-9]{16}$/);
  assert.ok(!cards[0].url.includes(encodeURIComponent('たろう')));
  const hanaCard = new URL(cards[1].url).searchParams.get('card');

  // 「〇〇さんですね？」用の確認（まだログインしない）
  const check = await call('POST', '/api/card-check', { card: taroCard });
  assert.deepStrictEqual([check.status, check.data.name, check.data.roomName], [200, 'たろう', 'テスト']);
  assert.strictEqual((await call('POST', '/api/card-check', { card: 'zzzzzzzzzzzzzzzz' })).status, 404);

  // カードでログイン → はじめはモンスター選び
  const login = await call('POST', '/api/card-login', { card: taroCard });
  assert.strictEqual(login.status, 200);
  assert.strictEqual(login.data.needsSpecies, true);
  const me = login.data.token;
  assert.strictEqual((await call('POST', '/api/me/species', { diet: 'fire' }, me)).status, 400);
  const sp = await call('POST', '/api/me/species', { diet: 'berry' }, me);
  assert.deepStrictEqual([sp.status, sp.data.user.diet, sp.data.user.stageName], [200, 'berry', 'たまご']);
  // 選びなおしはできない
  assert.strictEqual((await call('POST', '/api/me/species', { diet: 'meat' }, me)).status, 409);
  assert.strictEqual((await call('GET', '/api/me', null, me)).data.user.email, undefined);

  // 先生の画面：live は rev で差分だけ
  const live0 = (await call('GET', `${R}/live?since=0`, null, host)).data;
  assert.ok(live0.rev > 0);
  assert.ok(live0.events.some((e) => e.type === 'join' && e.name === 'たろう'));
  const same = (await call('GET', `${R}/live?since=${live0.rev}`, null, host)).data;
  assert.deepStrictEqual(same, { rev: live0.rev });

  // 受付を開始 → 席QR（1列目）
  await call('POST', `${R}/session/start`, {}, host);
  const claim = await call('POST', '/api/claim', { qr: room.rowTokens[1] }, me);
  assert.strictEqual(claim.status, 200);
  let live = (await call('GET', `${R}/live?since=${live0.rev}`, null, host)).data;
  const taro = live.students.find((s) => s.name === 'たろう');
  assert.strictEqual(taro.row, 1);
  assert.ok(live.events.some((e) => e.type === 'seat' && e.row === 1));

  // チェストを開ける → 先生の画面にも経験値
  const opened = await call('POST', `/api/chests/${claim.data.chest.id}/open`, null, me);
  assert.strictEqual(opened.data.reward.food, 'berry');
  let rev = live.rev;
  live = (await call('GET', `${R}/live?since=${rev}`, null, host)).data;
  assert.ok(live.events.some((e) => e.type === 'open' && e.levels === opened.data.reward.levels));
  assert.strictEqual(live.students.find((s) => s.name === 'たろう').level, opened.data.user.level);

  // 先生からのチェスト（プラスだけ）
  const studentId = taro.id;
  assert.strictEqual((await call('POST', `${R}/students/${studentId}/gift`, { kind: 'minus' }, host)).status, 400);
  assert.strictEqual((await call('POST', `${R}/students/${studentId}/gift`, { kind: 'great' }, host)).status, 200);
  const inbox = (await call('GET', '/api/me', null, me)).data.inbox;
  assert.deepStrictEqual(inbox.map((c) => [c.source, c.kind]), [['teacher', 'great']]);

  // スマホを忘れた子：先生がカードを読んで着席
  const proxy = await call('POST', `${R}/checkin`, { card: hanaCard, row: 3 }, host);
  assert.strictEqual(proxy.status, 200);
  assert.strictEqual(proxy.data.name, 'はなこ');
  assert.strictEqual((await call('POST', `${R}/checkin`, { card: hanaCard, row: 2 }, host)).status, 409);
  rev = live.rev;
  live = (await call('GET', `${R}/live?since=${rev}`, null, host)).data;
  assert.strictEqual(live.students.find((s) => s.name === 'はなこ').row, 3);

  // 名前の変更・カードの再発行（古いカードとそのスマホは使えなくなる）
  await call('PATCH', `${R}/students/${studentId}`, { name: 'たろう2' }, host);
  const re = await call('POST', `${R}/students/${studentId}/reissue`, null, host);
  assert.strictEqual(re.status, 200);
  assert.strictEqual((await call('GET', '/api/me', null, me)).status, 401);
  assert.strictEqual((await call('POST', '/api/card-login', { card: taroCard })).status, 404);
  const newCard = new URL(re.data.url).searchParams.get('card');
  const again = await call('POST', '/api/card-login', { card: newCard });
  assert.deepStrictEqual([again.data.needsSpecies, again.data.user.name, again.data.user.level], [false, 'たろう2', opened.data.user.level]);

  // ランキング
  const rank = await call('GET', '/api/ranking', null, again.data.token);
  assert.strictEqual(rank.data.members[0].name, 'たろう2');

  // 削除
  const hana = live.students.find((s) => s.name === 'はなこ');
  assert.strictEqual((await call('DELETE', `${R}/students/${hana.id}`, null, host)).status, 200);
  assert.strictEqual((await call('POST', '/api/card-check', { card: hanaCard })).status, 404);
});

test('公開URLは起動後に変えられる（スマホから開けるアドレスをあとで知るとき）', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  const api = createApi({ random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p });
  const host = (await api.handle('POST', '/api/host/setup', { body: { password: 'secret123' } })).data.token;
  const room = (await api.handle('POST', '/api/host/rooms', { body: { name: 'A' }, token: host })).data;
  await api.handle('POST', `/api/host/rooms/${room.code}/students`, { body: { names: ['x'] }, token: host });
  const cards = async () => (await api.handle('GET', `/api/host/rooms/${room.code}/cards`, { token: host, origin: 'http://localhost:3000' })).data.cards[0].url;
  assert.match(await cards(), /^http:\/\/localhost:3000\/\?card=/);
  api.setPublicUrl('https://abc-def.trycloudflare.com/');
  assert.match(await cards(), /^https:\/\/abc-def\.trycloudflare\.com\/\?card=/);
  assert.strictEqual((await api.handle('GET', '/api/config')).data.publicUrl, 'https://abc-def.trycloudflare.com');
});

test('席のQRだけで入る（はじめては名前を入れる）', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  const api = createApi({ random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p });
  const h = (m, u, body, token) => api.handle(m, u, { body, token });
  const host = (await h('POST', '/api/host/setup', { password: 'secret123' })).data.token;
  const room = (await h('POST', '/api/host/rooms', { name: '2組' }, host)).data;
  await h('POST', `/api/host/rooms/${room.code}/students`, { names: ['さくら'] }, host);
  const qr = room.rowTokens[1];

  // 席のQRからはクラス名と列だけ。名簿は見せない
  const seat = await h('GET', `/api/seat/${qr}`);
  assert.deepStrictEqual([seat.status, seat.data.roomName, seat.data.row, seat.data.students], [200, '2組', 1, undefined]);
  assert.strictEqual((await h('GET', '/api/seat/nope')).status, 404);
  assert.strictEqual((await h('POST', '/api/seat-join', { qr, name: '  ' })).status, 400);

  // 名簿にない名前 → 名簿に足される（番号は続き）
  const a = await h('POST', '/api/seat-join', { qr, name: 'ゆうと' });
  assert.deepStrictEqual([a.status, a.data.user.name, a.data.needsSpecies], [200, 'ゆうと', true]);
  await h('POST', '/api/me/species', { diet: 'meat' }, a.data.token);
  await h('POST', `/api/host/rooms/${room.code}/session/start`, {}, host);
  assert.strictEqual((await h('POST', '/api/claim', { qr }, a.data.token)).status, 200);
  const roster = (await h('GET', `/api/host/rooms/${room.code}`, null, host)).data.students;
  assert.deepStrictEqual(roster.map((s) => [s.no, s.name]), [[1, 'さくら'], [2, 'ゆうと']]);

  // 名簿にある名前（空白のちがいは同じとみなす）→ その人で入る。人はふえない
  const b = await h('POST', '/api/seat-join', { qr, name: 'さくら ' });
  assert.strictEqual(b.data.user.name, 'さくら');
  assert.strictEqual((await h('GET', `/api/host/rooms/${room.code}`, null, host)).data.students.length, 2);
});

test('はじめて起動したときだけ、決めておいたクラスができている', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  const mk = (db) => createApi({ db, random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p, seedRooms: ['YBN2534 感性情報とメディアインタラクション演習'] });
  const api = mk();
  const host = (await api.handle('POST', '/api/host/setup', { body: { password: 'secret123' } })).data.token;
  const rooms = (await api.handle('GET', '/api/host/rooms', { token: host })).data;
  const list = rooms.rooms || rooms;
  assert.deepStrictEqual(list.map((r) => r.name), ['YBN2534 感性情報とメディアインタラクション演習']);
  // 席のQRは5列ぶん
  const room = (await api.handle('GET', `/api/host/rooms/${list[0].code}`, { token: host })).data;
  assert.deepStrictEqual(Object.keys(room.rowTokens).map(Number), [1, 2, 3, 4, 5]);
  // まだ何も変わっていないクラスでも、先生の画面のはじめの問い合わせには中身を返す
  const live = (await api.handle('GET', `/api/host/rooms/${list[0].code}/live`, { token: host, query: new URLSearchParams('since=-1') })).data;
  assert.strictEqual(live.name, 'YBN2534 感性情報とメディアインタラクション演習');
  // 2回目の起動（クラスがある）では作らない
  const again = mk(api.db);
  assert.strictEqual(Object.keys(again.db.rooms).length, 1);
});

test('試作：先生の画面はパスワードなしで入れる（HOST_PASSWORD を決めたときだけ必要）', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  const mk = (o) => createApi(Object.assign({ random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p }, o));
  const open = mk({ openHost: true });
  assert.strictEqual((await open.handle('GET', '/api/host/status')).data.open, true);
  const t = (await open.handle('POST', '/api/host/open')).data.token;
  assert.strictEqual((await open.handle('GET', '/api/host/rooms', { token: t })).status, 200);
  const locked = mk({ openHost: true, hostPassword: 'secret123' });
  assert.strictEqual((await locked.handle('GET', '/api/host/status')).data.open, false);
  assert.strictEqual((await locked.handle('POST', '/api/host/open')).status, 403);
});

test('先生が押さなくても、その日はじめての席QRで授業がはじまる（1日1回まで）', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  let t = Date.parse('2026-12-08T01:00:00Z'); // 日本時間 10:00
  const api = createApi({ random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p, openHost: true, now: () => t });
  const h = (m, u, body, token) => api.handle(m, u, { body, token });
  const host = (await h('POST', '/api/host/open')).data.token;
  const room = (await h('POST', '/api/host/rooms', { name: 'YBN2534' }, host)).data;
  const join = async (name, diet) => {
    const r = (await h('POST', '/api/seat-join', { qr: room.rowTokens[1], name })).data;
    await h('POST', '/api/me/species', { diet }, r.token);
    return r.token;
  };
  const a = await join('さくら', 'berry');
  const b = await join('ゆうと', 'meat');
  // 「授業をはじめる」を押していないが、読んだら受け取れる
  assert.strictEqual((await h('POST', '/api/claim', { qr: room.rowTokens[1] }, a)).status, 200);
  const live = (await h('GET', `/api/host/rooms/${room.code}`, null, host)).data;
  assert.strictEqual(live.session.number, 1);
  assert.strictEqual((await h('POST', '/api/claim', { qr: room.rowTokens[2] }, b)).status, 200); // 同じ授業
  assert.strictEqual((await h('POST', '/api/claim', { qr: room.rowTokens[2] }, a)).status, 409); // 1人1回
  // 授業がおわったあと、同じ日にもう一度読んでも始まらない（家で何度も集められない）
  await h('POST', `/api/host/rooms/${room.code}/session/end`, {}, host);
  t += 3600e3;
  const again = await h('POST', '/api/claim', { qr: room.rowTokens[1] }, a);
  assert.deepStrictEqual([again.status, /きょうの受付はおわりました/.test(again.data.error)], [409, true]);
  // 次の日（日本時間）は、また自動ではじまる
  t = Date.parse('2026-12-09T00:30:00Z');
  assert.strictEqual((await h('POST', '/api/claim', { qr: room.rowTokens[1] }, a)).status, 200);
  assert.strictEqual((await h('GET', `/api/host/rooms/${room.code}`, null, host)).data.session.number, 2);
});

test('デモプレー：席のQRを読むと、その列の段階まで一気に進化する（何度でも読める）', async () => {
  const { createApi } = require('../src/api');
  const crypto = require('crypto');
  const api = createApi({
    random: (n) => crypto.randomBytes(n), hashPassword: (p, s) => s + p, openHost: true,
    demoBoost: { 1: 100, 2: 80, 3: 60, 4: 40, 5: 20 },
  });
  const h = (m, u, body, token) => api.handle(m, u, { body, token });
  const host = (await h('POST', '/api/host/open')).data.token;
  const room = (await h('POST', '/api/host/rooms', { name: 'YBN2534' }, host)).data;
  const levelAfter = async (token, row) => {
    const c = await h('POST', '/api/claim', { qr: room.rowTokens[row] }, token);
    assert.strictEqual(c.status, 200);
    return (await h('POST', `/api/chests/${c.data.chest.id}/open`, {}, token)).data.user;
  };
  const join = async (name) => {
    const r = (await h('POST', '/api/seat-join', { qr: room.rowTokens[1], name })).data;
    await h('POST', '/api/me/species', { diet: 'berry' }, r.token);
    return r.token;
  };
  for (const [row, level, stage] of [[1, 100, 6], [2, 80, 5], [3, 60, 4], [4, 40, 3], [5, 20, 2]]) {
    const u = await levelAfter(await join('せき' + row), row);
    assert.deepStrictEqual([u.level, u.stage], [level, stage], `${row}列目`);
  }
  // 同じ人が5列目 → 2列目と読みなおしても受け取れて、2列目の段階まで上がる
  const a = await join('もういちど');
  assert.strictEqual((await levelAfter(a, 5)).level, 20);
  const u = await levelAfter(a, 2);
  assert.deepStrictEqual([u.level, u.stage], [80, 5]);
});
