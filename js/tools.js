/**
 * FISHAO - Active Player Tools (js/tools.js)
 * -------------------------------------------------------------
 * Tools reserved for signed-in players who really use the site:
 *   - Access gate: admin, manual admin grant (`/users/{uid}.toolsAccess`), or
 *     automatic unlock (40 caught OR 2 backyard fish + level + custom nickname +
 *     language/country).
 *     Once auto-unlocked, `toolsUnlockedAt` is persisted in private settings.
 *   - Session Planner "Co teď lovit?" (#25): TOP 3 spots & baits for the next hour.
 *   - Fishing Profit Calculator (#26): expected FB value per cast per spot & bait.
 */

var TOOLS_ACCESS_RULES = {
  minCaught: 40,
  minBackyard: 2
};
var TOOLS_DAY_MS = 86400000;
var TOOLS_PRICE_WINDOW_DAYS = 14;
var TOOLS_PLANNER_TOP = 3;
var TOOLS_PROFIT_TOP = 15;
var TOOLS_FC_LOCATIONS = ['location_11', 'location_101'];

var toolsStateUid = '';
var toolsUnlockedAt = '';
var toolsPrivateLoaded = false;
var _toolsUnlockWriteInFlight = false;
var _toolsLastAccess = null;

var currentToolsSubTab = 'planner'; // 'planner' | 'profit'
var toolsPlannerMode = 'missing'; // 'missing' | 'shiny' | 'both'
var toolsPlannerInfoOpen = false;
var toolsPlannerExpandedSpots = Object.create(null);
var toolsIncludeFcLocations = false;
var toolsProfitShowAll = false;
var toolsProfitIncludeFcBaits = false;
var toolsProfitLocFilter = '';
var toolsProfitBaitFilter = '';
var toolsProfitEnergyPackId = 0; // 0 = no energy purchase, 1..5 = GUIDE_SHOP_DATA.energy id
var toolsProfitRodId = 0; // 0 = no rod cost, GUIDE_SHOP_DATA.rods id with FB price
var toolsProfitInfoOpen = false;
var toolsProfitPriceMode = 'today'; // 'today' | 'median'
var toolsProfitSelectedKey = '';

var TOOLS_DEFAULT_ENERGY_PACKS = [
  { id: 1, energy: 5, fb: 35 },
  { id: 2, energy: 15, fb: 100 },
  { id: 3, energy: 30, fb: 185 },
  { id: 4, energy: 60, fb: 340 },
  { id: 5, energy: 100, fb: 525 }
];

var TOOLS_DEFAULT_FB_RODS = [
  { id: 2, uses: 100, fb: 99 },
  { id: 3, uses: 100, fb: 500 }
];

function getToolsFbRods() {
  if (typeof GUIDE_SHOP_DATA !== 'undefined' && GUIDE_SHOP_DATA && Array.isArray(GUIDE_SHOP_DATA.rods) && GUIDE_SHOP_DATA.rods.length) {
    return GUIDE_SHOP_DATA.rods.filter(function (r) {
      return r && r.fb > 0 && r.uses > 0;
    });
  }
  return TOOLS_DEFAULT_FB_RODS;
}

function getToolsRodCostPerCast(rodId) {
  var id = Number(rodId) || 0;
  if (id <= 0) return 0;
  var rods = getToolsFbRods();
  for (var i = 0; i < rods.length; i++) {
    if (rods[i].id === id && rods[i].uses > 0 && rods[i].fb > 0) {
      return rods[i].fb / rods[i].uses;
    }
  }
  return 0;
}

function getToolsRodName(rod) {
  if (!rod) return '';
  if (typeof getShopItemTextSafe === 'function') {
    return getShopItemTextSafe('rod_' + rod.id, '#' + rod.id);
  }
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.getShopText === 'function') {
    return window.FISHAO_I18N.getShopText('rod_' + rod.id, '#' + rod.id);
  }
  return '#' + rod.id;
}

var TOOLS_MAIN_BAITS = ['insects', 'vegetal', 'fish', 'dough', 'lures', 'meat', 'shark', 'hook'];
var TOOLS_ALL_BAITS = TOOLS_MAIN_BAITS.concat([
  'prehistoric', 'monkfish', 'star', 'pelican', 'tuna', 'marlin', 'barracuda', 'monster'
]);
var toolsPlannerDisabledBaits = new Set();

function getToolsEnergyPacks() {
  if (typeof GUIDE_SHOP_DATA !== 'undefined' && GUIDE_SHOP_DATA && Array.isArray(GUIDE_SHOP_DATA.energy) && GUIDE_SHOP_DATA.energy.length) {
    return GUIDE_SHOP_DATA.energy;
  }
  return TOOLS_DEFAULT_ENERGY_PACKS;
}

function getToolsEnergyCostPerCast(packId) {
  var id = Number(packId) || 0;
  if (id <= 0) return 0;
  var packs = getToolsEnergyPacks();
  for (var i = 0; i < packs.length; i++) {
    if (packs[i].id === id && packs[i].energy > 0 && packs[i].fb > 0) {
      return packs[i].fb / packs[i].energy;
    }
  }
  return 0;
}

// -------------------------------------------------------------
// Access evaluation
// -------------------------------------------------------------

function getToolsTodayISO(ms) {
  return new Date(typeof ms === 'number' ? ms : Date.now()).toISOString().slice(0, 10);
}

function isDefaultNickname(name) {
  var s = (typeof name === 'string') ? name.trim() : '';
  if (s.length < 2) return true;
  return /^.* #\d{4}$/.test(s);
}

/**
 * Pure access evaluation (unit-tested). `ctx` fields:
 * signedIn, role, toolsAccess, unlockedAt, caughtCount, backyardCount,
 * playerLevel, displayName, preferredLang.
 */
function evaluateToolsAccess(ctx) {
  var c = ctx || {};
  var rules = TOOLS_ACCESS_RULES;
  var signedIn = Boolean(c.signedIn);
  var isAdminUser = signedIn && c.role === 'admin';
  var manualGrant = signedIn && c.toolsAccess === true;
  var persistedUnlock = signedIn && typeof c.unlockedAt === 'string' && c.unlockedAt.length > 0;

  var caught = Math.max(0, parseInt(c.caughtCount, 10) || 0);
  var backyard = Math.max(0, parseInt(c.backyardCount, 10) || 0);
  var lvl = Number(c.playerLevel);

  var checks = {
    signedIn: signedIn,
    nickname: signedIn && !isDefaultNickname(c.displayName),
    level: signedIn && isFinite(lvl) && lvl >= 1 && lvl <= 999,
    lang: signedIn && typeof c.preferredLang === 'string' && c.preferredLang.length > 0,
    fish: {
      caught: caught,
      backyard: backyard,
      needCaught: rules.minCaught,
      needBackyard: rules.minBackyard,
      ok: signedIn && (caught >= rules.minCaught || backyard >= rules.minBackyard)
    }
  };

  var autoEligible = Boolean(checks.nickname && checks.level && checks.lang && checks.fish.ok);
  var reason = '';
  if (!signedIn) reason = 'guest';
  else if (isAdminUser) reason = 'admin';
  else if (manualGrant) reason = 'granted';
  else if (persistedUnlock) reason = 'unlocked';
  else if (autoEligible) reason = 'auto';
  else reason = 'locked';

  var metCount = [checks.nickname, checks.level, checks.lang, checks.fish.ok]
    .filter(Boolean).length;

  return {
    signedIn: signedIn,
    isAdmin: isAdminUser,
    manualGrant: manualGrant,
    persistedUnlock: persistedUnlock,
    autoEligible: autoEligible,
    hasAccess: signedIn && (isAdminUser || manualGrant || persistedUnlock || autoEligible),
    reason: reason,
    checks: checks,
    metCount: metCount,
    totalCount: 4
  };
}

function ensureToolsStateOwner() {
  var uid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.uid : '';
  if (uid !== toolsStateUid) {
    toolsStateUid = uid;
    toolsUnlockedAt = '';
    toolsPrivateLoaded = false;
    _toolsUnlockWriteInFlight = false;
  }
  return uid;
}

function getToolsAccessState() {
  var uid = ensureToolsStateOwner();
  var prof = (typeof userProfile !== 'undefined' && userProfile) ? userProfile : {};
  var caughtCount = (typeof caughtFishIds !== 'undefined' && caughtFishIds && typeof caughtFishIds.size === 'number')
    ? caughtFishIds.size
    : (Array.isArray(prof.caughtFishIds) ? prof.caughtFishIds.length : 0);
  var backyardCount = (typeof backyardFishIds !== 'undefined' && backyardFishIds && typeof backyardFishIds.size === 'number')
    ? backyardFishIds.size
    : (Array.isArray(prof.backyardFishIds) ? prof.backyardFishIds.length : 0);
  return evaluateToolsAccess({
    signedIn: Boolean(uid) && Boolean(typeof userProfile !== 'undefined' && userProfile),
    role: prof.role || 'member',
    toolsAccess: prof.toolsAccess === true,
    unlockedAt: toolsUnlockedAt,
    caughtCount: caughtCount,
    backyardCount: backyardCount,
    playerLevel: (typeof normalizePlayerLevel === 'function') ? normalizePlayerLevel(prof.playerLevel) : prof.playerLevel,
    displayName: prof.displayName || '',
    preferredLang: prof.preferredLang || ''
  });
}

function hasToolsAccess() {
  return getToolsAccessState().hasAccess;
}

/**
 * Called from js/auth.js private settings snapshot.
 */
