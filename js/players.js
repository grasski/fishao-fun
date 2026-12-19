/**
 * FISHAO – Community Players, Friends & Backyard Management (js/players.js)
 * --------------------------------------------------------------------------
 * Handles the community player directory, friend management, backyard
 * (Za domem) fish breeding (strictly for the 83 backyard species),
 * universal player detail modal, and reverse fish-to-player lookups.
 */

/**
 * Check whether a fish is breedable "Za domem" according to game data
 * (strictly the 83 fishes located in 'Za domem' / 'Home backyard' / location_300)
 */
function isBackyardBreedable(fish) {
  if (!fish) return false;
  var fObj = (typeof fish === 'object') ? fish : ((typeof getFishById === 'function') ? getFishById(fish) : allFishes.find(function (x) { return x.id === fish; }));
  if (!fObj || !fObj.locations || !Array.isArray(fObj.locations)) return false;
  return fObj.locations.some(function (l) {
    return l === 'location_300';
  });
}

var PLAYERS_CACHE_KEY = 'fishao_players_cache_v3';
var PLAYERS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes across tabs
var PLAYERS_DIRECTORY_COLLECTION = 'players_directory';
var PLAYERS_DIRECTORY_SHARD_COUNT = 4;
var PLAYERS_DIRECTORY_SYNC_DEBOUNCE_MS = 8000;
var _playersDirSyncTimer = null;
var _playersDirSyncPending = null;
var lastPlayersFetchTime = 0;
var _playersLoadPromise = null;
var playerCurrentPage = 1;
var PLAYERS_PER_PAGE = 24;
var _playerProfileCache = new Map();
var PLAYER_MODAL_CACHE_TTL_MS = 2 * 60 * 1000;

// Cache for backyard (Za domem) fish owners fetched via a targeted Firestore query,
// so opening a fish detail modal never triggers a full /users collection scan.
var _backyardOwnersCache = new Map(); // numericFishId -> { ts, owners }
var BACKYARD_OWNERS_CACHE_TTL_MS = 15 * 60 * 1000; // 15min
var _backyardOwnersInFlight = new Set(); // numericFishIds currently being fetched

function clearBackyardOwnersCache() {
  _backyardOwnersCache.clear();
  _backyardOwnersInFlight.clear();
}

function syncCurrentUserInBackyardOwnersCache(fishId, isNowBred) {
  if (!currentUser) return;
  var numericFishId = Number(fishId);
  if (!isFinite(numericFishId)) return;
  var entry = _backyardOwnersCache.get(numericFishId);
  if (!entry || !Array.isArray(entry.owners)) return;

  var uid = currentUser.uid;
  var nextOwners = entry.owners.filter(function (p) { return p && p.uid !== uid; });
  if (isNowBred) {
    nextOwners.push({
      uid: uid,
      displayName: (userProfile && userProfile.displayName) || t('user_default_player'),
      avatarUrl: (userProfile && userProfile.avatarUrl) || "🎣",
      preferredLang: (userProfile && userProfile.preferredLang) || "",
      backyardFishIds: Array.from(backyardFishIds),
      clubName: (userProfile && userProfile.clubName) || ""
    });
  }
  _backyardOwnersCache.set(numericFishId, { ts: entry.ts, owners: nextOwners });
}

function updateUserInBackyardOwnersCache(uid, patch) {
  if (!uid || !patch || typeof patch !== "object") return;
  _backyardOwnersCache.forEach(function (entry) {
    if (!entry || !Array.isArray(entry.owners)) return;
    for (var i = 0; i < entry.owners.length; i++) {
      var o = entry.owners[i];
      if (!o || o.uid !== uid) continue;
      if (patch.displayName !== undefined) o.displayName = patch.displayName;
      if (patch.avatarUrl !== undefined) o.avatarUrl = patch.avatarUrl;
      if (patch.preferredLang !== undefined) o.preferredLang = patch.preferredLang;
      if (patch.playerLevel !== undefined) o.playerLevel = patch.playerLevel;
    }
  });
}

function restorePlayersFromLocalCache(now) {
  if (allPlayersList.length > 0) return true;
  var tsNow = typeof now === "number" ? now : Date.now();
  try {
    var cachedStr = safeStorageGet(PLAYERS_CACHE_KEY);
    if (cachedStr) {
      var cachedObj = JSON.parse(cachedStr);
      if (cachedObj && cachedObj.timestamp && (tsNow - cachedObj.timestamp < PLAYERS_CACHE_TTL_MS) && Array.isArray(cachedObj.list) && cachedObj.list.length > 0) {
        allPlayersList = cachedObj.list;
        lastPlayersFetchTime = cachedObj.timestamp;
        return true;
      }
    }
  } catch (e) { }
  return false;
}

function computePlayerCatchCounts(caughtIdsArr) {
  var arr = Array.isArray(caughtIdsArr) ? caughtIdsArr : [];
  var clubFishIdsSet = new Set(clubFishes.map(function (f) { return f.id; }));
  var clubC = 0;
  for (var i = 0; i < arr.length; i++) {
    if (clubFishIdsSet.has(arr[i])) clubC++;
  }
  return { caughtCount: arr.length, caughtClubCount: clubC };
}

/**
 * Registry of custom profile badges assigned by admins in /users/{uid}.badges.
 */
var PLAYER_BADGE_DEFS = {
  market_analyst: {
    icon: "📊",
    labelKey: "badge_market_analyst",
    titleKey: "badge_market_analyst_title",
    cssClass: "player-badge-analyst"
  }
};

/**
 * Compute dynamic leaderboard badges (Top 3 caught fish, Top 1 backyard breeder) from allPlayersList.
 */
function computeLeaderboardBadgesMap() {
  var map = Object.create(null);
  if (!Array.isArray(allPlayersList) || allPlayersList.length === 0) return map;

  var rows = [];
  for (var i = 0; i < allPlayersList.length; i++) {
    var p = allPlayersList[i];
    if (!p || !p.uid) continue;
    var isMe = !!(currentUser && p.uid === currentUser.uid);
    var cCount = isMe
      ? caughtFishIds.size
      : (typeof p.caughtCount === "number" ? p.caughtCount : ((p.caughtFishIds && p.caughtFishIds.length) || 0));
    var clubC = typeof p.caughtClubCount === "number" ? p.caughtClubCount : 0;
    var bArr = isMe ? Array.from(backyardFishIds) : (Array.isArray(p.backyardFishIds) ? p.backyardFishIds : []);
    var bCount = bArr.filter(isBackyardBreedable).length;
    rows.push({
      uid: p.uid,
      caughtCount: cCount,
      shinyCount: isMe ? shinyFishIds.size : (typeof p.shinyCount === "number" ? p.shinyCount : 0),
      clubCount: clubC,
      backyardCount: bCount,
      decorationCount: isMe
        ? (typeof getActiveOwnedDecorationCount === "function" ? getActiveOwnedDecorationCount(ownedDecorationIds) : ownedDecorationIds.size)
        : (typeof p.decorationCount === "number" ? p.decorationCount : 0),
      decorationCountAt: (isMe && userProfile && userProfile.decorationCountAt) || p.decorationCountAt || "",
      createdAt: p.createdAt || "9999"
    });
  }

  // Top 3 caught fish (strictly > 0)
  var catchers = rows.filter(function (r) { return r.caughtCount > 0; });
  catchers.sort(function (a, b) {
    if (b.caughtCount !== a.caughtCount) return b.caughtCount - a.caughtCount;
    if (b.shinyCount !== a.shinyCount) return b.shinyCount - a.shinyCount;
    if (b.clubCount !== a.clubCount) return b.clubCount - a.clubCount;
    return a.createdAt < b.createdAt ? -1 : (a.createdAt > b.createdAt ? 1 : 0);
  });
  for (var ci = 0; ci < Math.min(3, catchers.length); ci++) {
    var r = catchers[ci];
    if (!map[r.uid]) map[r.uid] = [];
    map[r.uid].push({ type: "catcher", rank: ci + 1, count: r.caughtCount, shiny: r.shinyCount });
  }

  // Top 3 backyard breeders (strictly > 0)
  var breeders = rows.filter(function (r) { return r.backyardCount > 0; });
  breeders.sort(function (a, b) {
    if (b.backyardCount !== a.backyardCount) return b.backyardCount - a.backyardCount;
    if (b.caughtCount !== a.caughtCount) return b.caughtCount - a.caughtCount;
    return a.createdAt < b.createdAt ? -1 : (a.createdAt > b.createdAt ? 1 : 0);
  });
  for (var bi = 0; bi < Math.min(3, breeders.length); bi++) {
    var rb = breeders[bi];
    if (!map[rb.uid]) map[rb.uid] = [];
    map[rb.uid].push({ type: "breeder", rank: bi + 1, count: rb.backyardCount });
  }

  // Top 3 decoration collectors (strictly > 0)
  var collectors = rows.filter(function (r) { return r.decorationCount > 0; });
  collectors.sort(function (a, b) {
    if (b.decorationCount !== a.decorationCount) return b.decorationCount - a.decorationCount;
    // Tie: whoever reached this count first stays ahead (missing timestamp ranks last, then createdAt)
    var aAt = a.decorationCountAt || "9999";
    var bAt = b.decorationCountAt || "9999";
    if (aAt !== bAt) return aAt < bAt ? -1 : 1;
    return a.createdAt < b.createdAt ? -1 : (a.createdAt > b.createdAt ? 1 : 0);
  });
  for (var di = 0; di < Math.min(3, collectors.length); di++) {
    var rd = collectors[di];
    if (!map[rd.uid]) map[rd.uid] = [];
    map[rd.uid].push({ type: "collector", rank: di + 1, count: rd.decorationCount });
  }

  return map;
}

/**
 * Render role, custom, and dynamic leaderboard badges for player cards and profile modals.
 */
function renderPlayerBadgesHtml(role, badgesList, compact, autoBadges) {
  var parts = [];
  if (role === "admin") {
    var adminStyle = compact
      ? 'font-size: 10px; padding: 1px 7px; height: auto;'
      : 'font-size: 11px; padding: 2px 10px;';
    parts.push('<span class="pill-btn danger active" style="' + adminStyle + '">🛡️ ' + escapeHtml(t('admin_badge')) + '</span>');
  }
  if (Array.isArray(badgesList)) {
    for (var i = 0; i < badgesList.length; i++) {
      var def = PLAYER_BADGE_DEFS[badgesList[i]];
      if (!def) continue;
      var cls = 'player-badge-pill ' + def.cssClass + (compact ? ' is-compact' : '');
      parts.push(
        '<span class="' + cls + '" title="' + escapeHtml(t(def.titleKey)) + '">' +
        def.icon + ' ' + escapeHtml(t(def.labelKey)) +
        '</span>'
      );
    }
  }
  if (Array.isArray(autoBadges)) {
    for (var j = 0; j < autoBadges.length; j++) {
      var ab = autoBadges[j];
      var compactCls = compact ? ' is-compact' : '';
      if (ab.type === "catcher") {
        var icons = ["", "🥇", "🥈", "🥉"];
        var classes = ["", "player-badge-gold", "player-badge-silver", "player-badge-bronze"];
        var rk = ab.rank;
        parts.push(
          '<span class="player-badge-pill ' + classes[rk] + compactCls + '" title="' + escapeHtml(t('badge_top_catcher_' + rk + '_title', { count: ab.count, shiny: (typeof ab.shiny === "number" ? ab.shiny : 0) })) + '">' +
          icons[rk] + ' ' + escapeHtml(t('badge_top_catcher_' + rk)) +
          '</span>'
        );
      } else if (ab.type === "breeder") {
        var brk = ab.rank || 1;
        parts.push(
          '<span class="player-badge-pill player-badge-breeder-' + brk + compactCls + '" title="' + escapeHtml(t('badge_top_breeder_' + brk + '_title', { count: ab.count })) + '">' +
          '🏡 ' + escapeHtml(t('badge_top_breeder_' + brk)) +
          '</span>'
        );
      } else if (ab.type === "collector") {
        var crk = ab.rank || 1;
        parts.push(
          '<span class="player-badge-pill player-badge-collector-' + crk + compactCls + '" title="' + escapeHtml(t('badge_top_collector_' + crk + '_title', { count: ab.count })) + '">' +
          '🛋️ ' + escapeHtml(t('badge_top_collector_' + crk)) +
          '</span>'
        );
      }
    }
  }
  return parts;
}

function renderPlayerLevelBadge(level, compact) {
  var lvl = typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(level) : null;
  if (lvl === null) return "";
  var cls = "player-level-badge" + (compact ? " is-compact" : "");
  return '<span class="' + cls + '" title="' + escapeHtml(t('player_level_badge_title', { level: lvl })) + '">' +
    escapeHtml(t('player_level_badge', { level: lvl })) +
    '</span>';
}

function savePlayersSessionCache(ts) {
  try {
    if (!Array.isArray(allPlayersList) || allPlayersList.length === 0) return;
    var effectiveTs = (typeof ts === "number" && ts > 0) ? ts : Date.now();
    var compact = allPlayersList.map(function (p) {
      return {
        uid: p.uid,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        preferredLang: p.preferredLang || "",
        playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(p.playerLevel) : null,
        role: p.role,
        badges: Array.isArray(p.badges) ? p.badges : [],
        clubId: p.clubId,
        clubName: p.clubName,
        caughtCount: typeof p.caughtCount === "number" ? p.caughtCount : ((p.caughtFishIds && p.caughtFishIds.length) || 0),
        caughtClubCount: typeof p.caughtClubCount === "number" ? p.caughtClubCount : 0,
        shinyCount: typeof p.shinyCount === "number" ? p.shinyCount : 0,
        backyardFishIds: Array.isArray(p.backyardFishIds) ? p.backyardFishIds : [],
        decorationCount: typeof p.decorationCount === "number" ? p.decorationCount : 0,
        decorationCountAt: p.decorationCountAt || "",
        createdAt: p.createdAt || ""
      };
    });
    safeStorageSet(PLAYERS_CACHE_KEY, JSON.stringify({
      timestamp: effectiveTs,
      list: compact
    }));
  } catch (e) { }
}

