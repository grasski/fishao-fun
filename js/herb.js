/**
 * FISHAO - Daily Herb Tracker & Popup (js/herb.js)
 * -------------------------------------------------------------
 * Loads daily Herb location & quest info from Firestore
 * `/fishao_market/herb_daily` with aggressive per-day localStorage
 * caching (0 extra reads for the rest of the UTC day), renders a
 * compact header pill, and opens an optional once-per-day popup
 * with Smart Bait recommendations from our own advisor engine.
 */

var HERB_CACHE_KEY = 'fishao_herb_daily_v2';
var HERB_POPUP_DISABLED_KEY = 'fishao_herb_popup_disabled_v1';
var HERB_POPUP_SEEN_DATE_KEY = 'fishao_herb_popup_seen_date_v1';
var HERB_MISSING_RETRY_MS = 3 * 60 * 1000;
var HERB_PERIODIC_CHECK_MS = 5 * 60 * 1000;
var HERB_STATUS_CHECK_KEY = 'fishao_herb_status_check_v1';
var HERB_STATUS_REVALIDATE_MS = 30 * 60 * 1000;

var currentHerbDaily = null;
var _herbSyncInFlight = null;
var _herbLastFetchCheckMs = 0;
var _herbPopupTimer = null;
var _herbPopupHandledDate = '';
var _herbFirestoreRef = null;
var _herbFirestoreMod = null;
var _herbVisibilityBound = false;

function getHerbTodayISO() {
  if (typeof getTodayISO === 'function') return getTodayISO();
  return new Date().toISOString().slice(0, 10);
}

function sanitizeHerbData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  var date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  var loc = parseInt(raw.loc, 10);
  var fish = parseInt(raw.fish, 10);
  var bait = parseInt(raw.bait, 10);
  var amount = parseInt(raw.amount, 10);
  var leaves = Number(raw.leaves);

  if (!isFinite(loc) || loc <= 0) return null;
  if (!isFinite(fish) || fish <= 0) return null;
  if (!isFinite(bait) || bait <= 0) return null;
  if (!isFinite(amount) || amount <= 0) return null;

  return {
    date: date,
    loc: loc,
    fish: fish,
    bait: bait,
    amount: amount,
    leaves: (isFinite(leaves) && leaves > 0) ? Math.trunc(leaves) : 0,
    syncedAt: typeof raw.syncedAt === 'string' ? raw.syncedAt : ''
  };
}

function isHerbDataFreshToday(data) {
  if (!data || !data.date) return false;
  if (data.date !== getHerbTodayISO()) return false;
  if (data.leaves && Date.now() >= data.leaves) return false;
  return true;
}

/**
 * Cheap revalidation: reads the tiny `/fishao_market/sync_status` doc (throttled,
 * persisted in localStorage) and re-fetches `herb_daily` only when the mirrored
 * `herbSyncedAt` is newer than the cached Herb's `syncedAt`.
 */
async function revalidateHerbFromStatus(firestoreModule, herbDocRef) {
  if (!firestoreModule || !herbDocRef || !currentHerbDaily || !currentHerbDaily.syncedAt) return;
  var db = herbDocRef.firestore;
  if (!db) return;
  var nowMs = Date.now();
  var lastCheck = parseInt(safeStorageGet(HERB_STATUS_CHECK_KEY), 10) || 0;
  if (lastCheck && nowMs >= lastCheck && (nowMs - lastCheck) < HERB_STATUS_REVALIDATE_MS) return;
  safeStorageSet(HERB_STATUS_CHECK_KEY, String(nowMs));
  try {
    var statusSnap = await firestoreModule.getDoc(firestoreModule.doc(db, 'fishao_market', 'sync_status'));
    var status = statusSnap && statusSnap.exists() ? statusSnap.data() : null;
    var remoteSyncedAt = status && typeof status.herbSyncedAt === 'string' ? status.herbSyncedAt : '';
    if (remoteSyncedAt && remoteSyncedAt > currentHerbDaily.syncedAt) {
      await syncHerbDailyFromFirestore(firestoreModule, herbDocRef, true);
    }
  } catch (err) {
    console.warn('Herb sync_status revalidation warning:', err);
  }
}

