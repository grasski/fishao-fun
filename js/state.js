/**
 * FISHAO - State & Common Utilities (js/state.js)
 * -------------------------------------------------------------
 * Global state variables, localization helper, date/string helpers,
 * and dialog/toast notification utilities.
 */

// Firebase Configuration & Detection
var firebaseConfig = window.FISHAO_FIREBASE_CONFIG || {};
var isFirebaseConfigured = typeof window.isFirebaseConfigured === 'function' ? window.isFirebaseConfigured() : false;

function safeStorageGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch (e) {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

function safeStorageRemove(key) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    return true;
  } catch (e) {
    return false;
  }
}

// Fish & Market Data
var allFishes = (window.FISHAO_DATA && window.FISHAO_DATA.allFishes) || [];
var _fishNamesLookup = (typeof window !== 'undefined' && window.FISHAO_I18N_FISH_NAMES) ? window.FISHAO_I18N_FISH_NAMES : {};
var fishById = new Map();
allFishes.forEach(function (f) {
  if (!f || f.id === undefined) return;
  if (!f.name) {
    var fn = _fishNamesLookup[f.id];
    f.name = (fn && fn.cs) ? fn.cs : ('Fish #' + f.id);
  }
  f.is_club = !!f.is_club;
  if (typeof f.rarity_factor !== 'number') f.rarity_factor = 1;
  if (!Array.isArray(f.locations)) f.locations = [];
  if (!Array.isArray(f.places)) f.places = [];
  if (!Array.isArray(f.baits)) f.baits = [];
  if (!Array.isArray(f.raw_times)) f.raw_times = [];
  if (!Array.isArray(f.raw_dates)) f.raw_dates = [];
  f.is_night = !!f.is_night;
  fishById.set(Number(f.id), f);
});

function getFishById(fid) {
  return fishById.get(Number(fid)) || null;
}

/**
 * Resolve a fish's water type. Club fish encode salt/fresh in their specific
 * fishing place, so no separate `water` field is stored in the data.
 */
function getFishWater(fish) {
  if (!fish) return '';
  var places = fish.places || [];
  if (places.indexOf('EFPT_CLUB_AREA_SALT') !== -1) return 'salt';
  if (places.indexOf('EFPT_CLUB_AREA_FRESH') !== -1) return 'fresh';
  return '';
}

// Club fishes are derived from allFishes (is_club) and keep the historical
// saltwater-first ordering used by the club table.
var clubFishes = allFishes.filter(function (f) {
  return f.is_club;
}).sort(function (a, b) {
  var aw = getFishWater(a) === 'salt' ? 0 : 1;
  var bw = getFishWater(b) === 'salt' ? 0 : 1;
  return (aw - bw) || ((a.order || 0) - (b.order || 0));
});

/**
 * Resolve the parent location labels to display for a fish (e.g. Lost Valley).
 * Tables show parent locations only; specific fishing areas are rendered
 * separately and compactly in the fish detail modal.
 */
function getFishParentLocationLabels(fish) {
  if (!fish) return [];
  return (fish.locations || []).map(function (loc) {
    return window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(loc) : loc;
  });
}

/**
 * Resolve the short specific-area labels for a fish
 * (e.g. EFPT_COOL_MOUNTAIN_RAFT -> "Vor" / "Raft").
 */
function getFishAreaLabels(fish) {
  if (!fish) return [];
  return (fish.places || []).map(function (place) {
    return window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(place) : place;
  });
}

/**
 * Resolve the specific fishing areas available under a parent location.
 * Derived from the fish dataset so new EFPT places need no hardcoded map.
 */
function getFishAreasForLocation(location) {
  var areas = new Set();
  if (!location) return [];
  allFishes.forEach(function (f) {
    if ((f.locations || []).indexOf(location) === -1) return;
    (f.places || []).forEach(function (place) {
      if (place) areas.add(place);
    });
  });
  return Array.from(areas);
}

/**
 * Sentinel value of the "Anywhere" area filter option: fish with no specific
 * area in the selected location. Such fish are catchable anywhere in the
 * location, including its specific areas (see isFishInSpot).
 */
var AREA_FILTER_ANY = '__any__';

/**
 * True when at least one fish in the location has no specific area there,
 * i.e. the "Anywhere" area filter option should be offered for the location.
 */
function locationHasArealessFish(location) {
  if (!location) return false;
  return allFishes.some(function (f) {
    return (f.locations || []).indexOf(location) !== -1 &&
      getFishPlacesForLocation(f, location).indexOf(null) !== -1;
  });
}

/**
 * Resolve the specific fishing areas of the club waters. Every club fish shares
 * the parent location "Klubový revír", so the club view cannot derive its area
 * filter options from a selected parent location.
 */
function getClubAreas() {
  var areas = new Set();
  clubFishes.forEach(function (f) {
    (f.places || []).forEach(function (place) {
      if (place) areas.add(place);
    });
  });
  return Array.from(areas);
}

/**
 * Backwards-compatible helper. Now returns parent locations only; callers that
 * need specific areas should use getFishAreaLabels().
 */
function getFishLocationLabels(fish) {
  return getFishParentLocationLabels(fish);
}

// View & Navigation State
var currentView = "all";
var selectedModalFishId = null;
var _tableViewDirty = false;

function isTableViewActive() {
  return currentView === "all" || currentView === "market" || currentView === "club" || currentView === "moray" || currentView === "lucky_raft";
}

// Lucky Raft tracker (location_12): Wheel-of-Fortune unlocks stored in private settings.
// All Lucky Raft fish require unlocking on the wheel first EXCEPT #75 (Barracuda), which is also in Boat tournament.
var LUCKY_RAFT_LOCATION_KEY = "location_12";
var LUCKY_RAFT_FREE_FISH_IDS = new Set([75]);
var luckyRaftFishIds = new Set();
var luckyRaftFilterMode = "all"; // 'all' | 'unlocked' | 'locked' | 'missing' | 'missing_shiny'
var _luckyRaftUnlockableIdSet = null;

function getLuckyRaftFishes() {
  if (!Array.isArray(allFishes)) return [];
  return allFishes.filter(function (f) {
    return f && Array.isArray(f.locations) && f.locations.indexOf(LUCKY_RAFT_LOCATION_KEY) !== -1;
  });
}

function getValidLuckyRaftUnlockableIdSet() {
  if (_luckyRaftUnlockableIdSet) return _luckyRaftUnlockableIdSet;
  var set = new Set();
  getLuckyRaftFishes().forEach(function (f) {
    if (!LUCKY_RAFT_FREE_FISH_IDS.has(f.id)) set.add(f.id);
  });
  _luckyRaftUnlockableIdSet = set;
  return set;
}

function isLuckyRaftFish(fishOrId) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  return Boolean(f && Array.isArray(f.locations) && f.locations.indexOf(LUCKY_RAFT_LOCATION_KEY) !== -1);
}

function requiresLuckyRaftUnlock(fishOrId) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  if (!f || !Array.isArray(f.locations) || f.locations.indexOf(LUCKY_RAFT_LOCATION_KEY) === -1) return false;
  return !LUCKY_RAFT_FREE_FISH_IDS.has(Number(f.id));
}

function sanitizeLuckyRaftFishIds(arr) {
  var out = [];
  if (!Array.isArray(arr)) return out;
  var valid = getValidLuckyRaftUnlockableIdSet();
  var seen = new Set();
  for (var i = 0; i < arr.length; i++) {
    var n = parseInt(arr[i], 10);
    if (isFinite(n) && valid.has(n) && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

function isLuckyRaftFishUnlocked(fishOrId, unlockedSetOpt) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  if (!f) return false;
  if (!requiresLuckyRaftUnlock(f)) return true;
  var setRef = unlockedSetOpt || luckyRaftFishIds;
  return Boolean(setRef && setRef.has(Number(f.id)));
}

/**
 * Returns the active Lucky Raft catchable pool (Set of fish IDs) for `location_12`
 * competitor filtering when signed in (or when `unlockedSetOpt` is explicitly passed),
 * always including `LUCKY_RAFT_FREE_FISH_IDS` (#75). Returns `null` for signed-out guests.
 */
function getActiveLuckyRaftPool(unlockedSetOpt) {
  if (unlockedSetOpt instanceof Set) {
    var explicitPool = new Set(LUCKY_RAFT_FREE_FISH_IDS);
    unlockedSetOpt.forEach(function (id) { explicitPool.add(Number(id)); });
    return explicitPool;
  }
  if (typeof currentUser !== 'undefined' && currentUser) {
    var pool = new Set(LUCKY_RAFT_FREE_FISH_IDS);
    if (luckyRaftFishIds && typeof luckyRaftFishIds.forEach === 'function') {
      luckyRaftFishIds.forEach(function (id) { pool.add(Number(id)); });
    }
    return pool;
  }
  return null;
}

// Lost Valley (location_108) Fossil Collection Unlock helpers
var LOST_VALLEY_LOCATION_KEY = "location_108";
var FOSSIL_PIECE_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function requiresFossilUnlock(fishOrId) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  return Boolean(f && f.fossil_collection);
}

function isFossilCollectionComplete(colId, pieceSetOpt) {
  var cid = parseInt(colId, 10);
  if (!isFinite(cid) || cid <= 0) return false;
  var setRef = pieceSetOpt || (typeof ownedFossilPieces !== 'undefined' ? ownedFossilPieces : null);
  if (!setRef || typeof setRef.has !== 'function') return false;
  for (var i = 0; i < FOSSIL_PIECE_LETTERS.length; i++) {
    if (!setRef.has(cid + ':' + FOSSIL_PIECE_LETTERS[i])) return false;
  }
  return true;
}

function isFossilFishUnlocked(fishOrId, pieceSetOpt) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  if (!f) return false;
  if (!requiresFossilUnlock(f)) return true;
  return isFossilCollectionComplete(f.fossil_collection, pieceSetOpt);
}

/**
 * Returns the active Lost Valley catchable pool (Set of fish IDs) for `location_108`
 * competitor filtering when signed in (or when `pieceSetOpt` is explicitly passed):
 * includes all non-fossil Lost Valley fish plus fossil fish whose 5-piece collection is complete.
 * Returns `null` for signed-out guests.
 */
function getActiveFossilPool(pieceSetOpt) {
  var explicit = (pieceSetOpt instanceof Set);
  if (!explicit && (typeof currentUser === 'undefined' || !currentUser)) {
    return null;
  }
  var setRef = explicit ? pieceSetOpt : (typeof ownedFossilPieces !== 'undefined' ? ownedFossilPieces : null);
  var pool = new Set();
  for (var i = 0; i < allFishes.length; i++) {
    var f = allFishes[i];
    if (!f || !Array.isArray(f.locations) || f.locations.indexOf(LOST_VALLEY_LOCATION_KEY) === -1) continue;
    if (!f.fossil_collection || isFossilCollectionComplete(f.fossil_collection, setRef)) {
      pool.add(f.id);
    }
  }
  return pool;
}

// Furniture Factory decoration-set unlocks (location_113): 5 fish unlocked by completing sets 79-83
var FURNITURE_FACTORY_LOCATION_KEY = "location_113";

function requiresFactoryUnlock(fishOrId) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  if (!f) return false;
  if (typeof getDecorationCollectionByRewardFishId === 'function') {
    return Boolean(getDecorationCollectionByRewardFishId(f.id));
  }
  return Array.isArray(f.locations) && f.locations.indexOf(FURNITURE_FACTORY_LOCATION_KEY) !== -1;
}

function isFactoryFishUnlocked(fishOrId, ownedDecSetOpt) {
  var f = (fishOrId && typeof fishOrId === 'object') ? fishOrId : getFishById(Number(fishOrId));
  if (!f) return false;
  if (!requiresFactoryUnlock(f)) return true;
  if (typeof getDecorationCollectionByRewardFishId !== 'function' ||
      typeof computeDecorationCollectionProgress !== 'function') {
    return false;
  }
  var col = getDecorationCollectionByRewardFishId(f.id);
  if (!col) return true;
  var prog = computeDecorationCollectionProgress(col.id, ownedDecSetOpt);
  return Boolean(prog && prog.complete);
}

/**
 * Returns the active Furniture Factory catchable pool (Set of fish IDs) for `location_113`
 * competitor filtering when signed in (or when `ownedDecSetOpt` is explicitly passed):
 * includes only factory fish whose required decoration set is complete.
 * Returns `null` for signed-out guests.
 */
function getActiveFactoryPool(ownedDecSetOpt) {
  var explicit = (ownedDecSetOpt instanceof Set);
  if (!explicit && (typeof currentUser === 'undefined' || !currentUser)) {
    return null;
  }
  var setRef = explicit ? ownedDecSetOpt : (typeof ownedDecorationIds !== 'undefined' ? ownedDecorationIds : null);
  var pool = new Set();
  for (var i = 0; i < allFishes.length; i++) {
    var f = allFishes[i];
    if (!f || !Array.isArray(f.locations) || f.locations.indexOf(FURNITURE_FACTORY_LOCATION_KEY) === -1) continue;
    if (isFactoryFishUnlocked(f, setRef)) {
      pool.add(f.id);
    }
  }
  return pool;
}