function syncToolsAccessFromProfile(privData, isFromCache, hasPendingWrites) {
  ensureToolsStateOwner();
  var data = privData || {};
  var isConfirmedServer = !isFromCache && !hasPendingWrites;
  if (typeof data.toolsUnlockedAt === 'string' && data.toolsUnlockedAt) {
    toolsUnlockedAt = data.toolsUnlockedAt;
  } else if (isConfirmedServer) {
    toolsUnlockedAt = '';
  }
  if (isConfirmedServer) {
    toolsPrivateLoaded = true;
  }
  onToolsProfileChanged();
}

function maybePersistToolsUnlock() {
  var state = getToolsAccessState();
  if (!state.signedIn || !toolsPrivateLoaded) return;
  if (state.persistedUnlock || state.isAdmin || state.manualGrant || !state.autoEligible) return;
  if (_toolsUnlockWriteInFlight || typeof savePrivateUserSettings !== 'function') return;
  var uid = toolsStateUid;
  var stamp = new Date().toISOString();
  _toolsUnlockWriteInFlight = true;
  savePrivateUserSettings({ toolsUnlockedAt: stamp }).then(function () {
    if (toolsStateUid !== uid) return;
    toolsUnlockedAt = stamp;
    if (typeof showToast === 'function') showToast(t('tools_unlocked_toast'), 'info');
    onToolsProfileChanged();
  }).catch(function (err) {
    if (toolsStateUid === uid && (!err || err.code !== 'permission-denied')) {
      _toolsUnlockWriteInFlight = false;
    }
    console.warn('Tools unlock persist skipped:', err);
  });
}

function updateToolsNavBadge(state) {
  var st = state || getToolsAccessState();
  ['navPlannerPill', 'navProfitPill'].forEach(function (id) {
    var pill = document.getElementById(id);
    if (!pill) return;
    if (st.hasAccess) {
      pill.style.display = 'none';
      pill.textContent = '';
    } else {
      pill.style.display = '';
      var lockSvg = '<svg class="ui-icon ui-icon-sm" aria-hidden="true"><use href="#icon-lock"/></svg>';
      pill.innerHTML = st.signedIn ? (st.metCount + '/' + st.totalCount + ' ' + lockSvg) : lockSvg;
    }
  });
}

function onToolsProfileChanged() {
  if (typeof document === 'undefined') return;
  var state = getToolsAccessState();
  maybePersistToolsUnlock();
  updateToolsNavBadge(state);
  var prev = _toolsLastAccess;
  _toolsLastAccess = state.hasAccess;
  if (isToolsView(typeof currentView !== 'undefined' ? currentView : '')) {
    if (prev !== state.hasAccess || !state.hasAccess) {
      renderToolsView(currentToolsSubTab);
    }
  }
}

function isToolsView(view) {
  return view === 'tools_planner' || view === 'tools_profit';
}

// -------------------------------------------------------------
// Shared helpers
// -------------------------------------------------------------

function getToolsLocale() {
  var lang = (typeof getLang === 'function') ? getLang() : 'cs';
  var map = { cs: 'cs-CZ', en: 'en-GB', pl: 'pl-PL', nl: 'nl-NL', ro: 'ro-RO', tr: 'tr-TR' };
  return map[lang] || 'cs-CZ';
}

function formatToolsNumber(num, maxDec) {
  var n = Number(num);
  if (!isFinite(n)) return '—';
  var dec = typeof maxDec === 'number' ? maxDec : 1;
  try {
    return n.toLocaleString(getToolsLocale(), { minimumFractionDigits: 0, maximumFractionDigits: dec });
  } catch (e) {
    return String(Math.round(n * Math.pow(10, dec)) / Math.pow(10, dec));
  }
}

function formatToolsPct(prob) {
  var v = Number(prob) * 100;
  if (!isFinite(v) || v <= 0) return '0%';
  var dec = v >= 10 ? 1 : (v >= 1 ? 1 : (v >= 0.1 ? 2 : 3));
  return formatToolsNumber(v, dec) + '%';
}

function getToolsFishName(fish) {
  if (!fish) return '';
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getFishName === 'function') {
    return window.FISHAO_I18N.getFishName(fish);
  }
  return fish.name || ('#' + fish.id);
}

function getToolsLocName(key) {
  if (!key) return '';
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getLocationName === 'function') {
    return window.FISHAO_I18N.getLocationName(key);
  }
  return key;
}

function getToolsBaitName(code) {
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.getBaitName === 'function') {
    return window.FISHAO_I18N.getBaitName(code);
  }
  return code;
}

function getToolsSpotLabelHtml(locKey, placeKey) {
  var icon = (typeof LOCATION_ICONS !== 'undefined' && LOCATION_ICONS[locKey]) ? LOCATION_ICONS[locKey] : '📍';
  var html = '<span class="tools-spot-loc">' + icon + ' ' + escapeHtml(getToolsLocName(locKey)) + '</span>';
  if (placeKey) {
    html += '<span class="tools-spot-area">' + escapeHtml(getToolsLocName(placeKey)) + '</span>';
  }
  return html;
}

function getToolsAccessibleLocations(includeFc) {
  var lvl = (typeof getCurrentPlayerLevel === 'function') ? getCurrentPlayerLevel() : null;
  var list = (lvl && typeof getLocationsForPlayerLevel === 'function')
    ? getLocationsForPlayerLevel(lvl, (typeof userProfile !== 'undefined') ? userProfile : null)
    : [];
  var set = new Set(list);
  if (includeFc) {
    TOOLS_FC_LOCATIONS.forEach(function (k) { set.add(k); });
  }
  return set;
}

/**
 * Cheapest per-cast cost of a bait category from the in-game shop (js/guide.js).
 */
function getCheapestBaitCostPerCast(category) {
  var res = { free: false, fbPerCast: null, fcPerCast: null, unlimitedFc: null, buyable: false, itemId: null };
  var shop = (typeof GUIDE_SHOP_DATA !== 'undefined' && GUIDE_SHOP_DATA && Array.isArray(GUIDE_SHOP_DATA.baits))
    ? GUIDE_SHOP_DATA.baits
    : [];
  shop.forEach(function (b) {
    if (!b || b.category !== category) return;
    if (b.fc === 0) {
      res.free = true;
      res.buyable = true;
      res.itemId = b.id;
      return;
    }
    if (b.fb > 0 && b.uses > 0) {
      var fbPer = b.fb / b.uses;
      if (res.fbPerCast === null || fbPer < res.fbPerCast) {
        res.fbPerCast = fbPer;
        if (!res.free) res.itemId = b.id;
      }
      res.buyable = true;
    }
    if (b.fc > 0 && b.uses > 0) {
      var fcPer = b.fc / b.uses;
      if (res.fcPerCast === null || fcPer < res.fcPerCast) res.fcPerCast = fcPer;
      res.buyable = true;
    }
    if (b.fc > 0 && b.uses === -1) {
      if (res.unlimitedFc === null || b.fc < res.unlimitedFc) res.unlimitedFc = b.fc;
      res.buyable = true;
    }
  });
  if (res.free) {
    res.fbPerCast = 0;
  }
  return res;
}

function formatBaitCostHtml(cost) {
  if (!cost || !cost.buyable) {
    return '<span class="tools-cost-chip is-special">' + escapeHtml(t('tools_bait_cost_special')) + '</span>';
  }
  if (cost.free) {
    return '<span class="tools-cost-chip is-free">' + escapeHtml(t('tools_bait_cost_free')) + '</span>';
  }
  if (cost.fbPerCast !== null) {
    return '<span class="tools-cost-chip is-fb">' + escapeHtml(t('guide_shop_fb_per_use', { fb: formatToolsNumber(cost.fbPerCast, 2) })) + '</span>';
  }
  if (cost.fcPerCast !== null) {
    return '<span class="tools-cost-chip is-fc">' + escapeHtml(t('guide_shop_fc_per_use', { fc: formatToolsNumber(cost.fcPerCast, 3) })) + '</span>';
  }
  if (cost.unlimitedFc !== null) {
    return '<span class="tools-cost-chip is-fc">' + escapeHtml(t('tools_bait_cost_unlimited', { fc: cost.unlimitedFc })) + '</span>';
  }
  return '<span class="tools-cost-chip is-special">' + escapeHtml(t('tools_bait_cost_special')) + '</span>';
}

/**
 * Per-cast catch distribution for one bait over an already filtered spot pool.
 * Mirrors the Bait Advisor formula in js/state.js:
 *   P(fish) = RATING_SPAWN_WEIGHTS[rating] * rf / max(1, sum rf of same-rating fish taking this bait)
 */
function computeSpotBaitDistribution(pool, baitCode) {
  var weights = (typeof RATING_SPAWN_WEIGHTS !== 'undefined') ? RATING_SPAWN_WEIGHTS : { 1: 0.58, 2: 0.24, 3: 0.067, 4: 0.017, 5: 0.00048 };
  var takers = [];
  var rfSum = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  (pool || []).forEach(function (f) {
    if (!f) return;
    var hasBait = f._baitsSet ? f._baitsSet.has(baitCode) : (Array.isArray(f.baits) && f.baits.indexOf(baitCode) !== -1);
    if (!hasBait) return;
    var r = f.rating || 1;
    var rf = (typeof getFishRarityFactor === 'function') ? getFishRarityFactor(f) : (f.rarity_factor || 1);
    takers.push({ fish: f, rating: r, rf: rf });
    rfSum[r] = (rfSum[r] || 0) + rf;
  });
  var dist = takers.map(function (x) {
    var starRate = weights[x.rating] || 0.067;
    return { fish: x.fish, p: starRate * x.rf / Math.max(1, rfSum[x.rating] || 0) };
  });
  dist.sort(function (a, b) { return b.p - a.p; });
  return dist;
}