function readHerbFromLocalCache() {
  try {
    var raw = safeStorageGet(HERB_CACHE_KEY);
    if (!raw) return null;
    return sanitizeHerbData(JSON.parse(raw));
  } catch (e) {
    return null;
  }
}

function saveHerbToLocalCache(data) {
  if (!data) return;
  try {
    safeStorageSet(HERB_CACHE_KEY, JSON.stringify(data));
  } catch (e) { }
}

function isHerbPopupOptedOut() {
  return safeStorageGet(HERB_POPUP_DISABLED_KEY) === '1';
}

function onHerbPopupOptOutChange(checked) {
  if (checked) {
    safeStorageSet(HERB_POPUP_DISABLED_KEY, '1');
  } else {
    safeStorageRemove(HERB_POPUP_DISABLED_KEY);
  }
}

function getHerbLocationKey(data) {
  return data && data.loc ? ('location_' + data.loc) : '';
}

function getHerbLocationLabel(data) {
  var locKey = getHerbLocationKey(data);
  if (!locKey) return '';
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getLocationName === 'function') {
    return window.FISHAO_I18N.getLocationName(locKey);
  }
  return locKey;
}

function getHerbLocationIcon(data) {
  var locKey = getHerbLocationKey(data);
  if (locKey && typeof LOCATION_ICONS !== 'undefined' && LOCATION_ICONS && LOCATION_ICONS[locKey]) {
    return LOCATION_ICONS[locKey];
  }
  return '📍';
}

function getHerbFishLabel(data) {
  if (!data || !data.fish) return '';
  var fishObj = (typeof getFishById === 'function') ? getFishById(data.fish) : null;
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getFishName === 'function') {
    return window.FISHAO_I18N.getFishName(fishObj || data.fish);
  }
  return fishObj && fishObj.name ? fishObj.name : ('#' + data.fish);
}

/**
 * Computes our site's Smart Bait recommendation(s) for Herb's quest fish
 * in Herb's location (falling back to the fish's own baits if needed).
 */
function getHerbRecommendedBaits(data) {
  if (!data || !data.fish) return { items: [], areaLabel: '' };
  var fishObj = (typeof getFishById === 'function') ? getFishById(data.fish) : null;
  var locKey = getHerbLocationKey(data);

  if (fishObj && typeof computeFishBaitRecommendations === 'function') {
    var isActiveNow = (typeof isFishCatchableNow === 'function')
      ? isFishCatchableNow(fishObj, null, locKey)
      : ((typeof isFishActiveNow === 'function') ? isFishActiveNow(fishObj.raw_times, fishObj.raw_dates) : true);
    var rec = computeFishBaitRecommendations(fishObj, {
      filterLoc: locKey,
      timeMode: isActiveNow ? 'now' : 'overlap'
    });
    if (rec && Array.isArray(rec.spots) && rec.spots.length > 0) {
      var topSpot = rec.spots[0];
      var bestItems = (topSpot.baits || []).filter(function (b) { return b.isBestInSpot; });
      if (!bestItems.length && topSpot.bestBait) bestItems = [topSpot.bestBait];
      if (bestItems.length) {
        return {
          items: bestItems,
          locLabel: topSpot.locLabel || getHerbLocationLabel(data),
          areaLabel: topSpot.areaLabel || ''
        };
      }
    }
  }

  if (fishObj && Array.isArray(fishObj.baits) && fishObj.baits.length) {
    return {
      items: fishObj.baits.map(function (code) {
        return { bait: code, competitorCount: null, chancePct: null, isBestInSpot: true };
      }),
      locLabel: getHerbLocationLabel(data),
      areaLabel: ''
    };
  }

  return { items: [], locLabel: getHerbLocationLabel(data), areaLabel: '' };
}