function clearBaitRecCache() {
  if (typeof _baitRecCache !== 'undefined' && _baitRecCache && typeof _baitRecCache.clear === 'function') {
    _baitRecCache.clear();
  }
}

// Turnaj Moray tracker (location_204): local tournament catches
var MORAY_LOCATION_KEY = "location_204";
var MORAY_STORAGE_KEY = "fishao_moray_caught_v1";
var morayCaughtIds = (function () {
  try {
    var raw = JSON.parse(localStorage.getItem(MORAY_STORAGE_KEY) || "[]");
    if (Array.isArray(raw)) return new Set(raw.map(Number).filter(function (n) { return isFinite(n); }));
  } catch (e) { }
  return new Set();
})();
var morayFilterMissingLocal = false;
var morayFilterMissingCollection = false;
var morayFilterMissingShiny = false;

function saveMorayCaught() {
  try { localStorage.setItem(MORAY_STORAGE_KEY, JSON.stringify(Array.from(morayCaughtIds))); } catch (e) { }
}

// Club State
var currentClubId = "";
var currentClubName = "";
var currentClubPoints = 0;
var currentClubMemberCount = 1;
var currentClubUnlockedFcFishIds = new Set();
var currentClubUnlockedMonsterIds = new Set();
var currentClubMembersMap = {};
var currentClubCreatorId = "";
var clubUnsubscribe = null;
var userUnsubscribe = null;
var currentSpecialFilter = "all"; // 'all' | 'fc' | 'monster'
var currentMilestoneFilter = "all";

// Filters & Collection State
var filterNowActive = false;
var filterTodayHighPrice = false;
var filterOnlyCaught = false;
var filterOnlyBackyard = false;
var filterOnlyClubUnlocked = false;
var filterOnlyFossilUnlocked = false;
var filterOnlyFactoryUnlocked = false;
var filterOnlyBasket = false;
var filterPlayerLevelActive = false;

function normalizePlayerLevel(val) {
  if (val === null || val === undefined || val === "") return null;
  var n = Number(val);
  if (!isFinite(n)) return null;
  var i = Math.floor(n);
  if (i < 1 || i > 999) return null;
  return i;
}

function getCurrentPlayerLevel() {
  if (typeof currentUser === "undefined" || !currentUser || typeof userProfile === "undefined" || !userProfile) return null;
  return normalizePlayerLevel(userProfile.playerLevel);
}
var activePlayerBackyardFilter = null; // null | { uid: string, displayName: string, fishIds: Set<number> }
var collectionFilterMode = "all"; // 'all' | 'caught' | 'missing' | 'missing_shiny'
var ratingFilterValues = []; // Selected star ratings (["1".."5"]); empty = all ratings
var locationFilterValues = []; // Selected location keys; empty = all locations

// Personal Fish Basket ("Košík ryb" / custom catch list, localStorage + Firestore private settings)
var BASKET_STORAGE_KEY = 'fishao_basket_v1';
var BASKET_MAX_ITEMS = 200;
var basketFishIds = new Set();
try {
  var savedBasketRaw = safeStorageGet(BASKET_STORAGE_KEY);
  if (savedBasketRaw) {
    var savedBasketArr = JSON.parse(savedBasketRaw);
    if (Array.isArray(savedBasketArr)) {
      savedBasketArr.forEach(function (id) {
        var n = Number(id);
        if (isFinite(n) && fishById.has(n) && basketFishIds.size < BASKET_MAX_ITEMS) {
          basketFishIds.add(n);
        }
      });
    }
  }
} catch (e) { }

// Authentication & User Profile State
var currentUser = null;
var userProfile = null;
var caughtFishIds = new Set();
// Shiny variants are always a subset of caughtFishIds (a shiny implies caught).
var shinyFishIds = new Set();
var backyardFishIds = new Set();
var allPlayersList = [];
var friendUids = new Set();
var ownedDecorationIds = new Set();
var ownedFossilPieces = new Set();
var filterPlayerFriendsOnly = false;
var filterPlayerBackyardOnly = false;
var filterPlayerActiveNow = false;
var filterPlayerTime = "";
var filterPlayerFishId = null;
var filterPlayerBait = "";
var filterPlayerRating = []; // Selected star ratings (["1".."5"]); empty = all ratings
var filterPlayerSearchText = "";
var sortPlayersBy = "default";
var isProfileBackyardCatalogOpen = false;
var isAdmin = false;

// Firebase service instances
var db = null;
var auth = null;
var firebaseSummaryShardRefs = []; // Sharded /fishao_market/prices_summary_0..3
var marketConfigDocRef = null;
var firebaseApp = null;

// Remote feature flags (/fishao_market/config)
var manualImportEnabled = false;
var feedbackPromptEnabled = true;

// Market price summary (compact + sharded), derived display map, and monthly daily cache
var MARKET_SUMMARY_SHARD_COUNT = 4;
var priceSummary = {};
var priceHistory = {};
var dailyMonthsCache = new Map();
var _priceDataVersion = 0;

function bumpPriceDataVersion() {
  _priceDataVersion++;
}

function getMarketSummaryShardIndex(fidKey) {
  var n = parseInt(fidKey, 10);
  return (isFinite(n) && n >= 0) ? (n % MARKET_SUMMARY_SHARD_COUNT) : 0;
}

function getMarketSummaryShardDocId(shardIdx) {
  return "prices_summary_" + shardIdx;
}

function packSummaryDate(isoDate) {
  if (typeof isoDate !== "string") return "";
  var s = isoDate.trim();
  if (/^20\d{2}-\d{2}-\d{2}$/.test(s)) {
    return s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s.slice(0, 4) + s.slice(5, 7) + s.slice(8, 10);
  }
  return s;
}

function unpackSummaryDate(packed) {
  if (typeof packed !== "string") return "";
  if (packed.length === 6 && /^\d{6}$/.test(packed)) {
    return "20" + packed.slice(0, 2) + "-" + packed.slice(2, 4) + "-" + packed.slice(4, 6);
  }
  if (packed.length === 8 && /^\d{8}$/.test(packed)) {
    return packed.slice(0, 4) + "-" + packed.slice(4, 6) + "-" + packed.slice(6, 8);
  }
  return packed;
}

function decodeFishSummaryEntry(fishSum) {
  var byPrice = {};
  if (!fishSum || typeof fishSum !== "object") {
    return { byPrice: byPrice, td: "", t: [] };
  }
  if (typeof fishSum.p === "string" && fishSum.p) {
    var tokens = fishSum.p.split("|");
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (!tok) continue;
      var parts = tok.split(":");
      var priceNum = Number(parts[0]);
      var lastDate = parts[1] ? unpackSummaryDate(parts[1]) : "";
      var countNum = parts[2] ? Math.max(1, parseInt(parts[2], 10) || 1) : 1;
      if (!isFinite(priceNum) || priceNum <= 0 || !lastDate) continue;
      byPrice[String(priceNum)] = { l: lastDate, c: countNum };
    }
  }
  var td = typeof fishSum.td === "string" ? fishSum.td : "";
  var tArr = Array.isArray(fishSum.t)
    ? fishSum.t.map(Number).filter(function (n) { return isFinite(n) && n > 0; })
    : [];
  return { byPrice: byPrice, td: td, t: tArr };
}

function encodeFishSummaryEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  var dec = (typeof entry.p === "string" && !entry.byPrice) ? decodeFishSummaryEntry(entry) : entry;
  var byPrice = dec.byPrice || {};
  var keys = Object.keys(byPrice).sort(function (a, b) { return Number(a) - Number(b); });
  var tokens = [];
  for (var i = 0; i < keys.length; i++) {
    var pKey = keys[i];
    var info = byPrice[pKey];
    if (!info || !info.l) continue;
    var cNum = Math.max(1, parseInt(info.c, 10) || 1);
    tokens.push(pKey + ":" + packSummaryDate(info.l) + (cNum > 1 ? (":" + cNum) : ""));
  }
  if (tokens.length === 0) return null;
  var out = { p: tokens.join("|") };
  if (dec.td && Array.isArray(dec.t) && dec.t.length > 0) {
    out.td = dec.td;
    out.t = dec.t.slice();
  }
  return out;
}

function compactSummaryMap(summaryMap) {
  var src = (summaryMap && typeof summaryMap === "object") ? summaryMap : {};
  var out = {};
  Object.keys(src).forEach(function (fidKey) {
    var enc = encodeFishSummaryEntry(src[fidKey]);
    if (enc) out[fidKey] = enc;
  });
  return out;
}

function summaryMapToPriceHistory(summaryMap) {
  var src = (summaryMap && typeof summaryMap === "object") ? summaryMap : {};
  var out = {};
  var todayStr = getTodayISO();

  Object.keys(src).forEach(function (fidKey) {
    var dec = decodeFishSummaryEntry(src[fidKey]);
    var byPrice = dec.byPrice;
    var list = [];
    var seenPrices = Object.create(null);

    Object.keys(byPrice).forEach(function (pStr) {
      var priceNum = Number(pStr);
      var info = byPrice[pStr];
      if (!isFinite(priceNum) || priceNum <= 0 || !info) return;
      seenPrices[pStr] = true;
      list.push({ date: info.l, price: priceNum, count: info.c });
    });

    // Ensure today's prices appear with todayStr if td matches today
    if (dec.td === todayStr && Array.isArray(dec.t)) {
      dec.t.forEach(function (pVal) {
        var priceNum = Number(pVal);
        if (!isFinite(priceNum) || priceNum <= 0) return;
        var pStr = String(priceNum);
        if (!seenPrices[pStr]) {
          seenPrices[pStr] = true;
          list.push({ date: todayStr, price: priceNum, count: 1 });
        } else {
          for (var i = 0; i < list.length; i++) {
            if (list[i].price === priceNum && list[i].date < todayStr) {
              list[i].date = todayStr;
              break;
            }
          }
        }
      });
    }

    if (list.length > 0) {
      list.sort(function (a, b) {
        var dc = String(b.date || "").localeCompare(String(a.date || ""));
        return dc !== 0 ? dc : (b.price - a.price);
      });
      out[fidKey] = list;
    }
  });

  return out;
}

try {
  var savedSummary = safeStorageGet('fishao_price_summary_v2');
  if (savedSummary) {
    var parsedSum = JSON.parse(savedSummary);
    if (parsedSum && typeof parsedSum === "object") {
      priceSummary = compactSummaryMap(parsedSum);
      priceHistory = summaryMapToPriceHistory(priceSummary);
    }
  }
} catch (e) {
  priceSummary = {};
  priceHistory = {};
}

// Estimated min/max fish prices (static data/estimated_prices.js)
var estimatedPrices = (window.FISHAO_ESTIMATED_PRICES && typeof window.FISHAO_ESTIMATED_PRICES === "object")
  ? window.FISHAO_ESTIMATED_PRICES
  : {};

function getEstimatedPrice(fid) {
  if (!estimatedPrices || fid === undefined || fid === null) return null;
  var entry = estimatedPrices[String(fid)];
  if (!entry || typeof entry !== "object") return null;
  var mn = Number(entry.min);
  var mx = Number(entry.max);
  if (!isFinite(mn) || !isFinite(mx) || mn <= 0 || mx < mn) return null;
  return { min: mn, max: mx };
}

var PRICE_MODE_STORAGE_KEY = "fishao_price_display_mode";
var priceDisplayMode = "known";
try {
  if (localStorage.getItem(PRICE_MODE_STORAGE_KEY) === "estimated") {
    priceDisplayMode = "estimated";
  }
} catch (e) { }

function getPriceDisplayMode() {
  return priceDisplayMode === "estimated" ? "estimated" : "known";
}

function setPriceDisplayMode(mode) {
  var next = (mode === "estimated") ? "estimated" : "known";
  if (next === priceDisplayMode) return;
  priceDisplayMode = next;
  try {
    localStorage.setItem(PRICE_MODE_STORAGE_KEY, next);
  } catch (e) { }
  if (typeof syncTodayHighPriceUI === "function") syncTodayHighPriceUI();
  if (typeof renderTableHead === "function") renderTableHead();
  if (typeof applyFilters === "function") applyFilters();
  if (typeof refreshOpenBasketModal === "function") {
    refreshOpenBasketModal();
  }
  if (typeof renderModalHistory === "function" && typeof selectedModalFishId !== "undefined" && selectedModalFishId) {
    renderModalHistory(selectedModalFishId);
  }
}

function togglePriceDisplayMode() {
  setPriceDisplayMode(getPriceDisplayMode() === "estimated" ? "known" : "estimated");
}

