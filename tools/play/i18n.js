// QRなし版（--free）：英語で遊べるようにする。
// ゲームの中身は日本語のまま動かし、画面に出る文字だけをこの表で英語に置きかえる（生徒の画面）。
// 言語は最初の画面の「日本語 / English」でえらぶ（スマホが覚える）。はじめはスマホの言語に合わせる。
(function () {
  'use strict';
  const KEY = 'mdg_free_lang';
  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch (e) {}
  const lang = saved === 'en' || saved === 'ja' ? saved : /^ja\b/i.test(navigator.language || 'ja') ? 'ja' : 'en';
  window.__lang = lang;

  window.__setLang = function (next) {
    try {
      localStorage.setItem(KEY, next);
    } catch (e) {}
    location.reload();
  };

  // 言語えらび（最初の画面と設定）
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (b && b.dataset.lang !== lang) window.__setLang(b.dataset.lang);
  });
  function markLang() {
    document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  }
  document.addEventListener('DOMContentLoaded', markLang);

  if (lang !== 'en') return;
  document.documentElement.lang = 'en';

  const STAGE = { たまご: 'Egg', うまれたて: 'Hatchling', ベビー: 'Baby', ジュニア: 'Junior', おとな: 'Adult', さいしゅう形態: 'Final Form' };
  const DIET = { 肉食けい: 'Carnivore', 草食けい: 'Herbivore' };
  const FOOD = { 肉: 'meat', きのみ: 'berries' };
  const row = (n) => (n === '1' ? 'Row 1' : 'Row ' + n);

  const EXACT = {
    // 最初の画面
    まえせきモンスター: 'Maeseki Monster',
    まえせき: 'Maeseki',
    モンスター: 'Monster',
    '前の席に座るほど、モンスターが大きく育つ！': 'The closer to the front you sit, the bigger your monster grows!',
    'QRコードはいりません。': 'No QR code needed. ',
    'ボタンを押して名前を入れるだけで、モンスターが Lv100 まで育ちます。': 'Just tap the button and enter your name — your monster grows all the way to Lv100.',
    '🥚 はじめる': '🥚 Start',
    '体験版です。記録はこのスマホの中だけに残ります。': 'This is a trial version. Your progress is saved only on this phone.',
    'スマホが名前を覚えるので、次からはひらくだけ。スマホを変えたときも、同じ名前を入れればつづきから遊べます。':
      'Your phone remembers your name, so next time just open the page. On a different phone, enter the same name to pick up where you left off.',
    '先生の画面へ（試作版）': "Teacher's screen (prototype)",
    // 名前
    あなたの名前を入れてね: 'Enter your name',
    'はじめての時だけ。このスマホが覚えるので、次からはボタンを押すだけでOK。': 'Only the first time. This phone will remember you, so next time just tap the button.',
    つぎへ: 'Next',
    やめる: 'Cancel',
    '例：さくら': 'e.g. Sakura',
    さん: '',
    'ですね？': 'Is that you?',
    '自分の名前かどうか、たしかめてね。': 'Check that this is your name.',
    'はい、わたしです': "Yes, that's me",
    ちがう: 'No',
    // モンスターをえらぶ
    'どっちのモンスターを育てる？': 'Which monster will you raise?',
    '食べるえさが変わります。育ちやすさは同じです。': 'They eat different food but grow at the same speed. ',
    'あとから変えられません。': "You can't change this later.",
    肉食けい: 'Carnivore',
    '赤いモンスター・肉を食べる': 'Red monster · eats meat',
    草食けい: 'Herbivore',
    '青いモンスター・きのみを食べる': 'Blue monster · eats berries',
    このモンスターにする: 'Choose this monster',
    // ホーム
    ランキング: 'Ranking',
    先生: 'Teacher',
    '先生の画面へ': "Teacher's screen",
    あなたのモンスター: 'Your monster',
    '🍖 えさをもらう': '🍖 Get food',
    キーワードを入力: 'Enter keyword',
    '前の席ほどおトク？ 報酬のしくみ': 'Does sitting in front pay off? How rewards work',
    'MAXレベル！ さいこうの姿だ！': 'MAX level! This is its ultimate form!',
    設定: 'Settings',
    名前: 'Name',
    クラス: 'Class',
    ログアウト: 'Log out',
    閉じる: 'Close',
    言語: 'Language',
    // インBOX
    インBOX: 'Inbox',
    '「えさをもらう」を押したときや、先生からほめられたときに、ここにチェストが届きます。':
      'Chests arrive here when you tap “Get food” or when your teacher praises you.',
    'チェストはまだ届いていません。': 'No chests yet.',
    'ホームの「えさをもらう」を押してね！': 'Tap “Get food” on the home screen!',
    受け取る: 'Open',
    'よみこみ中…': 'Loading…',
    // 報酬のしくみ
    列ごとの報酬: 'Rewards by row',
    '1列目（いちばん前）ほど、えさの': 'The closer to Row 1 (the front), the ',
    個数が多く: 'more food you get',
    Lサイズ: 'Size L',
    '、': ', and ',
    'が出やすい！': ' appears more often!',
    キーワード: 'Keyword',
    // キーワード
    授業のキーワード: 'Class keyword',
    '先生が授業中に言ったキーワードを入れると、小さなチェストがもらえます。': 'Enter the keyword your teacher said in class to get a small chest.',
    送る: 'Send',
    '正解！ インBOXにチェストが届いた！': 'Correct! A chest arrived in your Inbox!',
    // チェスト
    'タップして開けよう！': 'Tap to open!',
    'パカッ！': 'Pop!',
    つぎのチェスト: 'Next chest',
    'モンスターにあげる ▶': 'Feed your monster ▶',
    'ホームにもどって、モンスターが育つよ！': 'Back home, your monster will grow!',
    チェストを開ける: 'Open chest',
    あける: 'Open',
    インBOXへ: 'To Inbox',
    'キーワードのチェスト': 'Keyword chest',
    // 進化
    '…おや？': 'Huh…?',
    '…おや？ ようすが…！': "Huh…? Something's happening…!",
    'つぎへ ▶': 'Next ▶',
    'やったね！': 'You did it!',
    '進化した！': 'It evolved!',
    // カメラ（この版では使わない）
    QRコードを読む: 'Scan QR code',
    QRコードを四角の中にうつしてね: 'Fit the QR code inside the square',
    // 通信・エラー
    通信エラーが起きました: 'A connection error occurred',
    名前を入れてね: 'Please enter your name',
    名前を入力してください: 'Please enter your name',
    名前は20文字までにしてね: 'Names can be up to 20 characters',
    名前は16文字までです: 'Names can be up to 16 characters',
    草食か肉食をえらんでね: 'Choose Herbivore or Carnivore',
    モンスターはもう決まっています: 'Your monster is already chosen',
    さきにモンスターをえらんでね: 'Choose your monster first',
    チェストが見つかりません: 'Chest not found',
    このチェストはもう開けています: 'This chest is already open',
    いまはキーワードを受け付けていません: 'Keywords are not being accepted right now',
    この授業のキーワードはもう入力ずみです: "You've already entered this class's keyword",
    'キーワードがちがうみたい…': "That keyword doesn't seem right…",
    'ログアウトしますか？（同じ名前を入れれば、またつづきから遊べます）': 'Log out? (Enter the same name to continue playing later.)',
    // 絵の代わりの文字
    肉: 'Meat',
    きのみ: 'Berries',
  };
  // 先生の画面を開くと出てくるクラスメイト（tools/play/classmates.js）の名前
  const CLASSMATES = { さくら: 'Sakura', ゆうと: 'Yuto', そうた: 'Sota', はると: 'Haruto', めい: 'Mei', みお: 'Mio', あおい: 'Aoi', かいと: 'Kaito', れん: 'Ren', りく: 'Riku', ひな: 'Hina', こはる: 'Koharu' };
  Object.assign(EXACT, STAGE, DIET, CLASSMATES);

  const tr = (s) => translate(s);
  const PATTERNS = [
    [/^(\d)列目$/, (m, n) => row(n)],
    [/^1列目（最前列）$/, () => 'Row 1 (front)'],
    [/^(\d)列目のチェスト$/, (m, n) => row(n) + ' chest'],
    [/^1列目（最前列）のチェスト$/, () => 'Row 1 (front) chest'],
    [/^(.+)のチェスト$/, (m, a) => tr(a) + ' chest'],
    [/^先生からのチェスト（(.+)）$/, (m, g) => 'Chest from your teacher (' + ({ '参加・発言': 'participation', すばらしい: 'great work', ごほうび: 'reward' }[g] || g) + ')'],
    [/^(.+)がインBOXに届いた！$/, (m, a) => tr(a) + ' arrived in your Inbox!'],
    [/^(.+)さんのモンスターのたまごが届いた！$/, (m, n) => n + "'s monster egg has arrived!"],
    [/^おかえり、(.+)さん！$/, (m, n) => 'Welcome back, ' + n + '!'],
    [/^(肉食けい|草食けい)・(.+)$/, (m, d, s) => DIET[d] + ' · ' + (STAGE[s] || s)],
    [/^(肉食けい|草食けい)（(赤|青)・(肉|きのみ)を食べる）$/, (m, d, c) => DIET[d] + (c === '赤' ? ' (red · eats meat)' : ' (blue · eats berries)')],
    [/^つぎの進化まで あと ([\d.]+) Lv$/, (m, n) => n + ' Lv to next evolution'],
    [/^MAXまで あと ([\d.]+) Lv$/, (m, n) => n + ' Lv to MAX'],
    [/^([SML])サイズの(肉|きのみ) ×(\d+)$/, (m, z, f, n) => 'Size ' + z + ' ' + FOOD[f] + ' ×' + n],
    [/^([SML])サイズ$/, (m, z) => 'Size ' + z],
    [/^進化 (\d+) \/ (\d+)$/, (m, a, b) => 'Evolution ' + a + ' / ' + b],
    [/^「(.+)」になった！$/, (m, s) => 'It became “' + (STAGE[s] || s) + '”!'],
    [/^(.+) にとどいた$/, (m, t) => 'arrived ' + t],
    [/^(.*)（あなた）$/, (m, n) => n + ' (you)'],
    [/^ルーム：(.+)（(.+)）・(\d+)人$/, (m, r, c, n) => 'Room: ' + r + ' (' + c + ') · ' + n + ' players'],
    [/^(.+) ・ (\d)列目の席$/, (m, r, n) => r + ' · ' + row(n) + ' seat'],
    [/^(.+)さん・(.+)$/, (m, n, r) => n + ' · ' + r],
    [/^平均 \+([\d.]+) Lv$/, (m, n) => 'avg +' + n + ' Lv'],
    [/^Lサイズ (\d+)%・Mサイズ (\d+)%・平均 ([\d.]+)個（6個以上 (\d+)%）$/, (m, l, mm, a, b) => 'Size L ' + l + '% · Size M ' + mm + '% · avg ' + a + ' items (6+ items ' + b + '%)'],
    [/^Sサイズのみ・1〜(\d+)個$/, (m, n) => 'Size S only · 1–' + n + ' items'],
    [/^えさ1個あたり：S ＋([\d.]+) Lv ／ M ＋([\d.]+) Lv ／ L ＋([\d.]+) Lv。20レベルごとに進化！$/, (m, s, mm, l) => 'Per food item: S +' + s + ' Lv / M +' + mm + ' Lv / L +' + l + ' Lv. Evolves every 20 levels!'],
    [/^(.+)さん$/, (m, n) => n],
  ];

  const ROOM_JA = '感性情報とメディアインタラクション演習';
  const ROOM_EN = 'Kansei Information & Media Interaction Practicum';
  function translate(s) {
    const o = String(s).trim();
    if (!o) return s;
    const t = o.split(ROOM_JA).join(ROOM_EN);
    let out = t === o ? null : t;
    if (Object.prototype.hasOwnProperty.call(EXACT, t)) out = EXACT[t];
    else
      for (const [re, f] of PATTERNS) {
        const m = t.match(re);
        if (m) {
          out = f(...m);
          break;
        }
      }
    return out == null ? s : String(s).replace(o, () => out);
  }
  window.__tr = translate;

  const ATTRS = ['placeholder', 'aria-label', 'alt', 'title'];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };
  function fixText(node) {
    if (node.parentNode && SKIP[node.parentNode.nodeName]) return;
    if (node.parentNode && node.parentNode.closest && node.parentNode.closest('[data-no-tr]')) return;
    const v = node.nodeValue;
    const n = translate(v);
    if (n !== v) node.nodeValue = n;
  }
  function fixAttrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) {
        const n = translate(v);
        if (n !== v) el.setAttribute(a, n);
      }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return fixText(root);
    if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
    fixAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) fixText(n);
      else fixAttrs(n);
    }
  }

  const rawConfirm = window.confirm.bind(window);
  window.confirm = (msg) => rawConfirm(translate(msg));
  const rawAlert = window.alert.bind(window);
  window.alert = (msg) => rawAlert(translate(msg));

  function start() {
    document.title = 'Maeseki Monster';
    walk(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') fixText(m.target);
        else if (m.type === 'attributes') fixAttrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