function getHerbRecommendedBaitSummaryText(data) {
  var rec = getHerbRecommendedBaits(data);
  if (rec.items.length > 0) {
    return rec.items.map(function (item) {
      var name = (window.FISHAO_I18N && typeof window.FISHAO_I18N.getBaitName === 'function')
        ? window.FISHAO_I18N.getBaitName(item.bait)
        : item.bait;
      if (typeof item.chancePct === 'number') {
        return name + ' (' + (item.chancePct === 100 ? '100%' : ('~' + item.chancePct + '%')) + ')';
      }
      return name;
    }).join(', ');
  }
  if (data && data.bait && window.FISHAO_I18N && typeof window.FISHAO_I18N.getShopItemText === 'function') {
    return window.FISHAO_I18N.getShopItemText('bait_' + data.bait) || ('#' + data.bait);
  }
  return '';
}

function renderHerbRecommendedBaitsHtml(data) {
  var rec = getHerbRecommendedBaits(data);
  var esc = (typeof escapeHtml === 'function')
    ? escapeHtml
    : function (s) { return String(s || '').replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };

  if (!rec.items.length) {
    var fallbackText = getHerbRecommendedBaitSummaryText(data);
    return fallbackText ? ('<span class="bait-tag bait-best"><span>' + esc(fallbackText) + '</span></span>') : '';
  }

  var spotName = rec.areaLabel ? (rec.locLabel + ' – ' + rec.areaLabel) : rec.locLabel;
  var tagsHtml = rec.items.map(function (item) {
    var bName = (window.FISHAO_I18N && typeof window.FISHAO_I18N.getBaitName === 'function')
      ? window.FISHAO_I18N.getBaitName(item.bait)
      : item.bait;
    var imgHtml = (typeof renderBaitIconImg === 'function')
      ? renderBaitIconImg(item.bait, 'bait-tag-icon', true)
      : ('<img src="/images/bait_' + esc(item.bait) + '.webp" alt="" class="bait-tag-icon" width="15" height="15">');

    var compHtml = '';
    var chanceHtml = '';
    var titleAttr = '';
    if (typeof item.competitorCount === 'number' && typeof item.chancePct === 'number') {
      var compVal = item.competitorCount === 0 ? '0' : ('+' + item.competitorCount);
      compHtml = '<span class="bait-comp-count">' + compVal + '</span>';
      chanceHtml = '<span class="bait-chance-pct">' + (item.chancePct === 100 ? '100%' : ('~' + item.chancePct + '%')) + '</span>';
      var compStr = (typeof formatCompetitorCountLabel === 'function')
        ? formatCompetitorCountLabel(item.competitorCount)
        : String(item.competitorCount);
      var tip = t('bait_best_tooltip', {
        loc: spotName,
        bait: bName,
        comp: compStr,
        pct: item.chancePct
      });
      titleAttr = ' title="' + esc(tip) + '"';
    }

    return '<span class="bait-tag bait-best"' + titleAttr + '>' +
      imgHtml +
      '<span>' + esc(bName) + '</span>' +
      compHtml +
      chanceHtml +
    '</span>';
  }).join('');

  if (rec.areaLabel) {
    tagsHtml += '<span class="herb-bait-spot-note">📍 ' + esc(rec.areaLabel) + '</span>';
  }
  return tagsHtml;
}

function renderHerbHeaderWidget() {
  var btn = document.getElementById('herbHeaderWidget');
  if (!btn) return;
  var wrap = btn.parentElement && btn.parentElement.classList && btn.parentElement.classList.contains('header-center')
    ? btn.parentElement
    : null;

  if (!isHerbDataFreshToday(currentHerbDaily)) {
    btn.style.display = 'none';
    if (typeof syncHeaderCenterVisibility === 'function') {
      syncHeaderCenterVisibility();
    } else if (wrap) {
      wrap.style.display = 'none';
    }
    return;
  }

  var locName = getHerbLocationLabel(currentHerbDaily);
  var locIcon = getHerbLocationIcon(currentHerbDaily);
  var fishName = getHerbFishLabel(currentHerbDaily);
  var baitSummary = getHerbRecommendedBaitSummaryText(currentHerbDaily);

  var locEl = document.getElementById('herbHeaderLocation');
  var questEl = document.getElementById('herbHeaderQuest');

  if (locEl) locEl.textContent = locIcon + ' ' + locName;
  if (questEl) questEl.textContent = currentHerbDaily.amount + '× ' + fishName;

  var tooltip = t('herb_header_tooltip', {
    location: locName,
    amount: currentHerbDaily.amount,
    fish: fishName,
    bait: baitSummary
  });
  btn.title = tooltip;
  btn.setAttribute('aria-label', tooltip);
  btn.style.display = 'inline-flex';
  if (typeof syncHeaderCenterVisibility === 'function') {
    syncHeaderCenterVisibility();
  } else if (wrap) {
    wrap.style.display = '';
  }
}