// Minimum recorded market observations required before "known" mode highlights
// today's price as high (prevents every fish from glowing green right after a
// market history reset when only 1–2 days exist).
var MIN_KNOWN_PRICES_FOR_HIGH = 3;

function countPriceObservations(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return 0;
  var total = 0;
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i];
    if (!e || typeof e !== "object") continue;
    var c = Number(e.count);
    total += (isFinite(c) && c > 1) ? Math.floor(c) : 1;
  }
  return total;
}

function isTodayPriceHigh(todayMax, entries, fid, highPct, priceModeOverride) {
  if (!isFinite(todayMax) || todayMax <= 0) return false;
  var pct = (typeof highPct === "number" && isFinite(highPct) && highPct > 0) ? highPct : 90;
  var mode = priceModeOverride || getPriceDisplayMode();
  if (mode === "estimated") {
    var est = getEstimatedPrice(fid);
    return !!(est && est.max > 0 && todayMax >= est.max * (pct / 100));
  }
  if (!Array.isArray(entries) || entries.length < 2) return false;
  if (countPriceObservations(entries) < MIN_KNOWN_PRICES_FOR_HIGH) return false;
  var maxKnown = 0;
  for (var i = 0; i < entries.length; i++) {
    var p = Number(entries[i] && entries[i].price);
    if (isFinite(p) && p > maxKnown) maxKnown = p;
  }
  return !!(maxKnown > 0 && todayMax >= maxKnown * (pct / 100));
}

// Timezone Detection
var detectedTzName = "";
var detectedCityRaw = "";
try {
  detectedTzName = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  if (detectedTzName) {
    detectedCityRaw = detectedTzName.split('/').pop().replace(/_/g, ' ');
  }
} catch (e) { }

var userTimezone = "local";
try {
  var savedTz = localStorage.getItem('fishao_tz');
  userTimezone = savedTz === "utc" ? "utc" : "local";
} catch (e) { }

// Restore UI preferences from local storage
try {
  var savedHideLocked = localStorage.getItem('fishao_hide_locked');
  if (savedHideLocked !== null) {
    var el = document.getElementById("hideLockedCheckbox");
    if (el) el.checked = (savedHideLocked === 'true');
  }
} catch (e) { }

// -------------------------------------------------------------
// Helper Functions
// -------------------------------------------------------------

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function debounce(fn, delayMs) {
  var timer = null;
  var wait = typeof delayMs === "number" ? delayMs : 150;
  return function () {
    var ctx = this;
    var args = arguments;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      fn.apply(ctx, args);
    }, wait);
  };
}

function isValidHttpsUrl(val) {
  if (!val || typeof val !== "string") return false;
  var trimmed = val.trim();
  if (trimmed.indexOf("https://") !== 0) return false;
  return !/[<>\"'`\s]/.test(trimmed);
}

function sanitizeDomId(raw) {
  return String(raw || "").replace(/[^A-Za-z0-9_-]/g, "");
}

function normStr(s) {
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.norm === 'function') {
    return window.FISHAO_I18N.norm(s);
  }
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").toLowerCase().trim();
}

function getLang() {
  return (window.FISHAO_I18N && window.FISHAO_I18N.currentLang) || 'cs';
}

function getLocale() {
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getLocale === 'function') {
    return window.FISHAO_I18N.getLocale();
  }
  return 'cs-CZ';
}

function t(key, params, fallback) {
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.t === 'function') {
    return window.FISHAO_I18N.t(key, params, fallback);
  }
  if (typeof params === 'string') return params;
  return fallback !== undefined ? fallback : key;
}

function formatClubMemberCount(count) {
  var num = Math.max(0, parseInt(count) || 0);
  return t('member_count', { count: num });
}

function getFirestoreModule() {
  if (window.FISHAO_FS_TX && typeof window.FISHAO_FS_TX.loadFirestoreModule === 'function') {
    return window.FISHAO_FS_TX.loadFirestoreModule();
  }
  return import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
}

/**
 * Firestore quota / heavy-load handling.
 * When a read fails with "resource-exhausted" (the free daily quota has been
 * used up), we show a global banner instead of silently rendering empty data.
 */
var _heavyLoadBannerActive = false;
var _heavyLoadBannerPending = false;

function isFirestoreQuotaError(err) {
  if (!err) return false;
  var code = String(err.code || "").toLowerCase();
  var msg = String(err.message || err || "").toLowerCase();
  if (code === "resource-exhausted" || code === "8") return true;
  return msg.indexOf("resource-exhausted") !== -1 ||
    msg.indexOf("resource_exhausted") !== -1 ||
    msg.indexOf("resource exhausted") !== -1 ||
    msg.indexOf("quota exceeded") !== -1 ||
    msg.indexOf("quota has been exceeded") !== -1 ||
    msg.indexOf("exceeded the daily") !== -1;
}

/**
 * Availability degradation tracking.
 * App Check (reCAPTCHA Enterprise) throttling (429) or blocked Firestore
 * transport requests make Firestore reject otherwise-valid reads with
 * "permission-denied". We remember that state briefly so those follow-up
 * errors are surfaced as a heavy-load banner instead of being swallowed.
 */
var _firestoreDegradedUntil = 0;
var FIRESTORE_DEGRADED_WINDOW_MS = 2 * 60 * 1000;

function markFirestoreDegraded(showBannerNow) {
  _firestoreDegradedUntil = Date.now() + FIRESTORE_DEGRADED_WINDOW_MS;
  if (showBannerNow) {
    showHeavyLoadBanner();
  }
}

function isFirestoreDegraded() {
  return _firestoreDegradedUntil > Date.now();
}

function isFirestoreAvailabilityError(err) {
  if (isFirestoreQuotaError(err)) return true;
  if (!err) return false;
  var code = String(err.code || "").toLowerCase();
  var msg = String(err.message || err || "").toLowerCase();
  if (code === "permission-denied" || code === "7" ||
      msg.indexOf("permission-denied") !== -1) {
    return isFirestoreDegraded();
  }
  return false;
}

function isAppCheckThrottleMessage(text) {
  var msg = String(text || "").toLowerCase();
  if (!msg) return false;
  if (msg.indexOf("requests throttled due to 429") !== -1) return true;
  var mentionsAppCheck = msg.indexOf("appcheck") !== -1 || msg.indexOf("app check") !== -1;
  return mentionsAppCheck && (
    msg.indexOf("throttl") !== -1 ||
    msg.indexOf("429") !== -1 ||
    msg.indexOf("quota") !== -1
  );
}

function isFirestoreTransportBlockMessage(text) {
  var msg = String(text || "").toLowerCase();
  if (!msg || msg.indexOf("firestore.googleapis.com") === -1) return false;
  return msg.indexOf("access control") !== -1 ||
    msg.indexOf("failed to fetch") !== -1 ||
    msg.indexOf("networkerror") !== -1 ||
    msg.indexOf("load failed") !== -1;
}

/**
 * The Firebase SDK only reports App Check / transport outages through its
 * console logger, so we watch those messages and mark the backend degraded.
 */
function installFirestoreAvailabilityWatcher() {
  if (typeof console === "undefined" || console.__fishaoAvailabilityWatcher) return;
  console.__fishaoAvailabilityWatcher = true;
  ["warn", "error"].forEach(function (level) {
    var original = console[level];
    if (typeof original !== "function") return;
    console[level] = function () {
      try {
        for (var i = 0; i < arguments.length; i++) {
          var arg = arguments[i];
          var text = typeof arg === "string" ? arg : (arg && (arg.message || arg.code));
          if (!text) continue;
          if (isFirestoreTransportBlockMessage(text)) {
            markFirestoreDegraded(true);
            break;
          }
          if (isAppCheckThrottleMessage(text)) {
            // Only mark degraded; surface the banner only if an actual Firestore
            // operation fails (avoids false banners while App Check enforcement is off).
            markFirestoreDegraded(false);
            break;
          }
        }
      } catch (e) { /* logging must never break */ }
      return original.apply(console, arguments);
    };
  });
}

installFirestoreAvailabilityWatcher();

function showHeavyLoadBanner() {
  if (_heavyLoadBannerActive || _heavyLoadBannerPending) return;
  if (typeof document === "undefined") return;

  var applyBanner = function () {
    _heavyLoadBannerPending = false;
    var el = document.getElementById("heavyLoadBanner");
    if (!el || _heavyLoadBannerActive) return;
    _heavyLoadBannerActive = true;
    el.style.display = "block";
    el.classList.add("active");
    if (typeof window !== "undefined" && typeof window.__fishaoPositionUpdateBanner === "function") {
      window.__fishaoPositionUpdateBanner();
    }
  };

  if (document.readyState === "loading") {
    _heavyLoadBannerPending = true;
    document.addEventListener("DOMContentLoaded", applyBanner, { once: true });
    return;
  }
  applyBanner();
}

function dismissHeavyLoadBanner() {
  _heavyLoadBannerActive = false;
  _heavyLoadBannerPending = false;
  if (typeof document === "undefined") return;
  var el = document.getElementById("heavyLoadBanner");
  if (el) {
    el.classList.remove("active");
    el.style.display = "none";
  }
  if (typeof window !== "undefined" && typeof window.__fishaoPositionUpdateBanner === "function") {
    window.__fishaoPositionUpdateBanner();
  }
}

function renderAvatarHtml(avatarVal, fallbackEmoji, imgCss) {
  var fb = fallbackEmoji || "🎣";
  var val = (avatarVal || fb).trim();
  if (isValidHttpsUrl(val)) {
    var styleStr = imgCss || "width:100%; height:100%; object-fit:cover; border-radius:inherit;";
    return '<img src="' + escapeHtml(val) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="' + styleStr + '" data-fallback="' + escapeHtml(fb) + '" onerror="var p=this.parentElement;var f=this.getAttribute(\'data-fallback\')||\'🎣\';this.remove();if(p)p.textContent=f;">';
  }
  if (val.indexOf("http://") === 0 || /[<>]/.test(val)) {
    return escapeHtml(fb);
  }
  return escapeHtml(val);
}

/**
 * Player country flag helpers (ISO 3166-1 alpha-2 + XK, independent of website UI language).
 * Stored in `preferredLang` (and `participantInfo[uid].lang` in chats) for backward compatibility.
 * Legacy language codes ('cs','en','pl','nl','ro','tr') map transparently to their country codes.
 */
var FISHAO_COUNTRY_CODES = (
  'AD,AE,AF,AG,AI,AL,AM,AO,AQ,AR,AS,AT,AU,AW,AX,AZ,' +
  'BA,BB,BD,BE,BF,BG,BH,BI,BJ,BL,BM,BN,BO,BQ,BR,BS,BT,BV,BW,BY,BZ,' +
  'CA,CC,CD,CF,CG,CH,CI,CK,CL,CM,CN,CO,CR,CU,CV,CW,CX,CY,CZ,' +
  'DE,DJ,DK,DM,DO,DZ,' +
  'EC,EE,EG,EH,ER,ES,ET,' +
  'FI,FJ,FK,FM,FO,FR,' +
  'GA,GB,GD,GE,GF,GG,GH,GI,GL,GM,GN,GP,GQ,GR,GS,GT,GU,GW,GY,' +
  'HK,HM,HN,HR,HT,HU,' +
  'ID,IE,IL,IM,IN,IO,IQ,IR,IS,IT,' +
  'JE,JM,JO,JP,' +
  'KE,KG,KH,KI,KM,KN,KP,KR,KW,KY,KZ,' +
  'LA,LB,LC,LI,LK,LR,LS,LT,LU,LV,LY,' +
  'MA,MC,MD,ME,MF,MG,MH,MK,ML,MM,MN,MO,MP,MQ,MR,MS,MT,MU,MV,MW,MX,MY,MZ,' +
  'NA,NC,NE,NF,NG,NI,NL,NO,NP,NR,NU,NZ,' +
  'OM,' +
  'PA,PE,PF,PG,PH,PK,PL,PM,PN,PR,PS,PT,PW,PY,' +
  'QA,' +
  'RE,RO,RS,RU,RW,' +
  'SA,SB,SC,SD,SE,SG,SH,SI,SJ,SK,SL,SM,SN,SO,SR,SS,ST,SV,SX,SY,SZ,' +
  'TC,TD,TF,TG,TH,TJ,TK,TL,TM,TN,TO,TR,TT,TV,TW,TZ,' +
  'UA,UG,UM,US,UY,UZ,' +
  'VA,VC,VE,VG,VI,VN,VU,' +
  'WF,WS,' +
  'XK,' +
  'YE,YT,' +
  'ZA,ZM,ZW'
).split(',');

var FISHAO_COUNTRY_SET = Object.create(null);
for (var _ci = 0; _ci < FISHAO_COUNTRY_CODES.length; _ci++) {
  FISHAO_COUNTRY_SET[FISHAO_COUNTRY_CODES[_ci]] = true;
}