function getPlayersDirectoryShardIndex(uid) {
  var s = String(uid || "");
  var h = 0;
  for (var i = 0; i < s.length; i++) {
    h = ((h * 31) + s.charCodeAt(i)) >>> 0;
  }
  return h % PLAYERS_DIRECTORY_SHARD_COUNT;
}

function getPlayersDirectoryShardId(uid) {
  return "shard_" + getPlayersDirectoryShardIndex(uid);
}

function sanitizeDirectoryAvatarUrl(raw) {
  var s = String(raw || "").trim().slice(0, 500);
  if (!s) return "🎣";
  if (/[<>"'`]/.test(s) || /^\s*(http:|javascript:|data:|vbscript:)/i.test(s)) {
    return "🎣";
  }
  return s;
}

function buildDirectoryPlayerEntry(rawProfile, clubIdOverride, clubNameOverride) {
  var d = rawProfile || {};
  var rawCaught = Array.isArray(d.caughtFishIds) ? d.caughtFishIds : null;
  var counts = rawCaught ? computePlayerCatchCounts(rawCaught) : {
    caughtCount: typeof d.caughtCount === "number" ? d.caughtCount : 0,
    caughtClubCount: typeof d.caughtClubCount === "number" ? d.caughtClubCount : 0
  };
  var lang = typeof normalizePlayerLang === "function"
    ? normalizePlayerLang(d.preferredLang)
    : String(d.preferredLang || "").trim();
  if (lang && !/^(cs|en|pl|nl|ro|tr|[A-Z]{2})$/.test(lang)) {
    lang = "";
  }
  var lvl = typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(d.playerLevel) : null;
  if (lvl !== null && (!Number.isInteger(lvl) || lvl < 1 || lvl > 999)) {
    lvl = null;
  }
  var cId = String(clubIdOverride !== undefined ? clubIdOverride : (d.clubId || "")).slice(0, 128);
  var cName = String(clubNameOverride !== undefined ? clubNameOverride : (d.clubName || "")).slice(0, 40);
  var shinyLen = Array.isArray(d.shinyFishIds) ? d.shinyFishIds.length : (typeof d.shinyCount === "number" ? d.shinyCount : 0);
  var backyard = Array.isArray(d.backyardFishIds) ? d.backyardFishIds.slice(0, 300) : [];
  var badges = Array.isArray(d.badges) ? d.badges.slice(0, 20) : [];

  return {
    displayName: String(d.displayName || "").slice(0, 40),
    avatarUrl: sanitizeDirectoryAvatarUrl(d.avatarUrl),
    preferredLang: lang,
    playerLevel: lvl,
    role: d.role === "admin" ? "admin" : "member",
    badges: badges,
    clubId: cId,
    clubName: cName,
    caughtCount: Math.max(0, Math.min(1000, Math.floor(counts.caughtCount || 0))),
    caughtClubCount: Math.max(0, Math.min(200, Math.floor(counts.caughtClubCount || 0))),
    shinyCount: Math.max(0, Math.min(1000, Math.floor(shinyLen || 0))),
    backyardFishIds: backyard,
    decorationCount: Math.max(0, Math.min(400, Math.floor(Number(d.decorationCount) || 0))),
    decorationCountAt: String(d.decorationCountAt || "").slice(0, 40),
    createdAt: String(d.createdAt || "").slice(0, 40)
  };
}

function directoryEntryToPlayerRow(uid, entry) {
  var d = entry || {};
  return {
    uid: uid,
    displayName: d.displayName || t('user_default_player'),
    avatarUrl: d.avatarUrl || "🎣",
    preferredLang: d.preferredLang || "",
    playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(d.playerLevel) : null,
    role: d.role === "admin" ? "admin" : "member",
    badges: Array.isArray(d.badges) ? d.badges : [],
    clubId: d.clubId || "",
    clubName: d.clubName || "",
    caughtCount: typeof d.caughtCount === "number" ? d.caughtCount : 0,
    caughtClubCount: typeof d.caughtClubCount === "number" ? d.caughtClubCount : 0,
    shinyCount: typeof d.shinyCount === "number" ? d.shinyCount : 0,
    backyardFishIds: Array.isArray(d.backyardFishIds) ? d.backyardFishIds : [],
    decorationCount: typeof d.decorationCount === "number" ? d.decorationCount : 0,
    decorationCountAt: typeof d.decorationCountAt === "string" ? d.decorationCountAt : "",
    createdAt: d.createdAt || ""
  };
}

function cancelPendingPlayersDirectorySync() {
  if (_playersDirSyncTimer) {
    clearTimeout(_playersDirSyncTimer);
    _playersDirSyncTimer = null;
  }
  _playersDirSyncPending = null;
}

async function flushOwnPlayersDirectorySync() {
  var pending = _playersDirSyncPending;
  _playersDirSyncPending = null;
  _playersDirSyncTimer = null;
  if (!pending || !currentUser || !db || currentUser.uid !== pending.uid) return;

  try {
    var fsModule = await getFirestoreModule();
    var shardId = getPlayersDirectoryShardId(pending.uid);
    var shardRef = fsModule.doc(db, PLAYERS_DIRECTORY_COLLECTION, shardId);
    var playersMap = {};
    playersMap[pending.uid] = pending.entry;
    await fsModule.setDoc(shardRef, {
      players: playersMap,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    safeStorageSet('fishao_dir_sync_sig_' + pending.uid, pending.sig);

    // Keep in-memory & localStorage directory cache fresh for own entry
    if (allPlayersList.length > 0 || lastPlayersFetchTime > 0 || (typeof currentView !== 'undefined' && currentView === 'players')) {
      var updatedRow = directoryEntryToPlayerRow(pending.uid, pending.entry);
      var idx = allPlayersList.findIndex(function (p) { return p.uid === pending.uid; });
      if (idx !== -1) {
        allPlayersList[idx] = updatedRow;
      } else {
        allPlayersList.push(updatedRow);
      }
      if (!lastPlayersFetchTime) {
        lastPlayersFetchTime = Date.now();
      }
      savePlayersSessionCache(lastPlayersFetchTime);
      if (typeof currentView !== 'undefined' && currentView === 'players') {
        renderPlayersList();
      }
    }
  } catch (err) {
    console.warn("Players directory self-sync warning:", err);
  }
}

function scheduleSyncOwnPlayersDirectory(uid, rawProfile, immediate) {
  if (!uid || !rawProfile || !currentUser || !db || currentUser.uid !== uid) return;
  var entry = buildDirectoryPlayerEntry(rawProfile);
  var sig = "";
  try {
    sig = JSON.stringify(entry);
  } catch (e) {
    return;
  }

  var lastSyncedSig = safeStorageGet('fishao_dir_sync_sig_' + uid);
  if (lastSyncedSig === sig) return;

  _playersDirSyncPending = { uid: uid, entry: entry, sig: sig };
  if (_playersDirSyncTimer) {
    clearTimeout(_playersDirSyncTimer);
    _playersDirSyncTimer = null;
  }

  if (immediate) {
    flushOwnPlayersDirectorySync();
  } else {
    _playersDirSyncTimer = setTimeout(flushOwnPlayersDirectorySync, PLAYERS_DIRECTORY_SYNC_DEBOUNCE_MS);
  }
}

async function removeUserFromPlayersDirectory(uid) {
  if (!uid || !db) return;
  cancelPendingPlayersDirectorySync();
  safeStorageRemove('fishao_dir_sync_sig_' + uid);
  try {
    var fsModule = await getFirestoreModule();
    var shardRef = fsModule.doc(db, PLAYERS_DIRECTORY_COLLECTION, getPlayersDirectoryShardId(uid));
    var patch = { updatedAt: new Date().toISOString() };
    patch["players." + uid] = fsModule.deleteField();
    await fsModule.updateDoc(shardRef, patch);
  } catch (err) {
    console.warn("Could not remove user from players directory shard:", err);
  }
}

async function syncPlayerBadgesInDirectory(uid, badgesArr) {
  if (!isAdmin || !currentUser || !db || !uid) return;
  try {
    var fsModule = await getFirestoreModule();
    var shardRef = fsModule.doc(db, PLAYERS_DIRECTORY_COLLECTION, getPlayersDirectoryShardId(uid));
    var snap = await fsModule.getDoc(shardRef);
    if (!snap.exists()) return;
    var data = snap.data() || {};
    if (!data.players || !data.players[uid]) return;
    var patch = { updatedAt: new Date().toISOString() };
    patch["players." + uid + ".badges"] = Array.isArray(badgesArr) ? badgesArr.slice(0, 20) : [];
    await fsModule.updateDoc(shardRef, patch);
  } catch (err) {
    console.warn("Could not sync player badges to directory shard:", err);
  }
}

/**
 * Load all players from the 4 sharded directory docs (/players_directory/shard_0..3)
 * — strictly 4 Firestore reads total, cached in localStorage for 15 minutes.
 */
async function loadAllPlayers(force) {
  var now = Date.now();

  // If in-memory is valid and not forced, reuse immediately (0 reads)
  if (!force && allPlayersList.length > 0 && (now - lastPlayersFetchTime < PLAYERS_CACHE_TTL_MS)) {
    renderPlayersList();
    return;
  }

  // If in-memory is empty (e.g. after F5), try restoring from localStorage (0 reads)
  if (!force && allPlayersList.length === 0 && restorePlayersFromLocalCache(now)) {
    populatePlayerFishFilterDropdown();
    renderPlayersList();
    return;
  }

  if (!force && _playersLoadPromise) {
    if (typeof currentView !== 'undefined' && currentView === 'players') {
      renderPlayersList();
    }
    return _playersLoadPromise;
  }

  if (!currentUser) {
    allPlayersList = [];
    lastPlayersFetchTime = 0;
    renderPlayersList();
    return;
  }

  if (!db) {
    // Local / Offline fallback with current user
    if (userProfile) {
      var localCounts = computePlayerCatchCounts(Array.from(caughtFishIds));
      allPlayersList = [{
        uid: currentUser ? currentUser.uid : "local_user",
        displayName: userProfile.displayName || t('user_default_player'),
        avatarUrl: userProfile.avatarUrl || "🎣",
        preferredLang: userProfile.preferredLang || "",
        playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(userProfile.playerLevel) : null,
        role: userProfile.role || "member",
        badges: Array.isArray(userProfile.badges) ? userProfile.badges : [],
        clubId: userProfile.clubId || "",
        clubName: userProfile.clubName || "",
        caughtCount: localCounts.caughtCount,
        caughtClubCount: localCounts.caughtClubCount,
        shinyCount: shinyFishIds.size,
        backyardFishIds: Array.from(backyardFishIds),
        decorationCount: typeof getActiveOwnedDecorationCount === "function" ? getActiveOwnedDecorationCount(ownedDecorationIds) : ownedDecorationIds.size,
        createdAt: userProfile.createdAt || new Date().toISOString()
      }];
    } else {
      allPlayersList = [];
    }
    renderPlayersList();
    return;
  }

  var loadPromise = (async function () {
    try {
      var fsModule = await getFirestoreModule();
      var shardPromises = [];
      for (var si = 0; si < PLAYERS_DIRECTORY_SHARD_COUNT; si++) {
        shardPromises.push(
          fsModule.getDoc(fsModule.doc(db, PLAYERS_DIRECTORY_COLLECTION, "shard_" + si))
        );
      }
      var shardSnaps = await Promise.all(shardPromises);
      if (!currentUser) return;

      var list = [];
      var seenUids = Object.create(null);

      shardSnaps.forEach(function (shardSnap) {
        if (!shardSnap || !shardSnap.exists()) return;
        var data = shardSnap.data() || {};
        var playersMap = (data.players && typeof data.players === "object") ? data.players : {};
        var uids = Object.keys(playersMap);
        for (var ui = 0; ui < uids.length; ui++) {
          var uid = uids[ui];
          if (seenUids[uid]) continue;
          if (shardSnap.id !== getPlayersDirectoryShardId(uid)) continue;
          var entry = playersMap[uid];
          if (!entry || typeof entry !== "object") continue;
          seenUids[uid] = true;
          list.push(directoryEntryToPlayerRow(uid, entry));
        }
      });

      // Ensure the signed-in user is present even before their debounced shard self-sync completes
      if (currentUser && userProfile) {
        var hasOwn = list.some(function (p) { return p && p.uid === currentUser.uid; });
        if (!hasOwn) {
          list.push(directoryEntryToPlayerRow(currentUser.uid, buildDirectoryPlayerEntry(userProfile)));
        }
      }

      allPlayersList = list;
      lastPlayersFetchTime = list.length > 0 ? Date.now() : 0;
      if (list.length > 0) {
        savePlayersSessionCache(lastPlayersFetchTime);
      }

      populatePlayerFishFilterDropdown();
      renderPlayersList();
      if (selectedModalFishId) {
        var modalOverlay = document.getElementById("priceModalOverlay");
        if (modalOverlay && modalOverlay.classList.contains("active")) {
          renderModalBackyardOwners(selectedModalFishId);
        }
      }
      if (force) {
        showToast(t('players_refresh_success'), 'info');
      }
    } catch (err) {
      console.error("Failed to load community players:", err);
    } finally {
      if (_playersLoadPromise === loadPromise) {
        _playersLoadPromise = null;
      }
      if (allPlayersList.length === 0 && typeof currentView !== 'undefined' && currentView === 'players') {
        renderPlayersList();
      }
    }
  })();
  _playersLoadPromise = loadPromise;
  if (allPlayersList.length === 0 && typeof currentView !== 'undefined' && currentView === 'players') {
    renderPlayersList();
  }
  return loadPromise;
}

function refreshPlayersList() {
  loadAllPlayers(true);
}

function setPlayerPage(page) {
  var nextPage = parseInt(page, 10);
  if (!isFinite(nextPage) || nextPage < 1 || nextPage === playerCurrentPage) return;
  playerCurrentPage = nextPage;
  renderPlayersList();
  var sec = document.getElementById("sectionPlayers");
  if (sec) {
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/**
 * Build compact pagination sequence with edge pages, neighbors, and ellipsis
 * (never replaces a single page gap with an ellipsis).
 */
function buildPaginationItems(current, total) {
  if (total <= 7) {
    var all = [];
    for (var i = 1; i <= total; i++) all.push(i);
    return all;
  }

  var items = [1];
  var start = Math.max(2, current - 1);
  var end = Math.min(total - 1, current + 1);

  if (current <= 3) {
    start = 2;
    end = 4;
  } else if (current >= total - 2) {
    start = total - 3;
    end = total - 1;
  }

  if (start === 3) {
    start = 2;
  }
  if (end === total - 2) {
    end = total - 1;
  }

  if (start > 2) {
    items.push('ellipsis');
  }

  for (var p = start; p <= end; p++) {
    items.push(p);
  }

  if (end < total - 1) {
    items.push('ellipsis');
  }

  items.push(total);
  return items;
}

function renderPlayersPagination(paginationEl, currentPage, totalPages) {
  if (!paginationEl) return;

  if (totalPages <= 1) {
    paginationEl.style.display = "none";
    paginationEl.innerHTML = "";
    return;
  }

  if (!paginationEl.dataset.boundPaginationActions) {
    paginationEl.dataset.boundPaginationActions = "1";
    paginationEl.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("button[data-page]") : null;
      if (!btn || btn.disabled) return;
      var targetPage = parseInt(btn.dataset.page, 10);
      if (isFinite(targetPage)) {
        setPlayerPage(targetPage);
      }
    });
  }

  var isFirst = currentPage <= 1;
  var isLast = currentPage >= totalPages;
  var firstLabel = escapeHtml(t('pagination_first'));
  var prevLabel = escapeHtml(t('pagination_prev'));
  var nextLabel = escapeHtml(t('pagination_next'));
  var lastLabel = escapeHtml(t('pagination_last'));

  var items = buildPaginationItems(currentPage, totalPages);
  var pagesHtml = '';
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (item === 'ellipsis') {
      pagesHtml += '<span class="pagination-ellipsis" aria-hidden="true">&hellip;</span>';
    } else {
      var isActive = item === currentPage;
      var pageTitle = escapeHtml(t('pagination_page_n', { page: item }));
      pagesHtml += '<button type="button" class="pill-btn pagination-page-btn' + (isActive ? ' active' : '') + '"' +
        ' data-page="' + item + '"' +
        (isActive ? ' aria-current="page"' : '') +
        ' aria-label="' + pageTitle + '" title="' + pageTitle + '">' +
        item +
        '</button>';
    }
  }

  var firstBtn = '<button type="button" class="pill-btn pagination-nav-btn pagination-edge-btn"' +
    (isFirst ? ' disabled' : '') +
    ' data-page="1" aria-label="' + firstLabel + '" title="' + firstLabel + '">&laquo;</button>';

  var prevBtn = '<button type="button" class="pill-btn pagination-nav-btn"' +
    (isFirst ? ' disabled' : '') +
    ' data-page="' + Math.max(1, currentPage - 1) + '" aria-label="' + prevLabel + '" title="' + prevLabel + '">' +
    '<span aria-hidden="true">&lsaquo;</span><span class="pagination-btn-label">' + prevLabel + '</span>' +
    '</button>';

  var nextBtn = '<button type="button" class="pill-btn pagination-nav-btn"' +
    (isLast ? ' disabled' : '') +
    ' data-page="' + Math.min(totalPages, currentPage + 1) + '" aria-label="' + nextLabel + '" title="' + nextLabel + '">' +
    '<span class="pagination-btn-label">' + nextLabel + '</span><span aria-hidden="true">&rsaquo;</span>' +
    '</button>';

  var lastBtn = '<button type="button" class="pill-btn pagination-nav-btn pagination-edge-btn"' +
    (isLast ? ' disabled' : '') +
    ' data-page="' + totalPages + '" aria-label="' + lastLabel + '" title="' + lastLabel + '">&raquo;</button>';

  var infoHtml = '<div class="players-pagination-info">' +
    escapeHtml(t('pagination_page_of', { current: currentPage, total: totalPages })) +
    '</div>';

  paginationEl.style.display = "flex";
  paginationEl.innerHTML =
    '<div class="players-pagination-controls">' +
    firstBtn +
    prevBtn +
    '<div class="players-pagination-pages">' + pagesHtml + '</div>' +
    nextBtn +
    lastBtn +
    '</div>' +
    infoHtml;
}

/**
 * Helper to build a rich backyard fish card
 */
function createRichBackyardFishCard(fObj, extraClass, isModal) {
  if (!fObj) return '';
  var fid = fObj.id;
  var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(fObj) : fObj.name;
  var stars = '★'.repeat(fObj.rating || 1);
  var isNow = (typeof isFishCatchableNow === 'function')
    ? isFishCatchableNow(fObj)
    : isFishActiveNow(fObj.raw_times, fObj.raw_dates);
  var timeInfo = formatCatchTime(fObj.raw_times, fObj);
  var timeDisplay = (fObj.raw_times && fObj.raw_times.length > 0 || timeInfo.isSibiriHourly)
    ? timeInfo.primary
    : t('time_all_day');
  var dateInfo = formatCatchDate(fObj.raw_dates);
  var seasonPill = dateInfo.isSeasonal
    ? '<span class="' + (dateInfo.inSeason ? 'date-badge in-season' : 'date-badge out-of-season') + '" style="margin-top:0; padding:1px 5px; font-size:10px;">📅 ' + dateInfo.text + '</span>'
    : '';
  var baitsArr = fObj.baits || [];
  var baitsTitle = baitsArr.map(function (b) {
    return (window.FISHAO_I18N && window.FISHAO_I18N.getBaitName)
      ? window.FISHAO_I18N.getBaitName(b)
      : b;
  }).join(', ');
  var baitsHtml = baitsArr.length > 0
    ? baitsArr.map(function (b) { return renderBaitInline(b); }).join(' ')
    : '-';
  if (!baitsTitle) {
    baitsTitle = '-';
  }

  var clickAction = 'event.stopPropagation(); ' + (isModal
    ? 'window.fishaoApp.closePlayerModal(); window.fishaoApp.openFishDetail(' + fid + ');'
    : 'window.fishaoApp.openFishDetail(' + fid + ');');

  return '<div class="player-backyard-fish-card ' + (extraClass || '') + '" onclick="' + clickAction + '" title="' + escapeHtml(fName + t('click_for_detail_suffix')) + '">' +
    '<div class="pbfc-top">' +
    '<img class="pbfc-img" src="/images/fish_' + fid + '.webp" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';">' +
    '<div class="pbfc-info">' +
    '<span class="pbfc-name">' + escapeHtml(fName) + '</span>' +
    '<span class="pbfc-stars">' + stars + '</span>' +
    '</div>' +
    (isNow ? '<span class="pbfc-active-pill">⚡ ' + t('time_active_now_short') + '</span>' : '') +
    '</div>' +
    '<div class="pbfc-meta">' +
    '<span class="pbfc-meta-left">' +
    '<span class="pbfc-time" title="' + escapeHtml(timeInfo.sub || timeDisplay) + '">⏰ ' + escapeHtml(timeDisplay) + '</span>' +
    seasonPill +
    '</span>' +
    '<span class="pbfc-baits" title="' + escapeHtml(baitsTitle) + '">' + baitsHtml + '</span>' +
    '</div>' +
    '</div>';
}

/**
 * Populate select dropdowns for player filtering (fishes & baits)
 */
function populatePlayerFishFilterDropdown() {
  var selectBait = document.getElementById("playerBaitFilterSelect");
  if (selectBait) {
    var currentBaitVal = selectBait.value || filterPlayerBait || "";
    var backyardBaits = ['insects', 'vegetal', 'fish', 'dough', 'lures', 'meat', 'shark', 'hook'];
    var htmlBait = '<option value="">' + t('opt_bait_all') + '</option>';
    backyardBaits.forEach(function (b) {
      var bName = (window.FISHAO_I18N && window.FISHAO_I18N.getBaitName)
        ? window.FISHAO_I18N.getBaitName(b)
        : b;
      htmlBait += '<option value="' + b + '"' + (b === currentBaitVal ? ' selected' : '') + '>' + escapeHtml(bName) + '</option>';
    });
    selectBait.innerHTML = htmlBait;
    syncBaitSelectIcon('playerBaitFilterSelect', 'playerBaitFilterIcon');
  }

  var ratingMount = document.getElementById("playerRatingFilterMount");
  if (ratingMount && typeof createMultiSelect === 'function') {
    var ratingOpts = (typeof getRatingFilterOptions === 'function') ? getRatingFilterOptions() : [];
    if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.playerRating) {
      MULTI_SELECT.playerRating.setOptions(ratingOpts);
      MULTI_SELECT.playerRating.setValues(filterPlayerRating);
    } else {
      createMultiSelect({
        id: 'playerRating',
        mountEl: ratingMount,
        options: ratingOpts,
        selected: filterPlayerRating,
        allLabelKey: 'opt_rating_all',
        ariaLabelKey: 'filter_rating_label',
        summaryMax: 4,
        onChange: onPlayerRatingSelectionChange
      });
    }
  }

  var selectTime = document.getElementById("playerTimeFilterSelect");
  if (selectTime) {
    var curTime = selectTime.value || filterPlayerTime || (filterPlayerActiveNow ? "now" : "");
    selectTime.innerHTML =
      '<option value="">' + t('opt_time_all') + '</option>' +
      '<option value="now"' + (curTime === 'now' ? ' selected' : '') + '>' + t('opt_time_now') + '</option>' +
      '<option value="seasonal"' + (curTime === 'seasonal' ? ' selected' : '') + '>' + t('opt_time_seasonal') + '</option>' +
      '<option value="night"' + (curTime === 'night' ? ' selected' : '') + '>' + t('opt_time_night') + '</option>' +
      '<option value="day"' + (curTime === 'day' ? ' selected' : '') + '>' + t('opt_time_day') + '</option>' +
      '<option value="morning"' + (curTime === 'morning' ? ' selected' : '') + '>' + t('opt_time_morning') + '</option>' +
      '<option value="afternoon"' + (curTime === 'afternoon' ? ' selected' : '') + '>' + t('opt_time_afternoon') + '</option>' +
      '<option value="evening"' + (curTime === 'evening' ? ' selected' : '') + '>' + t('opt_time_evening') + '</option>' +
      '<option value="deepnight"' + (curTime === 'deepnight' ? ' selected' : '') + '>' + t('opt_time_deepnight') + '</option>';
  }
}

/**
 * Toggle friend status for a player
 */
async function toggleFriend(uid, event) {
  if (event) {
    event.stopPropagation();
  }

  if (!currentUser) {
    showAuthNotice(t('auth_notice_default'));
    return;
  }

  if (uid === currentUser.uid) return;

  var isFriend = friendUids.has(uid);
  if (isFriend) {
    friendUids.delete(uid);
  } else {
    friendUids.add(uid);
  }

  if (userProfile) {
    userProfile.friendUids = Array.from(friendUids);
    if (typeof saveProfileToCache === "function") {
      saveProfileToCache(currentUser.uid, userProfile, { friendUids: userProfile.friendUids });
    }
  }

  // Sync to private Firestore settings (/users/{uid}/private/settings)
  if (currentUser && db) {
    try {
      if (typeof savePrivateUserSettings === "function") {
        await savePrivateUserSettings({ friendUids: Array.from(friendUids) });
      }
    } catch (err) {
      console.warn("Failed to sync friends to Firestore:", err);
    }
  }

  var targetPlayer = allPlayersList.find(function (p) { return p.uid === uid; });
  var targetName = targetPlayer ? targetPlayer.displayName : t('user_default_player');

  if (isFriend) {
    showToast(t('friend_removed_toast', { name: targetName }), "info");
  } else {
    showToast(t('friend_added_toast', { name: targetName }), "success");
  }

  renderPlayersList();

  // If player modal is open for this player, update modal friend button
  var modalNameEl = document.getElementById("playerModalName");
  if (modalNameEl && modalNameEl.dataset.currentUid === uid) {
    updateModalFriendBtn(uid);
    if (typeof updatePlayerModalChatBtn === 'function') {
      updatePlayerModalChatBtn(uid);
    }
  }

  // If fish detail modal is open, re-render owners box so friends are highlighted
  if (selectedModalFishId) {
    renderModalBackyardOwners(selectedModalFishId);
  }
}

function togglePlayerFriendsFilter() {
  filterPlayerFriendsOnly = !filterPlayerFriendsOnly;
  var btn = document.getElementById("filterPlayerFriendsOnlyBtn");
  if (btn) btn.classList.toggle("active", filterPlayerFriendsOnly);
  playerCurrentPage = 1;
  renderPlayersList();
}

function togglePlayerBackyardFilter() {
  filterPlayerBackyardOnly = !filterPlayerBackyardOnly;
  var btn = document.getElementById("filterPlayerBackyardOnlyBtn");
  if (btn) btn.classList.toggle("active", filterPlayerBackyardOnly);
  playerCurrentPage = 1;
  renderPlayersList();
}

function togglePlayerActiveNowFilter() {
  if (filterPlayerActiveNow || filterPlayerTime === "now") {
    filterPlayerActiveNow = false;
    filterPlayerTime = "";
  } else {
    filterPlayerActiveNow = true;
    filterPlayerTime = "now";
  }
  var btn = document.getElementById("filterPlayerActiveNowBtn");
  if (btn) btn.classList.toggle("active", filterPlayerActiveNow);
  var timeSel = document.getElementById("playerTimeFilterSelect");
  if (timeSel) timeSel.value = filterPlayerTime;
  playerCurrentPage = 1;
  renderPlayersList();
}

function onPlayerTimeFilterChange(val) {
  filterPlayerTime = val || "";
  filterPlayerActiveNow = (filterPlayerTime === "now");
  var btn = document.getElementById("filterPlayerActiveNowBtn");
  if (btn) btn.classList.toggle("active", filterPlayerActiveNow);
  playerCurrentPage = 1;
  renderPlayersList();
}

function onPlayerFishFilterChange(val) {
  filterPlayerFishId = val ? parseInt(val, 10) : null;
  playerCurrentPage = 1;
  renderPlayersList();
}

function onPlayerBaitFilterChange(val) {
  filterPlayerBait = val || "";
  syncBaitSelectIcon('playerBaitFilterSelect', 'playerBaitFilterIcon');
  playerCurrentPage = 1;
  renderPlayersList();
}

function onPlayerRatingSelectionChange(values) {
  filterPlayerRating = Array.isArray(values) ? values.slice() : [];
  playerCurrentPage = 1;
  renderPlayersList();
}

function onPlayerSortChange(val) {
  sortPlayersBy = (val === "caught" || val === "backyard") ? val : "default";
  playerCurrentPage = 1;
  renderPlayersList();
}

var _debouncedRenderPlayersList = (typeof debounce === "function")
  ? debounce(function () { renderPlayersList(); }, 150)
  : function () { renderPlayersList(); };

function onPlayerSearchInput(val) {
  filterPlayerSearchText = (val || "").trim();
  playerCurrentPage = 1;
  _debouncedRenderPlayersList();
}

function clearPlayerSearch() {
  var input = document.getElementById("playerSearchInput");
  if (input) input.value = "";
  filterPlayerSearchText = "";
  playerCurrentPage = 1;
  renderPlayersList();
}

function resetPlayerFilters(skipRender) {
  filterPlayerSearchText = "";
  filterPlayerFriendsOnly = false;
  filterPlayerBackyardOnly = false;
  filterPlayerActiveNow = false;
  filterPlayerTime = "";
  filterPlayerFishId = null;
  filterPlayerBait = "";
  filterPlayerRating = [];
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.playerRating) MULTI_SELECT.playerRating.reset();
  sortPlayersBy = "default";
  playerCurrentPage = 1;

  var sInput = document.getElementById("playerSearchInput");
  if (sInput) sInput.value = "";
  var fFriendsBtn = document.getElementById("filterPlayerFriendsOnlyBtn");
  if (fFriendsBtn) fFriendsBtn.classList.remove("active");
  var fBackyardBtn = document.getElementById("filterPlayerBackyardOnlyBtn");
  if (fBackyardBtn) fBackyardBtn.classList.remove("active");
  var fActiveBtn = document.getElementById("filterPlayerActiveNowBtn");
  if (fActiveBtn) fActiveBtn.classList.remove("active");

  var sBait = document.getElementById("playerBaitFilterSelect");
  if (sBait) sBait.value = "";
  syncBaitSelectIcon('playerBaitFilterSelect', 'playerBaitFilterIcon');
  var sSort = document.getElementById("playerSortSelect");
  if (sSort) sSort.value = "default";
  var sTime = document.getElementById("playerTimeFilterSelect");
  if (sTime) sTime.value = "";

  if (!skipRender) {
    renderPlayersList();
  }
}