function getToolsOwnBackyardPool() {
  if (typeof backyardFishIds !== 'undefined' && backyardFishIds && backyardFishIds.size > 0) return backyardFishIds;
  return null;
}

/**
 * Filters a static spot pool to fish catchable right now (time + season), club unlocks, Lucky Raft unlocks, Lost Valley fossil unlocks and own backyard pond.
 */
function getActiveSpotPool(pool, locKey, nowCtx) {
  if (locKey === 'location_6' && typeof isSibiriThawed === 'function' && !isSibiriThawed(nowCtx)) {
    return [];
  }
  var backyardPool = (locKey === 'location_300') ? getToolsOwnBackyardPool() : null;
  var checkClub = (locKey === 'location_112' && typeof getUnlockStatus === 'function');
  var checkLuckyRaft = (locKey === 'location_12' && typeof isLuckyRaftFishUnlocked === 'function');
  var checkFossils = (locKey === 'location_108' && typeof isFossilFishUnlocked === 'function');
  var checkFactory = (locKey === 'location_113' && typeof isFactoryFishUnlocked === 'function');
  return (pool || []).filter(function (f) {
    if (!f) return false;
    if (!isFishActiveNow(f.raw_times, f.raw_dates, nowCtx)) return false;
    if (backyardPool && !backyardPool.has(f.id)) return false;
    if (checkClub && !getUnlockStatus(f, (typeof currentClubPoints !== 'undefined') ? currentClubPoints : 0).isUnlocked) return false;
    if (checkLuckyRaft && !isLuckyRaftFishUnlocked(f)) return false;
    if (checkFossils && !isFossilFishUnlocked(f)) return false;
    if (checkFactory && !isFactoryFishUnlocked(f)) return false;
    return true;
  });
}

var _toolsOptionsCache = { key: '', data: null };

function invalidateToolsOptionsCache() {
  _toolsOptionsCache = { key: '', data: null };
}

/**
 * Enumerates every (location, area, bait) option available now for the given location set.
 */
function enumerateToolsSpotOptions(locSet, nowCtx) {
  var ctx = nowCtx || createTimeNowContext();
  var locKeys = Array.from(locSet || []).sort();
  var by = getToolsOwnBackyardPool();
  var bySig = (by && typeof by.forEach === 'function')
    ? Array.from(by).sort(function (a, b) { return a - b; }).join(',')
    : '';
  var clubFcSig = (typeof currentClubUnlockedFcFishIds !== 'undefined' && currentClubUnlockedFcFishIds && typeof currentClubUnlockedFcFishIds.forEach === 'function')
    ? Array.from(currentClubUnlockedFcFishIds).sort(function (a, b) { return a - b; }).join(',')
    : '';
  var clubMonsterSig = (typeof currentClubUnlockedMonsterIds !== 'undefined' && currentClubUnlockedMonsterIds && typeof currentClubUnlockedMonsterIds.forEach === 'function')
    ? Array.from(currentClubUnlockedMonsterIds).sort(function (a, b) { return a - b; }).join(',')
    : '';
  var lrSig = (typeof luckyRaftFishIds !== 'undefined' && luckyRaftFishIds && typeof luckyRaftFishIds.forEach === 'function')
    ? Array.from(luckyRaftFishIds).sort(function (a, b) { return a - b; }).join(',')
    : '';
  var fosSig = (typeof ownedFossilPieces !== 'undefined' && ownedFossilPieces && typeof ownedFossilPieces.forEach === 'function')
    ? Array.from(ownedFossilPieces).sort().join(',')
    : '';
  var facPool = (typeof getActiveFactoryPool === 'function') ? getActiveFactoryPool() : null;
  var facSig = facPool
    ? Array.from(facPool).sort(function (a, b) { return a - b; }).join(',')
    : '';
  var cacheKey = [
    Math.floor(Date.now() / 60000),
    ctx.utcMonth, ctx.utcDay, ctx.utcMinutes,
    locKeys.join(','),
    (typeof currentClubPoints !== 'undefined') ? currentClubPoints : 0,
    clubFcSig,
    clubMonsterSig,
    bySig,
    lrSig,
    fosSig,
    facSig
  ].join('|');
  if (!nowCtx && _toolsOptionsCache.key === cacheKey && _toolsOptionsCache.data) {
    return _toolsOptionsCache.data;
  }

  var options = [];
  if (typeof _spotFishesIndex === 'undefined' || !_spotFishesIndex) return options;
  _spotFishesIndex.forEach(function (pool, spotKey) {
    var sep = spotKey.indexOf('|');
    var locKey = spotKey.slice(0, sep);
    var placeKey = spotKey.slice(sep + 1) || null;
    if (!locSet || !locSet.has(locKey)) return;
    var activePool = getActiveSpotPool(pool, locKey, ctx);
    if (!activePool.length) return;
    var baitSet = new Set();
    activePool.forEach(function (f) {
      (f.baits || []).forEach(function (b) { baitSet.add(b); });
    });
    baitSet.forEach(function (bait) {
      var dist = computeSpotBaitDistribution(activePool, bait);
      if (!dist.length) return;
      var totalP = dist.reduce(function (acc, d) { return acc + d.p; }, 0);
      options.push({
        spotKey: spotKey,
        locKey: locKey,
        placeKey: placeKey,
        bait: bait,
        dist: dist,
        totalP: totalP
      });
    });
  });

  if (!nowCtx) _toolsOptionsCache = { key: cacheKey, data: options };
  return options;
}

// -------------------------------------------------------------
// Session Planner (#25)
// -------------------------------------------------------------

function isToolsWantedFish(fish, mode) {
  if (!fish) return false;
  var caught = (typeof caughtFishIds !== 'undefined' && caughtFishIds) ? caughtFishIds.has(fish.id) : false;
  var shiny = (typeof shinyFishIds !== 'undefined' && shinyFishIds) ? shinyFishIds.has(fish.id) : false;
  if (mode === 'shiny') return caught && !shiny;
  if (mode === 'both') return !caught || !shiny;
  return !caught;
}

function getFishMinutesLeftInWindow(fish, nowCtx, locKey) {
  if (!fish) return null;
  var sibiriBound = (locKey === 'location_6') || (!locKey && typeof isSibiriOnlyFish === 'function' && isSibiriOnlyFish(fish));
  var sibiriLeft = null;
  if (sibiriBound && typeof SIBIRI_THAW_MINUTES === 'number') {
    var minInHour = ((nowCtx.utcMinutes % 60) + 60) % 60;
    sibiriLeft = minInHour < SIBIRI_THAW_MINUTES ? (SIBIRI_THAW_MINUTES - minInHour) : 0;
  }
  var rawLeft = null;
  if (fish.raw_times && fish.raw_times.length) {
    var ranges = fish._timeRanges || parseTimeWindowsToMinutes(fish.raw_times);
    var cur = nowCtx.utcMinutes;
    for (var i = 0; i < ranges.length; i++) {
      if (cur >= ranges[i][0] && cur <= ranges[i][1]) {
        var left = ranges[i][1] - cur;
        if (ranges[i][1] >= 1439) {
          for (var j = 0; j < ranges.length; j++) {
            if (ranges[j][0] === 0) { left += ranges[j][1]; break; }
          }
        }
        rawLeft = left;
        break;
      }
    }
  }
  if (sibiriLeft !== null && rawLeft !== null) return Math.min(sibiriLeft, rawLeft);
  if (sibiriLeft !== null) return sibiriLeft;
  return rawLeft;
}

function getFishNextHourAvailability(fish, baseMs, locKey) {
  var start = typeof baseMs === 'number' ? baseMs : Date.now();
  var active = 0;
  for (var k = 0; k < 6; k++) {
    var ctx = createTimeNowContext(new Date(start + k * 10 * 60000));
    var isActive = (typeof isFishCatchableNow === 'function')
      ? isFishCatchableNow(fish, ctx, locKey)
      : isFishActiveNow(fish.raw_times, fish.raw_dates, ctx);
    if (isActive) active++;
  }
  return active / 6;
}

/**
 * Builds the TOP N spot & bait picks for the current session.
 */
