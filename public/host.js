// まえせきモンスター — 先生の画面（サーバーのデータを2秒ごとに同期）
(function () {
  'use strict';

  const R = window.Rules;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtLv = (n) => String(Math.floor(n + 1e-9));
  const hm = (ms) => {
    const d = new Date(ms);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const hms = (ms) => {
    const d = new Date(ms);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
  };

  const POLL_MS = 2000;
  const SYNC_MS = 750;
  const SEATS_PER_ROW = 6;

  // ------------------------------------------------------------ 通信
  async function api(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const t = store.get('mdg_host_token');
    if (t) headers.Authorization = 'Bearer ' + t;
    const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.startsWith('/api/host/login') && !url.startsWith('/api/host/setup') && !url.startsWith('/api/host/open')) {
      store.set('mdg_host_token', null);
      showLogin();
      throw new Error(data.error || 'ログインしてください');
    }
    if (!res.ok) {
      const err = new Error(data.error || '通信エラーが起きました');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  let toastTimer;
  function toast(msg, bad) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.className = 'toast'), 2600);
  }

  // ------------------------------------------------------------ 状態
  const S = {
    config: null,
    code: null, // 表示中のクラス
    room: null, // hostRoomView
    rev: 0,
    selectedId: null,
    syncing: new Set(),
    pollTimer: null,
    lastOk: 0,
    tab: 'class',
  };
  const students = () => (S.room ? S.room.students : []);
  const byId = (id) => students().find((s) => s.id === id);
  const baseUrl = () => (S.config && S.config.publicUrl) || location.origin;

  function showOnly(id) {
    ['loginView', 'roomsView', 'roomView'].forEach((v) => ($(v).hidden = v !== id));
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------ モンスターの絵
  function monImg(s) {
    const diet = s.diet || 'meat';
    const stage = s.diet ? s.stage : 1;
    const name = s.diet ? `${R.DIETS[diet].name}・${s.stageName}` : 'まだモンスターを選んでいない';
    return `<img class="mon-img line-${diet} stage-${stage}" src="${R.stageImage(stage, diet)}" alt="${esc(name)}">`;
  }
  const monWrap = (s, cls) => `<span class="mon-wrap ${cls || ''}">${monImg(s)}</span>`;
  const monLabel = (s) => (s.diet ? `${R.DIETS[s.diet].name}・${s.stageName}` : '（まだログインしていない）');

  // ------------------------------------------------------------ ログイン
  // パスワードなしで入れるサーバーなら、そのまま入る
  async function tryOpen() {
    try {
      const st = await api('GET', '/api/host/status');
      if (!st.open) return false;
      store.set('mdg_host_token', (await api('POST', '/api/host/open')).token);
      S.open = true;
      document.body.classList.add('host-open');
      return true;
    } catch (e) {
      return false;
    }
  }
  async function showLogin() {
    stopPolling();
    if (await tryOpen()) return showRooms();
    showOnly('loginView');
    let configured = true;
    try {
      configured = (await api('GET', '/api/host/status')).configured;
    } catch (e) {}
    $('loginTitle').textContent = configured ? '先生の画面' : 'はじめに先生用のパスワードを決める';
    $('loginHint').textContent = configured ? 'パスワードを入力してください。' : '6文字以上。次からはこのパスワードでログインします。';
    $('loginBtn').textContent = configured ? 'ログイン' : '設定してはじめる';
    $('loginPassword').autocomplete = configured ? 'current-password' : 'new-password';
    $('loginForm').dataset.mode = configured ? 'login' : 'setup';
    $('loginError').textContent = '';
    setTimeout(() => $('loginPassword').focus(), 50);
  }
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').textContent = '';
    try {
      const mode = $('loginForm').dataset.mode;
      const { token } = await api('POST', `/api/host/${mode}`, { password: $('loginPassword').value });
      store.set('mdg_host_token', token);
      $('loginPassword').value = '';
      showRooms();
    } catch (err) {
      $('loginError').textContent = err.message;
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-logout]')) return;
    store.set('mdg_host_token', null);
    store.set('mdg_host_room', null);
    showLogin();
  });

  // ------------------------------------------------------------ クラス一覧
  async function showRooms() {
    stopPolling();
    S.code = null;
    store.set('mdg_host_room', null);
    showOnly('roomsView');
    const { rooms } = await api('GET', '/api/host/rooms');
    $('roomList').innerHTML = rooms.length
      ? rooms
          .map(
            (r) => `<button class="room-card" data-room="${esc(r.code)}"><b>${esc(r.name)}</b>
            <small>${r.members}人 ・ ${r.active ? '<span class="on">● 授業中</span>' : '授業前'}</small></button>`
          )
          .join('')
      : '<p class="hint">まだクラスがありません。下で作ってください。</p>';
  }
  $('roomList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-room]');
    if (b) openRoom(b.dataset.room);
  });
  $('newRoomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const room = await api('POST', '/api/host/rooms', { name: e.target.name.value });
      e.target.reset();
      openRoom(room.code, 'roster');
    } catch (err) {
      toast(err.message, true);
    }
  });
  $('backToRooms').addEventListener('click', () => showRooms());

  // ------------------------------------------------------------ クラス画面
  async function openRoom(code, tab) {
    try {
      S.config = await api('GET', '/api/config');
    } catch (e) {}
    S.code = code;
    S.rev = -1; // はじめは必ず全部もらう（まだ何も変わっていない新しいクラスでも）
    S.room = null;
    S.selectedId = null;
    classroomKey = '';
    $('syncLog').innerHTML = '';
    store.set('mdg_host_room', code);
    showOnly('roomView');
    setTab(tab || 'class');
    renderHostWarning();
    await poll();
    startPolling();
  }

  function renderHostWarning() {
    const h = location.hostname;
    const local = !(S.config && S.config.publicUrl) && (h === 'localhost' || h === '127.0.0.1' || h === '[::1]');
    const el = $('hostWarning');
    el.hidden = !local;
    if (local) {
      el.innerHTML =
        'この画面は <b>このPCの中だけのアドレス（localhost）</b> で開いています。このままではカードと席のQRを生徒のスマホから開けません。' +
        '<b>npm run share</b> で起動して表示される https のアドレス（どのネットワークのスマホからでも開ける）か、' +
        '<b>npm start</b> のときに表示される「同じWi-Fiのスマホ」のアドレス（http://192.168.○.○:3000/host）でこの画面を開き直してから印刷してください。';
    }
  }

  // ---- タブ
  function setTab(tab) {
    S.tab = tab;
    document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === tab));
    if (tab === 'cards') renderCards();
    if (tab === 'seats') renderSeats();
    if (tab === 'roster') renderRoster();
    if (tab === 'settings') fillSettings();
  }
  document.querySelector('nav.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) setTab(b.dataset.tab);
  });

  // ------------------------------------------------------------ 同期
  function startPolling() {
    stopPolling();
    S.pollTimer = setInterval(poll, POLL_MS);
  }
  function stopPolling() {
    clearInterval(S.pollTimer);
    S.pollTimer = null;
  }
  let polling = false;
  async function poll() {
    if (!S.code || polling) return;
    polling = true;
    const code = S.code;
    try {
      const r = await api('GET', `/api/host/rooms/${encodeURIComponent(code)}/live?since=${S.rev}`);
      if (code !== S.code) return;
      S.lastOk = Date.now();
      // npm run share のアドレスは起動して少したってから決まるので、まだなら読み直す
      if (S.config && !S.config.publicUrl && Date.now() - (S.cfgAt || 0) > 5000) {
        S.cfgAt = Date.now();
        api('GET', '/api/config').then((c) => {
          if (c.publicUrl) {
            S.config = c;
            renderHostWarning();
            renderOpenPanel();
          }
        }).catch(() => {});
      }
      if (r.students) {
        const first = !S.room;
        S.room = r;
        handleEvents(r.events || [], first);
        S.rev = r.rev;
        render();
      } else {
        S.rev = r.rev;
        renderBadge();
      }
    } catch (err) {
      if (err.status === 404) {
        toast('このクラスは見つかりません', true);
        showRooms();
        return;
      }
      renderBadge(true);
    } finally {
      polling = false;
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll();
  });

  // サーバーで起きたこと（着席・開封・進化・先生のチェスト）を机に出す
  function handleEvents(events, first) {
    if (first) {
      events.slice(-12).forEach((ev) => logEvent(ev, false));
      return;
    }
    let delay = 0;
    for (const ev of events) {
      logEvent(ev, true);
      const id = ev.user;
      if (ev.type === 'seat') {
        S.syncing.add(id);
        setTimeout(() => {
          S.syncing.delete(id);
          render();
          flashDesk(id, 'appear', `着席！ ${ev.row}列目`, 1800);
        }, SYNC_MS);
        delay = SYNC_MS + 300;
      } else if (ev.type === 'open') {
        setTimeout(() => flashDesk(id, 'fed', `+${Math.round(ev.levels * 10) / 10} Lv`, 1700), delay);
        delay += 900;
      } else if (ev.type === 'evolve') {
        setTimeout(() => flashDesk(id, 'evolved', `進化！${ev.stageName}`, 2200), delay);
        delay += 600;
      } else if (ev.type === 'gift') {
        setTimeout(() => flashDesk(id, 'gifted', `🎁 ${ev.label}`, 1800), delay);
      } else if (ev.type === 'keyword') {
        setTimeout(() => flashDesk(id, 'fed', '🔑 キーワード正解', 1700), delay);
      }
    }
  }

  function eventText(ev) {
    const who = `<b>${esc(ev.name || '')}</b>`;
    switch (ev.type) {
      case 'seat': return `${who} が${ev.row}列目の席QRを読んだ → 机に着席`;
      case 'open': return `${who} がチェストを開けた → +${Math.round(ev.levels * 10) / 10} Lv（Lv${fmtLv(ev.level)}）`;
      case 'evolve': return `${who} のモンスターが <b>${esc(ev.stageName)}</b> に進化！`;
      case 'gift': return `${who} に先生からのチェスト（${esc(ev.label)}）`;
      case 'keyword': return `${who} がキーワードに正解`;
      case 'join': return `${who} がカードでログインして${ev.diet === 'berry' ? '草食（青）' : '肉食（赤）'}を選んだ`;
      case 'session-start': return ev.auto ? `生徒が席のQRを読んだので、第${ev.number}回の授業が自動ではじまった（席QRの受付開始）` : `第${ev.number}回の授業をはじめた（席QRの受付開始）`;
      case 'session-end': return `第${ev.number}回の授業をおわった`;
      default: return '';
    }
  }
  function logEvent(ev, animate) {
    const text = eventText(ev);
    if (!text) return;
    const li = document.createElement('li');
    li.innerHTML = `<time>${hms(ev.at)}</time>${text}`;
    if (!animate) li.style.animation = 'none';
    const log = $('syncLog');
    log.prepend(li);
    while (log.children.length > 40) log.lastChild.remove();
  }

  // ------------------------------------------------------------ 描画
  function render() {
    if (!S.room) return;
    $('roomName').textContent = S.room.name;
    document.title = `${S.room.name} ・ まえせきモンスター 先生の画面`;
    const list = students();
    if (S.selectedId && !byId(S.selectedId)) S.selectedId = null;
    const sess = S.room.session;

    const btn = $('sessionBtn');
    btn.textContent = sess ? '■ 授業をおわる' : '▶ 授業をはじめる';
    btn.classList.toggle('running', Boolean(sess));
    btn.classList.toggle('primary', !sess);
    $('sessionInfo').textContent = sess ? `第${sess.number}回 ・ ${hm(sess.endsAt)}まで受付` : '';
    $('blackboard').innerHTML = sess
      ? `黒板<small>第${sess.number}回の授業中 ・ 席のQRを読むと机に座ります</small>`
      : '黒板<small>生徒が席のQRを読むと、授業が自動ではじまります（「▶ 授業をはじめる」を押してもOK）</small>';
    renderBadge();

    renderClassroom(list, sess);
    renderAbsent(list, sess);

    const joined = list.filter((s) => s.joined);
    $('statStudents').textContent = list.length;
    $('statJoined').textContent = `${joined.length}/${list.length}`;
    $('statSeated').textContent = sess ? `${list.filter((s) => s.row).length}人` : '-';
    const top = joined.slice().sort((a, b) => b.level - a.level)[0];
    $('statTop').textContent = top ? `Lv${fmtLv(top.level)}` : '-';

    renderOpenPanel();
    renderGiftPanel(list);
    renderRanking(joined, sess);
    if (S.tab === 'roster' && !document.activeElement.closest('#rosterBody')) renderRoster();
  }

  function renderBadge(error) {
    const b = $('liveBadge');
    if (error) {
      b.className = 'live-badge off';
      b.textContent = 'サーバーにつながりません（再接続中…）';
      return;
    }
    const sess = S.room && S.room.session;
    b.className = 'live-badge' + (sess ? '' : ' idle');
    b.textContent = sess ? '生徒のスマホと同期中（席QR受付中）' : '同期中（授業前）';
    $('liveTime').textContent = S.lastOk ? `最終同期 ${hms(S.lastOk)}` : '';
  }

  let classroomKey = '';
  function renderClassroom(list, sess) {
    const seated = list.filter((s) => s.row).sort((a, b) => (a.seatedAt || 0) - (b.seatedAt || 0));
    const key = seated.map((s) => `${s.id}:${s.row}`).join(',');
    const root = $('classroom');
    if (key !== classroomKey || !root.children.length) {
      classroomKey = key;
      let html = '';
      for (let row = 1; row <= 5; row++) {
        const inRow = seated.filter((s) => s.row === row);
        const seats = Math.max(SEATS_PER_ROW, Math.ceil(inRow.length / SEATS_PER_ROW) * SEATS_PER_ROW);
        let desks = '';
        for (let i = 0; i < seats; i++) {
          if (i % SEATS_PER_ROW === 3) desks += '<span class="aisle"></span>';
          const s = inRow[i];
          desks += s
            ? `<div class="desk" data-desk="${esc(s.id)}"><span class="chip"></span><span class="mon-wrap"></span><div class="top"></div><div class="plate"></div></div>`
            : '<div class="desk nobody empty"><span class="mon-wrap"></span><div class="top"></div><div class="plate">-</div></div>';
        }
        const avg = S.config ? S.config.tables[row].levelAvg : '';
        html += `<div class="c-row"><div class="row-tag"><b>${row}列目</b><small>平均+${avg}Lv</small></div><div class="desks">${desks}</div></div>`;
      }
      root.innerHTML = html;
    }
    for (const s of seated) {
      const el = root.querySelector(`[data-desk="${CSS.escape(s.id)}"]`);
      if (!el) continue;
      const sync = S.syncing.has(s.id);
      el.classList.toggle('seated', !sync);
      el.classList.toggle('empty', false);
      el.classList.toggle('syncing', sync);
      el.classList.toggle('is-selected', s.id === S.selectedId);
      if (sync) el.querySelector('.chip').textContent = '📱 同期中…';
      else if (el.querySelector('.chip').textContent === '📱 同期中…') el.querySelector('.chip').textContent = '';
      const look = `${s.stage}:${s.diet}`;
      if (el.dataset.look !== look) {
        el.dataset.look = look;
        el.querySelector('.mon-wrap').innerHTML = monImg(s);
      }
      const plate = `${esc(s.name)}<em>Lv${fmtLv(s.level)}</em>`;
      const pl = el.querySelector('.plate');
      if (pl.innerHTML !== plate) pl.innerHTML = plate;
      el.title = `${s.name}（${monLabel(s)}）`;
    }
  }

  function renderAbsent(list, sess) {
    const absent = list.filter((s) => !s.row);
    $('absentCount').textContent = sess ? `${absent.length}人` : '';
    $('absentList').innerHTML = !list.length
      ? '<p class="hint">名簿に生徒がいません。「名簿」から追加してください。</p>'
      : !absent.length
        ? '<span class="done">全員着席！</span>'
        : absent
            .map(
              (s) =>
                `<button class="pill ${s.joined ? '' : 'nophone'} ${s.id === S.selectedId ? 'is-selected' : ''}" data-select="${esc(s.id)}" title="${s.joined ? '' : 'まだカードでログインしていません'}">${s.no}. ${esc(s.name)}${s.joined ? '' : ' 📵'}</button>`
            )
            .join('');
  }

  function flashDesk(id, cls, text, ms) {
    const el = document.querySelector(`[data-desk="${CSS.escape(id)}"]`);
    if (!el) return;
    el.classList.remove('appear', 'fed', 'evolved', 'gifted');
    void el.offsetWidth;
    el.classList.add(cls);
    el.querySelector('.chip').textContent = text;
    clearTimeout(el._flash);
    el._flash = setTimeout(() => {
      el.classList.remove(cls);
      el.querySelector('.chip').textContent = '';
    }, ms || 1800);
  }

  // ---- 選ぶ・先生のチェスト
  function select(id) {
    S.selectedId = id;
    render();
  }
  document.addEventListener('click', (e) => {
    const d = e.target.closest('[data-desk],[data-select]');
    if (d && $('roomView').contains(d)) select(d.dataset.desk || d.dataset.select);
  });
  $('studentSelect').addEventListener('change', (e) => select(e.target.value || null));

  function renderOpenPanel() {
    const url = baseUrl() + '/';
    if ($('openUrl').textContent === url) return;
    $('openUrl').textContent = url;
    $('openUrlLink').href = url;
    $('openQr').innerHTML = qrSvg(url);
    const h = new URL(url).hostname;
    const local = h === 'localhost' || h === '127.0.0.1';
    $('openUrlNote').textContent = local
      ? 'このURLはこのPCの中だけで開けます。スマホから開くには npm run share で起動してください。'
      : h.endsWith('trycloudflare.com')
        ? 'npm run share のアドレスです。どのネットワークのスマホからでも開けます（起動するたびに変わります）。'
        : '';
  }
  $('copyOpenUrl').addEventListener('click', () => copyText(baseUrl() + '/'));

  function renderGiftPanel(list) {
    const sel = $('studentSelect');
    const opts = '<option value="">生徒を選ぶ…</option>' + list.map((s) => `<option value="${esc(s.id)}">${s.no}. ${esc(s.name)}${s.row ? `（${s.row}列目）` : ''}</option>`).join('');
    if (sel.dataset.opts !== opts) {
      sel.innerHTML = opts;
      sel.dataset.opts = opts;
    }
    sel.value = S.selectedId || '';
    const s = byId(S.selectedId);
    $('selectedMon').innerHTML = s ? monImg(s) : '';
    $('selectedName').innerHTML = s ? `${esc(s.name)}<small>${esc(monLabel(s))}${s.diet ? ` ・ Lv${fmtLv(s.level)}` : ''}</small>` : '机をタップして生徒を選ぶ';
    const gifts = (S.config && S.config.gifts) || {};
    const html = Object.entries(gifts)
      .map(([k, g]) => {
        const avg = S.config.tables[g.tier === 0 ? 'keyword' : g.tier].levelAvg;
        return `<button class="${k === 'great' ? 'great' : 'good'}" data-gift="${k}" ${s ? '' : 'disabled'}>🎁 ${esc(g.label)}<span class="sub">平均 +${avg} Lv のチェスト</span></button>`;
      })
      .join('');
    if ($('giftButtons').innerHTML !== html) $('giftButtons').innerHTML = html;
  }
  $('giftButtons').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-gift]');
    const s = byId(S.selectedId);
    if (!b || !s) return;
    b.disabled = true;
    try {
      await api('POST', `/api/host/rooms/${S.code}/students/${encodeURIComponent(s.id)}/gift`, { kind: b.dataset.gift });
      toast(`${s.name}さんにチェストを送りました`);
      poll();
    } catch (err) {
      toast(err.message, true);
    } finally {
      b.disabled = false;
    }
  });

  function renderRanking(joined, sess) {
    const sorted = joined.slice().sort((a, b) => b.level - a.level || a.no - b.no);
    let rank = 0;
    let prev = null;
    $('rankingBody').innerHTML = sorted.length
      ? sorted
          .map((s, i) => {
            if (s.level !== prev) rank = i + 1;
            prev = s.level;
            return `<tr class="clickable ${s.id === S.selectedId ? 'is-selected' : ''}" data-select="${esc(s.id)}">
              <td class="rank">${rank}</td><td>${esc(s.name)}</td>
              <td><span class="thumb">${monImg(s)}</span> ${esc(s.stageName)}</td>
              <td class="num">${fmtLv(s.level)}</td><td>${s.row ? `${s.row}列目` : sess ? '-' : ''}</td></tr>`;
          })
          .join('')
      : '<tr><td colspan="5" class="hint">まだ誰もログインしていません。QRカードを配って読んでもらいましょう。</td></tr>';
  }

  // ------------------------------------------------------------ 授業
  $('sessionBtn').addEventListener('click', async () => {
    if (!S.room) return;
    const running = Boolean(S.room.session);
    if (running && !confirm('授業をおわりますか？（席のQRが使えなくなります）')) return;
    try {
      if (running) await api('POST', `/api/host/rooms/${S.code}/session/end`);
      else
        await api('POST', `/api/host/rooms/${S.code}/session/start`, {
          minutes: Number(store.get('mdg_host_minutes')) || 120,
          keyword: store.get('mdg_host_keyword:' + S.code) || '',
        });
      toast(running ? '授業をおわりました' : '授業をはじめました。席のQRが使えます');
      await poll();
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ------------------------------------------------------------ 名簿
  // 生徒ごとの「生徒の画面のURL」（カードのQRと同じ中身）
  let cardUrls = {};
  let cardUrlsKey = '';
  async function loadCardUrls() {
    const key = S.code + ':' + students().map((s) => s.id).join(',') + ':' + S.rev;
    if (key === cardUrlsKey) return;
    cardUrlsKey = key;
    try {
      const d = await api('GET', `/api/host/rooms/${S.code}/cards`);
      cardUrls = Object.fromEntries(d.cards.map((c) => [c.id, c.url]));
    } catch (e) {}
  }
  function renderRoster() {
    if (!students().every((s) => cardUrls[s.id])) {
      loadCardUrls().then(() => {
        if (S.tab === 'roster' && students().every((s) => cardUrls[s.id])) renderRoster();
      });
    }
    const list = students();
    $('rosterBody').innerHTML = list.length
      ? list
          .map(
            (s) => `<tr data-id="${esc(s.id)}">
            <td class="no"><input type="number" min="1" max="999" value="${s.no}" data-field="no" aria-label="番号"></td>
            <td><input value="${esc(s.name)}" maxlength="16" data-field="name" aria-label="名前"></td>
            <td><span class="thumb">${monImg(s)}</span> ${s.diet ? esc(R.DIETS[s.diet].name) : '-'}</td>
            <td class="num">${s.diet ? fmtLv(s.level) : '-'}</td>
            <td>${s.joined ? '<span class="badge-ok">✓ 済み</span>' : '<span class="badge-no">まだ</span>'}</td>
            <td class="urls">${cardUrls[s.id] ? `<button class="small" data-copy="${esc(cardUrls[s.id])}">コピー</button><a href="${esc(cardUrls[s.id])}" target="_blank" rel="noopener"><button class="small" type="button">開く</button></a>` : ''}</td>
            <td class="actions"><button class="small" data-reissue>カード再発行</button><button class="small bad" data-delete>削除</button></td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="7" class="hint">まだ生徒がいません。下の欄から追加してください。</td></tr>';
  }
  $('rosterBody').addEventListener('change', async (e) => {
    const input = e.target.closest('[data-field]');
    if (!input) return;
    const id = input.closest('tr').dataset.id;
    const body = { [input.dataset.field]: input.dataset.field === 'no' ? Number(input.value) : input.value };
    try {
      await api('PATCH', `/api/host/rooms/${S.code}/students/${encodeURIComponent(id)}`, body);
      toast('保存しました');
      poll();
    } catch (err) {
      toast(err.message, true);
      renderRoster();
    }
  });
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('URLをコピーしました');
    } catch (e) {
      window.prompt('このURLをコピーしてください', text);
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) copyText(b.dataset.copy);
  });
  $('rosterBody').addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const s = byId(tr.dataset.id);
    if (!s) return;
    if (e.target.closest('[data-reissue]')) {
      if (!confirm(`${s.name}さんのカードを再発行しますか？\n古いカードと、そのカードでログインしていたスマホは使えなくなります（モンスターと記録はそのまま）。`)) return;
      try {
        await api('POST', `/api/host/rooms/${S.code}/students/${encodeURIComponent(s.id)}/reissue`);
        await poll();
        $('cardWho').dataset.want = s.id;
        setTab('cards');
        toast(`${s.name}さんの新しいカードです。印刷してください`);
      } catch (err) {
        toast(err.message, true);
      }
    } else if (e.target.closest('[data-delete]')) {
      if (!confirm(`${s.name}さんを名簿から削除しますか？（モンスターと記録も消えます）`)) return;
      try {
        await api('DELETE', `/api/host/rooms/${S.code}/students/${encodeURIComponent(s.id)}`);
        await poll();
        renderRoster();
      } catch (err) {
        toast(err.message, true);
      }
    }
  });
  $('addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const names = e.target.names.value.split(/\r?\n/).map((n) => n.trim()).filter(Boolean);
    if (!names.length) return;
    try {
      await api('POST', `/api/host/rooms/${S.code}/students`, { names });
      e.target.reset();
      $('addResult').textContent = `${names.length}人を追加しました。「QRカード」タブから印刷できます。`;
      await poll();
      renderRoster();
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ------------------------------------------------------------ QR（SVG）
  function qrSvg(text) {
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const q = 4;
    const size = n + q * 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q},${r + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }
  function nameSize(name) {
    const len = [...name].length;
    return len <= 4 ? 8 : len <= 6 ? 6.5 : len <= 9 ? 5 : 4;
  }

  // ------------------------------------------------------------ QRカード
  let cardData = null;
  async function renderCards() {
    try {
      cardData = await api('GET', `/api/host/rooms/${S.code}/cards`);
    } catch (err) {
      toast(err.message, true);
      return;
    }
    const who = $('cardWho');
    const want = who.dataset.want || who.value;
    delete who.dataset.want;
    who.innerHTML = '<option value="all">全員</option>' + cardData.cards.map((c) => `<option value="${esc(c.id)}">${c.no}. ${esc(c.name)} だけ</option>`).join('');
    who.value = [...who.options].some((o) => o.value === want) ? want : 'all';
    drawCards();
  }
  function drawCards() {
    if (!cardData) return;
    const who = $('cardWho').value;
    const list = who === 'all' ? cardData.cards : cardData.cards.filter((c) => c.id === who);
    const sheets = [];
    for (let i = 0; i < list.length; i += 8) {
      const cards = list.slice(i, i + 8).map(
        (c) => `<div class="card">
          <div class="stripe"></div>
          <div class="qr">${qrSvg(c.url)}</div>
          <div class="info">
            <div class="cls">${esc(cardData.room.name)}</div>
            <div class="no">No.${c.no}</div>
            <div class="name" style="font-size:${nameSize(c.name)}mm">${esc(c.name)}</div>
            <div class="how">📱 スマホのカメラで<br>読みとってね</div>
          </div>
          <div class="foot">まえせきモンスター ・ なくしたら先生に言ってね</div>
        </div>`
      );
      while (cards.length < 8) cards.push('<div class="card" style="outline-color:#eef0f3"></div>');
      sheets.push(`<div class="sheet">${cards.join('')}</div>`);
    }
    $('sheets').innerHTML = sheets.join('') || '<p class="panel">名簿に生徒がいません。「名簿」から追加してください。</p>';
    $('cardSummary').textContent = `${list.length}人分 ・ B5 ${sheets.length}枚`;
  }
  $('cardWho').addEventListener('change', drawCards);

  function printWith(cls) {
    document.body.classList.add(cls);
    const done = () => {
      document.body.classList.remove(cls);
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1000);
  }
  $('printCards').addEventListener('click', () => printWith('print-cards'));

  // ------------------------------------------------------------ 席のQR
  // 列ごとの報酬（企画のmd：前の列ほど、えさの数が多く、Lサイズが出やすい）
  function odds(row) {
    const t = S.config && S.config.tables && S.config.tables[row];
    if (!t) return '';
    return `<p class="seat-odds">えさ（肉・きのみ）の数 平均 <b>${t.countAvg}個</b>（1〜10個） ・ Lサイズ <b>${t.size.L}%</b> ・ 1回で平均 <b>+${t.levelAvg} Lv</b></p>`;
  }
  function renderSeats() {
    if (!S.room) return;
    const url = (t) => `${baseUrl()}/?c=${t}`;
    $('seatQrs').innerHTML = [1, 2, 3, 4, 5]
      .map(
        (row) => `<div class="seat-page ${row === 1 ? 'front' : ''}">
          <h3>${row}列目${row === 1 ? '（最前列）' : ''}</h3>
          <div class="qr">${qrSvg(url(S.room.rowTokens[row]))}</div>
          <p>${esc(S.room.name)}</p>
          <p>授業中にスマホのカメラで読みとると、${row}列目のチェストが届くよ</p>
          ${odds(row)}
          <p class="seat-first">はじめての人は、読みとったあと名前を入れてね（次からは読むだけ）</p>
        </div>`
      )
      .join('');
    // 印刷用：B5を6分割。1枚＝1列ぶん（机6つに1つずつ貼る）
    $('seatSheets').innerHTML = [1, 2, 3, 4, 5]
      .map((row) => {
        const qr = qrSvg(url(S.room.rowTokens[row]));
        const t = S.config && S.config.tables && S.config.tables[row];
        const cell = `<div class="seat-cell ${row === 1 ? 'front' : ''}">
            <div class="row">${row}列目${row === 1 ? '<small>（最前列）</small>' : ''}</div>
            <div class="qr">${qr}</div>
            <div class="cls">${esc(S.room.name)}</div>
            ${t ? `<div class="odds">えさ 平均${t.countAvg}個 ・ Lサイズ ${t.size.L}% ・ 平均 +${t.levelAvg}Lv</div>` : ''}
            <div class="how">スマホのカメラで読みとってね（はじめては名前を入れる）</div>
          </div>`;
        return `<div class="seat-sheet">${cell.repeat(6)}</div>`;
      })
      .join('');
  }
  $('printSeats').addEventListener('click', () => printWith('print-seats'));
  $('regenSeats').addEventListener('click', async () => {
    if (!confirm('席のQRを作り直しますか？ いま貼ってある席QRは使えなくなります。')) return;
    try {
      await api('POST', `/api/host/rooms/${S.code}/regenerate`);
      await poll();
      renderSeats();
      toast('席のQRを作り直しました。印刷して貼り替えてください');
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ------------------------------------------------------------ 設定
  function fillSettings() {
    if (!S.room) return;
    $('renameForm').name.value = S.room.name;
    $('minutesForm').minutes.value = Number(store.get('mdg_host_minutes')) || 120;
    $('keywordForm').keyword.value = (S.room.session && S.room.session.keyword) || store.get('mdg_host_keyword:' + S.code) || '';
  }
  $('keywordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kw = e.target.keyword.value.trim();
    store.set('mdg_host_keyword:' + S.code, kw || null);
    try {
      if (S.room.session) await api('POST', `/api/host/rooms/${S.code}/keyword`, { keyword: kw });
      toast(S.room.session ? 'キーワードを保存しました' : '次に授業をはじめたときに使います');
    } catch (err) {
      toast(err.message, true);
    }
  });
  $('minutesForm').addEventListener('change', (e) => {
    const m = Math.max(10, Math.min(300, Number(e.target.value) || 120));
    store.set('mdg_host_minutes', String(m));
    toast(`受付時間を${m}分にしました`);
  });
  $('renameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('PATCH', `/api/host/rooms/${S.code}`, { name: e.target.name.value });
      await poll();
      toast('クラスの名前を保存しました');
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ------------------------------------------------------------ カードを読む（スマホを忘れた子）
  let stopScanner = null;
  let scanBusy = false;
  function openScanner() {
    if (!S.room) return;
    if (!S.room.session) {
      toast('先に「授業をはじめる」を押してください', true);
      return;
    }
    $('scannerModal').classList.add('open');
    $('rowPick').hidden = true;
    $('scanStatus').textContent = 'カメラにカードのQRコードを向けてください';
    scanBusy = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('scanStatus').textContent = 'この端末ではカメラが使えません';
      return;
    }
    window.MonsterScanner.start($('video'), onScan, () => {
      $('scanStatus').textContent = 'カメラを使えませんでした（カメラの許可を確認してください）';
    }).then((stop) => {
      if ($('scannerModal').classList.contains('open')) stopScanner = stop;
      else stop();
    });
  }
  function closeScanner() {
    $('scannerModal').classList.remove('open');
    if (stopScanner) stopScanner();
    stopScanner = null;
  }
  $('openScanner').addEventListener('click', openScanner);
  $('closeScanner').addEventListener('click', closeScanner);

  async function onScan(text) {
    if (scanBusy) return;
    let card = null;
    try {
      card = new URL(text).searchParams.get('card');
    } catch (e) {}
    if (!card) {
      $('scanStatus').textContent = 'これは生徒のカードではないみたいです';
      return;
    }
    scanBusy = true;
    try {
      const info = await api('POST', '/api/card-check', { card });
      $('scanStatus').textContent = `${info.name}さんのカードです。何列目に座っていますか？`;
      $('rowPick').innerHTML = [1, 2, 3, 4, 5].map((r) => `<button data-row="${r}" class="${r === 1 ? 'primary' : ''}">${r}列目</button>`).join('') + '<button data-row="0" style="grid-column:1/-1">やめる</button>';
      $('rowPick').hidden = false;
      $('rowPick').onclick = async (e) => {
        const b = e.target.closest('[data-row]');
        if (!b) return;
        const row = Number(b.dataset.row);
        $('rowPick').hidden = true;
        if (row) {
          try {
            await api('POST', `/api/host/rooms/${S.code}/checkin`, { card, row });
            toast(`${info.name}さんを${row}列目に座らせました`);
            poll();
          } catch (err) {
            toast(err.message, true);
          }
        }
        $('scanStatus').textContent = 'つぎのカードを向けてください';
        setTimeout(() => (scanBusy = false), 800);
      };
    } catch (err) {
      $('scanStatus').textContent = err.message;
      setTimeout(() => (scanBusy = false), 1200);
    }
  }

  // ------------------------------------------------------------ はじまり
  async function boot() {
    try {
      S.config = await api('GET', '/api/config');
    } catch (e) {
      document.body.innerHTML = '<p class="panel" style="margin:20px">サーバーにつながりません。サーバーが起動しているか確認してください。</p>';
      return;
    }
    if (!store.get('mdg_host_token')) return showLogin();
    try {
      const st = await api('GET', '/api/host/status');
      if (st.open) document.body.classList.add('host-open');
      if (!st.loggedIn) return showLogin();
    } catch (e) {
      return showLogin();
    }
    const last = store.get('mdg_host_room');
    if (last) {
      try {
        await openRoom(last);
        return;
      } catch (e) {}
    }
    showRooms();
  }

  window.MonsterHost = { poll, flashDesk, state: S };
  boot();
})();