function renderPlayersActiveFiltersBar() {
  var fFriendsBtn = document.getElementById("filterPlayerFriendsOnlyBtn");
  if (fFriendsBtn) fFriendsBtn.classList.toggle("active", !!filterPlayerFriendsOnly);
  var fBackyardBtn = document.getElementById("filterPlayerBackyardOnlyBtn");
  if (fBackyardBtn) fBackyardBtn.classList.toggle("active", !!filterPlayerBackyardOnly);
  var fActiveBtn = document.getElementById("filterPlayerActiveNowBtn");
  if (fActiveBtn) fActiveBtn.classList.toggle("active", !!filterPlayerActiveNow);
}

var activeBackyardMenuUid = null;

var _backyardPopoverPayloads = Object.create(null);

function populateBackyardPopoverMenu(menu, uid) {
  var payload = _backyardPopoverPayloads[uid];
  if (!menu || !payload) return;
  var escapedUid = escapeHtml(uid);
  var html = '<div class="pbm-header">' +
    '<span class="pbm-title">🏡 ' + escapeHtml(payload.displayName) + ' – ' + escapeHtml(t('player_backyard_menu_title', { count: payload.totalCount })) + '</span>' +
    '<button type="button" class="pbm-close" data-uid="' + escapedUid + '" title="' + escapeHtml(t('action_close')) + '">&times;</button>' +
    '</div>' +
    '<div class="pbm-list">';
  payload.popoverFishes.forEach(function (fid) {
    var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
    if (fObj) {
      var matchCls = (payload.matchedSet && payload.matchedSet.has(fid)) ? 'is-filter-match' : '';
      html += createRichBackyardFishCard(fObj, matchCls);
    }
  });
  html += '</div>';
  menu.innerHTML = html;
  menu.dataset.populated = "1";
}