function computeSessionPlan(opts) {
  var o = opts || {};
  var mode = o.mode || 'missing';
  var nowMs = typeof o.nowMs === 'number' ? o.nowMs : Date.now();
  var nowCtx = createTimeNowContext(new Date(nowMs));
  var locSet = o.locSet || getToolsAccessibleLocations(Boolean(o.includeFc));
  var options = enumerateToolsSpotOptions(locSet, o.nowMs !== undefined ? nowCtx : undefined);

  var fishMeta = new Map();
  var getMeta = function (fish, locKey) {
    var mKey = fish.id + '|' + (locKey === 'location_6' ? 'sibiri' : '');
    var m = fishMeta.get(mKey);
    if (m) return m;
    var season = (fish.raw_dates && fish.raw_dates.length && typeof getSeasonalFishStatus === 'function')
      ? getSeasonalFishStatus(fish, new Date(nowMs))
      : null;
    var inBasket = Boolean(typeof basketFishIds !== 'undefined' && basketFishIds && basketFishIds.has(fish.id));
    var avail = getFishNextHourAvailability(fish, nowMs, locKey);
    var weight = 1;
    if (season && season.endingSoon) weight *= 1.5;
    if (inBasket) weight *= 1.25;
    weight *= Math.max(0.17, avail);
    m = {
      weight: weight,
      inBasket: inBasket,
      season: season,
      minutesLeft: getFishMinutesLeftInWindow(fish, nowCtx, locKey),
      availability: avail
    };
    fishMeta.set(mKey, m);
    return m;
  };

  var disabledSet = (o.disabledBaits instanceof Set)
    ? o.disabledBaits
    : (Array.isArray(o.disabledBaits) ? new Set(o.disabledBaits) : toolsPlannerDisabledBaits);

  var wantedActive = new Set();
  var scored = [];
  options.forEach(function (opt) {
    if (disabledSet && disabledSet.has(opt.bait)) return;
    var wanted = [];
    var score = 0;
    var wantedP = 0;
    opt.dist.forEach(function (d) {
      if (!isToolsWantedFish(d.fish, mode)) return;
      wantedActive.add(d.fish.id);
      var meta = getMeta(d.fish, opt.locKey);
      wanted.push({ fish: d.fish, p: d.p, meta: meta });
      score += d.p * meta.weight;
      wantedP += d.p;
    });
    if (!wanted.length) return;
    wanted.sort(function (a, b) { return (b.p * b.meta.weight) - (a.p * a.meta.weight); });
    scored.push({
      option: opt,
      wanted: wanted,
      score: score,
      wantedP: wantedP,
      castsToFirst: wantedP > 0 ? Math.ceil(1 / wantedP) : null
    });
  });

  scored.sort(function (a, b) {
    if (Math.abs(b.score - a.score) > 1e-12) return b.score - a.score;
    var econ = (typeof getBaitEconomyRank === 'function')
      ? getBaitEconomyRank(b.option.bait) - getBaitEconomyRank(a.option.bait)
      : 0;
    if (econ) return econ;
    return b.wanted.length - a.wanted.length;
  });

  var picks = [];
  var usedSpots = Object.create(null);
  for (var i = 0; i < scored.length && picks.length < (o.top || TOOLS_PLANNER_TOP); i++) {
    if (usedSpots[scored[i].option.spotKey]) continue;
    usedSpots[scored[i].option.spotKey] = true;
    picks.push(scored[i]);
  }

  return {
    picks: picks,
    wantedActiveCount: wantedActive.size,
    locCount: locSet.size
  };
}

// -------------------------------------------------------------
// Profit Calculator (#26)
// -------------------------------------------------------------

function getToolsCutoffISO(days) {
  var d = new Date(Date.now() - days * TOOLS_DAY_MS);
  return d.toISOString().slice(0, 10);
}

/**
 * Representative market value for a fish.
 * - In 'today' mode (Mon–Sat): uses today's synced UTC Fish Market price when available,
 *   falling back to the 14-day median if today's price is missing.
 * - In 'median' mode (or on Sundays when the market is closed): uses the 14-day median
 *   (falling back to all known entries).
 */
function getFishPriceEstimate(fid, cutoffISO, opts) {
  var o = opts || {};
  var list = (typeof getNormalizedFishPrices === 'function')
    ? getNormalizedFishPrices(fid)
    : ((typeof normalizePriceEntries === 'function' && typeof priceHistory !== 'undefined')
      ? normalizePriceEntries(priceHistory[String(fid)] || [])
      : []);
  if (!list.length) return null;

  var mode = o.priceMode || 'today';
  var todayISO = o.todayISO || getToolsTodayISO();
  if (mode === 'today') {
    var todayEntries = list.filter(function (e) { return e.date === todayISO; });
    if (todayEntries.length) {
      var todaySum = todayEntries.reduce(function (acc, e) { return acc + e.price; }, 0);
      var todayVal = todaySum / todayEntries.length;
      return { value: todayVal, median: todayVal, count: todayEntries.length, source: 'today', stale: false };
    }
  }

  var cutoff = cutoffISO || getToolsCutoffISO(TOOLS_PRICE_WINDOW_DAYS);
  var recent = list.filter(function (e) { return e.date >= cutoff; });
  var use = recent.length ? recent : list;
  var stats = (typeof computePriceStats === 'function') ? computePriceStats(use) : null;
  if (!stats) return null;
  return { value: stats.median, median: stats.median, min: stats.min, max: stats.max, count: stats.count, source: 'median', stale: !recent.length };
}

function computeProfitRanking(opts) {
  var o = opts || {};
  var locSet = o.locSet || getToolsAccessibleLocations(Boolean(o.includeFc));
  if (o.locFilter) {
    locSet = locSet.has(o.locFilter) ? new Set([o.locFilter]) : new Set();
  }
  var isSunday = (typeof o.isSunday === 'boolean') ? o.isSunday : (new Date().getUTCDay() === 0);
  var effectivePriceMode = isSunday ? 'median' : (o.priceMode || 'today');
  var todayISO = o.todayISO || getToolsTodayISO();
  var energyFbPerCast = (typeof o.energyCostPerCast === 'number' && isFinite(o.energyCostPerCast) && o.energyCostPerCast > 0)
    ? o.energyCostPerCast
    : getToolsEnergyCostPerCast(o.energyPackId);
  var rodFbPerCast = (typeof o.rodCostPerCast === 'number' && isFinite(o.rodCostPerCast) && o.rodCostPerCast > 0)
    ? o.rodCostPerCast
    : getToolsRodCostPerCast(o.rodId);
  var options = enumerateToolsSpotOptions(locSet);
  var availableBaitsSet = new Set(TOOLS_MAIN_BAITS);
  options.forEach(function (opt) {
    if (opt.bait) availableBaitsSet.add(opt.bait);
  });
  var baitFilter = o.baitFilter || '';
  var cutoff = getToolsCutoffISO(TOOLS_PRICE_WINDOW_DAYS);
  var priceCache = new Map();
  var todayFishCount = 0;
  var priceOf = function (fid) {
    if (!priceCache.has(fid)) {
      var est = getFishPriceEstimate(fid, cutoff, { priceMode: effectivePriceMode, todayISO: todayISO });
      if (est && est.source === 'today') todayFishCount++;
      priceCache.set(fid, est);
    }
    return priceCache.get(fid);
  };

  var rows = [];
  options.forEach(function (opt) {
    if (baitFilter && opt.bait !== baitFilter) return;
    var cost = getCheapestBaitCostPerCast(opt.bait);
    var fbCostKnown = cost.free || cost.fbPerCast !== null;
    if (!fbCostKnown && !o.includeFcBaits && !baitFilter) return;
    var ev = 0;
    var pricedP = 0;
    var anyStale = false;
    var contrib = [];
    opt.dist.forEach(function (d) {
      var est = priceOf(d.fish.id);
      if (!est || !isFinite(est.value)) return;
      var value = d.p * est.value;
      ev += value;
      pricedP += d.p;
      if (est.stale) anyStale = true;
      contrib.push({ fish: d.fish, p: d.p, price: est.value, value: value });
    });
    if (pricedP <= 0) return;
    contrib.sort(function (a, b) { return b.value - a.value; });
    var baitFbCost = fbCostKnown ? (cost.fbPerCast || 0) : 0;
    var totalFbCost = baitFbCost + energyFbPerCast + rodFbPerCast;
    rows.push({
      option: opt,
      cost: cost,
      fbCostKnown: fbCostKnown,
      baitFbCost: baitFbCost,
      energyFbCost: energyFbPerCast,
      rodFbCost: rodFbPerCast,
      totalFbCost: totalFbCost,
      ev: ev,
      net: ev - totalFbCost,
      coverage: opt.totalP > 0 ? pricedP / opt.totalP : 0,
      catchP: opt.totalP,
      stale: anyStale,
      top: contrib.slice(0, 3)
    });
  });

  rows.sort(function (a, b) {
    if (Math.abs(b.net - a.net) > 1e-9) return b.net - a.net;
    return b.coverage - a.coverage;
  });
  return {
    rows: rows,
    locCount: locSet.size,
    effectivePriceMode: effectivePriceMode,
    todayFishCount: todayFishCount,
    energyFbPerCast: energyFbPerCast,
    rodFbPerCast: rodFbPerCast,
    availableBaits: Array.from(availableBaitsSet)
  };
}

// -------------------------------------------------------------
// Rendering
// -------------------------------------------------------------

function renderToolsBanner(subTab, state) {
  if (subTab !== 'profit') return '';
  var titleKey = 'tools_profit_title';
  var chips = '';
  if (state.hasAccess) {
    var isSunday = new Date().getUTCDay() === 0;
    if (isSunday) {
      chips += '<span class="stat-chip tools-locked-chip">⚠️ ' + escapeHtml(t('tools_profit_banner_sunday', { days: TOOLS_PRICE_WINDOW_DAYS })) + '</span>';
    } else if (toolsProfitPriceMode === 'median') {
      chips += '<span class="stat-chip tools-source-chip">📊 ' + escapeHtml(t('tools_profit_banner_median', { days: TOOLS_PRICE_WINDOW_DAYS })) + '</span>';
    } else {
      chips += '<span class="stat-chip tools-source-chip">📅 ' + escapeHtml(t('tools_profit_banner_today')) + '</span>';
    }
  } else {
    chips = '<span class="stat-chip tools-locked-chip">🔒 ' + escapeHtml(t('tools_access_locked_chip', { met: state.metCount, total: state.totalCount })) + '</span>';
  }
  return '<div class="view-action-bar green tools-banner">' +
    '<div class="action-bar-left">' +
      '<span class="action-bar-title tools-banner-title">' + escapeHtml(t(titleKey)) + '</span>' +
      (chips ? '<div class="collection-stats-group">' + chips + '</div>' : '') +
    '</div>' +
  '</div>';
}

function renderToolsProgressBar(have, need) {
  var pct = need > 0 ? Math.min(100, Math.round((have / need) * 100)) : 0;
  return '<div class="tools-progress"><div class="tools-progress-fill" style="width:' + pct + '%"></div></div>';
}

