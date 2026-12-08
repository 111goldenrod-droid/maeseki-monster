// まえせきモンスター — 生徒用アプリ
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtLv = (n) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ------------------------------------------------------------ storage
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
    sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    sset(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} },
  };

  // ------------------------------------------------------------ api
  async function api(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const t = store.get('mdg_token');
    if (t) headers.Authorization = 'Bearer ' + t;
    const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || '通信エラーが起きました');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ------------------------------------------------------------ state
  const state = { config: null, user: null, inbox: [], keywordOpen: false, shownLevel: 1 };

  // ------------------------------------------------------------ screens & sheets
  function show(id) {
    $$('.screen').forEach((s) => (s.hidden = s.id !== 'screen-' + id));
    window.scrollTo(0, 0);
  }
  function openSheet(id) {
    $$('.sheet').forEach((s) => (s.hidden = true));
    $('#sheet-' + id).hidden = false;
  }
  function closeSheets() {
    $$('.sheet').forEach((s) => (s.hidden = true));
  }
  $$('.sheet').forEach((sheet) => {
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet || e.target.closest('[data-close]')) sheet.hidden = true;
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheets();
  });

  let toastTimer;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>`;
    if (action) {
      const b = document.createElement('button');
      b.textContent = action.label;
      b.onclick = () => { el.hidden = true; action.fn(); };
      el.appendChild(b);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), action ? 6000 : 3500);
  }

  function setError(form, msg) {
    const el = $('[data-error]', form);
    if (el) el.textContent = msg || '';
  }

  // icons
  $$('[data-icon]').forEach((i) => (i.innerHTML = Art.ICONS[i.dataset.icon]));
  $$('[data-food]').forEach((el) => (el.innerHTML = Art.food(el.dataset.food, 'L')));

  // ------------------------------------------------------------ monster helpers
  const stageImg = (stage, diet) => Rules.stageImage(stage, diet);
  const monClass = (stage, diet) => `monster stage-${stage} line-${diet === 'berry' ? 'berry' : 'meat'}`;
  function monsterImgHtml(stage, diet, extra = '') {
    return `<img class="${monClass(stage, diet)} ${extra}" src="${stageImg(stage, diet)}" alt="">`;
  }
  function stageFor(level) {
    let s = state.config.stages[0];
    for (const st of state.config.stages) if (level >= st.from) s = st;
    return s;
  }

  // ------------------------------------------------------------ home rendering
  function renderHome(opts = {}) {
    const u = state.user;
    $('#room-pill').textContent = `${u.name}さん・${u.roomName || u.room}`;
    setMonster(u.stage);
    if (!opts.keepLevel) drawLevel(u.level, $('#level-num'), $('#level-fill'));
    renderInboxBadge();
    $('#open-keyword').hidden = !state.keywordOpen;
  }

  function setMonster(stage) {
    const img = $('#monster-img');
    const frame = $('#monster-frame');
    const diet = state.user.diet;
    img.src = stageImg(stage, diet);
    img.className = monClass(stage, diet);
    frame.className = `monster-frame stage-${stage}`;
    $('#stage-name').textContent = `${Rules.DIETS[diet] ? Rules.DIETS[diet].name : ''}・${Rules.stageName(stage, diet)}`;
  }

  function drawLevel(level, numEl, fillEl) {
    const max = state.config.maxLevel;
    const whole = Math.floor(level + 1e-9);
    numEl.textContent = whole;
    const frac = level >= max ? 1 : level - whole;
    fillEl.style.width = (frac * 100).toFixed(1) + '%';
    if (numEl.id === 'level-num') {
      const next = state.config.stages.find((s) => s.from > level);
      $('#next-evo').textContent =
        level >= max ? 'MAXレベル！ さいこうの姿だ！' : next ? `つぎの進化まで あと ${fmtLv(next.from - level)} Lv` : `MAXまで あと ${fmtLv(max - level)} Lv`;
    }
  }

  // from → to をなめらかにアニメーション（レベルが上がるたびにバーが一周する）
  function animateLevel(from, to, numEl, fillEl, onLevelUp, maxDur = 2400) {
    return new Promise((resolve) => {
      const dur = Math.min(maxDur, 500 + (to - from) * 140);
      const start = performance.now();
      let lastWhole = Math.floor(from);
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const e = 1 - Math.pow(1 - t, 3);
        const cur = from + (to - from) * e;
        drawLevel(cur, numEl, fillEl);
        const w = Math.floor(cur + 1e-9);
        if (w > lastWhole) {
          lastWhole = w;
          onLevelUp && onLevelUp(w);
        }
        if (t < 1) requestAnimationFrame(step);
        else {
          drawLevel(to, numEl, fillEl);
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }

  function lvUpPop() {
    const el = document.createElement('div');
    el.className = 'lvup';
    el.textContent = 'LEVEL UP!';
    $('.habitat').appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  function renderInboxBadge() {
    const n = state.inbox.length;
    const b = $('#inbox-badge');
    b.hidden = n === 0;
    b.textContent = n;
    $('#open-inbox').classList.toggle('has-new', n > 0);
  }

  async function refreshMe() {
    const me = await api('GET', '/api/me');
    state.user = me.user;
    state.inbox = me.inbox;
    state.keywordOpen = me.keywordOpen;
    return me;
  }

  // ------------------------------------------------------------ inbox & chest
  function rowLabel(row) {
    return row === 0 ? 'キーワードのチェスト' : row === 1 ? '1列目（最前列）のチェスト' : `${row}列目のチェスト`;
  }
  function chestLabel(c) {
    if (c.source === 'teacher') {
      const g = state.config.gifts && state.config.gifts[c.kind];
      return `先生からのチェスト（${g ? g.label : 'ごほうび'}）`;
    }
    return rowLabel(c.row);
  }
  function timeLabel(ms) {
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function renderInbox() {
    const list = $('#inbox-list');
    if (!state.inbox.length) {
      list.innerHTML = '<li class="empty" style="display:block;box-shadow:none;background:none">チェストはまだ届いていません。<br>授業で席のQRコードを読み取ろう！</li>';
      return;
    }
    list.innerHTML = state.inbox
      .map(
        (c) => `<li>
          <span class="mini-chest">${Art.chest(c.row)}</span>
          <span><b>${chestLabel(c)}</b><small>${timeLabel(c.receivedAt)} にとどいた</small></span>
          <button class="btn btn-primary" data-open-chest="${c.id}">受け取る</button>
        </li>`
      )
      .join('');
  }
  $('#inbox-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open-chest]');
    if (!b) return;
    const chest = state.inbox.find((c) => c.id === b.dataset.openChest);
    if (chest) {
      closeSheets();
      openChestStage(chest);
    }
  });

  let chestBusy = false;
  let levelBeforeChests = null; // チェストを開け始める前のレベル（ホームに戻ったときの演出用）

  function openChestStage(chest) {
    if (levelBeforeChests == null) levelBeforeChests = { level: state.user.level, stage: state.user.stage };
    const stageEl = $('#chest-stage');
    $('#toast').hidden = true;
    stageEl.hidden = false;
    $('#chest-title').textContent = chestLabel(chest);
    const wrap = $('#chest-wrap');
    wrap.className = 'chest-wrap';
    wrap.innerHTML = Art.chest(chest.row);
    wrap.disabled = false;
    // アニメーションをやり直す
    void wrap.offsetWidth;
    $('#tap-hint').hidden = false;
    $('#paka').hidden = true;
    $('#reward').hidden = true;
    wrap.onclick = () => (chestOpening = openChest(chest));
  }
  let chestOpening = null; // 開けている途中のチェスト（おわるまで「ホームへ」を待たせる）

  async function openChest(chest) {
    if (chestBusy) return;
    chestBusy = true;
    const wrap = $('#chest-wrap');
    wrap.disabled = true;
    $('#tap-hint').hidden = true;
    wrap.classList.add('shake');
    let result;
    try {
      [result] = await Promise.all([api('POST', `/api/chests/${chest.id}/open`), sleep(550)]);
    } catch (err) {
      wrap.classList.remove('shake');
      chestBusy = false;
      levelBeforeChests = null;
      $('#chest-stage').hidden = true;
      toast(err.message);
      await refreshMe().catch(() => {});
      renderHome();
      return;
    }
    wrap.classList.remove('shake');
    wrap.classList.add('open');
    $('#paka').hidden = false;
    if (navigator.vibrate) navigator.vibrate(40);
    await sleep(650);
    wrap.classList.add('small');

    const r = result.reward;
    const sizeName = { S: 'Sサイズ', M: 'Mサイズ', L: 'Lサイズ' }[r.size];
    const foodName = r.food === 'meat' ? '肉' : 'きのみ';
    // えさの絵は12個まで（多いときは数だけ出す。ボタンが画面の外に出ないように）
    $('#reward-foods').innerHTML = Array.from({ length: Math.min(r.count, 12) }, (_, i) =>
      Art.food(r.food, r.size).replace('class="food', `style="animation-delay:${i * 70}ms" class="food`)
    ).join('');
    $('#reward-text').textContent = `${sizeName}の${foodName} ×${r.count}`;
    $('#reward-gain').textContent = `+${fmtLv(r.levels)} Lv`;
    $('#paka').hidden = true;
    $('#reward').hidden = false;

    state.inbox = state.inbox.filter((c) => c.id !== chest.id);
    renderInboxBadge();
    const next = state.inbox[0];
    $('#chest-next').hidden = !next;
    $('#chest-next').onclick = () => openChestStage(next);

    // レベルが上がるのと進化は、ホームにもどってから見せる
    state.user = result.user;
    await sleep(300 + Math.min(r.count, 12) * 70);
    $('#chest-done').classList.add('ready');
    chestBusy = false;
  }

  $('#chest-done').addEventListener('click', async () => {
    if (chestOpening) await chestOpening;
    chestOpening = null;
    $('#chest-stage').hidden = true;
    $('#chest-done').classList.remove('ready');
    const before = levelBeforeChests;
    levelBeforeChests = null;
    renderHome({ keepLevel: true });
    if (before) await growStepByStep(before);
    renderHome();
  });

  function flyFoodToMonster() {
    const target = $('#monster-frame').getBoundingClientRect();
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'flyer';
      el.innerHTML = state.user.diet === 'meat' ? Art.meat() : Art.berry('M');
      el.style.left = `${window.innerWidth - 60}px`;
      el.style.top = `80px`;
      document.body.appendChild(el);
      const dx = target.left + target.width / 2 - (window.innerWidth - 60) + (i - 1.5) * 16;
      const dy = target.top + target.height * 0.7 - 80;
      setTimeout(() => {
        el.style.transform = `translate(${dx}px, ${dy}px) scale(.6)`;
        el.style.opacity = '0.2';
      }, 30 + i * 90);
      setTimeout(() => el.remove(), 900 + i * 90);
    }
  }

  // ホームで「えさを食べる → レベルが上がる → 進化」を1段階ずつ見せる
  async function growStepByStep(before) {
    const u = state.user;
    const levelEl = $('#level-num');
    const fillEl = $('#level-fill');
    const pop = () => {
      lvUpPop();
      const f = $('#monster-frame');
      f.classList.remove('pop');
      void f.offsetWidth;
      f.classList.add('pop');
    };
    let level = before.level;
    let stage = before.stage;
    setMonster(stage);
    drawLevel(level, levelEl, fillEl);
    await sleep(350);
    flyFoodToMonster();
    await sleep(700);
    const steps = state.config.stages.filter((s) => s.stage > stage && s.stage <= u.stage);
    for (const s of steps) {
      await animateLevel(level, s.from, levelEl, fillEl, pop, 1500);
      level = s.from;
      await sleep(250);
      const last = s === steps[steps.length - 1];
      await playEvolution(stage, s.stage, { auto: !last, step: [steps.indexOf(s) + 1, steps.length] });
      stage = s.stage;
      setMonster(stage);
      drawLevel(level, levelEl, fillEl);
      const f = $('#monster-frame');
      f.classList.remove('appear');
      void f.offsetWidth;
      f.classList.add('appear');
      await sleep(450);
    }
    if (level < u.level) await animateLevel(level, u.level, levelEl, fillEl, pop);
  }

  // 進化の演出。auto のときは少し見せたら自動で次へ（ボタンを押しても進む）
  function playEvolution(from, to, opts = {}) {
    return new Promise((resolve) => {
      const ov = $('#evo-stage');
      const img = $('#evo-img');
      const frame = $('.evo-frame');
      const diet = state.user.diet;
      img.src = stageImg(from, diet);
      img.className = monClass(from, diet);
      $('#evo-title').textContent = '…おや？ ようすが…！';
      $('#evo-sub').textContent = '';
      $('#evo-done').hidden = true;
      $('#evo-done').textContent = opts.auto ? 'つぎへ ▶' : 'やったね！';
      $('#evo-step').textContent = opts.step && opts.step[1] > 1 ? `進化 ${opts.step[0]} / ${opts.step[1]}` : '';
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        ov.hidden = true;
        resolve();
      };
      if (opts.auto) setTimeout(close, 2700);
      ov.hidden = false;
      frame.classList.remove('flash');
      void frame.offsetWidth;
      frame.classList.add('flash');
      setTimeout(() => {
        img.src = stageImg(to, diet);
        img.className = monClass(to, diet);
      }, 1100);
      setTimeout(() => {
        $('#evo-title').textContent = '進化した！';
        $('#evo-sub').textContent = `「${Rules.stageName(to, diet)}」になった！`;
        $('#evo-done').hidden = false;
      }, 1700);
      $('#evo-done').onclick = close;
    });
  }

  // ------------------------------------------------------------ ranking
  async function openRanking() {
    openSheet('ranking');
    const list = $('#ranking-list');
    list.innerHTML = '<li class="empty" style="display:block;box-shadow:none;background:none">よみこみ中…</li>';
    try {
      const data = await api('GET', '/api/ranking');
      $('#ranking-room').textContent = data.room ? `ルーム：${data.room.name}（${data.room.code}）・${data.members.length}人` : '';
      list.innerHTML = data.members
        .map(
          (m) => `<li class="${m.me ? 'me' : ''}">
            <span class="rk ${m.rank <= 3 ? 'm' + m.rank : ''}">${m.rank}</span>
            <span class="thumb">${monsterImgHtml(m.stage, m.diet)}</span>
            <span class="nm">${esc(m.name)}${m.me ? '（あなた）' : ''}</span>
            <span class="lvl">Lv.${Math.floor(m.level)}</span>
          </li>`
        )
        .join('');
    } catch (err) {
      list.innerHTML = `<li class="empty" style="display:block">${esc(err.message)}</li>`;
    }
  }

  // ------------------------------------------------------------ odds
  function renderOdds() {
    const t = state.config.tables;
    const rows = [1, 2, 3, 4, 5].map((row) => {
      const r = t[row];
      const total = r.size.S + r.size.M + r.size.L;
      const pct = (k) => ((r.size[k] / total) * 100).toFixed(0);
      return `<div class="odds-row ${row === 1 ? 'front' : ''}">
        <span class="mini-chest">${Art.chest(row)}</span>
        <div>
          <h3>${row === 1 ? '1列目（最前列）' : row + '列目'}<span>平均 +${r.levelAvg} Lv</span></h3>
          <div class="odds-meter"><i class="s" style="width:${pct('S')}%"></i><i class="m" style="width:${pct('M')}%"></i><i class="l" style="width:${pct('L')}%"></i></div>
          <p>Lサイズ ${pct('L')}%・Mサイズ ${pct('M')}%・平均 ${r.countAvg}個（6個以上 ${r.bigCountChance}%）</p>
        </div>
      </div>`;
    });
    const k = t.keyword;
    rows.push(`<div class="odds-row">
      <span class="mini-chest">${Art.chest(0)}</span>
      <div><h3>キーワード<span>平均 +${k.levelAvg} Lv</span></h3><p>Sサイズのみ・1〜${k.countMax}個</p></div>
    </div>`);
    $('#odds').innerHTML = rows.join('');
    const f = state.config.foodLevels;
    $('#food-levels').textContent = `えさ1個あたり：S ＋${f.S} Lv ／ M ＋${f.M} Lv ／ L ＋${f.L} Lv。20レベルごとに進化！`;
  }

  // ------------------------------------------------------------ settings
  function fillSettings() {
    const u = state.user;
    $('#settings-name').textContent = `${u.name}さん`;
    $('#settings-room').textContent = u.roomName || u.room;
    $('#settings-diet').textContent = u.diet === 'meat' ? '肉食けい（赤・肉を食べる）' : '草食けい（青・きのみを食べる）';
  }
  $('#logout').addEventListener('click', async () => {
    if (!confirm('ログアウトしますか？（カードのQRコードを読めば、またつづきから遊べます）')) return;
    await api('POST', '/api/logout').catch(() => {});
    store.set('mdg_token', null);
    location.href = '/';
  });

  // ------------------------------------------------------------ keyword
  $('#keyword-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    setError(f, '');
    try {
      const { chest } = await api('POST', '/api/keyword', { word: f.word.value });
      f.word.value = '';
      closeSheets();
      state.keywordOpen = false;
      state.inbox.push(chest);
      renderHome({ keepLevel: true });
      toast('正解！ インBOXにチェストが届いた！', { label: 'あける', fn: () => openChestStage(chest) });
    } catch (err) {
      setError(f, err.message);
    }
  });

  // ------------------------------------------------------------ home buttons
  $('#open-ranking').addEventListener('click', openRanking);
  $('#open-settings').addEventListener('click', () => {
    fillSettings();
    openSheet('settings');
  });
  $('#open-inbox').addEventListener('click', () => {
    renderInbox();
    openSheet('inbox');
  });
  $('#open-odds').addEventListener('click', () => {
    renderOdds();
    openSheet('odds');
  });
  $('#open-keyword').addEventListener('click', () => {
    setError($('#keyword-form'), '');
    openSheet('keyword');
    setTimeout(() => $('#keyword-form').word.focus(), 250);
  });

  // ------------------------------------------------------------ カードでログイン
  async function showConfirm(card) {
    show('loading');
    try {
      const info = await api('POST', '/api/card-check', { card });
      $('#confirm-name').textContent = info.name;
      $('#confirm-room').textContent = info.roomName;
      $('#confirm-error').textContent = '';
      show('confirm');
    } catch (err) {
      store.sset('mdg_pending_card', null);
      showWelcome(err.message);
    }
  }
  $('#confirm-yes').addEventListener('click', async (e) => {
    const card = store.sget('mdg_pending_card');
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const old = store.get('mdg_token');
      if (old) await api('POST', '/api/logout').catch(() => {});
      const res = picked
        ? await api('POST', '/api/seat-join', { qr: store.sget('mdg_pending_qr'), name: picked.name })
        : await api('POST', '/api/card-login', { card });
      picked = null;
      store.set('mdg_token', res.token);
      store.sset('mdg_pending_card', null);
      if (res.needsSpecies) startSpecies();
      else await enterHome({ welcomeBack: true });
    } catch (err) {
      $('#confirm-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
  $('#confirm-no').addEventListener('click', () => {
    // 名前を入れたときは、入れなおし
    if (picked) {
      picked = null;
      show('pick');
      return;
    }
    store.sset('mdg_pending_card', null);
    if (store.get('mdg_token')) enterHome().catch(() => showWelcome());
    else showWelcome('自分のカードのQRコードを読みとってね。');
  });

  // ------------------------------------------------------------ 席のQRで入る（はじめては名前を入れる）
  async function showPick(qr) {
    show('loading');
    try {
      const seat = await api('GET', '/api/seat/' + encodeURIComponent(qr));
      $('#pick-room').textContent = `${seat.roomName} ・ ${seat.row}列目の席`;
      $('#pick-error').textContent = '';
      show('pick');
      setTimeout(() => $('#name-input').focus(), 50);
    } catch (err) {
      store.sset('mdg_pending_qr', null);
      showWelcome(err.message);
    }
  }
  // 名前を入れたら「〇〇さんですね？」で確かめる
  let picked = null;
  $('#name-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#name-input').value.normalize('NFKC').trim();
    if (!name) {
      $('#pick-error').textContent = '名前を入れてね';
      return;
    }
    picked = { name };
    $('#confirm-name').textContent = name;
    $('#confirm-room').textContent = $('#pick-room').textContent;
    $('#confirm-error').textContent = '';
    show('confirm');
  });
  $('#pick-cancel').addEventListener('click', () => {
    store.sset('mdg_pending_qr', null);
    showWelcome();
  });

  function showWelcome(notice) {
    const n = $('#welcome-notice');
    n.textContent = notice || '';
    n.hidden = !notice;
    show('welcome');
  }

  // ------------------------------------------------------------ モンスターをえらぶ
  function startSpecies() {
    setError($('#species-form'), '');
    show('species');
  }
  $('#species-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    setError(f, '');
    if (!f.diet.value) return setError(f, '草食か肉食をえらんでね');
    const btn = $('#species-next');
    btn.disabled = true;
    try {
      await api('POST', '/api/me/species', { diet: f.diet.value });
      await enterHome({ hatch: true });
    } catch (err) {
      setError(f, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ------------------------------------------------------------ カメラでQRを読む（アプリを入れなくてよい）
  let stopScan = null;
  function closeScan() {
    $('#scan-stage').hidden = true;
    if (stopScan) stopScan();
    stopScan = null;
  }
  function openScan(kind) {
    $('#scan-title').textContent = kind === 'card' ? 'カードのQRコードを読む' : '席のQRコードを読む';
    $('#scan-msg').textContent = 'QRコードを四角の中にうつしてね';
    $('#scan-stage').hidden = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MonsterScanner) {
      $('#scan-msg').textContent = 'このブラウザではカメラが使えません。スマホのふつうのカメラで読んでね。';
      return;
    }
    let done = false;
    window.MonsterScanner.start(
      $('#scan-video'),
      async (text) => {
        if (done) return;
        let q = null;
        try {
          q = new URL(text).searchParams;
        } catch (e) {}
        const card = q && q.get('card');
        const seat = q && q.get('c');
        if (!card && !seat) {
          $('#scan-msg').textContent = 'まえせきモンスターのQRコードではないみたい';
          return;
        }
        done = true;
        closeScan();
        if (navigator.vibrate) navigator.vibrate(30);
        if (card) {
          store.sset('mdg_pending_card', card);
          showConfirm(card);
        } else {
          store.sset('mdg_pending_qr', seat);
          if (state.user) await claimPending();
          else showPick(seat);
        }
      },
      () => {
        $('#scan-msg').textContent = 'カメラを使えませんでした。カメラの許可を確認するか、スマホのふつうのカメラで読んでね。';
      }
    ).then((stop) => {
      if ($('#scan-stage').hidden) stop();
      else stopScan = stop;
    });
  }
  $('#scan-card').addEventListener('click', () => openScan('seat'));
  $('#scan-seat').addEventListener('click', () => openScan('seat'));
  $('#scan-close').addEventListener('click', closeScan);

  // ------------------------------------------------------------ boot
  async function claimPending() {
    const qr = store.sget('mdg_pending_qr');
    if (!qr) return;
    store.sset('mdg_pending_qr', null);
    try {
      const { chest } = await api('POST', '/api/claim', { qr });
      state.inbox.push(chest);
      renderInboxBadge();
      toast(`${chestLabel(chest)}がインBOXに届いた！`, {
        label: 'インBOXへ',
        fn: () => {
          renderInbox();
          openSheet('inbox');
        },
      });
    } catch (err) {
      toast(err.message);
    }
  }

  async function enterHome(opts = {}) {
    const me = await refreshMe();
    if (me.needsSpecies) return startSpecies();
    show('home');
    renderHome();
    if (opts.hatch) {
      const f = $('#monster-frame');
      f.classList.add('appear');
      setTimeout(() => f.classList.remove('appear'), 1000);
      toast(`${state.user.name}さんのモンスターのたまごが届いた！`);
    } else if (opts.welcomeBack) {
      toast(`おかえり、${state.user.name}さん！`);
    }
    await claimPending();
  }

  async function boot() {
    const params = new URLSearchParams(location.search);
    const qr = params.get('c');
    const card = params.get('card');
    if (qr) store.sset('mdg_pending_qr', qr);
    if (card) store.sset('mdg_pending_card', card);
    if (qr || card) history.replaceState(null, '', location.pathname);

    try {
      state.config = await api('GET', '/api/config');
    } catch {
      $('#screen-loading').innerHTML = '<p class="empty">サーバーにつながりません。<br>電波（Wi-Fi）を確認して、もう一度ひらいてね。<br><small>つながらないときは先生に伝えてね（サーバーが止まっているか、カードのアドレスが古いかもしれません）。</small></p>';
      return;
    }

    // カードを読んだときは「〇〇さんですね？」から
    if (store.sget('mdg_pending_card')) return showConfirm(store.sget('mdg_pending_card'));

    if (store.get('mdg_token')) {
      try {
        await enterHome();
        return;
      } catch (err) {
        if (err.status === 401) store.set('mdg_token', null);
        else {
          toast(err.message);
          return;
        }
      }
    }

    // まだ入っていないスマホで席のQRを読んだ → 名前を入れる
    if (store.sget('mdg_pending_qr')) return showPick(store.sget('mdg_pending_qr'));
    showWelcome('');
  }

  boot();
})();