var FISHAO_LEGACY_LANG_TO_COUNTRY = {
  cs: 'CZ',
  en: 'GB',
  pl: 'PL',
  nl: 'NL',
  ro: 'RO',
  tr: 'TR'
};

var _regionDisplayNamesCache = Object.create(null);
var _countryEntriesCache = Object.create(null);

function normalizePlayerLang(code) {
  if (typeof code !== 'string') return "";
  var trimmed = code.trim();
  if (!trimmed) return "";
  var lower = trimmed.toLowerCase();
  if (FISHAO_LEGACY_LANG_TO_COUNTRY[lower]) {
    return FISHAO_LEGACY_LANG_TO_COUNTRY[lower];
  }
  var upper = trimmed.toUpperCase();
  if (/^[A-Z]{2}$/.test(upper) && FISHAO_COUNTRY_SET[upper]) {
    return upper;
  }
  var parts = trimmed.split(/[-_]/);
  if (parts.length > 1) {
    var reg = parts[parts.length - 1].toUpperCase();
    if (/^[A-Z]{2}$/.test(reg) && FISHAO_COUNTRY_SET[reg]) {
      return reg;
    }
  }
  return "";
}

var normalizePlayerCountry = normalizePlayerLang;

function countryCodeToEmoji(code) {
  var cc = normalizePlayerLang(code);
  if (!cc || typeof String.fromCodePoint !== 'function') return cc || "";
  return String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65);
}

function getCountryFlagUrl(code, width) {
  var cc = normalizePlayerLang(code);
  if (!cc) return "";
  var w = width || 20;
  return 'https://flagcdn.com/w' + w + '/' + cc.toLowerCase() + '.png';
}

function _getRegionDisplayNames(locale) {
  if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return null;
  if (_regionDisplayNamesCache[locale] !== undefined) return _regionDisplayNamesCache[locale];
  try {
    _regionDisplayNamesCache[locale] = new Intl.DisplayNames([locale], { type: 'region' });
  } catch (e) {
    _regionDisplayNamesCache[locale] = null;
  }
  return _regionDisplayNamesCache[locale];
}

function getCountryName(code, localeOverride) {
  var cc = normalizePlayerLang(code);
  if (!cc) return "";
  var loc = localeOverride || (typeof getLocale === 'function' ? getLocale() : 'cs-CZ');
  var dn = _getRegionDisplayNames(loc);
  if (dn) {
    try {
      var name = dn.of(cc);
      if (name && name !== cc) return name;
    } catch (e) {}
  }
  if (loc !== 'en-US') {
    var dnEn = _getRegionDisplayNames('en-US');
    if (dnEn) {
      try {
        var enName = dnEn.of(cc);
        if (enName && enName !== cc) return enName;
      } catch (e) {}
    }
  }
  return cc;
}

function getAllCountryEntries(localeOverride) {
  var loc = localeOverride || (typeof getLocale === 'function' ? getLocale() : 'cs-CZ');
  if (_countryEntriesCache[loc]) return _countryEntriesCache[loc];
  var list = [];
  for (var i = 0; i < FISHAO_COUNTRY_CODES.length; i++) {
    var cc = FISHAO_COUNTRY_CODES[i];
    var label = getCountryName(cc, loc);
    var enLabel = (loc === 'en-US') ? label : getCountryName(cc, 'en-US');
    var searchBase = label + ' ' + enLabel + ' ' + cc;
    var searchKey = (typeof normStr === 'function') ? normStr(searchBase) : searchBase.toLowerCase();
    list.push({
      code: cc,
      label: label,
      enLabel: enLabel,
      emoji: countryCodeToEmoji(cc),
      searchKey: searchKey
    });
  }
  list.sort(function (a, b) {
    try {
      return a.label.localeCompare(b.label, loc, { sensitivity: 'base' });
    } catch (e) {
      return a.label < b.label ? -1 : (a.label > b.label ? 1 : 0);
    }
  });
  _countryEntriesCache[loc] = list;
  return list;
}

function getPlayerLang(obj) {
  if (!obj) return "";
  return normalizePlayerLang(obj.preferredLang || obj.lang);
}

function getPlayerLangMeta(code) {
  var cc = normalizePlayerLang(code);
  if (!cc) return null;
  return {
    code: cc,
    label: getCountryName(cc),
    flag: countryCodeToEmoji(cc),
    flagUrl: getCountryFlagUrl(cc, 20),
    flagUrl2x: getCountryFlagUrl(cc, 40)
  };
}

function getPlayerLangLabel(code) {
  var meta = getPlayerLangMeta(code);
  return meta ? (meta.label || meta.code) : "";
}

function renderPlayerLangFlag(code) {
  var meta = getPlayerLangMeta(code);
  if (!meta) return "";
  var label = escapeHtml(meta.label || meta.code);
  var fb = escapeHtml(meta.flag || meta.code);
  return '<span class="player-lang-flag" title="' + label + '" aria-label="' + label + '">' +
    '<img class="player-flag-img" src="' + meta.flagUrl + '" srcset="' + meta.flagUrl2x + ' 2x" ' +
    'width="18" height="13" alt="' + label + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" ' +
    'data-fb="' + fb + '" onerror="this.replaceWith(document.createTextNode(this.dataset.fb||\'\'))">' +
    '</span>';
}


function updateNavClubBadge() {
  var navClubPtsBadge = document.getElementById("navClubPtsBadge");
  if (!navClubPtsBadge) return;
  var locale = getLocale();
  if (currentClubPoints > 0) {
    navClubPtsBadge.innerText = currentClubPoints.toLocaleString(locale) + " " + t('unit_pts');
  } else if (currentClubId || currentClubName) {
    navClubPtsBadge.innerText = "0 " + t('unit_pts');
  } else {
    navClubPtsBadge.innerText = t('badge_no_club');
  }
  if (typeof syncMobileNavTrigger === 'function') syncMobileNavTrigger();
}

function getLocalizedTzCity() {
  if (!detectedCityRaw) return t('tz_local_city_default');
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getCityName === 'function') {
    return window.FISHAO_I18N.getCityName(detectedCityRaw);
  }
  return detectedCityRaw;
}