function renderToolsCheckItem(ok, label, detailHtml, actionHtml) {
  return '<li class="tools-check-item' + (ok ? ' is-ok' : '') + '">' +
    '<span class="tools-check-icon" aria-hidden="true">' + (ok ? '✅' : '⬜') + '</span>' +
    '<div class="tools-check-body">' +
      '<div class="tools-check-label">' + escapeHtml(label) + '</div>' +
      (detailHtml ? '<div class="tools-check-detail">' + detailHtml + '</div>' : '') +
    '</div>' +
    (actionHtml || '') +
  '</li>';
}

function renderToolsLockCard(state) {
  var c = state.checks;
  var profileBtn = function (ok) {
    if (ok || !state.signedIn) return '';
    return '<button type="button" class="pill-btn tools-check-action" onclick="window.fishaoApp.openProfileModal()">' +
      escapeHtml(t('tools_lock_open_profile')) + '</button>';
  };

  var items = '';
  items += renderToolsCheckItem(c.signedIn, t('tools_check_signed_in'), '', '');
  items += renderToolsCheckItem(c.nickname, t('tools_check_nickname'), escapeHtml(t('tools_check_nickname_hint')), profileBtn(c.nickname));
  items += renderToolsCheckItem(c.level, t('tools_check_level'), escapeHtml(t('tools_check_level_hint')), profileBtn(c.level));
  items += renderToolsCheckItem(c.lang, t('tools_check_lang'), escapeHtml(t('tools_check_lang_hint')), profileBtn(c.lang));

  var fishDetail =
    '<div class="tools-check-split">' +
      '<div class="tools-check-metric">' +
        '<span>' + escapeHtml(t('tools_check_fish_caught', { have: c.fish.caught, need: c.fish.needCaught })) + '</span>' +
        renderToolsProgressBar(c.fish.caught, c.fish.needCaught) +
      '</div>' +
      '<span class="tools-check-or">' + escapeHtml(t('tools_check_or')) + '</span>' +
      '<div class="tools-check-metric">' +
        '<span>' + escapeHtml(t('tools_check_fish_backyard', { have: c.fish.backyard, need: c.fish.needBackyard })) + '</span>' +
        renderToolsProgressBar(c.fish.backyard, c.fish.needBackyard) +
      '</div>' +
    '</div>';
  items += renderToolsCheckItem(c.fish.ok, t('tools_check_fish'), fishDetail, '');

  var signInHtml = '';
  if (!state.signedIn) {
    signInHtml = '<button type="button" class="sign-in-btn tools-sign-in" onclick="window.fishaoApp.signIn()">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />' +
        '<path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z" />' +
        '<path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />' +
        '<path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />' +
      '</svg>' +
      '<span>' + escapeHtml(t('coll_guest_btn')) + '</span>' +
    '</button>';
  }

  return '<div class="tools-lock-card">' +
    '<div class="tools-lock-head">' +
      '<div class="tools-lock-icon" aria-hidden="true">🔒</div>' +
      '<div>' +
        '<h3>' + escapeHtml(t('tools_lock_title')) + '</h3>' +
        '<p>' + escapeHtml(t('tools_lock_desc')) + '</p>' +
      '</div>' +
    '</div>' +
    '<div class="tools-lock-preview">' +
      '<div class="tools-lock-preview-item"><strong>' + escapeHtml(t('subnav_tools_planner')) + '</strong><span>' + escapeHtml(t('tools_lock_preview_planner')) + '</span></div>' +
      '<div class="tools-lock-preview-item"><strong>' + escapeHtml(t('subnav_tools_profit')) + '</strong><span>' + escapeHtml(t('tools_lock_preview_profit')) + '</span></div>' +
    '</div>' +
    signInHtml +
    '<h4 class="tools-lock-subtitle">' + escapeHtml(t('tools_lock_conditions', { met: state.metCount, total: state.totalCount })) + '</h4>' +
    '<ul class="tools-check-list">' + items + '</ul>' +
    '<p class="tools-lock-footer">' + escapeHtml(t('tools_lock_footer')) + '</p>' +
  '</div>';
}

function renderToolsFishChip(fish, p, extraHtml) {
  var name = getToolsFishName(fish);
  var caught = (typeof caughtFishIds !== 'undefined' && caughtFishIds) ? caughtFishIds.has(fish.id) : false;
  return '<button type="button" class="tools-fish-chip' + (caught ? ' is-caught' : '') + '" onclick="event.stopPropagation(); window.fishaoApp.openPriceModal(' + fish.id + ')" title="' + escapeHtml(name) + '">' +
    '<img src="/images/fish_' + fish.id + '.webp" alt="" loading="lazy" decoding="async" onerror="this.style.visibility=\'hidden\';">' +
    '<span class="tools-fish-name">' + escapeHtml(name) + '</span>' +
    (typeof p === 'number' ? '<span class="tools-fish-chance">' + escapeHtml(formatToolsPct(p)) + '</span>' : '') +
    (extraHtml || '') +
  '</button>';
}

function renderToolsLevelNotice() {
  var lvl = (typeof getCurrentPlayerLevel === 'function') ? getCurrentPlayerLevel() : null;
  if (lvl) return '';
  return '<div class="tools-notice warn">' + escapeHtml(t('tools_need_level')) +
    ' <button type="button" class="pill-btn" onclick="window.fishaoApp.openProfileModal()">' + escapeHtml(t('tools_lock_open_profile')) + '</button></div>';
}

function renderPlannerToolbar() {
  var modes = [
    { key: 'missing', label: t('tools_planner_mode_missing') },
    { key: 'shiny', label: t('tools_planner_mode_shiny') },
    { key: 'both', label: t('tools_planner_mode_both') }
  ];
  var modeHtml = modes.map(function (m) {
    return '<button type="button" class="pill-btn' + (toolsPlannerMode === m.key ? ' active' : '') + '" onclick="window.fishaoApp.setToolsPlannerMode(\'' + m.key + '\')">' + escapeHtml(m.label) + '</button>';
  }).join('');
  return '<div class="tools-toolbar">' +
    '<div class="tools-toolbar-group">' + modeHtml + '</div>' +
    '<div class="tools-toolbar-group">' +
      '<button type="button" class="pill-btn' + (toolsIncludeFcLocations ? ' amber active' : '') + '" onclick="window.fishaoApp.toggleToolsFcLocations()" title="' + escapeHtml(t('tools_fc_locations_title')) + '">' + escapeHtml(t('tools_fc_locations')) + '</button>' +
      '<button type="button" class="pill-btn' + (toolsPlannerInfoOpen ? ' active' : '') + '" aria-expanded="' + (toolsPlannerInfoOpen ? 'true' : 'false') + '" onclick="window.fishaoApp.toggleToolsPlannerInfo()">ℹ️ ' + escapeHtml(t('tools_profit_how_btn')) + '</button>' +
    '</div>' +
  '</div>';
}

function getToolsFcLocationNamesText() {
  return TOOLS_FC_LOCATIONS.map(function (k) { return getToolsLocName(k); }).join(', ');
}

function renderPlannerBaitChips() {
  var hasDisabled = toolsPlannerDisabledBaits.size > 0;
  var resetBtn = '<button type="button" class="tools-bait-reset-btn' + (hasDisabled ? ' has-disabled' : '') + '"' +
    (hasDisabled ? '' : ' disabled') +
    ' onclick="window.fishaoApp.resetToolsPlannerBaits()"' +
    ' title="' + escapeHtml(t('tools_planner_bait_reset_title')) + '">' +
    '<span aria-hidden="true">↺</span><span>' + escapeHtml(t('tools_planner_bait_reset')) + '</span>' +
  '</button>';

  var chipsHtml = TOOLS_ALL_BAITS.map(function (bait) {
    var isDisabled = toolsPlannerDisabledBaits.has(bait);
    var iconHtml = (typeof renderBaitIconImg === 'function')
      ? renderBaitIconImg(bait, 'bait-tag-icon', true)
      : '';
    return '<button type="button" class="tools-bait-chip ' + (isDisabled ? 'is-disabled' : 'is-enabled') + '"' +
      ' aria-pressed="' + (isDisabled ? 'false' : 'true') + '"' +
      ' onclick="window.fishaoApp.toggleToolsPlannerBait(\'' + bait + '\')">' +
      iconHtml +
      '<span>' + escapeHtml(getToolsBaitName(bait)) + '</span>' +
    '</button>';
  }).join('');

  return '<div class="tools-bait-bar" role="group" aria-label="' + escapeHtml(t('tools_planner_bait_bar_aria')) + '">' +
    resetBtn +
    '<div class="tools-bait-scroll">' + chipsHtml + '</div>' +
  '</div>';
}

