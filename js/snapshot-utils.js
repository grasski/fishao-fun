/**
 * FISHAO – Shared Canvas Snapshot & PNG Export Utilities (js/snapshot-utils.js)
 * -----------------------------------------------------------------------------
 * Shared drawing primitives, cached image loader, and PNG download/clipboard
 * helpers used by js/table-snapshot.js and js/guide.js.
 */
(function (global) {
  'use strict';

  var _imgCache = Object.create(null);

  function loadImage(src) {
    if (!src || typeof Image === 'undefined') return Promise.resolve(null);
    if (_imgCache[src] !== undefined) {
      return Promise.resolve(_imgCache[src]);
    }
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        _imgCache[src] = img;
        resolve(img);
      };
      img.onerror = function () {
        _imgCache[src] = null;
        resolve(null);
      };
      img.src = src;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function fitText(ctx, text, maxW) {
    var s = String(text || '');
    if (maxW <= 0) return '';
    if (ctx.measureText(s).width <= maxW) return s;
    var ell = '…';
    while (s.length > 1 && ctx.measureText(s + ell).width > maxW) {
      s = s.slice(0, -1);
    }
    return s + ell;
  }

  function drawPill(ctx, x, y, text, bgColor, borderColor, textColor, padX, height, fontSpec, radius) {
    ctx.font = fontSpec || '700 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    var tw = ctx.measureText(text).width;
    var pw = tw + padX * 2;
    roundRect(ctx, x, y, pw, height, typeof radius === 'number' ? radius : 5);
    ctx.fillStyle = bgColor;
    ctx.fill();
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = textColor;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, y + height / 2 + 0.5);
    return pw;
  }

  function downloadDataUrl(dataUrl, filename, toastKey) {
    if (!dataUrl || typeof document === 'undefined') return;
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (toastKey && typeof global.showToast === 'function' && typeof global.t === 'function') {
      global.showToast(global.t(toastKey), 'success');
    }
  }

  async function copySnapshotToClipboard(state, fallbackDownloadFn, toastKey) {
    if (!state || !state.dataUrl) return;
    try {
      var blob = state.blob;
      if (!blob && state.canvas && typeof state.canvas.toBlob === 'function') {
        blob = await new Promise(function (resolve) {
          state.canvas.toBlob(resolve, 'image/png');
        });
      }
      if (!blob || !navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem !== 'function') {
        if (typeof fallbackDownloadFn === 'function') fallbackDownloadFn();
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      if (typeof global.showToast === 'function' && typeof global.t === 'function') {
        global.showToast(global.t(toastKey || 'guide_snapshot_copied_toast'), 'success');
      }
    } catch (err) {
      console.warn('Could not copy snapshot to clipboard:', err);
      if (typeof fallbackDownloadFn === 'function') fallbackDownloadFn();
    }
  }

  global.FISHAO_SNAPSHOT_UTILS = {
    loadImage: loadImage,
    roundRect: roundRect,
    fitText: fitText,
    drawPill: drawPill,
    downloadDataUrl: downloadDataUrl,
    copySnapshotToClipboard: copySnapshotToClipboard
  };
})(typeof window !== 'undefined' ? window : globalThis);
