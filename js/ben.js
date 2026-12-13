/**
 * FISHAO - Daily Ben Fishcoin Tracker & Modal (js/ben.js)
 * -------------------------------------------------------------
 * Tracks whether NPC Ben gives a Fishcoin (FC) today via shared
 * Firestore document `/fishao_market/ben_daily`.
 *
 * Rules:
 * - Resets automatically every day at 00:00 UTC.
 * - Any signed-in player can report today's status once per UTC day
 *   (enforced atomically via Firestore transaction + firestore.rules).
 * - Administrators can overwrite or clear today's status at any time.
 * - Aggressive per-day localStorage caching with throttled revalidation
 *   (no permanent onSnapshot listener) to protect Firestore read quota.
 */

var BEN_CACHE_KEY = 'fishao_ben_daily_v2';
var BEN_MISSING_RETRY_MS = 3 * 60 * 1000;
var BEN_KNOWN_REVALIDATE_MS = 15 * 60 * 1000;
var BEN_MODAL_REFRESH_MS = 20 * 1000;
var BEN_PERIODIC_CHECK_MS = 5 * 60 * 1000;

var currentBenDaily = null;
var _benSyncInFlight = null;
var _benSubmitInFlight = false;
var _benLastFetchMs = 0;
var _benFirestoreRef = null;
var _benFirestoreMod = null;
var _benVisibilityBound = false;

function getBenTodayISO() {
  if (typeof getTodayISO === 'function') return getTodayISO();
  return new Date().toISOString().slice(0, 10);
}

function sanitizeBenData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  var date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (typeof raw.givesCoin !== 'boolean') return null;

  var uid = typeof raw.reportedByUid === 'string' ? raw.reportedByUid.trim().slice(0, 128) : '';
  var updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.trim().slice(0, 40) : '';

  return {
    date: date,
    givesCoin: raw.givesCoin,
    reportedByUid: uid,
    updatedAt: updatedAt
  };
}

function isBenDataFreshToday(data, todayISO) {
  if (!data || !data.date || typeof data.givesCoin !== 'boolean') return false;
  var refDate = todayISO || getBenTodayISO();
  return data.date === refDate;
}

function getBenTimezoneMode(tzMode) {
  if (tzMode === 'utc' || tzMode === 'local') return tzMode;
  return (typeof userTimezone !== 'undefined' && userTimezone === 'utc') ? 'utc' : 'local';
}

function getBenNextUtcMidnightDate(nowDate) {
  var now = nowDate instanceof Date ? nowDate : new Date();
  return new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
}

function getBenTimeUntilUtcMidnightMs(nowDate) {
  var now = nowDate instanceof Date ? nowDate : new Date();
  return Math.max(0, getBenNextUtcMidnightDate(now).getTime() - now.getTime());
}

function formatBenCountdown(ms) {
  var totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  var h = Math.floor(totalSec / 3600);
  var m = Math.floor((totalSec % 3600) / 60);
  var s = totalSec % 60;
  var pad = function (n) { return n < 10 ? ('0' + n) : String(n); };
  return pad(h) + ':' + pad(m) + ':' + pad(s);
}

function formatBenDate(isoDate, lang) {
  if (!isoDate) return '';
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.formatDate === 'function') {
    return window.FISHAO_I18N.formatDate(isoDate, lang);
  }
  return String(isoDate);
}

function formatBenResetTime(nowDate, tzMode) {
  var mode = getBenTimezoneMode(tzMode);
  if (mode === 'utc') return '00:00 UTC';
  var target = getBenNextUtcMidnightDate(nowDate);
  var pad = function (n) { return n < 10 ? ('0' + n) : String(n); };
  return pad(target.getHours()) + ':' + pad(target.getMinutes());
}