function renderPlannerView() {
  var plan = computeSessionPlan({
    mode: toolsPlannerMode,
    includeFc: toolsIncludeFcLocations
  });

  var infoBox = toolsPlannerInfoOpen
    ? '<div class="tools-info-box">' +
        '<ul>' +
          '<li>' + escapeHtml(t('tools_planner_how_spots', { fcLocs: getToolsFcLocationNamesText() })) + '</li>' +
          '<li>' + escapeHtml(t('tools_planner_how_weights')) + '</li>' +
          '<li>' + escapeHtml(t('tools_planner_how_stats')) + '</li>' +
        '</ul>' +
      '</div>'
    : '';

  var body = '';
  if (!plan.picks.length) {
    var emptyKey = toolsPlannerDisabledBaits.size >= TOOLS_ALL_BAITS.length
      ? 'tools_planner_all_baits_disabled'
      : (plan.locCount ? 'tools_planner_empty' : 'tools_no_locations');
    body = '<div class="tools-empty">' + escapeHtml(t(emptyKey)) + '</div>';
  } else {
    body = '<div class="tools-plan-grid">' + plan.picks.map(function (pick, idx) {
      var opt = pick.option;
      var cost = getCheapestBaitCostPerCast(opt.bait);
      var isExpanded = Boolean(toolsPlannerExpandedSpots[opt.spotKey]);
      var shownWanted = isExpanded ? pick.wanted : pick.wanted.slice(0, 8);
      var fishHtml = shownWanted.map(function (w) {
        var badges = '';
        if (w.meta.season && w.meta.season.endingSoon) {
          badges += '<span class="tools-badge season" title="' + escapeHtml(t('tools_badge_season_title', { days: w.meta.season.daysRemaining })) + '">⏳ ' + escapeHtml(t('tools_badge_days', { days: w.meta.season.daysRemaining })) + '</span>';
        }
        if (w.meta.inBasket) badges += '<span class="tools-badge basket" title="' + escapeHtml(t('tools_badge_basket_title')) + '">🧺</span>';
        if (w.meta.minutesLeft !== null && w.meta.minutesLeft < 60) {
          badges += '<span class="tools-badge window" title="' + escapeHtml(t('tools_badge_window_title')) + '">⌛ ' + escapeHtml(t('tools_badge_minutes', { min: w.meta.minutesLeft })) + '</span>';
        }
        return renderToolsFishChip(w.fish, w.p, badges);
      }).join('');
      var more = pick.wanted.length > 8
        ? '<button type="button" class="tools-more-btn" onclick="window.fishaoApp.toggleToolsPlannerExpand(\'' + escapeHtml(opt.spotKey) + '\')">' +
            escapeHtml(isExpanded ? t('tools_less_fish') : t('tools_more_fish', { count: pick.wanted.length - 8 })) +
          '</button>'
        : '';
      return '<article class="tools-plan-card rank-' + (idx + 1) + '">' +
        '<div class="tools-plan-rank">#' + (idx + 1) + '</div>' +
        '<div class="tools-plan-spot">' + getToolsSpotLabelHtml(opt.locKey, opt.placeKey) + '</div>' +
        '<div class="tools-plan-bait">' + renderBaitTag(opt.bait) + formatBaitCostHtml(cost) + '</div>' +
        '<div class="tools-plan-stats">' +
          '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_planner_stat_chance')) + '</span><strong>' + escapeHtml(formatToolsPct(pick.wantedP)) + '</strong></div>' +
          '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_planner_stat_casts')) + '</span><strong>' + escapeHtml(pick.castsToFirst ? ('~' + formatToolsNumber(pick.castsToFirst, 0)) : '—') + '</strong></div>' +
          '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_planner_stat_fish')) + '</span><strong>' + pick.wanted.length + '</strong></div>' +
        '</div>' +
        '<div class="tools-fish-list">' + fishHtml + more + '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  var summary = '<div class="tools-summary-line">' + escapeHtml(t('tools_planner_summary', { count: plan.wantedActiveCount, locs: plan.locCount })) + '</div>';

  return renderToolsLevelNotice() + renderPlannerToolbar() + renderPlannerBaitChips() + infoBox + summary + body;
}

function renderToolsEnergyBoltSvg(cls) {
  return '<svg class="' + (cls || 'tools-energy-svg') + '" viewBox="0 0 24 24" fill="#38bdf8" stroke="#bae6fd" stroke-width="0.6" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M13.2 2L4.5 13.4h6.1L9.6 22l9.9-12.2h-6.3L13.2 2z" fill="#38bdf8"/>' +
  '</svg>';
}

function renderProfitToolbar(locSet, availableBaits, isSunday) {
  var locs = Array.from(locSet).sort(function (a, b) {
    return (typeof getLocationSortOrder === 'function') ? getLocationSortOrder(a) - getLocationSortOrder(b) : a.localeCompare(b);
  });
  var locOpts = '<option value="">' + escapeHtml(t('tools_profit_all_my_locs')) + '</option>' + locs.map(function (k) {
    return '<option value="' + escapeHtml(k) + '"' + (toolsProfitLocFilter === k ? ' selected' : '') + '>' + escapeHtml(getToolsLocName(k)) + '</option>';
  }).join('');

  var baitNameOf = function (b) {
    return (window.FISHAO_I18N && typeof window.FISHAO_I18N.getBaitName === 'function')
      ? window.FISHAO_I18N.getBaitName(b)
      : b;
  };
  var baits = [];
  TOOLS_MAIN_BAITS.forEach(function (b) { baits.push(b); });
  (availableBaits || []).forEach(function (b) {
    if (baits.indexOf(b) === -1) baits.push(b);
  });
  var baitOpts = '<option value="">' + escapeHtml(t('tools_profit_all_baits')) + '</option>' + baits.map(function (b) {
    return '<option value="' + escapeHtml(b) + '"' + (toolsProfitBaitFilter === b ? ' selected' : '') + '>' + escapeHtml(baitNameOf(b)) + '</option>';
  }).join('');

  var energyPacks = getToolsEnergyPacks();
  var energyOpts = '<option value="0"' + (!toolsProfitEnergyPackId ? ' selected' : '') + '>' + escapeHtml(t('tools_profit_energy_none')) + '</option>' +
    energyPacks.map(function (p) {
      var perCast = formatToolsNumber(p.fb / p.energy, 2);
      var lbl = t('tools_profit_energy_pack', { amount: p.energy, perCast: perCast });
      return '<option value="' + p.id + '"' + (Number(toolsProfitEnergyPackId) === p.id ? ' selected' : '') + '>' + escapeHtml(lbl) + '</option>';
    }).join('');

  var fbRods = getToolsFbRods();
  var rodOpts = '<option value="0"' + (!toolsProfitRodId ? ' selected' : '') + '>' + escapeHtml(t('tools_profit_rod_none')) + '</option>' +
    fbRods.map(function (r) {
      var perCast = formatToolsNumber(r.fb / r.uses, 2);
      var lbl = t('tools_profit_rod_option', { name: getToolsRodName(r), perCast: perCast });
      return '<option value="' + r.id + '"' + (Number(toolsProfitRodId) === r.id ? ' selected' : '') + '>' + escapeHtml(lbl) + '</option>';
    }).join('');

  var activeMode = isSunday ? 'median' : toolsProfitPriceMode;
  var modeButtons = isSunday
    ? ''
    : ('<button type="button" class="pill-btn' + (activeMode === 'today' ? ' green active' : '') + '" onclick="window.fishaoApp.setToolsProfitPriceMode(\'today\')">' + escapeHtml(t('tools_profit_mode_today')) + '</button>' +
       '<button type="button" class="pill-btn' + (activeMode === 'median' ? ' active' : '') + '" onclick="window.fishaoApp.setToolsProfitPriceMode(\'median\')">' + escapeHtml(t('tools_profit_mode_median', { days: TOOLS_PRICE_WINDOW_DAYS })) + '</button>');

  var locCls = 'filter-control tools-loc-select' + (toolsProfitLocFilter ? ' is-active' : '');
  var baitCls = 'filter-control tools-loc-select tools-bait-select' + (toolsProfitBaitFilter ? ' is-active' : '');
  var energyCls = 'filter-control tools-loc-select tools-energy-select' + (toolsProfitEnergyPackId ? ' is-energy-active' : '');
  var rodCls = 'filter-control tools-loc-select tools-rod-select' + (toolsProfitRodId ? ' is-rod-active' : '');

  return '<div class="tools-profit-panel">' +
    '<div class="tools-profit-filters-grid">' +
      '<label class="tools-field">' +
        '<span class="tools-field-label">📍 ' + escapeHtml(t('filter_loc_label')) + '</span>' +
        '<select class="' + locCls + '" aria-label="' + escapeHtml(t('filter_loc_label')) + '" onchange="window.fishaoApp.onToolsProfitLocChange(this.value)">' + locOpts + '</select>' +
      '</label>' +
      '<div class="tools-field">' +
        '<span class="tools-field-label">🪱 ' + escapeHtml(t('tools_profit_col_bait')) + '</span>' +
        '<div class="bait-select-wrapper tools-bait-select-wrapper' + (toolsProfitBaitFilter ? ' is-active' : '') + '">' +
          '<select id="toolsProfitBaitSelect" class="' + baitCls + '" aria-label="' + escapeHtml(t('tools_profit_col_bait')) + '" onchange="window.fishaoApp.onToolsProfitBaitChange(this.value)">' + baitOpts + '</select>' +
        '</div>' +
      '</div>' +
      '<label class="tools-field">' +
        '<span class="tools-field-label">' + renderToolsEnergyBoltSvg('tools-energy-svg') + ' ' + escapeHtml(t('tools_profit_energy_label')) + '</span>' +
        '<select class="' + energyCls + '" aria-label="' + escapeHtml(t('tools_profit_energy_label')) + '" onchange="window.fishaoApp.onToolsProfitEnergyChange(this.value)">' + energyOpts + '</select>' +
      '</label>' +
      '<label class="tools-field">' +
        '<span class="tools-field-label">🎣 ' + escapeHtml(t('tools_profit_rod_label')) + '</span>' +
        '<select class="' + rodCls + '" aria-label="' + escapeHtml(t('tools_profit_rod_label')) + '" onchange="window.fishaoApp.onToolsProfitRodChange(this.value)">' + rodOpts + '</select>' +
      '</label>' +
    '</div>' +
    '<div class="tools-profit-actions-row">' +
      (modeButtons ? '<div class="tools-toolbar-group">' + modeButtons + '</div>' : '') +
      '<div class="tools-toolbar-group">' +
        '<button type="button" class="pill-btn' + (toolsProfitIncludeFcBaits ? ' amber active' : '') + '" onclick="window.fishaoApp.toggleToolsProfitFcBaits()" title="' + escapeHtml(t('tools_profit_fc_baits_title')) + '">' + escapeHtml(t('tools_profit_fc_baits')) + '</button>' +
        '<button type="button" class="pill-btn' + (toolsIncludeFcLocations ? ' amber active' : '') + '" onclick="window.fishaoApp.toggleToolsFcLocations()" title="' + escapeHtml(t('tools_fc_locations_title')) + '">' + escapeHtml(t('tools_fc_locations')) + '</button>' +
        '<button type="button" class="pill-btn' + (toolsProfitInfoOpen ? ' active' : '') + '" aria-expanded="' + (toolsProfitInfoOpen ? 'true' : 'false') + '" onclick="window.fishaoApp.toggleToolsProfitInfo()">ℹ️ ' + escapeHtml(t('tools_profit_how_btn')) + '</button>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function formatToolsFb(val, dec) {
  return formatToolsNumber(val, typeof dec === 'number' ? dec : 1) + ' FB';
}