function renderHerbModal() {
  if (!isHerbDataFreshToday(currentHerbDaily)) return;

  var locName = getHerbLocationLabel(currentHerbDaily);
  var locIcon = getHerbLocationIcon(currentHerbDaily);
  var fishName = getHerbFishLabel(currentHerbDaily);

  var locEl = document.getElementById('herbModalLocation');
  var fishImgEl = document.getElementById('herbModalFishImg');
  var fishNameEl = document.getElementById('herbModalFishName');
  var baitEl = document.getElementById('herbModalBait');
  var optOutChk = document.getElementById('herbDontShowCheckbox');

  if (locEl) locEl.textContent = locIcon + ' ' + locName;
  if (fishImgEl) {
    fishImgEl.src = '/images/fish_' + currentHerbDaily.fish + '.webp';
    fishImgEl.alt = fishName;
  }
  if (fishNameEl) fishNameEl.textContent = currentHerbDaily.amount + '× ' + fishName;
  if (baitEl) baitEl.innerHTML = renderHerbRecommendedBaitsHtml(currentHerbDaily);
  if (optOutChk) {
    optOutChk.checked = isHerbPopupOptedOut();
  }
}

function updateHerbCountdown() {
  if (!currentHerbDaily) return;

  // Detect UTC midnight rollover while tab stays open
  if (!isHerbDataFreshToday(currentHerbDaily)) {
    currentHerbDaily = null;
    renderHerbHeaderWidget();
    var modal = document.getElementById('herbModalOverlay');
    if (modal && modal.classList.contains('active')) {
      closeHerbModal();
    }
    if (_herbFirestoreMod && _herbFirestoreRef) {
      syncHerbDailyFromFirestore(_herbFirestoreMod, _herbFirestoreRef, true);
    }
  }
}

function openHerbModal(isAutoOpen) {
  if (!isHerbDataFreshToday(currentHerbDaily)) return;
  if (isAutoOpen && currentHerbDaily.date) {
    safeStorageSet(HERB_POPUP_SEEN_DATE_KEY, currentHerbDaily.date);
    _herbPopupHandledDate = currentHerbDaily.date;
  }
  renderHerbModal();
  var overlay = document.getElementById('herbModalOverlay');
  if (overlay) overlay.classList.add('active');
}