function toggleBackyardMenu(uid, event) {
  if (event) {
    event.stopPropagation();
  }
  if (activeBackyardMenuUid === uid) {
    closeBackyardMenu(uid, event);
    return;
  }
  closeBackyardMenu();
  activeBackyardMenuUid = uid;
  var menu = document.getElementById("backyardMenu_" + sanitizeDomId(uid));
  if (menu) {
    if (menu.dataset.populated !== "1") {
      populateBackyardPopoverMenu(menu, uid);
    }
    menu.style.display = "flex";
  }
}

function closeBackyardMenu(uid, event) {
  if (event) {
    event.stopPropagation();
  }
  var targetUid = uid || activeBackyardMenuUid;
  if (targetUid) {
    var menu = document.getElementById("backyardMenu_" + sanitizeDomId(targetUid));
    if (menu) {
      menu.style.display = "none";
    }
  }
  if (!uid || uid === activeBackyardMenuUid) {
    activeBackyardMenuUid = null;
  }
}

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && activeBackyardMenuUid) {
    closeBackyardMenu();
  }
});

if (typeof document !== 'undefined') {
  document.addEventListener('click', function (e) {
    if (activeBackyardMenuUid) {
      var menu = document.getElementById("backyardMenu_" + sanitizeDomId(activeBackyardMenuUid));
      if (menu && !menu.contains(e.target)) {
        closeBackyardMenu();
      }
    }
  });
}

/**
 * Check whether a backyard fish matches all active strict fish filters
 * (specific fish, time/activity, bait category, rating).
 */
function doesBackyardFishMatchStrictFilters(fObj, effectiveTime) {
  if (!fObj) return false;
  if (filterPlayerFishId && fObj.id !== filterPlayerFishId) return false;
  if (effectiveTime && !matchesFishTimeFilter(fObj, effectiveTime)) return false;
  if (filterPlayerBait && (!Array.isArray(fObj.baits) || fObj.baits.indexOf(filterPlayerBait) === -1)) return false;
  if (filterPlayerRating.length && !matchesFishRatingFilter(fObj, filterPlayerRating)) return false;
  return true;
}

/**
 * Check whether a backyard fish matches the free-text search query
 * (by fish name across languages or by bait name/code).
 */
function doesBackyardFishMatchSearch(fObj, searchNorm) {
  if (!fObj || !searchNorm) return false;
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function') {
    if (window.FISHAO_I18N.matchesFishSearch(fObj, searchNorm)) return true;
  } else {
    var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(fObj) : fObj.name;
    if (normStr(fName).indexOf(searchNorm) !== -1) return true;
  }
  if (fObj.baits && fObj.baits.some(function (b) {
    if (normStr(b).indexOf(searchNorm) !== -1) return true;
    var bLoc = (window.FISHAO_I18N && window.FISHAO_I18N.getBaitName) ? window.FISHAO_I18N.getBaitName(b) : b;
    return normStr(bLoc).indexOf(searchNorm) !== -1;
  })) return true;
  return false;
}

/**
 * Render player cards in the community grid
 */
