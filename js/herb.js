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
 * Checks whether an alternative location (different from where Herb stands)
 * is a sensible, accessible spot to recommend for catching Herb's quest fish.
 * Excludes temporary tournaments, FC-paid locations, unowned Backyard/Raft/Fossil
 * unlocks, and locations locked by the signed-in player's profile.
 */
function isHerbAltSpotEligible(spot, fishObj, herbLocKey) {
  if (!spot || !spot.locKey) return false;
  var lk = spot.locKey;
  if (lk === herbLocKey) return true;
  if (lk === 'location_201' || lk === 'location_202' || lk === 'location_203' || lk === 'location_204') return false;

  var info = (typeof LOCATION_UNLOCK_INFO !== 'undefined' && LOCATION_UNLOCK_INFO) ? LOCATION_UNLOCK_INFO[lk] : null;
  if (info && info.type === 'fc') return false;

  var isSignedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  if (lk === 'location_300') {
    return isSignedIn && typeof backyardFishIds !== 'undefined' && backyardFishIds && backyardFishIds.has(fishObj.id);
  }
  if (lk === 'location_112') {
    return isSignedIn && Boolean((typeof userProfile !== 'undefined' && userProfile && userProfile.clubId) || (typeof currentClubId !== 'undefined' && currentClubId));
  }
  if (lk === 'location_12') {
    if (!isSignedIn) return false;
    var raftUnlocked = (fishObj.id === 75) || (typeof luckyRaftFishIds !== 'undefined' && luckyRaftFishIds && luckyRaftFishIds.has(fishObj.id));
    if (!raftUnlocked) return false;
  }
  if (lk === 'location_108') {
    if (!isSignedIn) return false;
    if (typeof isFishUnlockedByFossil === 'function' && !isFishUnlockedByFossil(fishObj.id)) return false;
  }
  if (lk === 'location_111') {
    if (!isSignedIn) return false;
  }
  if (typeof getLocationLockState === 'function') {
    var ls = getLocationLockState(lk);
    if (ls && ls.isLocked) return false;
  }
  return true;
}

/**
 * Computes our site's Smart Bait recommendation(s) for Herb's quest fish.
 * Evaluates all accessible locations of the fish so a cheaper or higher-chance
 * spot (e.g. Cool Mountain with lures instead of Laketown with fish) wins,
 * while also keeping Herb's standing location as a quick in-place fallback.
 */
function getHerbRecommendedBaits(data) {
  if (!data || !data.fish) return { items: [], locKey: '', locLabel: '', areaKey: '', areaLabel: '', isOtherLocation: false, herbSpotFallback: null };
  var fishObj = (typeof getFishById === 'function') ? getFishById(data.fish) : null;
  var herbLocKey = getHerbLocationKey(data);

  if (fishObj && typeof computeFishBaitRecommendations === 'function') {
    var isActiveNow = (typeof isFishCatchableNow === 'function')
      ? isFishCatchableNow(fishObj, null)
      : ((typeof isFishActiveNow === 'function') ? isFishActiveNow(fishObj.raw_times, fishObj.raw_dates) : true);
    var activeBackyardPool = (typeof getActiveBackyardPool === 'function') ? getActiveBackyardPool() : null;
    var activeLuckyRaftPool = (typeof getActiveLuckyRaftPool === 'function') ? getActiveLuckyRaftPool() : null;
    var activeFossilPool = (typeof getActiveFossilPool === 'function') ? getActiveFossilPool() : null;
    var rec = computeFishBaitRecommendations(fishObj, {
      timeMode: isActiveNow ? 'now' : 'overlap',
      backyardPool: activeBackyardPool,
      luckyRaftPool: activeLuckyRaftPool,
      fossilPool: activeFossilPool
    });
    if (rec && Array.isArray(rec.spots) && rec.spots.length > 0) {
      var eligibleSpots = rec.spots.filter(function (s) { return isHerbAltSpotEligible(s, fishObj, herbLocKey); });
      var herbSpot = rec.spots.find(function (s) { return s.locKey === herbLocKey; }) || null;
      var bestSpot = eligibleSpots[0] || herbSpot || rec.spots[0];

      // Only prefer another location over Herb's own location when it is strictly better
      if (herbSpot && bestSpot && bestSpot.locKey !== herbLocKey && typeof compareBaitScores === 'function' && bestSpot.bestBait && herbSpot.bestBait) {
        if (compareBaitScores(bestSpot.bestBait, herbSpot.bestBait) >= 0) {
          bestSpot = herbSpot;
        }
      }

      var pickBestItems = function (sp) {
        if (!sp) return [];
        var list = (sp.baits || []).filter(function (b) { return b.isBestInSpot; });
        if (!list.length && sp.bestBait) list = [sp.bestBait];
        return list;
      };

      var bestItems = pickBestItems(bestSpot);
      if (bestItems.length) {
        var isOtherLoc = Boolean(herbLocKey && bestSpot.locKey && bestSpot.locKey !== herbLocKey);
        var herbFallback = null;
        if (isOtherLoc && herbSpot) {
          var herbItems = pickBestItems(herbSpot);
          if (herbItems.length) {
            herbFallback = {
              items: herbItems,
              locKey: herbSpot.locKey,
              locLabel: herbSpot.locLabel || getHerbLocationLabel(data),
              areaKey: herbSpot.areaKey || '',
              areaLabel: herbSpot.areaLabel || ''
            };
          }
        }
        return {
          items: bestItems,
          locKey: bestSpot.locKey || herbLocKey,
          locLabel: bestSpot.locLabel || getHerbLocationLabel(data),
          areaKey: bestSpot.areaKey || '',
          areaLabel: bestSpot.areaLabel || '',
          isOtherLocation: isOtherLoc,
          herbSpotFallback: herbFallback
        };
      }
    }
  }

  if (fishObj && Array.isArray(fishObj.baits) && fishObj.baits.length) {
    return {
      items: fishObj.baits.map(function (code) {
        return { bait: code, competitorCount: null, chancePct: null, isBestInSpot: true };
      }),
      locKey: herbLocKey,
      locLabel: getHerbLocationLabel(data),
      areaKey: '',
      areaLabel: '',
      isOtherLocation: false,
      herbSpotFallback: null
    };
  }

  return { items: [], locKey: herbLocKey, locLabel: getHerbLocationLabel(data), areaKey: '', areaLabel: '', isOtherLocation: false, herbSpotFallback: null };
}