function renderProfitView() {
  var isSunday = new Date().getUTCDay() === 0;
  var locSet = getToolsAccessibleLocations(toolsIncludeFcLocations);
  if (toolsProfitLocFilter && !locSet.has(toolsProfitLocFilter)) toolsProfitLocFilter = '';
  var ranking = computeProfitRanking({
    locSet: locSet,
    locFilter: toolsProfitLocFilter,
    baitFilter: toolsProfitBaitFilter,
    energyPackId: toolsProfitEnergyPackId,
    rodId: toolsProfitRodId,
    includeFcBaits: toolsProfitIncludeFcBaits,
    priceMode: toolsProfitPriceMode,
    isSunday: isSunday
  });
  if (toolsProfitBaitFilter && ranking.availableBaits.indexOf(toolsProfitBaitFilter) === -1) {
    toolsProfitBaitFilter = '';
    ranking = computeProfitRanking({
      locSet: locSet,
      locFilter: toolsProfitLocFilter,
      baitFilter: '',
      energyPackId: toolsProfitEnergyPackId,
      rodId: toolsProfitRodId,
      includeFcBaits: toolsProfitIncludeFcBaits,
      priceMode: toolsProfitPriceMode,
      isSunday: isSunday
    });
  }

  var infoBox = toolsProfitInfoOpen
    ? '<div class="tools-info-box">' +
        '<ul>' +
          '<li>' + escapeHtml(t('tools_profit_how_ev', { days: TOOLS_PRICE_WINDOW_DAYS })) + '</li>' +
          '<li>' + escapeHtml(t('tools_profit_how_empty')) + '</li>' +
          '<li>' + escapeHtml(t('tools_profit_how_energy')) + '</li>' +
          '<li>' + escapeHtml(t('tools_profit_how_rod')) + '</li>' +
          '<li>' + escapeHtml(t('tools_profit_how_fc', { fcLocs: getToolsFcLocationNamesText() })) + '</li>' +
        '</ul>' +
      '</div>'
    : '';
  var hasPrices = (typeof priceHistory !== 'undefined') && priceHistory && Object.keys(priceHistory).length > 0;

  var body = '';
  if (!hasPrices) {
    body = '<div class="tools-empty">' + escapeHtml(t('tools_profit_no_prices')) + '</div>';
  } else if (!ranking.rows.length) {
    body = '<div class="tools-empty">' + escapeHtml(t(locSet.size ? 'tools_profit_empty' : 'tools_no_locations')) + '</div>';
  } else {
    var rowKeyOf = function (r) { return r.option.spotKey + '|' + r.option.bait; };
    var topBest = ranking.rows[0];
    var selIdx = toolsProfitSelectedKey
      ? ranking.rows.findIndex(function (r) { return rowKeyOf(r) === toolsProfitSelectedKey; })
      : 0;
    if (selIdx < 0) {
      selIdx = 0;
      toolsProfitSelectedKey = '';
    }
    var featured = ranking.rows[selIdx];
    var isFeaturedBest = selIdx === 0;
    var extra100Fb = (ranking.energyFbPerCast + ranking.rodFbPerCast) * 100;
    var featuredCost100;
    if (featured.fbCostKnown) {
      featuredCost100 = (featured.totalFbCost <= 0)
        ? t('tools_bait_cost_free')
        : formatToolsFb(featured.totalFbCost * 100, 0);
    } else {
      var baitOnly100 = featured.cost.fcPerCast !== null
        ? (formatToolsNumber(featured.cost.fcPerCast * 100, 1) + ' FC')
        : (featured.cost.unlimitedFc !== null
          ? t('tools_bait_cost_unlimited', { fc: featured.cost.unlimitedFc })
          : t('tools_bait_cost_special'));
      featuredCost100 = extra100Fb > 0
        ? (baitOnly100 + ' + ' + formatToolsFb(extra100Fb, 0))
        : baitOnly100;
    }
    var diffFromBest = Math.max(0, topBest.net - featured.net);
    var headerLabel = isFeaturedBest
      ? escapeHtml(t('tools_profit_best_now'))
      : escapeHtml(t('tools_profit_selected_spot', { rank: selIdx + 1, diff: formatToolsNumber(diffFromBest, 1) }));
    var resetSelBtn = isFeaturedBest
      ? ''
      : '<button type="button" class="pill-btn tools-reset-best-btn" onclick="window.fishaoApp.selectToolsProfitRow(\'\')">↺ ' + escapeHtml(t('tools_profit_back_to_best')) + '</button>';
    var energyChipHtml = ranking.energyFbPerCast > 0
      ? '<span class="tools-cost-chip is-energy">' + renderToolsEnergyBoltSvg('tools-energy-svg') + ' ' + escapeHtml(t('guide_shop_fb_per_use', { fb: formatToolsNumber(ranking.energyFbPerCast, 2) })) + '</span>'
      : '';
    var bestHtml = '<div class="tools-profit-best' + (isFeaturedBest ? '' : ' is-selected') + '">' +
      '<div class="tools-profit-best-head">' +
        '<div class="tools-profit-best-label">' + headerLabel + '</div>' +
        resetSelBtn +
      '</div>' +
      '<div class="tools-profit-best-main">' +
        '<div class="tools-plan-spot">' + getToolsSpotLabelHtml(featured.option.locKey, featured.option.placeKey) + '</div>' +
        '<div class="tools-plan-bait">' + renderBaitTag(featured.option.bait) + formatBaitCostHtml(featured.cost) + energyChipHtml + '</div>' +
      '</div>' +
      '<div class="tools-plan-stats cols-4">' +
        '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_profit_col_net')) + '</span><strong class="' + (featured.net >= 0 ? 'tools-net' : 'tools-net-neg') + '">~' + escapeHtml(formatToolsFb(featured.net, 1)) + '</strong></div>' +
        '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_profit_col_per100')) + '</span><strong>~' + escapeHtml(formatToolsFb(featured.net * 100, 0)) + '</strong></div>' +
        '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_profit_stat_cost100')) + '</span><strong>' + escapeHtml(featuredCost100) + '</strong></div>' +
        '<div class="tools-stat"><span class="tools-stat-label">' + escapeHtml(t('tools_profit_stat_bite')) + '</span><strong>' + escapeHtml(formatToolsPct(featured.catchP)) + '</strong></div>' +
      '</div>' +
    '</div>';

    var shownRows = toolsProfitShowAll ? ranking.rows : ranking.rows.slice(0, TOOLS_PROFIT_TOP);
    var rowsHtml = shownRows.map(function (r, idx) {
      var rk = rowKeyOf(r);
      var isRowSel = idx === selIdx;
      var topHtml = r.top.map(function (c) {
        return renderToolsFishChip(c.fish, c.p, '<span class="tools-fish-price">' + escapeHtml(formatToolsFb(c.price, 0)) + '</span>');
      }).join('');
      var costTxt = (r.fbCostKnown || r.energyFbCost > 0 || r.rodFbCost > 0)
        ? formatToolsFb(r.totalFbCost, 2)
        : '—';
      return '<tr class="tools-profit-row' + (isRowSel ? ' is-selected-row' : '') + '" onclick="window.fishaoApp.selectToolsProfitRow(\'' + escapeHtml(rk) + '\')">' +
        '<td class="tools-col-rank">' + (idx + 1) + '</td>' +
        '<td><div class="tools-plan-spot">' + getToolsSpotLabelHtml(r.option.locKey, r.option.placeKey) + '</div></td>' +
        '<td><div class="tools-plan-bait">' + renderBaitTag(r.option.bait) + formatBaitCostHtml(r.cost) + '</div></td>' +
        '<td class="tools-num">~' + escapeHtml(formatToolsFb(r.ev, 1)) + '</td>' +
        '<td class="tools-num">' + escapeHtml(costTxt) + '</td>' +
        '<td class="tools-num"><strong class="' + (r.net >= 0 ? 'tools-net' : 'tools-net-neg') + '">~' + escapeHtml(formatToolsFb(r.net, 1)) + '</strong></td>' +
        '<td class="tools-num">~' + escapeHtml(formatToolsFb(r.net * 100, 0)) + '</td>' +
        '<td><div class="tools-fish-list compact">' + topHtml + '</div></td>' +
      '</tr>';
    }).join('');

    var toggleHtml = ranking.rows.length > TOOLS_PROFIT_TOP
      ? '<div class="tools-table-more"><button type="button" class="pill-btn" onclick="window.fishaoApp.toggleToolsProfitShowAll()">' +
          escapeHtml(toolsProfitShowAll ? t('tools_profit_show_top', { count: TOOLS_PROFIT_TOP }) : t('tools_profit_show_all', { count: ranking.rows.length })) +
        '</button></div>'
      : '';

    body = bestHtml +
      '<div class="table-container tools-table-wrap"><table class="tools-table">' +
        '<thead><tr>' +
          '<th>#</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_spot')) + '</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_bait')) + '</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_ev')) + '</th>' +
          '<th>' + escapeHtml(t((ranking.energyFbPerCast > 0 || ranking.rodFbPerCast > 0) ? 'tools_profit_col_cost_total' : 'tools_profit_col_cost')) + '</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_net')) + '</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_per100')) + '</th>' +
          '<th>' + escapeHtml(t('tools_profit_col_top')) + '</th>' +
        '</tr></thead>' +
        '<tbody>' + rowsHtml + '</tbody>' +
      '</table></div>' + toggleHtml;
  }

  return renderToolsLevelNotice() + renderProfitToolbar(locSet, ranking.availableBaits, isSunday) + infoBox + body;
}

