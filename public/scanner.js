/*
 * カメラでQRを読む。対応ブラウザでは標準の BarcodeDetector、
 * 無いブラウザ（iPadのSafariなど）では同梱の jsQR を使う。
 */
(function (root) {
  'use strict';

  async function start(video, onCode, onError) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      onError(e);
      return () => {};
    }
    video.srcObject = stream;
    await video.play().catch(() => {});

    let detector = null;
    if ('BarcodeDetector' in root) {
      try {
        const formats = await root.BarcodeDetector.getSupportedFormats();
        if (formats.includes('qr_code')) detector = new root.BarcodeDetector({ formats: ['qr_code'] });
      } catch (e) {
        detector = null;
      }
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let running = true;

    async function tick() {
      if (!running) return;
      if (video.readyState >= 2) {
        try {
          let text = null;
          if (detector) {
            const codes = await detector.detect(video);
            if (codes.length) text = codes[0].rawValue;
          } else if (root.jsQR) {
            const w = video.videoWidth;
            const h = video.videoHeight;
            if (w && h) {
              const scale = Math.min(1, 640 / w);
              canvas.width = Math.round(w * scale);
              canvas.height = Math.round(h * scale);
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = root.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
              if (code) text = code.data;
            }
          }
          if (text) onCode(text);
        } catch (e) {
          /* 1コマ読めなくても続ける */
        }
      }
      setTimeout(tick, 150);
    }
    tick();

    return function stop() {
      running = false;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }

  root.MonsterScanner = { start };
})(self);