function renderPlayersList() {
  var grid = document.getElementById("playersGrid");
  var countBadge = document.getElementById("playersCountBadge");
  if (!grid) return;

  renderPlayersActiveFiltersBar();

  var myUid = currentUser ? currentUser.uid : "";
  var searchNorm = normStr(filterPlayerSearchText);
  var effectiveTime = filterPlayerTime || (filterPlayerActiveNow ? "now" : "");
  var hasStrictFishFilter = !!(filterPlayerFishId || effectiveTime || filterPlayerBait || filterPlayerRating.length);
  var matchedFishesByUid = Object.create(null);

  var filtered = allPlayersList.filter(function (p) {
    var rawBackyard = (p.uid === myUid) ? Array.from(backyardFishIds) : (p.backyardFishIds || []);
    var pBackyard = rawBackyard.filter(isBackyardBreedable);

    if (filterPlayerFriendsOnly && !friendUids.has(p.uid)) {
      return false;
    }
    if (filterPlayerBackyardOnly && pBackyard.length === 0) {
      return false;
    }

    var strictMatches = hasStrictFishFilter
      ? pBackyard.filter(function (fid) {
        var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
        return doesBackyardFishMatchStrictFilters(fObj, effectiveTime);
      })
      : pBackyard;

    if (hasStrictFishFilter && strictMatches.length === 0) {
      return false;
    }

    if (searchNorm) {
      var nameMatch = normStr(p.displayName).indexOf(searchNorm) !== -1;
      var clubMatch = normStr(p.clubName).indexOf(searchNorm) !== -1;
      var searchMatches = strictMatches.filter(function (fid) {
        var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
        return doesBackyardFishMatchSearch(fObj, searchNorm);
      });
      if (!nameMatch && !clubMatch && searchMatches.length === 0) return false;
      if (searchMatches.length > 0) {
        matchedFishesByUid[p.uid] = searchMatches;
      } else if (hasStrictFishFilter) {
        matchedFishesByUid[p.uid] = strictMatches;
      }
    } else if (hasStrictFishFilter) {
      matchedFishesByUid[p.uid] = strictMatches;
    }

    return true;
  });

  // Precompute sort keys once per player (avoids repeating Array.from + filter inside O(N log N) comparator)
  var sortMetaByUid = Object.create(null);
  var myBackyardCountCached = Array.from(backyardFishIds).filter(isBackyardBreedable).length;
  for (var smi = 0; smi < filtered.length; smi++) {
    var sp = filtered[smi];
    var isSelf = (sp.uid === myUid);
    sortMetaByUid[sp.uid] = {
      cCount: isSelf
        ? caughtFishIds.size
        : (typeof sp.caughtCount === "number" ? sp.caughtCount : ((sp.caughtFishIds && sp.caughtFishIds.length) || 0)),
      bCount: isSelf
        ? myBackyardCountCached
        : (Array.isArray(sp.backyardFishIds) ? sp.backyardFishIds.filter(isBackyardBreedable).length : 0),
      shiny: isSelf ? shinyFishIds.size : (typeof sp.shinyCount === "number" ? sp.shinyCount : 0),
      club: typeof sp.caughtClubCount === "number" ? sp.caughtClubCount : 0,
      createdAt: sp.createdAt || "9999",
      isFriend: friendUids.has(sp.uid) ? 1 : 0
    };
  }

  // Sort order:
  // 1. Current user (isMe)
  // 2. Friends (friendUids)
  // 3. Most backyard fish
  // 4. Most catches
  filtered.sort(function (a, b) {
    var mA = sortMetaByUid[a.uid];
    var mB = sortMetaByUid[b.uid];

    if (sortPlayersBy === "caught") {
      if (mB.cCount !== mA.cCount) return mB.cCount - mA.cCount;
      if (mB.shiny !== mA.shiny) return mB.shiny - mA.shiny;
      if (mB.club !== mA.club) return mB.club - mA.club;
      return mA.createdAt < mB.createdAt ? -1 : (mA.createdAt > mB.createdAt ? 1 : 0);
    }

    if (sortPlayersBy === "backyard") {
      if (mB.bCount !== mA.bCount) return mB.bCount - mA.bCount;
      if (mB.cCount !== mA.cCount) return mB.cCount - mA.cCount;
      return mA.createdAt < mB.createdAt ? -1 : (mA.createdAt > mB.createdAt ? 1 : 0);
    }

    if (a.uid === myUid) return -1;
    if (b.uid === myUid) return 1;

    if (mB.isFriend !== mA.isFriend) return mB.isFriend - mA.isFriend;

    if (mB.bCount !== mA.bCount) return mB.bCount - mA.bCount;
    return mB.cCount - mA.cCount;
  });

  if (countBadge) {
    if (_playersLoadPromise && allPlayersList.length === 0) {
      countBadge.innerText = '⏳ ' + t('loading_short');
    } else {
      countBadge.innerText = (filtered.length !== allPlayersList.length)
        ? t('players_count_filtered_stat', { count: filtered.length, total: allPlayersList.length })
        : t('players_count_stat', { count: filtered.length });
    }
  }

  var paginationEl = document.getElementById("playersPagination");

  if (filtered.length === 0) {
    if (_playersLoadPromise && allPlayersList.length === 0) {
      grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 48px 16px; color: var(--text-muted);">' +
        '<div style="font-size: 32px; margin-bottom: 10px;">⏳</div>' +
        '<div>' + escapeHtml(t('loading_short')) + '</div>' +
        '</div>';
    } else {
      grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 48px 16px; color: var(--text-muted);">' +
        '<div style="font-size: 36px; margin-bottom: 10px;">👥</div>' +
        '<div>' + t('players_empty_search') + '</div>' +
        '</div>';
    }
    if (paginationEl) {
      paginationEl.style.display = "none";
      paginationEl.innerHTML = "";
    }
    return;
  }

  var totalPages = Math.ceil(filtered.length / PLAYERS_PER_PAGE) || 1;
  if (playerCurrentPage > totalPages) playerCurrentPage = totalPages;
  if (playerCurrentPage < 1) playerCurrentPage = 1;

  var startIndex = (playerCurrentPage - 1) * PLAYERS_PER_PAGE;
  var pageItems = filtered.slice(startIndex, startIndex + PLAYERS_PER_PAGE);

  var html = "";
  _backyardPopoverPayloads = Object.create(null);
  var totalClub = clubFishes.length || 80;
  var lbBadgesMap = computeLeaderboardBadgesMap();
  pageItems.forEach(function (p) {
    var isMe = !!(currentUser && p.uid === currentUser.uid);
    var isMePill = !!(currentUser && p.uid === currentUser.uid);
    var isFriend = !isMePill && friendUids.has(p.uid);
    var av = p.avatarUrl || "🎣";
    var avatarHtml = '<div class="player-card-avatar-wrap">' + renderAvatarHtml(av, "🎣") + '</div>';

    var roleBadge = renderPlayerBadgesHtml(p.role, p.badges, true, lbBadgesMap[p.uid]).join(' ');

    var clubInfo = p.clubName
      ? '<span class="player-card-club-badge">🏆 ' + escapeHtml(p.clubName) + '</span>'
      : '<span style="color: var(--text-muted);">' + t('player_card_no_club') + '</span>';

    // Catch counts
    var totalCatches = isMe
      ? caughtFishIds.size
      : (typeof p.caughtCount === "number" ? p.caughtCount : ((p.caughtFishIds && p.caughtFishIds.length) || 0));
    var clubCatches = 0;
    if (isMe) {
      clubFishes.forEach(function (cf) { if (caughtFishIds.has(cf.id)) clubCatches++; });
    } else if (typeof p.caughtClubCount === "number") {
      clubCatches = p.caughtClubCount;
    } else if (p.caughtFishIds && p.caughtFishIds.length) {
      clubFishes.forEach(function (cf) {
        if (p.caughtFishIds.indexOf(cf.id) !== -1) clubCatches++;
      });
    }
    var shinyCatches = isMe
      ? shinyFishIds.size
      : (typeof p.shinyCount === "number" ? p.shinyCount : 0);

    // Backyard fish rich cards (strictly backyard species)
    var rawCardBackyard = isMe ? Array.from(backyardFishIds) : (p.backyardFishIds || []);
    var bFishes = rawCardBackyard.filter(isBackyardBreedable);
    var matchedFishes = Array.isArray(matchedFishesByUid[p.uid]) ? matchedFishesByUid[p.uid] : null;
    var isFishFiltered = !!(matchedFishes && matchedFishes.length > 0);
    var safeDomUid = sanitizeDomId(p.uid);
    var escapedUid = escapeHtml(p.uid);
    var backyardCardsHtml = "";
    if (bFishes.length > 0) {
      var maxPreview = 2;
      var showSlice = (isFishFiltered ? matchedFishes : bFishes).slice(0, maxPreview);
      var showExpandBtn = bFishes.length > showSlice.length;

      backyardCardsHtml += '<div class="player-backyard-list">';
      showSlice.forEach(function (fid) {
        var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
        if (fObj) {
          backyardCardsHtml += createRichBackyardFishCard(fObj, isFishFiltered ? 'is-filter-match' : '');
        }
      });
      backyardCardsHtml += '</div>';

      if (showExpandBtn) {
        backyardCardsHtml += '<button type="button" class="player-backyard-expand-btn" data-uid="' + escapedUid + '">' +
          '+ ' + escapeHtml(t('backyard_show_all', { count: bFishes.length })) +
          '</button>';

        // Floating Popover Menu shell — cards are populated lazily on open in toggleBackyardMenu()
        var popoverFishes = bFishes;
        var matchedSet = null;
        if (isFishFiltered) {
          matchedSet = new Set(matchedFishes);
          popoverFishes = matchedFishes.concat(bFishes.filter(function (fid) { return !matchedSet.has(fid); }));
        }
        _backyardPopoverPayloads[p.uid] = {
          displayName: p.displayName,
          totalCount: bFishes.length,
          popoverFishes: popoverFishes,
          matchedSet: matchedSet
        };
        backyardCardsHtml += '<div id="backyardMenu_' + safeDomUid + '" class="player-backyard-popover-menu" style="display: none;"></div>';
      }
    } else {
      backyardCardsHtml = '<div class="player-card-empty-backyard">' + escapeHtml(t('player_card_backyard_empty')) + '</div>';
    }

    var friendBtnHtml = "";
    if (!isMe && currentUser) {
      friendBtnHtml = '<button type="button" class="player-friend-star-btn ' + (isFriend ? 'active' : '') + '" data-uid="' + escapedUid + '" title="' + escapeHtml(isFriend ? t('btn_friend_remove_title') : t('btn_friend_add_title')) + '">' +
        escapeHtml(isFriend ? '⭐ ' + t('btn_friend_yes') : '☆ ' + t('btn_friend_add')) +
        '</button>';
    }

    html += '<div class="player-card' + (isMe ? ' is-me' : '') + (isFriend ? ' is-friend' : '') + '" data-uid="' + escapedUid + '">' +
      '<div>' +
      '<div class="player-card-header">' +
      avatarHtml +
      '<div class="player-card-meta">' +
      '<div class="player-card-name-row">' +
      '<span class="player-card-name">' + escapeHtml(p.displayName) + '</span>' +
      renderPlayerLangFlag(p.preferredLang) +
      renderPlayerLevelBadge(p.playerLevel, true) +
      roleBadge +
      '</div>' +
      '<div class="player-card-club-row">' + clubInfo + '</div>' +
      '</div>' +
      friendBtnHtml +
      '</div>' +

      '<div class="player-card-stats">' +
      '<div class="player-card-stat-line">' +
      '<span class="player-card-stat-label">🎣 ' + escapeHtml(t('player_card_stat_catches')) + '</span>' +
      '<span class="player-card-stat-val" style="color: #38bdf8;">' + totalCatches + ' / ' + allFishes.length + '</span>' +
      '</div>' +
      '<div class="player-card-stat-line">' +
      '<span class="player-card-stat-label">🏆 ' + escapeHtml(t('player_card_stat_club_fish')) + '</span>' +
      '<span class="player-card-stat-val" style="color: #34d399;">' + clubCatches + ' / ' + totalClub + '</span>' +
      '</div>' +
      '<div class="player-card-stat-line">' +
      '<span class="player-card-stat-label">✨ ' + escapeHtml(t('player_card_stat_shiny')) + '</span>' +
      '<span class="player-card-stat-val" style="color: #fbbf24;">' + shinyCatches + ' / ' + allFishes.length + '</span>' +
      '</div>' +
      '</div>' +

      '<div class="player-card-backyard">' +
      '<div class="player-card-backyard-header">' +
      '<span class="player-backyard-header-left">' +
      '<span>🏡 ' + escapeHtml(t('player_card_backyard_title', { count: bFishes.length })) + '</span>' +
      (isFishFiltered
        ? '<span class="player-backyard-match-badge">' + matchedFishes.length + ' / ' + bFishes.length + '</span>'
        : '') +
      '</span>' +
      (bFishes.length > 0
        ? '<button type="button" class="player-backyard-open-list-btn" data-backyard-list-uid="' + escapedUid + '" title="' + escapeHtml(t('player_backyard_open_list_title')) + '">' +
        escapeHtml(t('player_backyard_open_list_short')) +
        '</button>'
        : '') +
      '</div>' +
      backyardCardsHtml +
      '</div>' +
      '</div>' +

      '<div class="player-card-actions">' +
      '<button type="button" class="player-card-btn" data-uid="' + escapedUid + '">' +
      '<span>' + escapeHtml(t('player_card_view_profile')) + '</span>' +
      '</button>' +
      ((!isMe && currentUser && typeof getPlayerCardChatButtonHtml === 'function')
        ? getPlayerCardChatButtonHtml(p.uid)
        : '') +
      '</div>' +
      '</div>';
  });

  if (!grid.dataset.boundPlayersActions) {
    grid.dataset.boundPlayersActions = "1";
    grid.addEventListener("click", function (ev) {
      var tEl = ev.target;
      if (!tEl || !tEl.closest) return;

      var backyardListBtn = tEl.closest(".player-backyard-open-list-btn");
      if (backyardListBtn) {
        ev.stopPropagation();
        if (typeof openPlayerBackyardInFishdex === 'function') {
          openPlayerBackyardInFishdex(backyardListBtn.dataset.backyardListUid);
        }
        return;
      }

      var expandBtn = tEl.closest(".player-backyard-expand-btn");
      if (expandBtn) {
        ev.stopPropagation();
        toggleBackyardMenu(expandBtn.dataset.uid, ev);
        return;
      }

      var closeBtn = tEl.closest(".pbm-close");
      if (closeBtn) {
        ev.stopPropagation();
        closeBackyardMenu(closeBtn.dataset.uid, ev);
        return;
      }

      if (tEl.closest(".player-backyard-popover-menu")) {
        ev.stopPropagation();
        return;
      }

      var friendBtn = tEl.closest(".player-friend-star-btn");
      if (friendBtn) {
        ev.stopPropagation();
        toggleFriend(friendBtn.dataset.uid, ev);
        return;
      }

      var chatBtn = tEl.closest(".player-card-chat-btn");
      if (chatBtn) {
        ev.stopPropagation();
        if (typeof openChatWithPlayer === 'function') {
          openChatWithPlayer(chatBtn.dataset.uid);
        }
        return;
      }

      var viewBtn = tEl.closest(".player-card-btn");
      if (viewBtn) {
        ev.stopPropagation();
        openPlayerModal(viewBtn.dataset.uid);
        return;
      }

      var cardEl = tEl.closest(".player-card");
      if (cardEl && cardEl.dataset.uid && !tEl.closest(".player-backyard-fish-card")) {
        openPlayerModal(cardEl.dataset.uid);
      }
    });
  }

  grid.innerHTML = html;

  renderPlayersPagination(paginationEl, playerCurrentPage, totalPages);
}

var _backyardSyncPendingCount = 0;

function hasPendingBackyardSync() {
  return _backyardSyncPendingCount > 0;
}

function refreshTableAfterBackyardChange(fishId) {
  if (typeof isTableViewActive !== "function" || !isTableViewActive()) return;
  var sortEl = document.getElementById("sortBy");
  var sortVal = sortEl ? sortEl.value : "";
  var isViewingOwnBackyard = Boolean(
    typeof activePlayerBackyardFilter !== "undefined" &&
    activePlayerBackyardFilter &&
    currentUser &&
    activePlayerBackyardFilter.uid === currentUser.uid
  );
  var needsFilterRebuild = Boolean(
    (typeof filterOnlyBackyard !== "undefined" && filterOnlyBackyard) ||
    isViewingOwnBackyard ||
    sortVal === "chance_desc" ||
    sortVal === "chance_asc"
  );
  if (needsFilterRebuild) {
    if (typeof applyFilters === "function") applyFilters();
  } else {
    if (typeof updateCaughtRowInPlace === "function") updateCaughtRowInPlace(fishId);
    if (typeof refreshRenderedBaitCellsForLocation === "function") {
      refreshRenderedBaitCellsForLocation("location_300");
    }
  }
}

/**
 * Toggle a fish in current user's backyard
 */