function renderToolsView(subTab) {
  if (subTab === 'planner' || subTab === 'profit') currentToolsSubTab = subTab;
  var root = document.getElementById('toolsRoot');
  if (!root) return;
  var state = getToolsAccessState();
  _toolsLastAccess = state.hasAccess;
  updateToolsNavBadge(state);
  var html = renderToolsBanner(currentToolsSubTab, state);
  if (!state.hasAccess) {
    html += renderToolsLockCard(state);
  } else {
    try {
      html += '<div class="tools-content">' + (currentToolsSubTab === 'profit' ? renderProfitView() : renderPlannerView()) + '</div>';
    } catch (err) {
      console.error('Tools render failed:', err);
      html += '<div class="tools-empty">' + escapeHtml(t('tools_render_error')) + '</div>';
    }
  }
  root.innerHTML = html;
  if (state.hasAccess && currentToolsSubTab === 'profit' && typeof syncBaitSelectIcon === 'function') {
    syncBaitSelectIcon('toolsProfitBaitSelect');
  }
}

function refreshToolsViewIfVisible() {
  if (typeof currentView !== 'undefined' && isToolsView(currentView)) {
    renderToolsView(currentToolsSubTab);
  }
}

// -------------------------------------------------------------
// UI handlers (exposed on window.fishaoApp)
// -------------------------------------------------------------

function setToolsPlannerMode(mode) {
  toolsPlannerMode = (mode === 'shiny' || mode === 'both') ? mode : 'missing';
  toolsPlannerExpandedSpots = Object.create(null);
  refreshToolsViewIfVisible();
}

function toggleToolsPlannerInfo() {
  toolsPlannerInfoOpen = !toolsPlannerInfoOpen;
  refreshToolsViewIfVisible();
}

function toggleToolsPlannerExpand(spotKey) {
  if (!spotKey) return;
  toolsPlannerExpandedSpots[spotKey] = !toolsPlannerExpandedSpots[spotKey];
  refreshToolsViewIfVisible();
}

function toggleToolsPlannerBait(baitCode) {
  if (!baitCode || TOOLS_ALL_BAITS.indexOf(baitCode) === -1) return;
  if (toolsPlannerDisabledBaits.has(baitCode)) {
    toolsPlannerDisabledBaits.delete(baitCode);
  } else {
    toolsPlannerDisabledBaits.add(baitCode);
  }
  refreshToolsViewIfVisible();
}

function resetToolsPlannerBaits() {
  if (!toolsPlannerDisabledBaits.size) return;
  toolsPlannerDisabledBaits.clear();
  refreshToolsViewIfVisible();
}

function toggleToolsFcLocations() {
  toolsIncludeFcLocations = !toolsIncludeFcLocations;
  refreshToolsViewIfVisible();
}

function toggleToolsProfitShowAll() {
  toolsProfitShowAll = !toolsProfitShowAll;
  refreshToolsViewIfVisible();
}

function toggleToolsProfitFcBaits() {
  toolsProfitIncludeFcBaits = !toolsProfitIncludeFcBaits;
  refreshToolsViewIfVisible();
}

function onToolsProfitLocChange(val) {
  toolsProfitLocFilter = val || '';
  refreshToolsViewIfVisible();
}

function onToolsProfitBaitChange(val) {
  toolsProfitBaitFilter = val || '';
  refreshToolsViewIfVisible();
}

function onToolsProfitEnergyChange(val) {
  var id = parseInt(val, 10);
  toolsProfitEnergyPackId = (isFinite(id) && id > 0) ? id : 0;
  refreshToolsViewIfVisible();
}

function onToolsProfitRodChange(val) {
  var id = parseInt(val, 10);
  toolsProfitRodId = (isFinite(id) && id > 0) ? id : 0;
  refreshToolsViewIfVisible();
}

function toggleToolsProfitInfo() {
  toolsProfitInfoOpen = !toolsProfitInfoOpen;
  refreshToolsViewIfVisible();
}

function setToolsProfitPriceMode(mode) {
  toolsProfitPriceMode = (mode === 'median') ? 'median' : 'today';
  refreshToolsViewIfVisible();
}

function selectToolsProfitRow(rowKey) {
  var next = rowKey || '';
  toolsProfitSelectedKey = (toolsProfitSelectedKey === next) ? '' : next;
  refreshToolsViewIfVisible();
}

// Refresh time-dependent results every minute while a tools view is visible.
if (typeof window !== 'undefined' && typeof setInterval === 'function') {
  setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!hasToolsAccess()) return;
    refreshToolsViewIfVisible();
  }, 60000);
}

// -------------------------------------------------------------
// Once-per-device Release Announcement Modal (valid for 5 days)
// -------------------------------------------------------------

var RELEASE_ANNOUNCEMENT_ID = '2026-12-06-tools';
var RELEASE_ANNOUNCEMENT_EXPIRES_MS = Date.UTC(2026, 11, 11, 23, 59, 59); // Dec 11, 2026 23:59:59 UTC
var RELEASE_ANNOUNCEMENT_KEY = 'fishao_release_seen_' + RELEASE_ANNOUNCEMENT_ID;

function shouldShowReleaseAnnouncement(nowMs) {
  var now = typeof nowMs === 'number' ? nowMs : Date.now();
  if (now > RELEASE_ANNOUNCEMENT_EXPIRES_MS) return false;
  if (typeof isSearchCrawlerAgent === 'function' && isSearchCrawlerAgent()) return false;
  if (typeof safeStorageGet === 'function' && safeStorageGet(RELEASE_ANNOUNCEMENT_KEY) === '1') return false;
  return true;
}

function closeReleaseAnnouncementModal() {
  var overlay = document.getElementById('releaseAnnouncementOverlay');
  if (overlay) {
    overlay.classList.remove('active');
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }
  if (typeof safeStorageSet === 'function') {
    safeStorageSet(RELEASE_ANNOUNCEMENT_KEY, '1');
  }
}

function showReleaseAnnouncementModal() {
  if (typeof document === 'undefined' || !document.body) return;
  if (!shouldShowReleaseAnnouncement()) return;
  if (document.getElementById('releaseAnnouncementOverlay')) return;
  if (document.querySelector('.modal-overlay.active')) return;

  if (typeof safeStorageSet === 'function') {
    safeStorageSet(RELEASE_ANNOUNCEMENT_KEY, '1');
  }

  var overlay = document.createElement('div');
  overlay.id = 'releaseAnnouncementOverlay';
  overlay.className = 'modal-overlay active release-modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'releaseModalTitle');
  overlay.onclick = function (ev) {
    if (ev.target === overlay) closeReleaseAnnouncementModal();
  };

  overlay.innerHTML =
    '<div class="modal-box release-modal-card">' +
      '<div class="modal-header">' +
        '<h2 class="modal-title" id="releaseModalTitle">🎉 ' + escapeHtml(t('release_20261206_title')) + '</h2>' +
        '<button type="button" class="modal-close" aria-label="Close" onclick="window.fishaoApp.closeReleaseAnnouncementModal()">×</button>' +
      '</div>' +
      '<div class="modal-body release-modal-body">' +
        '<p class="release-modal-intro">' + escapeHtml(t('release_20261206_intro')) + '</p>' +
        '<ul class="release-modal-list">' +
          '<li><strong>🎯 ' + escapeHtml(t('release_20261206_item_planner_t')) + '</strong><span>' + escapeHtml(t('release_20261206_item_planner_d')) + '</span></li>' +
          '<li><strong>💰 ' + escapeHtml(t('release_20261206_item_profit_t')) + '</strong><span>' + escapeHtml(t('release_20261206_item_profit_d')) + '</span></li>' +
          '<li><strong>🛋️ ' + escapeHtml(t('release_20261206_item_dec_t')) + '</strong><span>' + escapeHtml(t('release_20261206_item_dec_d')) + '</span></li>' +
          '<li><strong>🛒 ' + escapeHtml(t('release_20261206_item_bait_t')) + '</strong><span>' + escapeHtml(t('release_20261206_item_bait_d')) + '</span></li>' +
        '</ul>' +
        '<div class="release-modal-actions">' +
          '<button type="button" class="pill-btn green active release-modal-ok" onclick="window.fishaoApp.closeReleaseAnnouncementModal()">✓ ' + escapeHtml(t('release_20261206_ok')) + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && document.getElementById('releaseAnnouncementOverlay')) {
        closeReleaseAnnouncementModal();
      }
    });
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('load', function () {
      setTimeout(showReleaseAnnouncementModal, 900);
    });
  }
}
