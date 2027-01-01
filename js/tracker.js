/**
 * 一抹藍・染出傳統新潮流｜輕量化事件追蹤模組 (Google Sheets + Apps Script)
 * 紀錄網站瀏覽數 (page_view)、心測完成數 (quiz_complete) 與 AR 集章完成數 (ar_complete)
 */
(function initSanxiaTracker() {
  const TRACK_ENDPOINT =
    'https://script.google.com/macros/s/AKfycbzfg7W-Yw3mboGPRpXilCUc7AI7FUhDwPvuFJqP-yTjM8JJVdAY0QVEe8pv4J5VVM0R/exec';

  function sendTrackEvent(eventName, detail = '') {
    try {
      if (!eventName || typeof fetch !== 'function') return;
      const pageName = location.pathname.split('/').pop() || 'index.html';
      const payload = {
        event: String(eventName),
        page: pageName,
        detail: detail === undefined || detail === null ? '' : String(detail),
        device: window.innerWidth <= 768 ? 'mobile' : 'desktop'
      };

      fetch(TRACK_ENDPOINT, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch (_) {
      // 忽略網路不穩或端點尚未填妥之錯誤，避免影響頁面正常互動或產生 Console 報錯
    }
  }

  window.trackEvent = sendTrackEvent;

  // 網站瀏覽數：頁面 DOM 載入完成時自動送出一次 page_view
  let pageViewSent = false;
  function emitPageViewOnce() {
    if (pageViewSent) return;
    pageViewSent = true;
    sendTrackEvent('page_view');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', emitPageViewOnce, { once: true });
  } else {
    emitPageViewOnce();
  }
})();
