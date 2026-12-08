// 生徒の画面の「先生の画面へ」：先生の画面（付属）を上に重ねて開く
(function () {
  'use strict';
  let layer = null;
  function open() {
    // 先生の画面はクラスの教室から開く
    try {
      localStorage.setItem('mdg_host_token', window.__demo.hostToken);
      localStorage.setItem('mdg_host_room', 'YBN2534');
    } catch (e) {}
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'host-layer';
      layer.innerHTML = '<div class="host-bar"><b>先生の画面（試作版）</b><button type="button">✕ 生徒の画面にもどる</button></div><iframe title="先生の画面"></iframe>';
      layer.querySelector('button').addEventListener('click', () => {
        layer.hidden = true;
        if (window.__playClassmates) window.__playClassmates.stop();
      });
      document.body.appendChild(layer);
      layer.querySelector('iframe').srcdoc = window.HOST_HTML;
    }
    layer.hidden = false;
    // クラスメイトが席について育っていく
    if (window.__playClassmates) window.__playClassmates.play().catch(() => {});
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#openHost, [data-open-host]')) open();
  });
})();