// Date utilities for game-consistent (UTC) date inputs
function getTodayISO() {
  var d = new Date();
  var y = d.getUTCFullYear();
  var m = String(d.getUTCMonth() + 1).padStart(2, '0');
  var day = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function getYesterdayISO() {
  var d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  var y = d.getUTCFullYear();
  var m = String(d.getUTCMonth() + 1).padStart(2, '0');
  var day = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function isDateSunday(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return false;
  var parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  var y = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10) - 1;
  var day = parseInt(parts[2], 10);
  var dt = new Date(Date.UTC(y, m, day));
  return dt.getUTCDay() === 0;
}

var todayISO = getTodayISO();
var elNewDate = document.getElementById("newPriceDate");
if (elNewDate) elNewDate.value = todayISO;
var elBulkDate = document.getElementById("bulkImportDate");
if (elBulkDate) elBulkDate.value = todayISO;

// -------------------------------------------------------------
// Toast & Modal Notification Utilities
// -------------------------------------------------------------

var confirmModalResolver = null;
var appToastTimer = null;
var selectedProfilePresetEmoji = "🎣";
var selectedProfileLang = "";

function showToast(msg, type) {
  var toast = document.getElementById("appToast");
  if (!toast) return;
  if (appToastTimer) {
    clearTimeout(appToastTimer);
    appToastTimer = null;
  }
  toast.className = "app-toast " + (type || "");
  toast.innerText = msg;
  toast.style.display = "inline-flex";
  appToastTimer = setTimeout(function () {
    toast.style.display = "none";
  }, 3500);
}

function showConfirmModal(title, message, confirmText, isDanger) {
  if (typeof confirmModalResolver === "function") {
    var prevResolver = confirmModalResolver;
    confirmModalResolver = null;
    try { prevResolver(false); } catch (e) { }
  }
  return new Promise(function (resolve) {
    confirmModalResolver = resolve;
    var titleEl = document.getElementById("confirmModalTitle");
    var msgEl = document.getElementById("confirmModalMessage");
    var btnEl = document.getElementById("confirmModalBtnConfirm");
    var overlay = document.getElementById("confirmModalOverlay");

    if (titleEl) titleEl.innerText = title || t('confirm_btn');
    if (msgEl) msgEl.innerText = message || "";
    if (btnEl) {
      btnEl.innerText = confirmText || t('confirm_btn');
      btnEl.className = "pill-btn active " + (isDanger ? "danger" : "purple");
    }
    if (overlay) overlay.classList.add("active");
  });
}

function resolveConfirmModal(result) {
  var overlay = document.getElementById("confirmModalOverlay");
  if (overlay) overlay.classList.remove("active");
  if (typeof confirmModalResolver === "function") {
    confirmModalResolver(Boolean(result));
    confirmModalResolver = null;
  }
}

var _authNoticeTimer = null;

function showAuthNotice(msg) {
  var notice = document.getElementById("authNotice");
  if (!notice) return;
  if (_authNoticeTimer) {
    clearTimeout(_authNoticeTimer);
    _authNoticeTimer = null;
  }
  notice.innerText = "🔑 " + (msg || t('auth_notice_default'));
  notice.style.display = "block";
  notice.style.position = "fixed";
  notice.style.bottom = "24px";
  notice.style.left = "50%";
  notice.style.transform = "translateX(-50%)";
  notice.style.zIndex = "var(--z-toast, 10002)";
  _authNoticeTimer = setTimeout(function () {
    _authNoticeTimer = null;
    notice.style.display = "none";
  }, 4000);
}

var BAIT_ICON_IDS = {
  insects: 10,
  vegetal: 2,
  fish: 5,
  dough: 3,
  lures: 22,
  meat: 11,
  shark: 44,
  hook: 1,
  monkfish: 47,
  monster: 52,
  pelican: 46,
  prehistoric: 45,
  star: 48,
  tuna: 49,
  barracuda: 51,
  marlin: 50
};

function getBaitIconUrl(baitCode) {
  if (!baitCode || !BAIT_ICON_IDS[baitCode]) return '';
  return '/images/bait_' + String(baitCode) + '.webp';
}

/**
 * Build an <img> tag for a bait category icon from local images/.
 */
function renderBaitIconImg(baitCode, iconClass, isLazy) {
  var localUrl = getBaitIconUrl(baitCode);
  if (!localUrl) return '';
  return '<img src="' + escapeHtml(localUrl) + '" alt="" class="' + iconClass + '"' +
    (isLazy ? ' loading="lazy"' : '') + ' onerror="this.onerror=null;this.style.display=\'none\';">';
}

/**
 * Render a bait category badge with its category icon and localized label.
 */
function renderBaitHtml(baitCode, containerClass, iconClass) {
  var bName = window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(baitCode) : baitCode;
  var imgHtml = renderBaitIconImg(baitCode, iconClass, true);
  return '<span class="' + containerClass + '">' + imgHtml + '<span>' + escapeHtml(bName) + '</span></span>';
}

function renderBaitTag(baitCode) {
  return renderBaitHtml(baitCode, 'bait-tag', 'bait-tag-icon');
}

function renderBaitInline(baitCode) {
  return renderBaitHtml(baitCode, 'bait-inline', 'bait-inline-icon');
}

function closeAllBaitDropdowns(exceptWrapper) {
  var closedAny = false;
  document.querySelectorAll('.bait-select-wrapper.open').forEach(function (w) {
    if (exceptWrapper && w === exceptWrapper) return;
    w.classList.remove('open');
    var trig = w.querySelector('.bait-custom-trigger');
    if (trig) trig.setAttribute('aria-expanded', 'false');
    closedAny = true;
  });
  return closedAny;
}

function bindGlobalBaitDropdownListeners() {
  if (window._baitDropdownListenersBound || typeof document === 'undefined') return;
  window._baitDropdownListenersBound = true;
  document.addEventListener('click', function (e) {
    var wrapper = e.target && e.target.closest ? e.target.closest('.bait-select-wrapper') : null;
    if (!wrapper) closeAllBaitDropdowns(null);
  });
}

/**
 * Render and sync an image-enabled custom dropdown inside .bait-select-wrapper.
 * Rebuilds the menu DOM only when options or language change.
 */
function syncBaitSelectIcon(selectId, iconId) {
  var selectEl = document.getElementById(selectId);
  if (!selectEl) return;
  var wrapper = selectEl.closest('.bait-select-wrapper');
  if (!wrapper) return;

  bindGlobalBaitDropdownListeners();
  selectEl.classList.add('bait-native-select-hidden');

  var legacyIcon = iconId ? document.getElementById(iconId) : null;
  if (legacyIcon) legacyIcon.style.display = 'none';

  var triggerEl = wrapper.querySelector('.bait-custom-trigger');
  var menuEl = wrapper.querySelector('.bait-custom-menu');

  if (!triggerEl) {
    triggerEl = document.createElement('button');
    triggerEl.type = 'button';
    triggerEl.className = 'filter-control bait-custom-trigger';
    triggerEl.setAttribute('aria-haspopup', 'listbox');
    triggerEl.setAttribute('aria-expanded', 'false');
    triggerEl.onclick = function (e) {
      e.stopPropagation();
      var willOpen = !wrapper.classList.contains('open');
      closeAllBaitDropdowns(willOpen ? wrapper : null);
      wrapper.classList.toggle('open', willOpen);
      triggerEl.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    };
    wrapper.appendChild(triggerEl);
  }

  if (!menuEl) {
    menuEl = document.createElement('div');
    menuEl.className = 'bait-custom-menu';
    menuEl.setAttribute('role', 'listbox');
    menuEl.onclick = function (e) {
      var optBtn = e.target && e.target.closest ? e.target.closest('.bait-custom-option') : null;
      if (!optBtn) return;
      e.stopPropagation();
      var nextVal = optBtn.getAttribute('data-value') || '';
      selectEl.value = nextVal;
      closeAllBaitDropdowns(null);
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      syncBaitSelectIcon(selectId, iconId);
    };
    wrapper.appendChild(menuEl);
  }

  var ariaLabel = selectEl.getAttribute('aria-label');
  if (ariaLabel) {
    triggerEl.setAttribute('aria-label', ariaLabel);
    menuEl.setAttribute('aria-label', ariaLabel);
  }

  var selectedOpt = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
  var curVal = selectEl.value || '';
  var curLabel = selectedOpt ? selectedOpt.textContent : '';
  var curImg = renderBaitIconImg(curVal, 'bait-option-icon', false);

  var triggerSig = curVal + '|' + curLabel;
  if (wrapper._triggerSig !== triggerSig) {
    wrapper._triggerSig = triggerSig;
    triggerEl.innerHTML =
      '<span class="bait-trigger-content">' +
        curImg +
        '<span class="bait-trigger-label">' + escapeHtml(curLabel) + '</span>' +
      '</span>' +
      '<span class="bait-trigger-arrow" aria-hidden="true">▼</span>';
  }

  var optSigParts = [getLang()];
  for (var si = 0; si < selectEl.options.length; si++) {
    optSigParts.push(selectEl.options[si].value + ':' + selectEl.options[si].textContent);
  }
  var menuSig = optSigParts.join('|');

  if (wrapper._menuSig !== menuSig) {
    wrapper._menuSig = menuSig;
    var optsHtml = '';
    for (var i = 0; i < selectEl.options.length; i++) {
      var opt = selectEl.options[i];
      var optVal = opt.value || '';
      var isSel = (optVal === curVal);
      var optImg = renderBaitIconImg(optVal, 'bait-option-icon', false);
      optsHtml += '<button type="button" role="option" class="bait-custom-option' +
        (isSel ? ' active' : '') + '" data-value="' + escapeHtml(optVal) + '" aria-selected="' +
        (isSel ? 'true' : 'false') + '">' +
        optImg +
        '<span>' + escapeHtml(opt.textContent) + '</span>' +
      '</button>';
    }
    menuEl.innerHTML = optsHtml;
  } else if (wrapper._lastSelectedVal !== curVal) {
    var btns = menuEl.querySelectorAll('.bait-custom-option');
    btns.forEach(function (btn) {
      var isSel = (btn.getAttribute('data-value') || '') === curVal;
      btn.classList.toggle('active', isSel);
      btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
    });
  }
  wrapper._lastSelectedVal = curVal;
}

// -------------------------------------------------------------
// Generic Multi-Select Dropdown (reuses the bait dropdown design)
// -------------------------------------------------------------

var MULTI_SELECT = {};

function getMultiSelectLabel(value, allLabelKey) {
  if (!value) return t(allLabelKey || 'opt_rating_all');
  return value + '★';
}

function sortMultiSelectValuesDesc(values) {
  return values.slice().sort(function (a, b) {
    return (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0);
  });
}

/**
 * Render a checkbox-style multi-select dropdown inside a mount element,
 * reusing the bait dropdown trigger/menu markup & styling.
 *
 * cfg: {
 *   id, mountEl | mountId, options: [{ value, label }], selected,
 *   allLabelKey, ariaLabelKey, summaryMax, onChange(values)
 * }
 */
function createMultiSelect(cfg) {
  cfg = cfg || {};
  var mount = cfg.mountEl || (cfg.mountId ? document.getElementById(cfg.mountId) : null);
  if (!mount) return null;

  var options = Array.isArray(cfg.options) ? cfg.options.slice() : [];
  var selected = [];
  var menuSig = '';
  var allLabelKey = cfg.allLabelKey || 'opt_rating_all';
  var summaryMax = typeof cfg.summaryMax === 'number' ? cfg.summaryMax : 4;
  var summaryMode = cfg.summaryMode || 'stars';
  var countLabelKey = cfg.countLabelKey || 'filter_multi_count';

  function sortValues(values) {
    if (typeof cfg.sortValues === 'function') return cfg.sortValues(values);
    if (summaryMode === 'count') {
      var order = options.map(function (opt) { return String(opt.value); });
      return values.slice().sort(function (a, b) {
        return order.indexOf(String(a)) - order.indexOf(String(b));
      });
    }
    return sortMultiSelectValuesDesc(values);
  }

  function getOptionLabel(val) {
    if (!val) return t(allLabelKey);
    if (summaryMode === 'count') {
      for (var i = 0; i < options.length; i++) {
        if (String(options[i].value) === String(val)) return options[i].label;
      }
      return String(val);
    }
    return getMultiSelectLabel(val, allLabelKey);
  }

  function normalizeValues(values) {
    if (!values) return [];
    if (!Array.isArray(values)) values = [values];
    var allowed = options.map(function (opt) { return String(opt.value); });
    var out = [];
    values.forEach(function (v) {
      var s = String(v);
      if (v !== '' && allowed.indexOf(s) !== -1 && out.indexOf(s) === -1) out.push(s);
    });
    return sortValues(out);
  }

  mount.innerHTML = '';

  var wrapper = document.createElement('div');
  wrapper.className = 'bait-select-wrapper multi-select';

  var trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'filter-control bait-custom-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  var menu = document.createElement('div');
  menu.className = 'bait-custom-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-multiselectable', 'true');
  if (cfg.id) menu.id = 'msMenu_' + cfg.id;
  if (cfg.id) trigger.setAttribute('aria-controls', menu.id);

  wrapper.appendChild(trigger);
  wrapper.appendChild(menu);
  mount.appendChild(wrapper);

  selected = normalizeValues(cfg.selected);
  bindGlobalBaitDropdownListeners();
  closeAllBaitDropdowns(null);

  function isOpen() {
    return wrapper.classList.contains('open');
  }

  function setOpen(open) {
    closeAllBaitDropdowns(open ? wrapper : null);
    wrapper.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) fitTriggerSummary();
  }

  trigger.onclick = function (e) {
    e.stopPropagation();
    setOpen(!isOpen());
  };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen()) {
      setOpen(false);
      trigger.focus();
    }
  });

  menu.addEventListener('click', function (e) {
    var optBtn = e.target && e.target.closest ? e.target.closest('.bait-custom-option') : null;
    if (!optBtn) return;
    e.stopPropagation();
    var shouldFocus = document.activeElement === optBtn;
    var nextVal = optBtn.getAttribute('data-value') || '';
    if (!nextVal) {
      selected = [];
    } else {
      var idx = selected.indexOf(nextVal);
      if (idx === -1) selected.push(nextVal);
      else selected.splice(idx, 1);
      selected = sortValues(selected);
    }
    refresh();
    if (shouldFocus) {
      var again = menu.querySelector('.bait-custom-option[data-value="' + nextVal + '"]');
      if (again) again.focus();
    }
    if (typeof cfg.onChange === 'function') cfg.onChange(selected.slice());
  });

  function fullSummaryText() {
    if (!selected.length) return t(allLabelKey, { count: options.length });
    return sortValues(selected).map(function (v) {
      return getOptionLabel(v);
    }).join(', ');
  }

  function buildCompactSummary(values, count) {
    var shown = values.slice(0, count);
    // Compact form: only the last shown value keeps the star ("1, 2, 3★").
    var text = shown.map(function (v, i) {
      return i === shown.length - 1 ? v + '★' : v;
    }).join(', ');
    return count < values.length ? text + '…' : text;
  }

  function fitTriggerSummary() {
    var labelEl = trigger.querySelector('.bait-trigger-label');
    if (!labelEl) return;

    var values = sortValues(selected);
    if (!values.length) {
      labelEl.textContent = t(allLabelKey, { count: options.length });
      return;
    }

    if (summaryMode === 'count') {
      labelEl.textContent = values.length === 1
        ? getOptionLabel(values[0])
        : t(countLabelKey, { count: values.length });
      return;
    }

    // Hidden containers (inactive tabs) have no measurable width: fall back to
    // the configured cap and refit once the trigger becomes visible.
    if (!trigger.clientWidth) {
      labelEl.textContent = buildCompactSummary(values, Math.min(values.length, summaryMax));
      return;
    }

    for (var count = values.length; count > 1; count--) {
      labelEl.textContent = buildCompactSummary(values, count);
      if (labelEl.scrollWidth <= labelEl.clientWidth + 1) return;
    }
    labelEl.textContent = buildCompactSummary(values, 1);
  }

  var _fitFrame = null;
  function scheduleSummaryFit() {
    if (_fitFrame !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      _fitFrame = requestAnimationFrame(function () {
        _fitFrame = null;
        fitTriggerSummary();
      });
    } else {
      fitTriggerSummary();
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', scheduleSummaryFit);
  }

  function updateTrigger() {
    var full = fullSummaryText();
    trigger.innerHTML =
      '<span class="bait-trigger-content">' +
        '<span class="bait-trigger-label"></span>' +
      '</span>' +
      '<span class="bait-trigger-arrow" aria-hidden="true">▼</span>';
    fitTriggerSummary();
    trigger.title = full;
    trigger.setAttribute('aria-label', t(cfg.ariaLabelKey || 'filter_rating_label') + ': ' + full);
  }

  function buildMenuHtml() {
    var html = '<button type="button" role="option" class="bait-custom-option multiselect-option' +
      (selected.length ? '' : ' active') + '" data-value="" aria-selected="' +
      (selected.length ? 'false' : 'true') + '">' +
        '<span class="ms-check" aria-hidden="true">✓</span>' +
        '<span class="ms-option-label">' + escapeHtml(t(allLabelKey, { count: options.length })) + '</span>' +
      '</button>';
    options.forEach(function (opt) {
      var val = String(opt.value);
      var isSel = selected.indexOf(val) !== -1;
      html += '<button type="button" role="option" class="bait-custom-option multiselect-option' +
        (isSel ? ' active' : '') + '" data-value="' + escapeHtml(val) + '" aria-selected="' +
        (isSel ? 'true' : 'false') + '">' +
          '<span class="ms-check" aria-hidden="true">✓</span>' +
          '<span class="ms-option-label">' + escapeHtml(opt.label) + '</span>' +
        '</button>';
    });
    return html;
  }

  function renderMenu(force) {
    var sig = selected.join(',') + '|' + t(allLabelKey) + '|' +
      options.map(function (o) { return o.value + ':' + o.label; }).join('|');
    if (!force && sig === menuSig) return;
    menuSig = sig;
    menu.innerHTML = buildMenuHtml();
  }

  function refresh() {
    updateTrigger();
    renderMenu(false);
    scheduleSummaryFit();
  }

  var api = {
    wrapperEl: wrapper,
    triggerEl: trigger,
    menuEl: menu,
    getValues: function () { return selected.slice(); },
    setValues: function (values) {
      selected = normalizeValues(values);
      refresh();
      return api;
    },
    setOptions: function (nextOptions) {
      options = Array.isArray(nextOptions) ? nextOptions.slice() : [];
      selected = normalizeValues(selected);
      refresh();
      return api;
    },
    reset: function () {
      selected = [];
      refresh();
      return api;
    },
    refresh: function () { refresh(); return api; }
  };

  if (cfg.id) MULTI_SELECT[cfg.id] = api;
  refresh();
  return api;
}

// -------------------------------------------------------------
// Shared Time, Date & Filter Helpers (Memoized)
// -------------------------------------------------------------

var _parsedTimeCache = new Map();
var _parsedDateCache = new Map();

function parseTimeWindowsToMinutes(rawTimes) {
  if (!rawTimes || rawTimes.length === 0) return [[0, 1440]];
  var key = rawTimes.join(',');
  var cached = _parsedTimeCache.get(key);
  if (cached) return cached;

  var ranges = [];
  for (var i = 0; i < rawTimes.length; i++) {
    var clean = String(rawTimes[i] || '').trim();
    if (clean.indexOf('-') === -1) continue;
    var parts = clean.split('-');
    var sParts = parts[0].split(':').map(Number);
    var eParts = parts[1].split(':').map(Number);
    var st = (sParts[0] || 0) * 60 + (sParts[1] || 0);
    var et = (eParts[0] || 0) * 60 + (eParts[1] || 0);
    if (et === 0) et = 1440;
    if (et <= st) {
      ranges.push([st, 1440], [0, et]);
    } else {
      ranges.push([st, et]);
    }
  }
  var out = ranges.length > 0 ? ranges : [[0, 1440]];
  _parsedTimeCache.set(key, out);
  return out;
}

