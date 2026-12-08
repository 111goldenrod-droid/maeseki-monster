// チェスト・えさの絵と、SVGのアイコン
(function () {
  const CHEST_TIERS = {
    1: { body: '#f5b301', dark: '#a86a00', band: '#fff0a0', gem: '#ff3b30', label: '1列目' },
    2: { body: '#b8c5d6', dark: '#62738b', band: '#f1f5fa', gem: '#3b82f6', label: '2列目' },
    3: { body: '#d48a4c', dark: '#874a1d', band: '#f6cc9e', gem: '#16a34a', label: '3列目' },
    4: { body: '#9c6b3f', dark: '#5a391c', band: '#c79f73', gem: '#a16207', label: '4列目' },
    5: { body: '#8c7d6e', dark: '#54493f', band: '#b4a697', gem: '#78716c', label: '5列目' },
    0: { body: '#6db368', dark: '#3a7837', band: '#cdeec9', gem: '#facc15', label: 'キーワード' },
  };

  // 絵の場所。1ファイル版（デモ・QR版）では window.ART_IMG に埋めこんだ絵を使う
  function src(key) {
    return (window.ART_IMG && window.ART_IMG[key]) || `/img/${key}.webp`;
  }

  // チェスト：1〜5列目はそれぞれの絵。キーワード・先生からのチェスト（0）は赤と金の絵
  function chest(row) {
    const n = row >= 1 && row <= 5 ? row : row === 0 ? 3 : 5;
    const t = CHEST_TIERS[row] || CHEST_TIERS[5];
    return `<img class="chest-img" src="${src('chest/row' + n)}" alt="${t.label}のチェスト" draggable="false">`;
  }

  function berry(size = 'M') {
    return `<img class="food-svg" src="${src('food/berry-' + size)}" alt="きのみ" draggable="false">`;
  }

  function meat(size = 'M') {
    return `<img class="food-svg" src="${src('food/meat-' + size)}" alt="肉" draggable="false">`;
  }

  function food(kind, size) {
    return `<span class="food food-${size}">${kind === 'meat' ? meat(size) : berry(size)}<b>${size}</b></span>`;
  }

  const ICONS = {
    trophy:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v4a5 5 0 0 1-10 0V4Z" fill="currentColor"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" stroke="currentColor" stroke-width="2" fill="none"/><path d="M10 13h4v3h-4zM8 18h8v2H8z" fill="currentColor"/></svg>',
    gear:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8.4-2.6ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/></svg>',
    inbox:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 10h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Zm0-1V8c0-3 3-5 8-5s8 2 8 5v1H4Z"/><rect x="10" y="11" width="4" height="5" rx="1" fill="#fff"/></svg>',
    key:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="12" r="4.5" stroke="currentColor" stroke-width="2.5" fill="none"/><path d="M12.5 12H21M18 12v3M21 12v2.5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  };

  window.Art = { chest, food, berry, meat, src, ICONS, CHEST_TIERS };
})();