function getHerbRecommendedBaitSummaryText(data) {
  var rec = getHerbRecommendedBaits(data);
  if (rec.items.length > 0) {
    var spotSuffix = rec.isOtherLocation && rec.locLabel
      ? (' · ' + rec.locLabel + (rec.areaLabel ? (' – ' + rec.areaLabel) : ''))
      : '';
    return rec.items.map(function (item) {
      var name = (window.FISHAO_I18N && typeof window.FISHAO_I18N.getBaitName === 'function')
        ? window.FISHAO_I18N.getBaitName(item.bait)
        : item.bait;
      if (typeof item.chancePct === 'number') {
        return name + ' (' + (item.chancePct === 100 ? '100%' : ('~' + item.chancePct + '%')) + spotSuffix + ')';
      }
      return name + spotSuffix;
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

  var renderBaitTags = function (items, spotName, isPrimary) {
    return items.map(function (item) {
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

      return '<span class="bait-tag' + (isPrimary ? ' bait-best' : '') + '"' + titleAttr + '>' +
        imgHtml +
        '<span>' + esc(bName) + '</span>' +
        compHtml +
        chanceHtml +
      '</span>';
    }).join('');
  };

  var spotName = rec.areaLabel ? (rec.locLabel + ' – ' + rec.areaLabel) : rec.locLabel;
  var primaryBaitCode = rec.items[0] ? rec.items[0].bait : '';
  var primaryHtml = renderBaitTags(rec.items, spotName, true);
  if (rec.isOtherLocation && rec.locLabel) {
    var otherSpotLabel = rec.areaLabel ? (rec.locLabel + ' – ' + rec.areaLabel) : rec.locLabel;
    primaryHtml += '<button type="button" class="herb-bait-spot-btn" onclick="window.fishaoApp.openHerbRecommendedSpot(\'' +
      esc(rec.locKey) + '\',\'' + esc(rec.areaKey || '') + '\',\'' + esc(primaryBaitCode) + '\')" title="' +
      esc(t('herb_open_location_title')) + '">📍 ' + esc(otherSpotLabel) + '</button>';
  } else if (rec.areaLabel) {
    primaryHtml += '<span class="herb-bait-spot-note">📍 ' + esc(rec.areaLabel) + '</span>';
  }

  if (!rec.herbSpotFallback) {
    return primaryHtml;
  }

  var fb = rec.herbSpotFallback;
  var fbSpotName = fb.areaLabel ? (fb.locLabel + ' – ' + fb.areaLabel) : fb.locLabel;
  var fbHtml = renderBaitTags(fb.items, fbSpotName, false);
  return '<div class="herb-bait-rows">' +
    '<div class="herb-bait-row">' + primaryHtml + '</div>' +
    '<div class="herb-bait-alt-row">' +
      '<span class="herb-bait-alt-label">📍 ' + esc(fbSpotName) + ':</span>' +
      fbHtml +
    '</div>' +
  '</div>';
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

  if (locEl) {
    locEl.textContent = '';
    var iconSpan = document.createElement('span');
    iconSpan.className = 'herb-header-loc-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = locIcon + ' ';
    locEl.appendChild(iconSpan);
    locEl.appendChild(document.createTextNode(locName));
  }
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
  var fishObj = (typeof getFishById === 'function' && currentHerbDaily.fish)
    ? getFishById(currentHerbDaily.fish)
    : null;

  var locEl = document.getElementById('herbModalLocation');
  var fishImgEl = document.getElementById('herbModalFishImg');
  var fishNameEl = document.getElementById('herbModalFishName');
  var fishRatingEl = document.getElementById('herbModalFishRating');
  var baitEl = document.getElementById('herbModalBait');
  var optOutChk = document.getElementById('herbDontShowCheckbox');

  if (locEl) locEl.textContent = locIcon + ' ' + locName;
  if (fishImgEl) {
    fishImgEl.src = '/images/fish_' + currentHerbDaily.fish + '.webp';
    fishImgEl.alt = fishName;
  }
  if (fishNameEl) fishNameEl.textContent = currentHerbDaily.amount + '× ' + fishName;
  if (fishRatingEl) {
    fishRatingEl.innerHTML = (fishObj && typeof renderRatingBadge === 'function')
      ? renderRatingBadge(fishObj.rating)
      : '';
  }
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

function openHerbRecommendedSpot(locKey, areaKey, baitCode) {
  closeHerbModal();
  if (!locKey) return;
  if (typeof openSpotBaitInFishdex === 'function' && baitCode) {
    openSpotBaitInFishdex(locKey, areaKey || '', baitCode);
  } else if (typeof openLocationInFishdex === 'function') {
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