async function toggleBackyardFish(fishId) {
  if (!fishId) return;
  if (!currentUser) {
    showAuthNotice(t('auth_notice_default'));
    return;
  }

  // Enforce backyard breeding restriction: only the 83 specific fish are allowed
  if (!isBackyardBreedable(fishId)) {
    showToast(t('backyard_not_breedable'), "error");
    return;
  }

  var isBred = backyardFishIds.has(fishId);
  if (isBred) {
    backyardFishIds.delete(fishId);
  } else {
    backyardFishIds.add(fishId);
  }
  if (typeof clearBaitRecCache === "function") clearBaitRecCache();
  if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
  if (userProfile) {
    userProfile.backyardFishIds = Array.from(backyardFishIds);
    if (typeof saveProfileToCache === "function") {
      saveProfileToCache(currentUser.uid, userProfile);
    }
  }
  if (typeof onToolsProfileChanged === "function") onToolsProfileChanged();
  if (typeof updateCaughtRowInPlace === "function") updateCaughtRowInPlace(fishId);
  refreshTableAfterBackyardChange(fishId);

  // Update in allPlayersList, compact cache, and per-fish backyard owners cache
  var meInList = allPlayersList.find(function (p) { return p.uid === currentUser.uid; });
  if (meInList) {
    meInList.backyardFishIds = Array.from(backyardFishIds);
    savePlayersSessionCache(lastPlayersFetchTime);
  }
  syncCurrentUserInBackyardOwnersCache(fishId, !isBred);

  // Sync to Firestore with rollback on error
  if (currentUser && db) {
    _backyardSyncPendingCount++;
    try {
      var fsModule = await getFirestoreModule();
      var userRef = fsModule.doc(db, "users", currentUser.uid);
      await fsModule.updateDoc(userRef, {
        backyardFishIds: Array.from(backyardFishIds)
      });
    } catch (err) {
      console.warn("Failed to sync backyard fish to Firestore:", err);
      if (isBred) {
        backyardFishIds.add(fishId);
      } else {
        backyardFishIds.delete(fishId);
      }
      if (typeof clearBaitRecCache === "function") clearBaitRecCache();
      if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
      if (userProfile) {
        userProfile.backyardFishIds = Array.from(backyardFishIds);
        if (typeof saveProfileToCache === "function") {
          saveProfileToCache(currentUser.uid, userProfile);
        }
      }
      if (typeof onToolsProfileChanged === "function") onToolsProfileChanged();
      if (typeof updateCaughtRowInPlace === "function") updateCaughtRowInPlace(fishId);
      refreshTableAfterBackyardChange(fishId);
      if (meInList) {
        meInList.backyardFishIds = Array.from(backyardFishIds);
        savePlayersSessionCache(lastPlayersFetchTime);
      }
      syncCurrentUserInBackyardOwnersCache(fishId, isBred);
      updateModalBackyardBtn(fishId);
      renderModalBreedingBox(fishId);
      renderModalBackyardOwners(fishId);
      if (typeof currentView !== "undefined" && currentView === "guide_breeding" && typeof refreshGuideBreedingAfterChange === "function") {
        refreshGuideBreedingAfterChange();
      }
      if (selectedModalFishId && typeof renderModalBaitAdvisor === "function") {
        var rollbackRec = renderModalBaitAdvisor(selectedModalFishId);
        var rollbackFish = (typeof getFishById === "function") ? getFishById(selectedModalFishId) : null;
        if (rollbackFish && typeof renderModalHeaderBaits === "function") {
          renderModalHeaderBaits(rollbackFish, rollbackRec);
        }
      }
      renderBackyardProfilePicker();
      showToast(t('err_save') + err.message, "error");
      return;
    } finally {
      _backyardSyncPendingCount = Math.max(0, _backyardSyncPendingCount - 1);
    }
  }

  var fObj = (typeof getFishById === 'function') ? getFishById(fishId) : allFishes.find(function (x) { return x.id === fishId; });
  var fName = fObj ? (window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(fObj) : fObj.name) : ('#' + fishId);

  if (typeof setProfileAutoSaveStatus === "function") {
    var profOverlay = document.getElementById("profileModalOverlay");
    if (profOverlay && profOverlay.classList.contains("active")) {
      setProfileAutoSaveStatus("saved");
    }
  }

  if (isBred) {
    showToast(t('backyard_removed_toast', { name: fName }), "info");
  } else {
    showToast(t('backyard_added_toast', { name: fName }), "success");
  }

  updateModalBackyardBtn(fishId);
  renderModalBreedingBox(fishId);
  renderModalBackyardOwners(fishId);
  if (typeof currentView !== "undefined" && currentView === "guide_breeding" && typeof refreshGuideBreedingAfterChange === "function") {
    refreshGuideBreedingAfterChange();
  }
  if (selectedModalFishId && typeof renderModalBaitAdvisor === "function") {
    var updatedRec = renderModalBaitAdvisor(selectedModalFishId);
    var updatedFish = (typeof getFishById === "function") ? getFishById(selectedModalFishId) : null;
    if (updatedFish && typeof renderModalHeaderBaits === "function") {
      renderModalHeaderBaits(updatedFish, updatedRec);
    }
  }
  renderBackyardProfilePicker();
  populatePlayerFishFilterDropdown();
  if (currentView === "players") {
    renderPlayersList();
  }
}

function toggleBackyardFromModal() {
  if (!selectedModalFishId) return;
  toggleBackyardFish(selectedModalFishId);
}

function addBackyardFish(fishId) {
  if (!backyardFishIds.has(fishId)) {
    toggleBackyardFish(fishId);
  }
}

function removeBackyardFish(fishId) {
  if (backyardFishIds.has(fishId)) {
    toggleBackyardFish(fishId);
  }
}

/**
 * Update the state of the backyard toggle button in the fish detail modal
 */
function updateModalBackyardBtn(fishId) {
  var btn = document.getElementById("modalBtnBackyard");
  if (!btn) return;

  // If this fish is NOT breedable in backyard, hide the button completely
  if (!isBackyardBreedable(fishId)) {
    btn.style.display = "none";
    return;
  }

  btn.style.display = "inline-flex";
  var isBred = backyardFishIds.has(fishId);
  btn.className = "btn-backyard-pill " + (isBred ? "active" : "");
  btn.innerHTML = isBred ? t('modal_btn_backyard_yes') : t('modal_btn_backyard_no');
}

function getBreedingChanceTierClass(chancePct) {
  var pct = Number(chancePct) || 0;
  if (pct >= 50) return 'is-high';
  if (pct >= 30) return 'is-mid';
  if (pct >= 10) return 'is-low';
  return 'is-very-low';
}

function formatBreedingAttemptsText(attempts) {
  var num = Number(attempts) || 0;
  if (num <= 0) return '—';
  var isWhole = Math.abs(num - Math.round(num)) < 0.05;
  var formatted = (typeof formatGuideDecimal === 'function')
    ? (isWhole ? formatGuideInt(Math.round(num)) : formatGuideDecimal(num, 1))
    : (isWhole ? String(Math.round(num)) : num.toFixed(1));
  return (isWhole && Math.round(num) === 1 ? '1' : ('~' + formatted));
}

function formatBreedingDurationDisplay(hours, compact) {
  if (typeof formatUpgradeDuration === 'function') {
    return formatUpgradeDuration(hours, compact);
  }
  var h = Math.round(Number(hours) || 0);
  return h + ' h';
}

function openBreedingGuideFromModal() {
  if (typeof closePriceModal === 'function') {
    closePriceModal(true);
  }
  if (typeof switchView === 'function') {
    switchView('guide_breeding');
  }
}

/**
 * Render Breeder Rex parameters & backyard toggle inside the "Za domem" tab of the fish detail modal
 */
function renderModalBreedingBox(fishId) {
  var box = document.getElementById("modalBreedingRexBox");
  if (!box) return;

  var numericFishId = Number(fishId);
  if (!isFinite(numericFishId) || !isBackyardBreedable(numericFishId) || typeof computeFishBreedingStats !== 'function') {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }

  var stats = computeFishBreedingStats(numericFishId);
  if (!stats) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }

  box.style.display = "block";
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  var isBred = isLoggedIn && backyardFishIds.has(numericFishId);
  var fmtInt = (typeof formatGuideInt === 'function')
    ? function (v) { return formatGuideInt(v); }
    : function (v) { return Math.round(Number(v) || 0).toLocaleString(getLocale()); };

  var chanceCls = getBreedingChanceTierClass(stats.chancePct);
  var attemptsStr = formatBreedingAttemptsText(stats.expectedAttempts);
  var attemptsUnit = t('guide_breed_attempts_unit', {
    count: Math.round(stats.expectedAttempts * 10) / 10,
    n: attemptsStr
  });
  var dur1Html = formatBreedingDurationDisplay(stats.durationHours, true);
  var durExpText = formatBreedingDurationDisplay(stats.expectedHours, false);

  var rexBadgeHtml = stats.learnsFromMistakes
    ? '<span class="rex-learning-chip" title="' + escapeHtml(t('guide_breed_rex_learning_tooltip')) + '">🧠 ' + escapeHtml(t('guide_breed_rex_learning_short')) + '</span>'
    : '';

  var openCatalogBtnHtml = '<button type="button" class="btn-subtle-link modal-rex-catalog-btn" onclick="window.fishaoApp.openBreedingGuideFromModal()">' +
    escapeHtml(t('modal_rex_open_catalog_btn')) + ' →</button>';

  box.innerHTML =
    '<div class="modal-rex-header">' +
      '<div class="modal-rex-title-group">' +
        '<span class="modal-rex-title">🐕 ' + escapeHtml(t('modal_rex_title')) + '</span>' +
        rexBadgeHtml +
      '</div>' +
      '<div class="modal-rex-actions">' +
        openCatalogBtnHtml +
      '</div>' +
    '</div>' +
    '<div class="modal-rex-stats-grid">' +
      '<div class="modal-rex-stat-card">' +
        '<span class="modal-rex-stat-label">' + escapeHtml(t('guide_breed_col_cost')) + '</span>' +
        '<strong class="modal-rex-stat-val is-fb">' + escapeHtml(fmtInt(stats.cost)) + ' FB</strong>' +
      '</div>' +
      '<div class="modal-rex-stat-card">' +
        '<span class="modal-rex-stat-label">' + escapeHtml(t('guide_breed_col_duration')) + '</span>' +
        '<strong class="modal-rex-stat-val">' + dur1Html + '</strong>' +
      '</div>' +
      '<div class="modal-rex-stat-card">' +
        '<span class="modal-rex-stat-label">' + escapeHtml(t('guide_breed_col_chance')) + '</span>' +
        '<strong class="modal-rex-stat-val"><span class="breed-chance-pill ' + chanceCls + '">' + stats.chancePct + '%</span></strong>' +
      '</div>' +
    '</div>';
}

/**
 * Render which players currently have the selected fish bred in their backyard
 */
function renderModalBackyardOwners(fishId) {
  var box = document.getElementById("modalBackyardOwnersBox");
  if (!box) return;

  var numericFishId = Number(fishId);
  var byTabCount = document.getElementById("fishModalBackyardCountPill");
  // Only show this box for actual backyard-breedable fish
  if (!isFinite(numericFishId) || !isBackyardBreedable(numericFishId)) {
    box.style.display = "none";
    if (byTabCount) byTabCount.style.display = "none";
    return;
  }

  box.style.display = "block";

  if (allPlayersList.length === 0 && currentUser && db) {
    // Reuse fresh localStorage directory cache if available (0 Firestore reads)
    if (!restorePlayersFromLocalCache(Date.now())) {
      var cachedOwners = _backyardOwnersCache.get(numericFishId);
      if (cachedOwners && (Date.now() - cachedOwners.ts) < BACKYARD_OWNERS_CACHE_TTL_MS) {
        // Serve from the targeted-query cache without touching /users.
        renderBackyardOwnersFromList(cachedOwners.owners, numericFishId);
        return;
      }

      if (_backyardOwnersInFlight.has(numericFishId)) {
        // A fetch is already running for this fish; show a spinner until it resolves.
        box.innerHTML = '<div class="modal-backyard-owners-title">🏡 ' + t('modal_backyard_owners_title') + '</div>' +
          '<div style="font-size: 11.5px; color: var(--text-muted);">⏳ ' + t('loading_short') + '</div>';
        return;
      }

      box.innerHTML = '<div class="modal-backyard-owners-title">🏡 ' + t('modal_backyard_owners_title') + '</div>' +
        '<div style="font-size: 11.5px; color: var(--text-muted);">⏳ ' + t('loading_short') + '</div>';

      _backyardOwnersInFlight.add(numericFishId);
      (async function () {
        try {
          var fsModule = await getFirestoreModule();
          var usersCol = fsModule.collection(db, "users");
          var q = fsModule.query(usersCol, fsModule.where("backyardFishIds", "array-contains", numericFishId));
          var snap = await fsModule.getDocs(q);
          if (!currentUser) return;
          var owners = [];
          snap.forEach(function (doc) {
            var d = doc.data() || {};
            owners.push({
              uid: doc.id,
              displayName: d.displayName || t('user_default_player'),
              avatarUrl: d.avatarUrl || "🎣",
              preferredLang: d.preferredLang || "",
              backyardFishIds: Array.isArray(d.backyardFishIds) ? d.backyardFishIds : [],
              clubName: d.clubName || ""
            });
          });
          _backyardOwnersCache.set(numericFishId, { ts: Date.now(), owners: owners });
          // Only render if this fish is still the one shown in the modal.
          if (Number(selectedModalFishId) === numericFishId) {
            renderBackyardOwnersFromList(owners, numericFishId);
          }
        } catch (err) {
          console.warn("Failed to load backyard owners:", err);
          if (Number(selectedModalFishId) === numericFishId) {
            box.innerHTML = '<div class="modal-backyard-owners-title">🏡 ' + t('modal_backyard_owners_title') + '</div>' +
              '<div style="font-size: 11.5px; color: var(--text-muted);">' + t('modal_backyard_owners_none') + '</div>';
          }
        } finally {
          _backyardOwnersInFlight.delete(numericFishId);
        }
      })();
      return;
    }
  }

  var owners = allPlayersList.filter(function (p) {
    return p.backyardFishIds && p.backyardFishIds.indexOf(numericFishId) !== -1;
  });

  renderBackyardOwnersFromList(owners, numericFishId);
}