function parseDateWindowsToMMDD(rawDates) {
  if (!rawDates || rawDates.length === 0) return [[101, 1231]];
  var key = rawDates.join(',');
  var cached = _parsedDateCache.get(key);
  if (cached) return cached;

  var ranges = [];
  for (var i = 0; i < rawDates.length; i++) {
    var clean = String(rawDates[i] || '').trim();
    if (clean.indexOf('-') === -1) continue;
    var parts = clean.split('-');
    var sParts = parts[0].split('.').map(Number);
    var eParts = parts[1].split('.').map(Number);
    var sm = sParts[0] || 1;
    var sd = sParts[1] || 1;
    var em = eParts[0] || 12;
    var ed = eParts[1] || 31;
    var sVal = sm * 100 + sd;
    // Treat 02.28 range end as valid on leap day 02.29 as well
    var eVal = (em === 2 && ed === 28) ? 229 : (em * 100 + ed);
    if (eVal < sVal) {
      ranges.push([sVal, 1231], [101, eVal]);
    } else {
      ranges.push([sVal, eVal]);
    }
  }
  var out = ranges.length > 0 ? ranges : [[101, 1231]];
  _parsedDateCache.set(key, out);
  return out;
}

function isFishInSeasonOnUtcDate(rawDates, month, day) {
  if (!Array.isArray(rawDates) || rawDates.length === 0) return true;
  var curVal = month * 100 + day;
  var ranges = parseDateWindowsToMMDD(rawDates);
  for (var i = 0; i < ranges.length; i++) {
    if (curVal >= ranges[i][0] && curVal <= ranges[i][1]) return true;
  }
  return false;
}

function createTimeNowContext(dateObj) {
  var d = dateObj || new Date();
  return {
    utcMonth: d.getUTCMonth() + 1,
    utcDay: d.getUTCDate(),
    utcMinutes: d.getUTCHours() * 60 + d.getUTCMinutes()
  };
}

function isFishInSeasonNow(rawDates, nowCtx) {
  if (!rawDates || rawDates.length === 0) return true;
  if (nowCtx && nowCtx.utcMonth && nowCtx.utcDay) {
    return isFishInSeasonOnUtcDate(rawDates, nowCtx.utcMonth, nowCtx.utcDay);
  }
  var now = new Date();
  return isFishInSeasonOnUtcDate(rawDates, now.getUTCMonth() + 1, now.getUTCDate());
}

function isFishActiveAtUTCHour(rawTimes, testUtcHour) {
  if (!rawTimes || rawTimes.length === 0) return true;
  var cur = testUtcHour * 60;
  var ranges = parseTimeWindowsToMinutes(rawTimes);
  for (var i = 0; i < ranges.length; i++) {
    if (cur >= ranges[i][0] && cur <= ranges[i][1]) return true;
  }
  return false;
}

function isFishActiveAtLocalHour(rawTimes, testLocalHour) {
  if (userTimezone === "utc") {
    return isFishActiveAtUTCHour(rawTimes, testLocalHour);
  }
  var d = new Date();
  d.setHours(testLocalHour, 0, 0, 0);
  return isFishActiveAtUTCHour(rawTimes, d.getUTCHours());
}

var SIBIRI_LOCATION_KEY = 'location_6';
var SIBIRI_THAW_MINUTES = 20;

function isSibiriThawed(nowCtxOrDate) {
  if (nowCtxOrDate instanceof Date) {
    return nowCtxOrDate.getUTCMinutes() < SIBIRI_THAW_MINUTES;
  }
  if (nowCtxOrDate && typeof nowCtxOrDate.utcMinutes === 'number') {
    var m = ((nowCtxOrDate.utcMinutes % 60) + 60) % 60;
    return m < SIBIRI_THAW_MINUTES;
  }
  return new Date().getUTCMinutes() < SIBIRI_THAW_MINUTES;
}

function isFishInSibiri(fish) {
  return !!(fish && Array.isArray(fish.locations) && fish.locations.indexOf(SIBIRI_LOCATION_KEY) !== -1);
}

function isSibiriOnlyFish(fish) {
  return !!(fish && Array.isArray(fish.locations) && fish.locations.length === 1 && fish.locations[0] === SIBIRI_LOCATION_KEY);
}

function getSibiriThawMinuteWindow(tzMode) {
  var mode = tzMode || (typeof userTimezone !== 'undefined' ? userTimezone : 'local');
  var startMin = 0;
  if (mode !== 'utc') {
    var d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    startMin = d.getMinutes();
  }
  var endMin = (startMin + SIBIRI_THAW_MINUTES) % 60;
  var pad = function (n) { return String(n).padStart(2, '0'); };
  return {
    startMin: startMin,
    endMin: endMin,
    label: ':' + pad(startMin) + '–:' + pad(endMin),
    utcLabel: ':00–:20',
    differsFromUtc: startMin !== 0
  };
}

function getSibiriTimerState(dateObj) {
  var now = (dateObj instanceof Date) ? dateObj : new Date();
  var utcMin = now.getUTCMinutes();
  var utcSec = now.getUTCSeconds();
  var secInHour = utcMin * 60 + utcSec;
  var thawSeconds = SIBIRI_THAW_MINUTES * 60;
  var isThawed = secInHour < thawSeconds;
  var secondsRemaining = isThawed ? (thawSeconds - secInHour) : (3600 - secInHour);
  var mm = Math.floor(secondsRemaining / 60);
  var ss = secondsRemaining % 60;
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var curHourStart = new Date(now.getTime());
  curHourStart.setUTCMinutes(0, 0, 0);
  var windowStartDate = isThawed
    ? curHourStart
    : new Date(curHourStart.getTime() + 3600000);
  var windowEndDate = new Date(windowStartDate.getTime() + thawSeconds * 1000);
  return {
    isThawed: isThawed,
    secondsRemaining: secondsRemaining,
    minutesRemaining: Math.ceil(secondsRemaining / 60),
    countdownText: pad(mm) + ':' + pad(ss),
    progressPct: isThawed
      ? Math.round(((thawSeconds - secondsRemaining) / thawSeconds) * 100)
      : Math.round(((3600 - thawSeconds - secondsRemaining) / (3600 - thawSeconds)) * 100),
    windowStartDate: windowStartDate,
    windowEndDate: windowEndDate
  };
}