function closeHerbModal() {
  if (currentHerbDaily && currentHerbDaily.date) {
    safeStorageSet(HERB_POPUP_SEEN_DATE_KEY, currentHerbDaily.date);
    _herbPopupHandledDate = currentHerbDaily.date;
  }
  var overlay = document.getElementById('herbModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

function openHerbLocationInFishdex() {
  if (!isHerbDataFreshToday(currentHerbDaily)) return;
  var locKey = getHerbLocationKey(currentHerbDaily);
  closeHerbModal();
  if (locKey && typeof openLocationInFishdex === 'function') {
    openLocationInFishdex(locKey);
  }
}

function openHerbFishDetail() {
  if (!isHerbDataFreshToday(currentHerbDaily)) return;
  var fishId = currentHerbDaily.fish;
  closeHerbModal();
  if (fishId && typeof openPriceModal === 'function') {
    openPriceModal(fishId);
  }
}

function hasDeepLinkModalRoute() {
  try {
    if (typeof getHashOrQueryRoute === 'function') {
      var r = getHashOrQueryRoute();
      if (r && (r.fishId || r.shopItem)) return true;
    }
  } catch (e) { }
  return false;
}

function scheduleHerbDailyPopup() {
  if (!isHerbDataFreshToday(currentHerbDaily)) return;
  if (typeof isSearchCrawlerAgent === 'function' && isSearchCrawlerAgent()) return;
  if (isHerbPopupOptedOut()) return;
  if (hasDeepLinkModalRoute()) return;

  var dateStr = currentHerbDaily.date;
  if (_herbPopupHandledDate === dateStr) return;
  if (safeStorageGet(HERB_POPUP_SEEN_DATE_KEY) === dateStr) {
    _herbPopupHandledDate = dateStr;
    return;
  }

  _herbPopupHandledDate = dateStr;
  if (_herbPopupTimer) {
    clearTimeout(_herbPopupTimer);
    _herbPopupTimer = null;
  }

  _herbPopupTimer = setTimeout(function () {
    _herbPopupTimer = null;
    if (!isHerbDataFreshToday(currentHerbDaily)) return;
    if (isHerbPopupOptedOut()) return;
    if (safeStorageGet(HERB_POPUP_SEEN_DATE_KEY) === currentHerbDaily.date) return;
    if (document.querySelector('.modal-overlay.active')) return;
    openHerbModal(true);
  }, 380);
}

function applyHerbData(nextData) {
  var clean = sanitizeHerbData(nextData);
  if (!isHerbDataFreshToday(clean)) {
    currentHerbDaily = null;
    renderHerbHeaderWidget();
    return false;
  }
  currentHerbDaily = clean;
  saveHerbToLocalCache(clean);
  renderHerbHeaderWidget();
  var modal = document.getElementById('herbModalOverlay');
  if (modal && modal.classList.contains('active')) {
    renderHerbModal();
  }
  scheduleHerbDailyPopup();
  return true;
}

function initHerbFromCache() {
  var cached = readHerbFromLocalCache();
  if (isHerbDataFreshToday(cached)) {
    applyHerbData(cached);
  } else {
    currentHerbDaily = null;
    renderHerbHeaderWidget();
  }
}

function bindHerbAutoRefresh() {
  if (_herbVisibilityBound || typeof document === 'undefined') return;
  _herbVisibilityBound = true;
  var checkOnResume = function () {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    if (!isHerbDataFreshToday(currentHerbDaily) && _herbFirestoreMod && _herbFirestoreRef) {
      syncHerbDailyFromFirestore(_herbFirestoreMod, _herbFirestoreRef, false);
    } else {
      updateHerbCountdown();
      if (_herbFirestoreMod && _herbFirestoreRef) {
        revalidateHerbFromStatus(_herbFirestoreMod, _herbFirestoreRef);
      }
    }
  };
  document.addEventListener('visibilitychange', checkOnResume);
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', checkOnResume);
  }
  setInterval(function () {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    if (!isHerbDataFreshToday(currentHerbDaily) && _herbFirestoreMod && _herbFirestoreRef) {
      syncHerbDailyFromFirestore(_herbFirestoreMod, _herbFirestoreRef, false);
    }
  }, HERB_PERIODIC_CHECK_MS);
}

async function syncHerbDailyFromFirestore(firestoreModule, herbDocRef, force) {
  if (!firestoreModule || !herbDocRef) return;
  _herbFirestoreMod = firestoreModule;
  _herbFirestoreRef = herbDocRef;
  bindHerbAutoRefresh();

  // Another open tab may have already hydrated today's Herb into localStorage (0 reads)
  if (!isHerbDataFreshToday(currentHerbDaily)) {
    var freshCached = readHerbFromLocalCache();
    if (isHerbDataFreshToday(freshCached)) {
      applyHerbData(freshCached);
      return;
    }
  } else if (!force) {
    revalidateHerbFromStatus(firestoreModule, herbDocRef);
    return;
  }

  var nowMs = Date.now();
  if (!force && _herbLastFetchCheckMs && (nowMs - _herbLastFetchCheckMs) < HERB_MISSING_RETRY_MS) {
    return;
  }
  if (_herbSyncInFlight) return _herbSyncInFlight;

  _herbLastFetchCheckMs = nowMs;
  _herbSyncInFlight = (async function () {
    try {
      var snap = await firestoreModule.getDoc(herbDocRef);
      if (snap && snap.exists()) {
        applyHerbData(snap.data());
      } else {
        applyHerbData(null);
      }
    } catch (err) {
      console.warn('Firestore Herb daily fetch warning:', err);
    } finally {
      _herbSyncInFlight = null;
    }
  })();

  return _herbSyncInFlight;
}