function renderBackyardOwnersFromList(owners, fishId) {
  var box = document.getElementById("modalBackyardOwnersBox");
  if (!box) return;

  owners = Array.isArray(owners) ? owners.slice() : [];
  var byTabCount = document.getElementById("fishModalBackyardCountPill");
  if (byTabCount) {
    byTabCount.textContent = String(owners.length);
    byTabCount.style.display = "inline-flex";
  }

  // Sort owners: me first, then friends, then alphabetical
  owners.sort(function (a, b) {
    var meA = (currentUser && a.uid === currentUser.uid) ? 1 : 0;
    var meB = (currentUser && b.uid === currentUser.uid) ? 1 : 0;
    if (meA !== meB) return meB - meA;
    var isFriendA = friendUids.has(a.uid) ? 1 : 0;
    var isFriendB = friendUids.has(b.uid) ? 1 : 0;
    if (isFriendB !== isFriendA) return isFriendB - isFriendA;
    return String(a.displayName || "").localeCompare(String(b.displayName || ""));
  });

  if (owners.length === 0) {
    box.innerHTML = '<div class="modal-backyard-owners-title">🏡 ' + t('modal_backyard_owners_title') + '</div>' +
      '<div style="font-size: 11.5px; color: var(--text-muted);">' + t('modal_backyard_owners_none') + '</div>';
    return;
  }

  var pillsHtml = "";
  owners.forEach(function (p) {
    var isMePill = !!(currentUser && p.uid === currentUser.uid);
    var isFriend = !isMePill && friendUids.has(p.uid);
    var av = p.avatarUrl || "🎣";
    var avIcon = (isValidHttpsUrl(av) || /^https?:\/\//i.test(av)) ? "🎣" : av;
    pillsHtml += '<button type="button" class="modal-backyard-owner-pill' + (isMePill ? ' is-me' : (isFriend ? ' is-friend' : '')) + '" data-uid="' + escapeHtml(p.uid) + '" title="' + escapeHtml(p.displayName) + (isFriend ? ' (' + escapeHtml(t('btn_friend_yes')) + ')' : '') + '">' +
      (isFriend ? '⭐ ' : '') + escapeHtml(avIcon) + ' ' + escapeHtml(p.displayName) + renderPlayerLangFlag(p.preferredLang) +
      '</button>';
  });

  if (!box.dataset.boundOwnerClick) {
    box.dataset.boundOwnerClick = "1";
    box.addEventListener("click", function (ev) {
      var pill = ev.target && ev.target.closest ? ev.target.closest(".modal-backyard-owner-pill") : null;
      if (pill && pill.dataset.uid) {
        openPlayerModal(pill.dataset.uid);
      }
    });
  }

  box.innerHTML = '<div class="modal-backyard-owners-title">🏡 ' + escapeHtml(t('modal_backyard_owners_title')) + ' (' + owners.length + ')</div>' +
    '<div class="modal-backyard-owners-list">' + pillsHtml + '</div>';
}

/**
 * Toggle visual catalog of all 83 breedable backyard fish in profile modal
 */
function toggleBackyardAllGrid() {
  isProfileBackyardCatalogOpen = !isProfileBackyardCatalogOpen;
  var container = document.getElementById("profileAllBackyardCatalog");
  var btnText = document.getElementById("btnToggleAllBackyardGridText");
  if (container) {
    container.style.display = isProfileBackyardCatalogOpen ? "block" : "none";
  }
  if (btnText) {
    btnText.innerText = isProfileBackyardCatalogOpen
      ? t('profile_btn_catalog_hide')
      : t('profile_btn_catalog_show');
  }
  if (isProfileBackyardCatalogOpen) {
    renderProfileBackyardCatalog();
  }
}

var _profileBackyardCatalogSearch = "";

function renderProfileBackyardCatalog(searchTerm) {
  var container = document.getElementById("profileAllBackyardCatalog");
  if (!container || !isProfileBackyardCatalogOpen) return;

  if (typeof searchTerm === "string") {
    _profileBackyardCatalogSearch = searchTerm;
  }
  var activeTerm = _profileBackyardCatalogSearch || "";
  var q = normStr(activeTerm);
  var bBreedables = allFishes.filter(isBackyardBreedable);
  var curLang = getLang();
  bBreedables.sort(function (a, b) {
    var nameA = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(a) : a.name;
    var nameB = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(b) : b.name;
    return nameA.localeCompare(nameB, curLang);
  });

  if (q) {
    bBreedables = bBreedables.filter(function (f) {
      if (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function') {
        return window.FISHAO_I18N.matchesFishSearch(f, q);
      }
      var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
      return normStr(fName).indexOf(q) !== -1 || String(f.id) === q;
    });
  }

  // Keep header & search input persistent so typing never destroys focus/caret position
  var headerCountEl = container.querySelector("#profileBackyardCatalogCount");
  var inputEl = container.querySelector("#profileBackyardCatalogSearchInput");
  var gridEl = container.querySelector("#profileBackyardCatalogGrid");

  if (!headerCountEl || !inputEl || !gridEl) {
    container.innerHTML =
      '<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; gap: 8px;">' +
        '<span id="profileBackyardCatalogCount" style="font-size: 11.5px; font-weight: 700; color: #2dd4bf;"></span>' +
        '<input type="text" id="profileBackyardCatalogSearchInput" class="dash-input" style="height: 28px; font-size: 11px; padding: 2px 8px; width: 150px;" placeholder="' + escapeHtml(t('profile_catalog_filter_placeholder')) + '" value="' + escapeHtml(activeTerm) + '" oninput="window.fishaoApp.filterBackyardCatalog(this.value)">' +
      '</div>' +
      '<div id="profileBackyardCatalogGrid" class="profile-catalog-grid"></div>';
    headerCountEl = container.querySelector("#profileBackyardCatalogCount");
    inputEl = container.querySelector("#profileBackyardCatalogSearchInput");
    gridEl = container.querySelector("#profileBackyardCatalogGrid");
  } else {
    inputEl.placeholder = t('profile_catalog_filter_placeholder');
    if (document.activeElement !== inputEl && inputEl.value !== activeTerm) {
      inputEl.value = activeTerm;
    }
  }

  if (headerCountEl) {
    headerCountEl.innerHTML = t('profile_catalog_header', { count: bBreedables.length });
  }

  var gridHtml = '';
  bBreedables.forEach(function (f) {
    var fid = f.id;
    var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
    var isSelected = backyardFishIds.has(fid);
    var stars = '★'.repeat(f.rating || 1);

    gridHtml += '<div class="catalog-fish-card ' + (isSelected ? 'selected' : '') + '" onclick="window.fishaoApp.toggleBackyardFish(' + fid + ')" title="' + escapeHtml(fName) + ' (' + stars + ')">' +
      (isSelected ? '<span class="catalog-fish-check">✓</span>' : '') +
      '<img src="/images/fish_' + fid + '.webp" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';">' +
      '<span class="catalog-fish-name">' + escapeHtml(fName) + '</span>' +
      '<span class="catalog-fish-stars">' + stars + '</span>' +
      '</div>';
  });

  if (gridEl) {
    gridEl.innerHTML = gridHtml;
  }
}

var _debouncedFilterBackyardCatalog = (typeof debounce === "function")
  ? debounce(function (val) { renderProfileBackyardCatalog(val); }, 150)
  : function (val) { renderProfileBackyardCatalog(val); };

function filterBackyardCatalog(val) {
  _debouncedFilterBackyardCatalog(val);
}

/**
 * Render backyard chips inside the profile modal
 */
function renderBackyardProfilePicker() {
  var container = document.getElementById("profileBackyardChips");
  var countEl = document.getElementById("profileBackyardCount");
  if (!container) return;

  var ids = Array.from(backyardFishIds).filter(isBackyardBreedable);
  if (countEl) countEl.innerText = t('profile_backyard_count_label', { count: ids.length }, ids.length + " / 83 ryb");
  var tabBadge = document.getElementById("profileBackyardTabBadge");
  if (tabBadge) tabBadge.textContent = ids.length + " / 83";

  if (ids.length === 0) {
    container.innerHTML = '<span style="font-size: 11.5px; color: var(--text-muted);">' +
      t('profile_backyard_empty_hint') +
      '</span>';
  } else {
    var html = "";
    ids.forEach(function (fid) {
      var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
      var fName = fObj ? (window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(fObj) : fObj.name) : ('#' + fid);
      var stars = fObj ? '★'.repeat(fObj.rating || 1) : '';
      html += '<span class="profile-backyard-chip">' +
        '<img src="/images/fish_' + fid + '.webp" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';">' +
        '<span>' + escapeHtml(fName) + '</span>' +
        '<span class="chip-stars">' + stars + '</span>' +
        '<button type="button" class="profile-backyard-chip-remove" onclick="window.fishaoApp.removeBackyardFish(' + fid + ')" title="' + escapeHtml(t('profile_chip_remove_title')) + '">&times;</button>' +
        '</span>';
    });
    container.innerHTML = html;
  }

  // Keep visual catalog checkmarks in sync if open
  if (isProfileBackyardCatalogOpen) {
    renderProfileBackyardCatalog();
  }
}

/**
 * Live search suggestions for adding backyard fish in profile modal
 * (strictly filtered to the 83 backyard breedable fishes)
 */
function onBackyardSearchInput(val) {
  var popup = document.getElementById("backyardSearchSuggestions");
  if (!popup) return;

  var q = normStr(val);
  if (!q || q.length < 1) {
    popup.style.display = "none";
    return;
  }

  var matches = allFishes.filter(function (f) {
    if (!isBackyardBreedable(f)) return false;
    if (backyardFishIds.has(f.id)) return false;
    if (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function') {
      return window.FISHAO_I18N.matchesFishSearch(f, q);
    }
    var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
    return normStr(fName).indexOf(q) !== -1 || String(f.id) === q;
  }).slice(0, 10);

  if (matches.length === 0) {
    popup.innerHTML = '<div style="padding: 8px 12px; font-size: 12px; color: var(--text-muted);">' + t('bulk_no_fish_found') + '</div>';
    popup.style.display = "block";
    return;
  }

  var html = "";
  matches.forEach(function (f) {
    var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
    html += '<div class="profile-backyard-sugg-item" onclick="window.fishaoApp.selectBackyardSearchResult(' + f.id + ')">' +
      '<img src="/images/fish_' + f.id + '.webp" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';">' +
      '<span style="font-weight: 600;">' + escapeHtml(fName) + '</span>' +
      '<span style="font-size: 11px; color: #2dd4bf; margin-left: auto;">' + escapeHtml(t('modal_btn_backyard_no')) + '</span>' +
      '</div>';
  });

  popup.innerHTML = html;
  popup.style.display = "block";
}

function selectBackyardSearchResult(fishId) {
  var input = document.getElementById("inputBackyardSearch");
  var popup = document.getElementById("backyardSearchSuggestions");
  if (input) input.value = "";
  if (popup) popup.style.display = "none";
  addBackyardFish(fishId);
}

/**
 * Update friend toggle button inside player modal
 */
function updateModalFriendBtn(uid) {
  var btn = document.getElementById("playerModalFriendBtn");
  if (!btn) return;
  var isMe = !!(currentUser && uid === currentUser.uid);
  if (isMe || !currentUser) {
    btn.style.display = "none";
    return;
  }
  btn.style.display = "inline-flex";
  var isFriend = friendUids.has(uid);
  btn.className = "pill-btn " + (isFriend ? "gold active" : "");
  btn.innerHTML = isFriend ? '⭐ ' + t('btn_friend_yes') : '☆ ' + t('btn_friend_add');
}

/**
 * Universal Player Detail Modal (works for all players across clubs and community)
 */
async function openPlayerModal(uid) {
  if (!uid) return;

  if (!uid || typeof uid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    return;
  }

  var player = allPlayersList.find(function (p) { return p.uid === uid; });
  var clubMem = (currentClubMembersMap && currentClubMembersMap[uid]) || null;
  var isMe = !!(currentUser && uid === currentUser.uid);

  if (!isMe && typeof isChatUserKnownDeleted === 'function' && isChatUserKnownDeleted(uid)) {
    if (typeof purgeDeletedPlayerFromLocalList === 'function') purgeDeletedPlayerFromLocalList(uid);
    showToast(t('player_profile_deleted_toast'), 'info');
    return;
  }

  // Check short in-memory cache for modal lookups (skip extra Firestore read if already in fresh allPlayersList)
  var cachedEntry = _playerProfileCache.get(uid);
  if (cachedEntry && (Date.now() - cachedEntry.ts < PLAYER_MODAL_CACHE_TTL_MS)) {
    player = cachedEntry.player;
  } else if (!isMe && (!player || typeof player.caughtCount !== "number") && db) {
    try {
      var fsModule = await getFirestoreModule();
      var snap = await fsModule.getDoc(fsModule.doc(db, "users", uid));
      if (snap.exists()) {
        var d = snap.data();
        var counts = computePlayerCatchCounts(d.caughtFishIds);
        player = {
          uid: uid,
          displayName: d.displayName || t('user_default_player'),
          avatarUrl: d.avatarUrl || "🎣",
          preferredLang: d.preferredLang || "",
          playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(d.playerLevel) : null,
          role: d.role || "member",
          badges: Array.isArray(d.badges) ? d.badges : [],
          clubId: d.clubId || "",
          clubName: d.clubName || "",
          caughtCount: counts.caughtCount,
          caughtClubCount: counts.caughtClubCount,
          shinyCount: Array.isArray(d.shinyFishIds) ? d.shinyFishIds.length : 0,
          backyardFishIds: Array.isArray(d.backyardFishIds) ? d.backyardFishIds : [],
          decorationCount: typeof d.decorationCount === "number" ? d.decorationCount : 0,
          decorationCountAt: typeof d.decorationCountAt === "string" ? d.decorationCountAt : "",
          createdAt: d.createdAt || ""
        };
        _playerProfileCache.set(uid, { ts: Date.now(), player: player });
      } else {
        if (typeof markChatUserDeleted === 'function') markChatUserDeleted(uid);
        showToast(t('player_profile_deleted_toast'), 'info');
        return;
      }
    } catch (e) {
      console.warn("Failed to load user doc for modal:", e);
      if (!player && !clubMem) {
        showToast(t('player_profile_deleted_toast'), 'info');
        return;
      }
    }
  }

  var defaultFisher = t('user_default_fisher');
  var dName = isMe
    ? ((userProfile && userProfile.displayName) ? userProfile.displayName : ((player && player.displayName) || defaultFisher))
    : ((player && player.displayName) || (clubMem && clubMem.displayName) || defaultFisher);

  var av = isMe
    ? ((userProfile && userProfile.avatarUrl) ? userProfile.avatarUrl : ((player && player.avatarUrl) || "🎣"))
    : ((player && player.avatarUrl) || (clubMem && clubMem.avatarUrl) || "🎣");

  var prefLang = isMe
    ? ((userProfile && userProfile.preferredLang) ? userProfile.preferredLang : ((player && player.preferredLang) || ""))
    : ((player && player.preferredLang) || (clubMem && clubMem.preferredLang) || "");

  var pLevel = isMe
    ? (typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null)
    : (typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(player && player.playerLevel) : null);

  var role = isMe
    ? ((userProfile && userProfile.role) || "member")
    : ((player && player.role) || (clubMem && clubMem.isCreator ? "creator" : "member"));

  var clubName = (player && player.clubName) || (clubMem ? currentClubName : "");

  // Catches calculation
  var cCaught = isMe
    ? caughtFishIds.size
    : ((player && typeof player.caughtCount === "number" ? player.caughtCount : ((player && player.caughtFishIds && player.caughtFishIds.length) || 0)) || (clubMem && clubMem.caughtCount) || 0);
  var cClub = 0;
  if (isMe) {
    clubFishes.forEach(function (cf) { if (caughtFishIds.has(cf.id)) cClub++; });
  } else if (player && typeof player.caughtClubCount === "number") {
    cClub = player.caughtClubCount;
  } else if (player && player.caughtFishIds) {
    clubFishes.forEach(function (cf) { if (player.caughtFishIds.indexOf(cf.id) !== -1) cClub++; });
  } else if (clubMem && clubMem.caughtClubCount !== undefined) {
    cClub = clubMem.caughtClubCount;
  }

  var cShiny = isMe
    ? shinyFishIds.size
    : ((player && typeof player.shinyCount === "number") ? player.shinyCount : 0);

  // Backyard fish list (strictly valid backyard species)
  var bFishes = (isMe
    ? Array.from(backyardFishIds)
    : ((player && player.backyardFishIds) || [])).filter(isBackyardBreedable);

  // Avatar rendering
  var avatarWrap = document.getElementById("playerModalAvatarWrap");
  if (avatarWrap) {
    avatarWrap.innerHTML = '<div class="player-modal-avatar-large">' + renderAvatarHtml(av, "🎣") + '</div>';
  }

  var nameEl = document.getElementById("playerModalName");
  if (nameEl) {
    nameEl.innerText = dName;
    nameEl.dataset.currentUid = uid;
  }
  var langFlagEl = document.getElementById("playerModalLangFlag");
  if (langFlagEl) {
    langFlagEl.innerHTML = renderPlayerLangFlag(prefLang);
  }

  var modalBadges = isMe
    ? (userProfile && Array.isArray(userProfile.badges) ? userProfile.badges : [])
    : (player && Array.isArray(player.badges) ? player.badges : []);

  var lbBadges = computeLeaderboardBadgesMap()[uid];
  var roleEl = document.getElementById("playerModalRole");
  if (roleEl) {
    var badges = renderPlayerBadgesHtml(role, modalBadges, false, lbBadges);
    var lvlBadgeHtml = renderPlayerLevelBadge(pLevel, false);
    if (lvlBadgeHtml) badges.push(lvlBadgeHtml);
    if (clubName) {
      badges.push('<span class="pill-btn gold active" style="font-size: 11px; padding: 2px 10px;">🏆 ' + escapeHtml(clubName) + '</span>');
    } else {
      badges.push('<span class="pill-btn" style="font-size: 11px; padding: 2px 10px; cursor: default;">' + t('player_card_no_club') + '</span>');
    }
    roleEl.innerHTML = badges.join(' ');
  }

  renderPlayerModalAdminBadges(uid, modalBadges);

  updateModalFriendBtn(uid);
  if (typeof updatePlayerModalChatBtn === 'function') {
    updatePlayerModalChatBtn(uid);
  }

  var totalClub = clubFishes.length || 80;
  var clubCountEl = document.getElementById("playerModalClubCount");
  var clubFillEl = document.getElementById("playerModalClubFill");
  if (clubCountEl) clubCountEl.innerText = cClub + " / " + totalClub;
  if (clubFillEl) clubFillEl.style.width = Math.min(100, Math.round((cClub / totalClub) * 100)) + "%";

  var totalCountEl = document.getElementById("playerModalTotalCount");
  var totalFillEl = document.getElementById("playerModalTotalFill");
  var totalPct = Math.round((cCaught / allFishes.length) * 100);
  if (totalCountEl) totalCountEl.innerText = cCaught + " / " + allFishes.length + " (" + totalPct + "%)";
  if (totalFillEl) totalFillEl.style.width = Math.min(100, (cCaught / allFishes.length) * 100).toFixed(1) + "%";

  var shinyCountEl = document.getElementById("playerModalShinyCount");
  var shinyFillEl = document.getElementById("playerModalShinyFill");
  var shinyTotal = allFishes.length || 1;
  if (shinyCountEl) shinyCountEl.innerText = cShiny + " / " + allFishes.length;
  if (shinyFillEl) shinyFillEl.style.width = Math.min(100, (cShiny / shinyTotal) * 100).toFixed(1) + "%";

  var cDec = isMe
    ? (typeof getActiveOwnedDecorationCount === "function" ? getActiveOwnedDecorationCount(ownedDecorationIds) : ownedDecorationIds.size)
    : ((player && typeof player.decorationCount === "number") ? player.decorationCount : 0);
  var decTotal = (typeof getActiveDecorations === "function" ? getActiveDecorations().length : ((typeof GUIDE_DECORATIONS_DATA !== "undefined" && GUIDE_DECORATIONS_DATA.length) || 1));
  var decCountEl = document.getElementById("playerModalDecorationCount");
  var decFillEl = document.getElementById("playerModalDecorationFill");
  if (decCountEl) decCountEl.innerText = cDec + " / " + decTotal;
  if (decFillEl) decFillEl.style.width = Math.min(100, (cDec / decTotal) * 100).toFixed(1) + "%";

  var joinedEl = document.getElementById("playerModalJoined");
  if (joinedEl) {
    var dateStr = "";
    var rawDate = (player && player.createdAt) || (clubMem && clubMem.joinedAt);
    if (rawDate) {
      try {
        var d = new Date(rawDate);
        dateStr = d.toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric', year: 'numeric' });
      } catch (e) {
        dateStr = rawDate;
      }
    }
    joinedEl.innerText = dateStr ? t('club_member_joined', { date: dateStr }) : "";
  }

  // Backyard section rendering in modal
  var backyardWrap = document.getElementById("playerModalBackyardWrap");
  if (backyardWrap) {
    var backyardActionsHtml = '';
    if (bFishes.length > 0) {
      var safeUidAttr = escapeHtml(uid);
      backyardActionsHtml =
        '<div class="player-modal-backyard-actions">' +
        '<button type="button" class="pill-btn primary pmba-btn" data-pmba-action="open-all" data-uid="' + safeUidAttr + '">' +
        escapeHtml(t('player_modal_backyard_open_list')) +
        '</button>' +
        (currentUser
          ? '<button type="button" class="pill-btn pmba-btn" data-pmba-action="open-missing" data-uid="' + safeUidAttr + '">' +
          escapeHtml(t('player_modal_backyard_open_missing')) +
          '</button>'
          : '') +
        '<button type="button" class="pill-btn pmba-btn" data-pmba-action="add-basket" data-uid="' + safeUidAttr + '">' +
        escapeHtml(t('player_modal_backyard_add_basket')) +
        '</button>' +
        '</div>';
    }

    var backyardHtml = '<div class="player-modal-backyard-section">' +
      '<div class="player-modal-backyard-header">' +
      '<span>' + t('player_modal_backyard_title', { count: bFishes.length }) + '</span>' +
      (isMe ? '<button type="button" class="pmba-edit-btn" data-pmba-action="edit-backyard">' + t('player_modal_edit_backyard') + '</button>' : '') +
      '</div>' +
      backyardActionsHtml;

    if (bFishes.length === 0) {
      backyardHtml += '<div style="font-size: 12px; color: var(--text-muted); font-style: italic; padding: 6px 0;">' +
        t('player_modal_backyard_empty') +
        '</div>';
    } else {
      backyardHtml += '<div class="player-modal-backyard-grid">';
      bFishes.forEach(function (fid) {
        var fObj = (typeof getFishById === 'function') ? getFishById(fid) : allFishes.find(function (x) { return x.id === fid; });
        if (fObj) {
          backyardHtml += createRichBackyardFishCard(fObj, '', true);
        }
      });
      backyardHtml += '</div>';
    }
    backyardHtml += '</div>';
    backyardWrap.innerHTML = backyardHtml;
    if (!backyardWrap.dataset.boundPmba) {
      backyardWrap.dataset.boundPmba = "1";
      backyardWrap.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest("[data-pmba-action]") : null;
        if (!btn) return;
        var act = btn.dataset.pmbaAction;
        var targetUid = btn.dataset.uid || "";
        if (act === "open-all") {
          window.fishaoApp.openPlayerBackyardInFishdex(targetUid, false);
        } else if (act === "open-missing") {
          window.fishaoApp.openPlayerBackyardInFishdex(targetUid, true);
        } else if (act === "add-basket") {
          window.fishaoApp.addPlayerBackyardToBasket(targetUid);
        } else if (act === "edit-backyard") {
          window.fishaoApp.closePlayerModal();
          window.fishaoApp.openProfileModal({ tab: 'backyard' });
        }
      });
    }
  }

  var selfActions = document.getElementById("playerModalSelfActions");
  if (selfActions) selfActions.style.display = isMe ? "block" : "none";

  var creatorActions = document.getElementById("playerModalCreatorActions");
  var btnKick = document.getElementById("btnPlayerModalKick");
  var myMember = (currentClubMembersMap && currentUser) ? currentClubMembersMap[currentUser.uid] : null;
  var isLeader = !!(currentClubCreatorId === (currentUser && currentUser.uid) || (myMember && myMember.isCreator));
  var canKick = !!(currentUser && currentClubId && isLeader && !isMe && clubMem);
  if (creatorActions) creatorActions.style.display = canKick ? "block" : "none";
  if (btnKick && canKick) {
    btnKick.onclick = function () {
      window.fishaoApp.kickMemberFromClub(uid);
    };
  }

  var modal = document.getElementById("playerModalOverlay");
  if (modal) modal.classList.add("active");
  if (typeof window.syncModalBodyLock === "function") {
    window.syncModalBodyLock();
  }
}