function formatSibiriWindowRange(state, tzMode) {
  var st = state || getSibiriTimerState();
  var mode = tzMode || (typeof userTimezone !== 'undefined' ? userTimezone : 'local');
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var fmt = function (d) {
    if (mode === 'utc') {
      return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    }
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  return fmt(st.windowStartDate) + '–' + fmt(st.windowEndDate) + (mode === 'utc' ? ' UTC' : '');
}

function isFishActiveNow(rawTimes, rawDates, nowCtx) {
  if (rawDates && rawDates.length > 0 && !isFishInSeasonNow(rawDates, nowCtx)) {
    return false;
  }
  if (!rawTimes || rawTimes.length === 0) return true;
  var curUtcMinutes;
  if (nowCtx && typeof nowCtx.utcMinutes === 'number') {
    curUtcMinutes = nowCtx.utcMinutes;
  } else {
    var now = new Date();
    curUtcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  }
  var ranges = parseTimeWindowsToMinutes(rawTimes);
  for (var i = 0; i < ranges.length; i++) {
    if (curUtcMinutes >= ranges[i][0] && curUtcMinutes <= ranges[i][1]) return true;
  }
  return false;
}

function isFishCatchableNow(fish, nowCtx, locKey) {
  if (!fish) return false;
  if (!isFishActiveNow(fish.raw_times, fish.raw_dates, nowCtx)) return false;
  if (locKey === SIBIRI_LOCATION_KEY) {
    if (!isSibiriThawed(nowCtx)) return false;
  } else if (!locKey && isSibiriOnlyFish(fish)) {
    if (!isSibiriThawed(nowCtx)) return false;
  }
  return true;
}

function matchesFishTimeFilter(f, timeVal, nowCtx, locFilter) {
  if (!f) return false;
  if (!timeVal) return true;
  if (timeVal === "now") {
    if (Array.isArray(locFilter) && locFilter.length > 0) {
      if (!isFishActiveNow(f.raw_times, f.raw_dates, nowCtx)) return false;
      var fLocs = Array.isArray(f.locations) ? f.locations : [];
      var fPlaces = Array.isArray(f.places) ? f.places : [];
      var hasOpenLoc = false;
      for (var li = 0; li < locFilter.length; li++) {
        var lk = locFilter[li];
        var inLoc = fLocs.indexOf(lk) !== -1 || fPlaces.indexOf(lk) !== -1;
        if (!inLoc) continue;
        if (lk !== SIBIRI_LOCATION_KEY || isSibiriThawed(nowCtx)) {
          hasOpenLoc = true;
          break;
        }
      }
      return hasOpenLoc;
    }
    return isFishCatchableNow(f, nowCtx, typeof locFilter === 'string' ? locFilter : '');
  }
  if (timeVal === "seasonal") return !!(f.raw_dates && f.raw_dates.length > 0);
  if (timeVal === "night") return !!f.is_night;
  if (timeVal === "day") return !f.is_night;
  if (timeVal === "morning") return isFishActiveAtLocalHour(f.raw_times, 9);
  if (timeVal === "afternoon") return isFishActiveAtLocalHour(f.raw_times, 15);
  if (timeVal === "evening") return isFishActiveAtLocalHour(f.raw_times, 21);
  if (timeVal === "deepnight") return isFishActiveAtLocalHour(f.raw_times, 3);
  return true;
}

function matchesFishRatingFilter(f, ratingVal) {
  if (!f) return false;
  var vals;
  if (Array.isArray(ratingVal)) vals = ratingVal;
  else if (ratingVal === null || ratingVal === undefined || ratingVal === "") vals = [];
  else vals = [ratingVal];
  if (!vals.length) return true;
  var wanted = [];
  for (var i = 0; i < vals.length; i++) {
    var num = parseInt(vals[i], 10);
    if (isFinite(num) && wanted.indexOf(num) === -1) wanted.push(num);
  }
  if (!wanted.length) return true;
  return wanted.indexOf(f.rating || 1) !== -1;
}

// -------------------------------------------------------------
// Smart Bait Competition & Recommendation Engine (Indexed + Memoized)
// -------------------------------------------------------------

var EFPT_PARENT_MAP = {
  EFPT_LOST_VALLEY_POND_1: ['location_108'],
  EFPT_LOST_VALLEY_POND_2: ['location_108'],
  EFPT_SEAGULL_HARBOR_BOAT: ['location_8'],
  EFPT_PANHEIRA_BEACH_JETTY: ['location_3'],
  EFPT_COOL_MOUNTAIN_RAFT: ['location_4'],
  EFPT_THOMBANI_TOWN_AFRICAN_LAKE: ['location_9'],
  EFPT_CLUB_AREA_SALT: ['location_112'],
  EFPT_CLUB_AREA_FRESH: ['location_112'],
  EFPT_PALM_ISLAND_ZONE_A: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_B: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_C: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_D: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_E: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_F: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_G: ['location_11', 'location_204'],
  EFPT_PALM_ISLAND_ZONE_H: ['location_11', 'location_204']
};

var RATING_SPAWN_WEIGHTS = { 1: 0.58, 2: 0.24, 3: 0.067, 4: 0.017, 5: 0.00096 };

/**
 * Store value priority per bait category (higher = cheaper / better store value).
 * Derived from in-game shop prices (`data/raw/baits.json` / `js/guide.js`):
 *   hook (0 FC, ∞) > dough (0 FC, 75x) > vegetal (40/FC + 1.98 FB/u) >
 *   lures (25/FC + 6.0 FB/u) > insects (20/FC + 7.5 FB/u) >
 *   unlimited Pirate Cave lures (monkfish 49 FC, star 129 FC, pelican 199 FC) >
 *   meat (10/FC) > fish (7.5/FC) > shark/prehistoric (5/FC) > special craft baits.
 */
var BAIT_ECONOMY_RANK = {
  hook: 1000,
  dough: 900,
  vegetal: 400,
  lures: 250,
  insects: 200,
  monkfish: 150,
  star: 140,
  pelican: 130,
  meat: 100,
  fish: 75,
  shark: 50,
  prehistoric: 50,
  tuna: 20,
  marlin: 20,
  barracuda: 20,
  monster: 20
};

function getBaitEconomyRank(baitCode) {
  return BAIT_ECONOMY_RANK[baitCode] || 50;
}

function formatChancePctValue(rawChance) {
  var v = Number(rawChance) || 0;
  if (v <= 0) return 0;
  if (v >= 10) return Math.min(99, Math.round(v * 10) / 10);
  if (v >= 1) return Math.round(v * 10) / 10;
  if (v >= 0.01) return Math.round(v * 100) / 100;
  return Math.max(0.0001, Math.round(v * 10000) / 10000);
}

function getFishPlacesForLocation(fish, locKey) {
  if (!fish || !Array.isArray(fish.places) || fish.places.length === 0) return [null];
  if (fish._placesByLoc && fish._placesByLoc[locKey]) return fish._placesByLoc[locKey];
  var matching = fish.places.filter(function (p) {
    if (!p) return false;
    var parents = EFPT_PARENT_MAP[p];
    return !parents || parents.indexOf(locKey) !== -1;
  });
  var res = matching.length > 0 ? matching : [null];
  if (fish._placesByLoc) fish._placesByLoc[locKey] = res;
  return res;
}

function isFishInSpot(fish, locKey, placeKey) {
  if (!fish) return false;
  var hasLoc = (Array.isArray(fish.locations) && fish.locations.indexOf(locKey) !== -1) ||
    (locKey === 'location_112' && Boolean(fish.is_club));
  if (!hasLoc) return false;
  var placesInLoc = getFishPlacesForLocation(fish, locKey);
  if (placesInLoc.indexOf(null) !== -1) return true;
  return placesInLoc.indexOf(placeKey || null) !== -1;
}

function doNumericRangesOverlap(rangesA, rangesB, inclusive) {
  for (var i = 0; i < rangesA.length; i++) {
    for (var j = 0; j < rangesB.length; j++) {
      var s = Math.max(rangesA[i][0], rangesB[j][0]);
      var e = Math.min(rangesA[i][1], rangesB[j][1]);
      if (inclusive ? (s <= e) : (s < e)) return true;
    }
  }
  return false;
}

/**
 * Normalizes a fish's rarity_factor (defaults to 1.0, clamped to (0, 1]).
 */
function getFishRarityFactor(fish) {
  if (!fish) return 1.0;
  var rf = (typeof fish.rarity_factor === 'number') ? fish.rarity_factor : parseFloat(fish.rarity_factor);
  return (isFinite(rf) && rf > 0) ? Math.min(1, rf) : 1.0;
}

/**
 * Estimates relative spawn weight for a fish from its star rating catch chance
 * (`RATING_SPAWN_WEIGHTS`) and `rarity_factor`.
 * Lower values mean rarer fish (less likely to appear as unwanted bycatch).
 */
function getFishSpawnWeight(fish) {
  if (!fish) return 0.067;
  if (typeof fish._spawnWeight === 'number') return fish._spawnWeight;
  var starWeight = RATING_SPAWN_WEIGHTS[fish.rating] || 0.067;
  return starWeight * getFishRarityFactor(fish);
}

// Build static pre-parsed metadata & spot index once at startup
var _spotFishesIndex = new Map();
var _baitRecCache = new Map();

(function buildStaticSpotIndex() {
  if (!Array.isArray(allFishes) || allFishes.length === 0) return;
  var locPlacesMap = Object.create(null);

  allFishes.forEach(function (f) {
    if (!f) return;
    f._spawnWeight = getFishSpawnWeight(f);
    f._baitsSet = new Set(Array.isArray(f.baits) ? f.baits : []);
    f._placesByLoc = Object.create(null);
    f._timeRanges = (f.raw_times && f.raw_times.length) ? parseTimeWindowsToMinutes(f.raw_times) : null;
    f._dateRanges = (f.raw_dates && f.raw_dates.length) ? parseDateWindowsToMMDD(f.raw_dates) : null;

    var locs = (Array.isArray(f.locations) && f.locations.length)
      ? f.locations.slice()
      : [];
    if (f.is_club && locs.indexOf('location_112') === -1) {
      locs.push('location_112');
    }

    locs.forEach(function (locKey) {
      if (!locPlacesMap[locKey]) locPlacesMap[locKey] = new Set();
      var places = getFishPlacesForLocation(f, locKey);
      places.forEach(function (pk) {
        locPlacesMap[locKey].add(pk || '');
      });
    });
  });

  Object.keys(locPlacesMap).forEach(function (locKey) {
    var candidates = allFishes.filter(function (f) {
      return (Array.isArray(f.locations) && f.locations.indexOf(locKey) !== -1) ||
        (locKey === 'location_112' && Boolean(f.is_club));
    });

    locPlacesMap[locKey].forEach(function (placeStr) {
      var placeKey = placeStr || null;
      var pool = candidates.filter(function (f) {
        return isFishInSpot(f, locKey, placeKey);
      });
      _spotFishesIndex.set(locKey + '|' + placeStr, pool);
    });
  });
})();

function formatCompetitorCountLabel(count) {
  var num = Math.max(0, parseInt(count, 10) || 0);
  if (num === 0) return t('advisor_comp_zero');
  return t('advisor_comp_count', { count: num });
}

function compareBaitScores(a, b) {
  var rawA = (typeof a.rawChance === 'number') ? a.rawChance : (a.chancePct || 0);
  var rawB = (typeof b.rawChance === 'number') ? b.rawChance : (b.chancePct || 0);
  var chanceDiff = rawB - rawA;
  if (Math.abs(chanceDiff) > 1e-9) return chanceDiff;
  var econDiff = getBaitEconomyRank(b.bait) - getBaitEconomyRank(a.bait);
  if (econDiff !== 0) return econDiff;
  var weightDiff = (a.competitorWeight || 0) - (b.competitorWeight || 0);
  if (Math.abs(weightDiff) > 1e-9) return weightDiff;
  return ((a.competitorCount || 0) - (b.competitorCount || 0)) ||
    ((a.commonCount || 0) - (b.commonCount || 0));
}

function isBaitScoreTied(a, b) {
  if (!a || !b) return false;
  var rawA = (typeof a.rawChance === 'number') ? a.rawChance : (a.chancePct || 0);
  var rawB = (typeof b.rawChance === 'number') ? b.rawChance : (b.chancePct || 0);
  return Boolean(
    Math.abs(rawA - rawB) <= 1e-9 &&
    getBaitEconomyRank(a.bait) === getBaitEconomyRank(b.bait) &&
    Math.abs((a.competitorWeight || 0) - (b.competitorWeight || 0)) <= 1e-9 &&
    (a.competitorCount || 0) === (b.competitorCount || 0) &&
    (a.commonCount || 0) === (b.commonCount || 0)
  );
}

/**
 * Returns the active backyard fish pool (Set of fish IDs) for `location_300`
 * competitor filtering, or null when no player backyard pond is active.
 */
function getActiveBackyardPool() {
  if (typeof activePlayerBackyardFilter !== 'undefined' &&
      activePlayerBackyardFilter &&
      activePlayerBackyardFilter.fishIds &&
      activePlayerBackyardFilter.fishIds.size > 0) {
    return activePlayerBackyardFilter.fishIds;
  }
  if (typeof backyardFishIds !== 'undefined' && backyardFishIds && backyardFishIds.size > 0) {
    return backyardFishIds;
  }
  return null;
}

/**
 * Ranks a fish's valid baits per location/sub-area by fewest competing fish
 * and lowest competitor spawn weight (uses spot index + memoization).
 */
function computeFishBaitRecommendations(fish, options) {
  var opts = options || {};
  var timeMode = opts.timeMode || 'overlap';
  var result = { spots: [], bestOverall: null, timeMode: timeMode };
  if (!fish || !Array.isArray(allFishes)) return result;

  var filterLoc = opts.filterLoc || '';
  var filterArea = opts.filterArea || '';
  var onlyUnlockedClub = Boolean(opts.onlyUnlockedClub);
  var backyardPool = ('backyardPool' in opts)
    ? ((opts.backyardPool && opts.backyardPool.size > 0) ? opts.backyardPool : null)
    : getActiveBackyardPool();
  var luckyRaftPool = ('luckyRaftPool' in opts)
    ? (opts.luckyRaftPool instanceof Set ? opts.luckyRaftPool : null)
    : getActiveLuckyRaftPool();
  var fossilPool = ('fossilPool' in opts)
    ? (opts.fossilPool instanceof Set ? opts.fossilPool : null)
    : getActiveFossilPool();
  var factoryPool = ('factoryPool' in opts)
    ? (opts.factoryPool instanceof Set ? opts.factoryPool : null)
    : getActiveFactoryPool();
  var nowCtx = opts.nowCtx || (timeMode === 'now' ? createTimeNowContext() : null);
  var lang = getLang();

  var locKeys = (Array.isArray(fish.locations) && fish.locations.length)
    ? fish.locations.slice()
    : (fish.is_club ? ['location_112'] : []);
  if (filterLoc && locKeys.indexOf(filterLoc) !== -1) {
    locKeys = [filterLoc];
  }

  var cacheKey = lang + '|' + timeMode + '|' + fish.id + '|' + filterLoc + '|' + filterArea;
  if (timeMode === 'now') {
    var nowMin = Math.floor(Date.now() / 60000);
    cacheKey = nowMin + '|' + cacheKey;
  }
  if (onlyUnlockedClub) {
    cacheKey += '|club:' + currentClubPoints + ':' +
      currentClubUnlockedFcFishIds.size + ':' + currentClubUnlockedMonsterIds.size;
  }
  if (backyardPool && locKeys.indexOf('location_300') !== -1) {
    cacheKey += '|by:' + Array.from(backyardPool).sort(function (a, b) { return a - b; }).join(',');
  }
  if (luckyRaftPool && locKeys.indexOf('location_12') !== -1) {
    cacheKey += '|lr:' + Array.from(luckyRaftPool).sort(function (a, b) { return a - b; }).join(',');
  }
  if (fossilPool && locKeys.indexOf('location_108') !== -1) {
    cacheKey += '|fos:' + Array.from(fossilPool).sort(function (a, b) { return a - b; }).join(',');
  }
  if (factoryPool && locKeys.indexOf('location_113') !== -1) {
    cacheKey += '|fac:' + Array.from(factoryPool).sort(function (a, b) { return a - b; }).join(',');
  }

  var cachedRec = _baitRecCache.get(cacheKey);
  if (cachedRec) return cachedRec;

  // Keep cache bounded when switching UTC minutes over long-lived tabs
  if (_baitRecCache.size > 4000) {
    _baitRecCache.clear();
  }

  var targetRating = fish.rating || 1;
  var targetRf = getFishRarityFactor(fish);
  var targetStarRate = RATING_SPAWN_WEIGHTS[targetRating] || 0.067;
  var targetBaits = Array.isArray(fish.baits) ? fish.baits : [];
  var targetTimeRanges = fish._timeRanges || (fish.raw_times && fish.raw_times.length ? parseTimeWindowsToMinutes(fish.raw_times) : null);
  var targetDateRanges = fish._dateRanges || (fish.raw_dates && fish.raw_dates.length ? parseDateWindowsToMMDD(fish.raw_dates) : null);
  var spots = [];

  locKeys.forEach(function (locKey) {
    var places = getFishPlacesForLocation(fish, locKey);
    if (filterArea === AREA_FILTER_ANY) {
      // "Anywhere" filter: evaluate only the general/shore spot of the location.
      places = places.indexOf(null) !== -1 ? [null] : [];
    } else if (filterArea && places.indexOf(filterArea) !== -1) {
      places = [filterArea];
    }

    places.forEach(function (placeKey) {
      var spotKey = locKey + '|' + (placeKey || '');
      var indexedPool = _spotFishesIndex.get(spotKey) || allFishes;
      var spotFishes = [];

      for (var idx = 0; idx < indexedPool.length; idx++) {
        var other = indexedPool[idx];
        if (!other || other.id === fish.id) continue;
        if (indexedPool === allFishes && !isFishInSpot(other, locKey, placeKey)) continue;
        if (onlyUnlockedClub && locKey === 'location_112' && typeof getUnlockStatus === 'function') {
          if (!getUnlockStatus(other, currentClubPoints).isUnlocked) continue;
        }
        if (backyardPool && locKey === 'location_300') {
          if (!backyardPool.has(other.id)) continue;
        }
        if (luckyRaftPool && locKey === 'location_12') {
          if (!luckyRaftPool.has(other.id)) continue;
        }
        if (fossilPool && locKey === 'location_108') {
          if (!fossilPool.has(other.id)) continue;
        }
        if (factoryPool && locKey === 'location_113') {
          if (!factoryPool.has(other.id)) continue;
        }
        if (timeMode === 'now') {
          if (!isFishActiveNow(other.raw_times, other.raw_dates, nowCtx)) continue;
        } else if (timeMode === 'overlap') {
          if (targetTimeRanges && other._timeRanges && !doNumericRangesOverlap(targetTimeRanges, other._timeRanges, false)) {
            continue;
          }
          if (targetDateRanges && other._dateRanges && !doNumericRangesOverlap(targetDateRanges, other._dateRanges, true)) {
            continue;
          }
        }
        spotFishes.push(other);
      }

      var baitResults = targetBaits.map(function (baitCode) {
        var competitors = [];
        var sameRatingCount = 0;
        var sameRatingRfSum = targetRf;
        var commonCount = 0;
        var midCount = 0;
        var rareCount = 0;
        var competitorWeight = 0;
        var starCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        for (var si = 0; si < spotFishes.length; si++) {
          var cand = spotFishes[si];
          if (cand._baitsSet ? cand._baitsSet.has(baitCode) : (Array.isArray(cand.baits) && cand.baits.indexOf(baitCode) !== -1)) {
            competitors.push(cand);
            var candRating = cand.rating || 1;
            var candWeight = getFishSpawnWeight(cand);
            if (starCounts[candRating] !== undefined) starCounts[candRating]++;
            if (candRating === targetRating) {
              sameRatingCount++;
              sameRatingRfSum += getFishRarityFactor(cand);
            }
            if (candRating <= 2) commonCount++;
            else if (candRating === 3) midCount++;
            else rareCount++;
            competitorWeight += candWeight;
          }
        }

        var competitorCount = competitors.length;
        var availableRaritiesCount = 0;
        for (var sr = 1; sr <= 5; sr++) {
          if (starCounts[sr] > 0 || sr === targetRating) availableRaritiesCount++;
        }
        availableRaritiesCount = Math.max(1, availableRaritiesCount);
        var rawChance = (targetStarRate * 100) * (targetRf / Math.max(1, sameRatingRfSum));
        var chancePct = formatChancePctValue(rawChance);

        return {
          bait: baitCode,
          competitors: competitors,
          _competitorsSorted: false,
          availableRaritiesCount: availableRaritiesCount,
          starCounts: starCounts,
          sameRatingCount: sameRatingCount,
          competitorCount: competitorCount,
          commonCount: commonCount,
          midCount: midCount,
          rareCount: rareCount,
          competitorWeight: competitorWeight,
          rawChance: rawChance,
          chancePct: chancePct,
          isBestInSpot: false,
          isBestOverall: false
        };
      });

      baitResults.sort(compareBaitScores);

      if (baitResults.length > 0) {
        var topInSpot = baitResults[0];
        baitResults.forEach(function (bItem) {
          if (isBaitScoreTied(bItem, topInSpot)) {
            bItem.isBestInSpot = true;
          }
        });
      }

      var locLabel = (window.FISHAO_I18N && window.FISHAO_I18N.getLocationName)
        ? window.FISHAO_I18N.getLocationName(locKey)
        : locKey;
      var areaLabel = placeKey
        ? ((window.FISHAO_I18N && window.FISHAO_I18N.getLocationName) ? window.FISHAO_I18N.getLocationName(placeKey) : placeKey)
        : '';

      spots.push({
        locKey: locKey,
        placeKey: placeKey,
        locLabel: locLabel,
        areaLabel: areaLabel,
        baits: baitResults,
        bestBait: baitResults.length ? baitResults[0] : null
      });
    });
  });

  spots.sort(function (a, b) {
    if (!a.bestBait && !b.bestBait) return 0;
    if (!a.bestBait) return 1;
    if (!b.bestBait) return -1;
    return compareBaitScores(a.bestBait, b.bestBait);
  });

  if (spots.length > 0 && spots[0].bestBait) {
    var topSpotBest = spots[0].bestBait;
    result.bestOverall = {
      locKey: spots[0].locKey,
      placeKey: spots[0].placeKey,
      locLabel: spots[0].locLabel,
      areaLabel: spots[0].areaLabel,
      bait: topSpotBest.bait,
      starCounts: topSpotBest.starCounts,
      sameRatingCount: topSpotBest.sameRatingCount,
      competitorCount: topSpotBest.competitorCount,
      commonCount: topSpotBest.commonCount,
      midCount: topSpotBest.midCount,
      rareCount: topSpotBest.rareCount,
      competitorWeight: topSpotBest.competitorWeight,
      rawChance: topSpotBest.rawChance,
      chancePct: topSpotBest.chancePct
    };

    spots.forEach(function (spot) {
      spot.baits.forEach(function (bItem) {
        if (isBaitScoreTied(bItem, topSpotBest)) {
          bItem.isBestOverall = true;
        }
      });
    });
  }

  result.spots = spots;
  _baitRecCache.set(cacheKey, result);
  return result;
}

/**
 * Renders the table bait cell with best-bait sorting, highlight, and competition counts
 * evaluated in the active location/area/time filter context.
 */
function renderFishBaitsCell(fish, filterCtx) {
  if (!fish || !Array.isArray(fish.baits) || fish.baits.length === 0) return '';

  var locFilter, areaFilter, timeMode, hideLocked;
  if (filterCtx) {
    locFilter = filterCtx.locFilter;
    areaFilter = filterCtx.areaFilter;
    timeMode = filterCtx.timeMode;
    hideLocked = filterCtx.hideLocked;
  } else {
    var areaEl = document.getElementById('areaFilter');
    var hideLockedEl = document.getElementById('hideLockedCheckbox');
    var singleLoc = (typeof locationFilterValues !== 'undefined' && locationFilterValues.length === 1)
      ? locationFilterValues[0]
      : '';
    locFilter = (currentView === 'club')
      ? 'location_112'
      : (currentView === 'moray'
        ? MORAY_LOCATION_KEY
        : (currentView === 'lucky_raft' ? LUCKY_RAFT_LOCATION_KEY : singleLoc));
    areaFilter = (areaEl && areaEl.value) || '';
    timeMode = filterNowActive ? 'now' : 'overlap';
    hideLocked = (currentView === 'club' && hideLockedEl && hideLockedEl.checked);
  }

  var backyardPool = (filterCtx && 'backyardPool' in filterCtx)
    ? filterCtx.backyardPool
    : getActiveBackyardPool();
  var luckyRaftPool = (filterCtx && 'luckyRaftPool' in filterCtx)
    ? filterCtx.luckyRaftPool
    : getActiveLuckyRaftPool();
  var fossilPool = (filterCtx && 'fossilPool' in filterCtx)
    ? filterCtx.fossilPool
    : getActiveFossilPool();
  var factoryPool = (filterCtx && 'factoryPool' in filterCtx)
    ? filterCtx.factoryPool
    : getActiveFactoryPool();

  var rec = computeFishBaitRecommendations(fish, {
    timeMode: timeMode,
    filterLoc: locFilter,
    filterArea: areaFilter,
    onlyUnlockedClub: hideLocked,
    backyardPool: backyardPool,
    luckyRaftPool: luckyRaftPool,
    fossilPool: fossilPool,
    factoryPool: factoryPool
  });

  if (!rec.spots.length) {
    return fish.baits.map(function (b) { return renderBaitTag(b); }).join('');
  }

  var baitSummaries = fish.baits.map(function (baitCode) {
    var bestMatch = null;
    rec.spots.forEach(function (spot) {
      for (var i = 0; i < spot.baits.length; i++) {
        var bItem = spot.baits[i];
        if (bItem.bait !== baitCode) continue;
        if (!bestMatch || compareBaitScores(bItem, bestMatch) < 0) {
          bestMatch = {
            bait: baitCode,
            locLabel: spot.locLabel,
            areaLabel: spot.areaLabel,
            sameRatingCount: bItem.sameRatingCount,
            competitorCount: bItem.competitorCount,
            commonCount: bItem.commonCount,
            competitorWeight: bItem.competitorWeight,
            rawChance: bItem.rawChance,
            chancePct: bItem.chancePct
          };
        }
      }
    });
    return bestMatch;
  }).filter(Boolean);

  if (!baitSummaries.length) {
    return fish.baits.map(function (b) { return renderBaitTag(b); }).join('');
  }

  var hasMultipleBaits = fish.baits.length > 1;
  if (hasMultipleBaits) {
    baitSummaries.sort(compareBaitScores);
  }

  var topSummary = baitSummaries[0];

  return baitSummaries.map(function (item) {
    var isBest = hasMultipleBaits
      ? isBaitScoreTied(item, topSummary)
      : (item.competitorCount === 0);

    var bName = window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(item.bait) : item.bait;
    var spotName = item.areaLabel ? (item.locLabel + ' – ' + item.areaLabel) : item.locLabel;
    var compStr = formatCompetitorCountLabel(item.competitorCount);
    var tooltip = t(isBest ? 'bait_best_tooltip' : 'bait_comp_tooltip', {
      loc: spotName,
      bait: bName,
      comp: compStr,
      pct: item.chancePct
    });

    var imgHtml = renderBaitIconImg(item.bait, 'bait-tag-icon', true);
    var compBadgeVal = item.competitorCount === 0 ? '0' : ('+' + item.competitorCount);
    var compBadgeCls = 'bait-comp-count' + (isBest ? '' : ' muted');
    var chanceBadge = (isBest || !hasMultipleBaits)
      ? '<span class="bait-chance-pct">' + (item.chancePct === 100 ? '100%' : ('~' + item.chancePct + '%')) + '</span>'
      : '';

    return '<span class="bait-tag' + (isBest ? ' bait-best' : '') + '" title="' + escapeHtml(tooltip) + '">' +
      imgHtml +
      '<span>' + escapeHtml(bName) + '</span>' +
      '<span class="' + compBadgeCls + '">' + compBadgeVal + '</span>' +
      chanceBadge +
    '</span>';
  }).join('');
}

// -------------------------------------------------------------
// Backyard Breeding (Breeder Rex – location_300, 83 species)
// -------------------------------------------------------------
var REX_LEARNING_CAP_PCT = 30;
var REX_LEARNING_STORAGE_KEY = 'fishao_rex_learning_v1';
var useRexLearning = (safeStorageGet(REX_LEARNING_STORAGE_KEY) !== '0');

function computeExpectedBreedAttempts(rate, enableLearning) {
  var p0 = Number(rate) || 0;
  if (!(p0 > 0 && p0 <= 1)) return 0;
  var pct0 = Math.round(p0 * 100);
  var cap = REX_LEARNING_CAP_PCT;
  if (!enableLearning || pct0 >= cap) {
    return 1 / p0;
  }
  var surv = 1;
  var sum = 0;
  for (var k = 0; pct0 + k < cap; k++) {
    sum += surv;
    var pk = (pct0 + k) / 100;
    surv *= (1 - pk);
  }
  return sum + surv / (cap / 100);
}

function computeFishBreedingStats(fishOrId, optUseLearning) {
  var fObj = (typeof fishOrId === 'object' && fishOrId)
    ? fishOrId
    : (typeof getFishById === 'function' ? getFishById(fishOrId) : null);
  if (!fObj) return null;
  var cost = Number(fObj.breed_cost) || 0;
  var durationHours = Number(fObj.breed_duration) || 0;
  var rate = Number(fObj.breed_rate) || 0;
  if (!(cost > 0 && durationHours > 0 && rate > 0 && rate <= 1)) return null;

  var chancePct = Math.round(rate * 100);
  var learnsFromMistakes = chancePct < REX_LEARNING_CAP_PCT;
  var learningEnabled = (typeof optUseLearning === 'boolean') ? optUseLearning : useRexLearning;
  var expectedAttempts = computeExpectedBreedAttempts(rate, learningEnabled);
  var naiveAttempts = 1 / rate;

  return {
    fishId: fObj.id,
    cost: cost,
    durationHours: durationHours,
    rate: rate,
    chancePct: chancePct,
    learnsFromMistakes: learnsFromMistakes,
    learningApplied: Boolean(learningEnabled && learnsFromMistakes),
    expectedAttempts: expectedAttempts,
    expectedCost: cost * expectedAttempts,
    expectedHours: durationHours * expectedAttempts,
    naiveAttempts: naiveAttempts,
    naiveCost: cost * naiveAttempts,
    naiveHours: durationHours * naiveAttempts
  };
}

function toggleRexLearning(optVal) {
  useRexLearning = (typeof optVal === 'boolean') ? optVal : !useRexLearning;
  safeStorageSet(REX_LEARNING_STORAGE_KEY, useRexLearning ? '1' : '0');
  if (typeof selectedModalFishId !== 'undefined' && selectedModalFishId && typeof renderModalBreedingBox === 'function') {
    var modalOverlay = (typeof document !== 'undefined') ? document.getElementById('priceModalOverlay') : null;
    if (!modalOverlay || modalOverlay.classList.contains('active')) {
      renderModalBreedingBox(selectedModalFishId);
    }
  }
  if (typeof currentView !== 'undefined' && currentView === 'guide_breeding' && typeof refreshGuideBreedingAfterChange === 'function') {
    refreshGuideBreedingAfterChange();
  }
}