function formatBenReportTime(isoStr, tzMode) {
  if (!isoStr) return '';
  var d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  var pad = function (n) { return n < 10 ? ('0' + n) : String(n); };
  if (getBenTimezoneMode(tzMode) === 'utc') {
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ' UTC';
  }
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function readBenFromLocalCache() {
  try {
    var raw = safeStorageGet(BEN_CACHE_KEY);
    if (!raw) return null;
    return sanitizeBenData(JSON.parse(raw));
  } catch (e) {
    return null;
  }
}

function saveBenToLocalCache(data) {
  try {
    if (!data) {
      safeStorageRemove(BEN_CACHE_KEY);
      return;
    }
    safeStorageSet(BEN_CACHE_KEY, JSON.stringify(data));
  } catch (e) { }
}

/**
 * Keeps `.header-center` visible whenever either Herb or Ben pill is shown.
 */
function syncHeaderCenterVisibility() {
  if (typeof document === 'undefined') return;
  var herbBtn = document.getElementById('herbHeaderWidget');
  var benBtn = document.getElementById('benHeaderWidget');
  var anyBtn = herbBtn || benBtn;
  if (!anyBtn) return;
  var wrap = anyBtn.parentElement && anyBtn.parentElement.classList && anyBtn.parentElement.classList.contains('header-center')
    ? anyBtn.parentElement
    : null;
  if (!wrap) return;
  var herbVisible = !!(herbBtn && herbBtn.style.display !== 'none');
  var benVisible = !!(benBtn && benBtn.style.display !== 'none');
  var herbBenSep = document.getElementById('herbBenSep');
  if (herbBenSep) herbBenSep.style.display = (herbVisible && benVisible) ? '' : 'none';
  wrap.style.display = (herbVisible || benVisible) ? '' : 'none';
}

function renderBenHeaderWidget() {
  if (typeof document === 'undefined') return;
  var btn = document.getElementById('benHeaderWidget');
  if (!btn) return;

  var statusEl = document.getElementById('benHeaderStatus');
  var fresh = isBenDataFreshToday(currentBenDaily);

  btn.classList.remove('is-yes', 'is-no', 'is-unknown');

  var statusText = '';
  var tooltip = '';
  if (fresh && currentBenDaily.givesCoin) {
    btn.classList.add('is-yes');
    statusText = t('ben_status_yes_short');
    tooltip = t('ben_header_tooltip_yes');
  } else if (fresh && !currentBenDaily.givesCoin) {
    btn.classList.add('is-no');
    statusText = t('ben_status_no_short');
    tooltip = t('ben_header_tooltip_no');
  } else {
    btn.classList.add('is-unknown');
    statusText = t('ben_status_unknown_short');
    tooltip = t('ben_header_tooltip_unknown');
  }

  if (statusEl) statusEl.textContent = statusText;
  btn.title = tooltip;
  btn.setAttribute('aria-label', tooltip);
  btn.style.display = 'inline-flex';
  syncHeaderCenterVisibility();
}

function updateBenResetCountdownUI() {
  if (typeof document === 'undefined') return;
  var cdEl = document.getElementById('benModalResetCountdown');
  if (!cdEl) return;
  cdEl.textContent = formatBenCountdown(getBenTimeUntilUtcMidnightMs());
}

function renderBenModal() {
  if (typeof document === 'undefined') return;
  var fresh = isBenDataFreshToday(currentBenDaily);
  var todayISO = getBenTodayISO();
  var signedIn = !!(typeof currentUser !== 'undefined' && currentUser);
  var adminUser = !!(typeof isAdmin !== 'undefined' && isAdmin && signedIn);

  var heroEl = document.getElementById('benModalHero');
  var dateEl = document.getElementById('benModalDateBadge');
  var statusEl = document.getElementById('benModalStatusPill');
  var metaEl = document.getElementById('benModalMeta');
  var resetLabelEl = document.getElementById('benModalResetLabel');
  var onceHintEl = document.getElementById('benOncePerDayHint');
  var lockedTextEl = document.getElementById('benLockedText');

  var reportBox = document.getElementById('benReportBox');
  var guestBox = document.getElementById('benGuestBox');
  var lockedBox = document.getElementById('benLockedBox');
  var adminBox = document.getElementById('benAdminBox');

  var btnYes = document.getElementById('benReportYesBtn');
  var btnNo = document.getElementById('benReportNoBtn');
  var adminYesBtn = document.getElementById('benAdminYesBtn');
  var adminNoBtn = document.getElementById('benAdminNoBtn');
  var adminClearBtn = document.getElementById('benAdminClearBtn');

  var resetTimeStr = formatBenResetTime();
  if (dateEl) dateEl.textContent = formatBenDate(todayISO) + (getBenTimezoneMode() === 'utc' ? ' UTC' : '');
  if (resetLabelEl) resetLabelEl.textContent = t('ben_reset_at_label', { time: resetTimeStr });
  if (onceHintEl) onceHintEl.textContent = t('ben_once_per_day_hint', { time: resetTimeStr });
  if (lockedTextEl) lockedTextEl.textContent = t('ben_locked_info', { time: resetTimeStr });

  if (heroEl) {
    heroEl.classList.remove('is-yes', 'is-no', 'is-unknown');
    if (fresh && currentBenDaily.givesCoin) heroEl.classList.add('is-yes');
    else if (fresh && !currentBenDaily.givesCoin) heroEl.classList.add('is-no');
    else heroEl.classList.add('is-unknown');
  }

  if (statusEl) {
    statusEl.classList.remove('is-yes', 'is-no', 'is-unknown');
    if (fresh && currentBenDaily.givesCoin) {
      statusEl.classList.add('is-yes');
      statusEl.textContent = '🪙 ' + t('ben_status_yes_full');
    } else if (fresh && !currentBenDaily.givesCoin) {
      statusEl.classList.add('is-no');
      statusEl.textContent = '❌ ' + t('ben_status_no_full');
    } else {
      statusEl.classList.add('is-unknown');
      statusEl.textContent = '❓ ' + t('ben_status_unknown_full');
    }
  }

  if (metaEl) {
    var when = fresh ? formatBenReportTime(currentBenDaily.updatedAt) : '';
    if (fresh && when) {
      metaEl.textContent = t('ben_reported_at_time', { time: when });
      metaEl.style.display = '';
    } else {
      metaEl.textContent = '';
      metaEl.style.display = 'none';
    }
  }

  updateBenResetCountdownUI();

  if (reportBox) reportBox.style.display = (!fresh && signedIn) ? '' : 'none';
  if (guestBox) guestBox.style.display = (!fresh && !signedIn) ? '' : 'none';
  if (lockedBox) lockedBox.style.display = (fresh && !adminUser) ? '' : 'none';
  if (adminBox) adminBox.style.display = (fresh && adminUser) ? '' : 'none';

  if (btnYes) btnYes.disabled = _benSubmitInFlight;
  if (btnNo) btnNo.disabled = _benSubmitInFlight;

  if (adminYesBtn) {
    adminYesBtn.disabled = _benSubmitInFlight || (fresh && currentBenDaily.givesCoin === true);
    adminYesBtn.classList.toggle('is-current', fresh && currentBenDaily.givesCoin === true);
  }
  if (adminNoBtn) {
    adminNoBtn.disabled = _benSubmitInFlight || (fresh && currentBenDaily.givesCoin === false);
    adminNoBtn.classList.toggle('is-current', fresh && currentBenDaily.givesCoin === false);
  }
  if (adminClearBtn) {
    adminClearBtn.disabled = _benSubmitInFlight;
  }
}

function openBenModal() {
  if (typeof document === 'undefined') return;
  renderBenModal();
  var overlay = document.getElementById('benModalOverlay');
  if (overlay) overlay.classList.add('active');

  // Refresh from Firestore when opening modal if last fetch wasn't very recent
  if (_benFirestoreMod && _benFirestoreRef) {
    var elapsed = Date.now() - _benLastFetchMs;
    if (!_benLastFetchMs || elapsed >= BEN_MODAL_REFRESH_MS) {
      syncBenDailyFromFirestore(_benFirestoreMod, _benFirestoreRef, true);
    }
  }
}

function closeBenModal() {
  if (typeof document === 'undefined') return;
  var overlay = document.getElementById('benModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

function applyBenData(nextData) {
  var clean = sanitizeBenData(nextData);
  if (!isBenDataFreshToday(clean)) {
    currentBenDaily = null;
    saveBenToLocalCache(null);
  } else {
    currentBenDaily = clean;
    saveBenToLocalCache(clean);
  }
  renderBenHeaderWidget();
  var modal = typeof document !== 'undefined' ? document.getElementById('benModalOverlay') : null;
  if (modal && modal.classList.contains('active')) {
    renderBenModal();
  }
  return !!currentBenDaily;
}

function updateBenCountdown() {
  if (currentBenDaily && !isBenDataFreshToday(currentBenDaily)) {
    currentBenDaily = null;
    saveBenToLocalCache(null);
    renderBenHeaderWidget();
    var modalEl = typeof document !== 'undefined' ? document.getElementById('benModalOverlay') : null;
    if (modalEl && modalEl.classList.contains('active')) {
      renderBenModal();
    }
    if (_benFirestoreMod && _benFirestoreRef) {
      syncBenDailyFromFirestore(_benFirestoreMod, _benFirestoreRef, true);
    }
  }
  var modal = typeof document !== 'undefined' ? document.getElementById('benModalOverlay') : null;
  if (modal && modal.classList.contains('active')) {
    updateBenResetCountdownUI();
  }
}

function initBenFromCache() {
  var cached = readBenFromLocalCache();
  if (isBenDataFreshToday(cached)) {
    currentBenDaily = cached;
  } else {
    currentBenDaily = null;
    if (cached) saveBenToLocalCache(null);
  }
  renderBenHeaderWidget();
}

function bindBenAutoRefresh() {
  if (_benVisibilityBound || typeof document === 'undefined') return;
  _benVisibilityBound = true;

  var checkOnResume = function () {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    updateBenCountdown();
    if (_benFirestoreMod && _benFirestoreRef) {
      syncBenDailyFromFirestore(_benFirestoreMod, _benFirestoreRef, false);
    }
  };
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', checkOnResume);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', checkOnResume);
  }
  setInterval(function () {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    if (!isBenDataFreshToday(currentBenDaily) && _benFirestoreMod && _benFirestoreRef) {
      syncBenDailyFromFirestore(_benFirestoreMod, _benFirestoreRef, false);
    }
  }, BEN_PERIODIC_CHECK_MS);
}

async function syncBenDailyFromFirestore(firestoreModule, benDocRef, force) {
  if (!firestoreModule || !benDocRef) return;
  _benFirestoreMod = firestoreModule;
  _benFirestoreRef = benDocRef;
  bindBenAutoRefresh();

  // Check if another tab already cached today's Ben status
  if (!isBenDataFreshToday(currentBenDaily)) {
    var freshCached = readBenFromLocalCache();
    if (isBenDataFreshToday(freshCached)) {
      applyBenData(freshCached);
    }
  }

  var nowMs = Date.now();
  var isFresh = isBenDataFreshToday(currentBenDaily);
  var throttleMs = isFresh ? BEN_KNOWN_REVALIDATE_MS : BEN_MISSING_RETRY_MS;
  if (!force && _benLastFetchMs && (nowMs - _benLastFetchMs) < throttleMs) {
    return;
  }
  if (_benSyncInFlight) return _benSyncInFlight;

  _benLastFetchMs = nowMs;
  _benSyncInFlight = (async function () {
    try {
      var snap = await firestoreModule.getDoc(benDocRef);
      if (snap && snap.exists()) {
        applyBenData(snap.data());
      } else {
        applyBenData(null);
      }
    } catch (err) {
      console.warn('Firestore Ben daily fetch warning:', err);
    } finally {
      _benSyncInFlight = null;
    }
  })();

  return _benSyncInFlight;
}

async function submitBenStatus(givesCoin) {
  if (_benSubmitInFlight) return;
  var signedIn = !!(typeof currentUser !== 'undefined' && currentUser);
  var adminUser = !!(typeof isAdmin !== 'undefined' && isAdmin && signedIn);

  if (!signedIn) {
    if (typeof showToast === 'function') showToast(t('ben_signin_required_toast'), 'info');
    return;
  }
  if (!_benFirestoreRef || typeof db === 'undefined' || !db || !window.FISHAO_FS_TX) {
    if (typeof showToast === 'function') showToast(t('ben_save_error'), 'error');
    return;
  }

  var boolVal = !!givesCoin;
  var wasFresh = isBenDataFreshToday(currentBenDaily);

  if (!adminUser && wasFresh) {
    if (typeof showToast === 'function') showToast(t('ben_already_reported_toast'), 'info');
    renderBenModal();
    return;
  }
  if (adminUser && wasFresh && currentBenDaily.givesCoin === boolVal) {
    return;
  }

  // Ask for confirmation to prevent accidental misclicks (since regular players can only report once/day)
  if (typeof showConfirmModal === 'function') {
    var statusLabel = boolVal ? t('ben_status_yes_full') : t('ben_status_no_full');
    var confirmTitle = (adminUser && wasFresh) ? t('ben_confirm_admin_title') : t('ben_confirm_title');
    var confirmMsg = (adminUser && wasFresh)
      ? t('ben_confirm_admin_msg', { status: statusLabel })
      : (boolVal ? t('ben_confirm_yes_msg') : t('ben_confirm_no_msg'));
    var confirmBtn = boolVal ? t('ben_btn_yes') : t('ben_btn_no');
    var ok = await showConfirmModal(confirmTitle, confirmMsg, confirmBtn, !boolVal);
    if (!ok) return;
  }

  _benSubmitInFlight = true;
  renderBenModal();

  try {
    var todayISO = getBenTodayISO();
    var reporterUid = currentUser.uid;

    var txResult = await window.FISHAO_FS_TX.readModifyWrite(db, _benFirestoreRef, function (currentData) {
      var existing = sanitizeBenData(currentData);
      if (!adminUser && isBenDataFreshToday(existing, todayISO)) {
        return { write: false, result: { alreadyReported: true, data: existing } };
      }
      var payload = {
        date: todayISO,
        givesCoin: boolVal,
        reportedByUid: reporterUid,
        updatedAt: new Date().toISOString()
      };
      return { write: true, data: payload, result: { written: true, data: payload } };
    });

    _benLastFetchMs = Date.now();
    if (txResult && txResult.alreadyReported) {
      applyBenData(txResult.data);
      if (typeof showToast === 'function') showToast(t('ben_already_reported_toast'), 'info');
    } else if (txResult && txResult.written) {
      applyBenData(txResult.data);
      if (typeof showToast === 'function') {
        showToast((adminUser && wasFresh) ? t('ben_admin_updated_toast') : t('ben_saved_toast'), 'success');
      }
    }
  } catch (err) {
    console.error('Error submitting Ben daily status:', err);
    if (err && err.code === 'permission-denied') {
      if (_benFirestoreMod && _benFirestoreRef) {
        await syncBenDailyFromFirestore(_benFirestoreMod, _benFirestoreRef, true);
      }
      if (typeof showToast === 'function') {
        showToast(
          isBenDataFreshToday(currentBenDaily) ? t('ben_already_reported_toast') : t('ben_permission_denied_toast'),
          'info'
        );
      }
    } else if (typeof showToast === 'function') {
      showToast(t('ben_save_error'), 'error');
    }
  } finally {
    _benSubmitInFlight = false;
    renderBenModal();
  }
}

async function clearBenStatusAdmin() {
  if (_benSubmitInFlight) return;
  var signedIn = !!(typeof currentUser !== 'undefined' && currentUser);
  var adminUser = !!(typeof isAdmin !== 'undefined' && isAdmin && signedIn);
  if (!adminUser || !_benFirestoreMod || !_benFirestoreRef) return;

  if (typeof showConfirmModal === 'function') {
    var ok = await showConfirmModal(
      t('ben_admin_clear_confirm_title'),
      t('ben_admin_clear_confirm_msg'),
      t('ben_admin_clear_btn'),
      true
    );
    if (!ok) return;
  }

  _benSubmitInFlight = true;
  renderBenModal();

  try {
    await _benFirestoreMod.deleteDoc(_benFirestoreRef);
    _benLastFetchMs = Date.now();
    applyBenData(null);
    if (typeof showToast === 'function') showToast(t('ben_admin_cleared_toast'), 'info');
  } catch (err) {
    console.error('Error clearing Ben daily status:', err);
    if (typeof showToast === 'function') showToast(t('ben_save_error'), 'error');
  } finally {
    _benSubmitInFlight = false;
    renderBenModal();
  }
}