/**
 * Render admin-only badge toggle bar inside the player profile modal.
 */
function renderPlayerModalAdminBadges(uid, badgesList) {
  var box = document.getElementById("playerModalAdminBadges");
  if (!box) return;
  if (!isAdmin || !currentUser || !db || !uid) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  var activeSet = new Set(Array.isArray(badgesList) ? badgesList : []);
  var keys = Object.keys(PLAYER_BADGE_DEFS);
  var html = '<span class="player-modal-admin-badges-label">' + escapeHtml(t('admin_badges_title')) + '</span>';
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var def = PLAYER_BADGE_DEFS[k];
    var isOn = activeSet.has(k);
    html += '<button type="button" class="player-admin-badge-toggle' + (isOn ? ' active' : '') + '" ' +
      'data-uid="' + escapeHtml(uid) + '" data-badge-key="' + escapeHtml(k) + '" ' +
      'title="' + escapeHtml(t(def.titleKey)) + '">' +
      (isOn ? '✓ ' : '+ ') + def.icon + ' ' + escapeHtml(t(def.labelKey)) +
      '</button>';
  }
  box.innerHTML = html;
  if (!box.dataset.boundAdminBadges) {
    box.dataset.boundAdminBadges = "1";
    box.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest(".player-admin-badge-toggle") : null;
      if (!btn) return;
      var targetUid = btn.dataset.uid;
      var badgeKey = btn.dataset.badgeKey;
      if (targetUid && badgeKey) {
        window.fishaoApp.togglePlayerBadge(targetUid, badgeKey);
      }
    });
  }
  box.style.display = "flex";
}

/**
 * Toggle a custom badge on /users/{uid} (admin only).
 */
async function togglePlayerBadge(uid, badgeKey) {
  if (!isAdmin || !currentUser || !db || !uid || !PLAYER_BADGE_DEFS[badgeKey]) return;
  try {
    var fsModule = await getFirestoreModule();
    var targetRef = fsModule.doc(db, "users", uid);
    var snap = await fsModule.getDoc(targetRef);
    if (!snap.exists()) return;
    var data = snap.data() || {};
    var cur = Array.isArray(data.badges) ? data.badges.slice() : [];
    var idx = cur.indexOf(badgeKey);
    if (idx !== -1) {
      cur.splice(idx, 1);
    } else {
      cur.push(badgeKey);
    }
    await fsModule.updateDoc(targetRef, { badges: cur });
    syncPlayerBadgesInDirectory(uid, cur);

    // Update in-memory caches and UI
    var pObj = allPlayersList.find(function (p) { return p.uid === uid; });
    if (pObj) pObj.badges = cur;
    var cachedEntry = _playerProfileCache.get(uid);
    if (cachedEntry && cachedEntry.player) cachedEntry.player.badges = cur;
    if (currentUser && uid === currentUser.uid && userProfile) {
      userProfile.badges = cur;
      if (typeof saveProfileToCache === 'function') saveProfileToCache(uid, userProfile);
    }
    if (allPlayersList.length > 0) savePlayersSessionCache(Date.now());

    renderPlayersList();
    var nameEl = document.getElementById("playerModalName");
    if (nameEl && nameEl.dataset.currentUid === uid) {
      var role = (pObj && pObj.role) || data.role || "member";
      var clubName = (pObj && pObj.clubName) || data.clubName || "";
      var roleEl = document.getElementById("playerModalRole");
      if (roleEl) {
        var badges = renderPlayerBadgesHtml(role, cur, false, computeLeaderboardBadgesMap()[uid]);
        var modalLvl = (typeof normalizePlayerLevel === "function")
          ? normalizePlayerLevel((pObj && pObj.playerLevel) || data.playerLevel)
          : null;
        if (modalLvl) {
          badges.push(renderPlayerLevelBadge(modalLvl, false));
        }
        if (clubName) {
          badges.push('<span class="pill-btn gold active" style="font-size: 11px; padding: 2px 10px;">🏆 ' + escapeHtml(clubName) + '</span>');
        } else {
          badges.push('<span class="pill-btn" style="font-size: 11px; padding: 2px 10px; cursor: default;">' + t('player_card_no_club') + '</span>');
        }
        roleEl.innerHTML = badges.join(' ');
      }
      renderPlayerModalAdminBadges(uid, cur);
    }
    showToast(t('admin_badge_updated_toast'), 'success');
  } catch (e) {
    console.warn("Failed to toggle player badge:", e);
    showToast(t('admin_badge_error_toast'), 'error');
  }
}
