/**
 * FISHAO - Firebase Auth & User Profile Management (js/auth.js)
 * -------------------------------------------------------------
 * Handles Google OAuth, user profile loading, avatar selection,
 * profile modal interactions, and auth state changes.
 */

var firebaseAnalytics = null;
var analyticsModuleRef = null;
var userPrivateUnsubscribe = null;
var marketPricesUnsubscribe = null;
var _firebaseInitPromise = null;

var _refreshRafId = 0;
var _refreshFlags = {
  auth: false,
  stats: false,
  filters: false,
  marketTab: false,
  modal: false
};

function scheduleViewRefresh(opts) {
  if (opts) {
    if (opts.auth) _refreshFlags.auth = true;
    if (opts.stats) _refreshFlags.stats = true;
    if (opts.filters) _refreshFlags.filters = true;
    if (opts.marketTab) _refreshFlags.marketTab = true;
    if (opts.modal) _refreshFlags.modal = true;
  } else {
    _refreshFlags.auth = true;
    _refreshFlags.stats = true;
    _refreshFlags.filters = true;
  }

  if (_refreshRafId) return;
  _refreshRafId = requestAnimationFrame(function () {
    _refreshRafId = 0;
    var flags = {
      auth: _refreshFlags.auth,
      stats: _refreshFlags.stats,
      filters: _refreshFlags.filters,
      marketTab: _refreshFlags.marketTab,
      modal: _refreshFlags.modal
    };
    _refreshFlags.auth = false;
    _refreshFlags.stats = false;
    _refreshFlags.filters = false;
    _refreshFlags.marketTab = false;
    _refreshFlags.modal = false;

    if (flags.auth) updateAuthUI();
    if (flags.stats) updateCaughtStats();
    if (flags.filters) applyFilters();
    if ((flags.auth || flags.stats) && currentView === "locations" && typeof renderLocationsView === "function") {
      renderLocationsView();
    }
    if ((flags.auth || flags.stats || flags.marketTab) && typeof refreshToolsViewIfVisible === "function") {
      refreshToolsViewIfVisible();
    }
    if (flags.marketTab && typeof updateMarketTabStatus === "function") updateMarketTabStatus();
    if (flags.modal && selectedModalFishId && typeof renderModalHistory === "function") {
      renderModalHistory(selectedModalFishId);
    }
    if ((flags.filters || flags.marketTab || flags.modal) && typeof refreshOpenTableSnapshot === "function") {
      refreshOpenTableSnapshot();
    }
    if ((flags.filters || flags.marketTab || flags.modal) && typeof refreshOpenFishSnapshot === "function") {
      refreshOpenFishSnapshot();
    }
    if ((flags.auth || flags.stats || flags.filters || flags.marketTab || flags.modal) && typeof refreshOpenBasketModal === "function") {
      refreshOpenBasketModal();
    }
  });
}

var PROFILE_CACHE_KEY = 'fishao_cached_profile_v1';

function saveProfileToCache(uid, profile, privData) {
  if (!uid || !profile) return;
  try {
    var existingFriends = (privData && Array.isArray(privData.friendUids))
      ? privData.friendUids
      : Array.from(friendUids || []);
    var cachedTreeLevel = (privData && typeof privData.treeLevel === "number")
      ? privData.treeLevel
      : ((typeof guideTreeFromLevel === "number" && safeStorageGet('fishao_guide_tree_saved') === '1') ? guideTreeFromLevel : null);
    var cachedLineLevel = (privData && typeof privData.lineLevel === "number")
      ? privData.lineLevel
      : ((typeof guideLineFromLevel === "number" && safeStorageGet('fishao_guide_line_saved') === '1') ? guideLineFromLevel : null);
    var existingBasket = (privData && Array.isArray(privData.basketFishIds))
      ? privData.basketFishIds
      : (typeof basketFishIds !== "undefined" ? Array.from(basketFishIds) : []);
    var existingOwnedDecs = (privData && Array.isArray(privData.ownedDecorationIds))
      ? privData.ownedDecorationIds
      : (typeof ownedDecorationIds !== "undefined" ? Array.from(ownedDecorationIds) : []);
    var existingOwnedFossils = (privData && Array.isArray(privData.ownedFossilPieces))
      ? privData.ownedFossilPieces
      : (typeof ownedFossilPieces !== "undefined" ? Array.from(ownedFossilPieces) : []);
    var existingLuckyRaft = (privData && Array.isArray(privData.luckyRaftFishIds))
      ? privData.luckyRaftFishIds
      : (typeof luckyRaftFishIds !== "undefined" ? Array.from(luckyRaftFishIds) : []);
    var existingToolsUnlockedAt = (privData && typeof privData.toolsUnlockedAt === "string")
      ? privData.toolsUnlockedAt
      : (typeof toolsUnlockedAt === "string" ? toolsUnlockedAt : "");
    var cachePayload = {
      uid: uid,
      displayName: profile.displayName || "",
      avatarUrl: profile.avatarUrl || "",
      preferredLang: normalizePlayerLang(profile.preferredLang),
      playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(profile.playerLevel) : null,
      role: profile.role || "member",
      toolsAccess: profile.toolsAccess === true,
      clubId: profile.clubId || "",
      clubName: profile.clubName || "",
      caughtFishIds: Array.isArray(profile.caughtFishIds) ? profile.caughtFishIds : [],
      shinyFishIds: Array.isArray(profile.shinyFishIds) ? profile.shinyFishIds : [],
      backyardFishIds: Array.isArray(profile.backyardFishIds) ? profile.backyardFishIds : [],
      friendUids: existingFriends,
      basketFishIds: existingBasket,
      ownedDecorationIds: existingOwnedDecs,
      ownedFossilPieces: existingOwnedFossils,
      luckyRaftFishIds: existingLuckyRaft,
      toolsUnlockedAt: existingToolsUnlockedAt
    };
    if (cachedTreeLevel !== null) cachePayload.treeLevel = cachedTreeLevel;
    if (cachedLineLevel !== null) cachePayload.lineLevel = cachedLineLevel;
    localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(cachePayload));
  } catch (e) { }
}

function clearProfileCache() {
  try {
    localStorage.removeItem(PROFILE_CACHE_KEY);
  } catch (e) { }
}

function hydrateProfileFromCache(uid) {
  if (!uid) return false;
  try {
    var raw = localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return false;
    var cached = JSON.parse(raw);
    if (!cached || cached.uid !== uid) return false;
    userProfile = cached;
    isAdmin = (cached.role === "admin");
    caughtFishIds = new Set(Array.isArray(cached.caughtFishIds) ? cached.caughtFishIds : []);
    shinyFishIds = new Set(Array.isArray(cached.shinyFishIds) ? cached.shinyFishIds : []);
    backyardFishIds = new Set(Array.isArray(cached.backyardFishIds) ? cached.backyardFishIds : []);
    friendUids = new Set(Array.isArray(cached.friendUids) ? cached.friendUids : []);
    if (typeof syncGuideLevelsFromProfile === "function") {
      syncGuideLevelsFromProfile(cached, true);
    }
    if (typeof syncBasketFromProfile === "function" && Array.isArray(cached.basketFishIds)) {
      syncBasketFromProfile(cached);
    }
    if (typeof syncOwnedCollectionsFromProfile === "function") {
      syncOwnedCollectionsFromProfile(cached);
    }
    if (typeof syncLuckyRaftFromProfile === "function") {
      syncLuckyRaftFromProfile(cached);
    }
    if (typeof syncToolsAccessFromProfile === "function") {
      syncToolsAccessFromProfile(cached, true);
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function savePrivateUserSettings(partialFields) {
  if (!currentUser || !db || !partialFields || typeof partialFields !== "object") return;
  var fsModule = await getFirestoreModule();
  var privDocRef = fsModule.doc(db, "users", currentUser.uid, "private", "settings");
  var payload = Object.assign({}, partialFields, { updatedAt: new Date().toISOString() });
  await fsModule.setDoc(privDocRef, payload, { merge: true });
}

function isSearchCrawlerAgent() {
  try {
    if (typeof navigator === "undefined") return false;
    var ua = String(navigator.userAgent || "");
    if (/bot\b|crawl|spider|slurp|mediapartners|inspectiontool|lighthouse|headlesschrome|bingpreview|facebookexternalhit|embedly|discordbot|twitterbot|whatsapp|telegrambot|linkedinbot|ahrefs|semrush|bytespider|petalbot|applebot|yandex|baiduspider|duckduckbot|gptbot|claudebot|oai-searchbot|perplexitybot/i.test(ua)) {
      return true;
    }
    var isLocal = typeof window !== "undefined" && window.location &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
    if (!isLocal && navigator.webdriver === true) {
      return true;
    }
  } catch (e) { }
  return false;
}

function initFirebaseSync() {
  if (_firebaseInitPromise) return _firebaseInitPromise;
  _firebaseInitPromise = _runInitFirebaseSync();
  return _firebaseInitPromise;
}

async function _runInitFirebaseSync() {
  if (!isFirebaseConfigured || isSearchCrawlerAgent()) {
    updateAuthUI();
    checkCookieConsentBanner();
    if (!isSearchCrawlerAgent() && typeof checkRemindersOnStartup === 'function') {
      checkRemindersOnStartup(false);
    }
    return;
  }

  try {
    var importPromises = [
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js"),
      getFirestoreModule(),
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js")
    ];
    if (firebaseConfig.recaptchaSiteKey) {
      if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      }
      importPromises.push(
        import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-check.js").catch(function (err) {
          console.warn("[FISHAO AppCheck] Failed to load:", err);
          return null;
        })
      );
    }

    var modules = await Promise.all(importPromises);
    var appModule = modules[0];
    var firestoreModule = modules[1];
    var authModule = modules[2];
    var appCheckModule = modules[3] || null;

    firebaseApp = appModule.initializeApp(firebaseConfig);
    if (firebaseConfig.recaptchaSiteKey && appCheckModule) {
      try {
        appCheckModule.initializeAppCheck(firebaseApp, {
          provider: new appCheckModule.ReCaptchaEnterpriseProvider(firebaseConfig.recaptchaSiteKey),
          isTokenAutoRefreshEnabled: true
        });
      } catch (appCheckErr) {
        console.warn("[FISHAO AppCheck] Failed to initialize:", appCheckErr);
      }
    }
    db = firestoreModule.getFirestore(firebaseApp);
    auth = authModule.getAuth(firebaseApp);
    firebaseSummaryShardRefs = [0, 1, 2, 3].map(function (idx) {
      return firestoreModule.doc(db, "fishao_market", "prices_summary_" + idx);
    });
    marketConfigDocRef = firestoreModule.doc(db, "fishao_market", "config");
    var syncStatusDocRef = firestoreModule.doc(db, "fishao_market", "sync_status");
    var herbDailyDocRef = firestoreModule.doc(db, "fishao_market", "herb_daily");
    if (typeof syncHerbDailyFromFirestore === "function") {
      syncHerbDailyFromFirestore(firestoreModule, herbDailyDocRef);
    }
    var benDailyDocRef = firestoreModule.doc(db, "fishao_market", "ben_daily");
    if (typeof syncBenDailyFromFirestore === "function") {
      syncBenDailyFromFirestore(firestoreModule, benDailyDocRef);
    }

    checkCookieConsentBanner();
    if (safeStorageGet("fishao_cookie_consent") === "granted") {
      initFirebaseAnalytics();
    }

    var computePriceSummarySig = function (sumObj, lastUpdatedStr) {
      if (typeof lastUpdatedStr === "string" && lastUpdatedStr && !manualImportEnabled) {
        return "u:" + lastUpdatedStr + ":" + Object.keys(sumObj || {}).length;
      }
      var keys = Object.keys(sumObj || {});
      var totalPrices = 0;
      for (var i = 0; i < keys.length; i++) {
        var entry = sumObj[keys[i]];
        if (!entry || typeof entry !== "object") continue;
        if (typeof entry.p === "string") {
          totalPrices += entry.p ? entry.p.split("|").length : 0;
        }
        if (Array.isArray(entry.t)) totalPrices += entry.t.length;
      }
      return keys.length + "|" + totalPrices + "|" + (lastUpdatedStr || "");
    };

    var hasHandledInitialAuth = false;
    var wasSignedIn = false;
    var lastAppliedLastUpdated = "";
    try {
      var initMetaRaw = safeStorageGet('fishao_price_summary_meta_v2');
      var initMeta = initMetaRaw ? JSON.parse(initMetaRaw) : null;
      if (initMeta && typeof initMeta.lastUpdated === "string") {
        lastAppliedLastUpdated = initMeta.lastUpdated;
      }
    } catch (e) { }
    var lastPriceSummarySig = computePriceSummarySig(priceSummary || {}, "");

    var hasSummaryPricesForDate = function (sumObj, isoDate) {
      if (!sumObj || typeof sumObj !== "object" || !isoDate) return false;
      var keys = Object.keys(sumObj);
      for (var i = 0; i < keys.length; i++) {
        var entry = sumObj[keys[i]];
        if (entry && entry.td === isoDate && Array.isArray(entry.t) && entry.t.length > 0) {
          return true;
        }
      }
      return false;
    };

    var applySummarySnapshot = function (nextSummary, lastUpdatedStr) {
      var safeSum = compactSummaryMap((nextSummary && typeof nextSummary === "object") ? nextSummary : {});
      var nextSig = computePriceSummarySig(safeSum, lastUpdatedStr);
      if (typeof lastUpdatedStr === "string" && lastUpdatedStr) {
        lastAppliedLastUpdated = lastUpdatedStr;
      }

      if (nextSig && nextSig === lastPriceSummarySig) {
        if (typeof lastUpdatedStr === "string") {
          safeStorageSet('fishao_price_summary_meta_v2', JSON.stringify({
            lastUpdated: lastUpdatedStr,
            fetchedAt: Date.now()
          }));
        }
        return;
      }

      priceSummary = safeSum;
      lastPriceSummarySig = nextSig;
      if (typeof saveLocalPriceSummary === "function") {
        saveLocalPriceSummary(typeof lastUpdatedStr === "string" ? lastUpdatedStr : "");
      } else {
        priceHistory = summaryMapToPriceHistory(priceSummary);
        if (typeof bumpPriceDataVersion === "function") bumpPriceDataVersion();
      }
      scheduleViewRefresh({ filters: true, marketTab: true, modal: true });
    };

    var fetchMarketSummaryShards = async function () {
      try {
        var shardSnaps = await Promise.all(firebaseSummaryShardRefs.map(function (ref) {
          return firestoreModule.getDoc(ref);
        }));
        var mergedShards = {};
        var maxLastUpdated = "";
        var hasAny = false;
        shardSnaps.forEach(function (s) {
          if (!s.exists()) return;
          hasAny = true;
          var d = s.data() || {};
          if (d.lastUpdated && typeof d.lastUpdated === "string" && d.lastUpdated > maxLastUpdated) {
            maxLastUpdated = d.lastUpdated;
          }
          if (d.prices && typeof d.prices === "object") {
            Object.assign(mergedShards, d.prices);
          }
        });
        if (hasAny) {
          applySummarySnapshot(mergedShards, maxLastUpdated);
        }
      } catch (err) {
        console.warn("Firestore market price fetch warning:", err);
      }
    };

    var syncMarketPricesMode = async function (enableRealtime) {
      if (marketPricesUnsubscribe) {
        marketPricesUnsubscribe();
        marketPricesUnsubscribe = null;
      }

      if (enableRealtime) {
        var shardMaps = [{}, {}, {}, {}];
        var shardDates = ["", "", "", ""];
        var shardReady = [false, false, false, false];
        var mergeTimer = 0;

        var flushMergedRealtime = function () {
          mergeTimer = 0;
          var combined = {};
          var latestTs = "";
          for (var si = 0; si < shardMaps.length; si++) {
            Object.assign(combined, shardMaps[si]);
            if (shardDates[si] && shardDates[si] > latestTs) latestTs = shardDates[si];
          }
          if (shardReady.every(Boolean)) {
            applySummarySnapshot(combined, latestTs);
          }
        };

        var unsubs = firebaseSummaryShardRefs.map(function (ref, idx) {
          return firestoreModule.onSnapshot(ref, function (docSnap) {
            shardReady[idx] = true;
            if (docSnap.exists()) {
              var cd = docSnap.data() || {};
              shardMaps[idx] = (cd.prices && typeof cd.prices === "object") ? cd.prices : {};
              shardDates[idx] = typeof cd.lastUpdated === "string" ? cd.lastUpdated : "";
            } else {
              shardMaps[idx] = {};
              shardDates[idx] = "";
            }
            if (!mergeTimer) {
              mergeTimer = setTimeout(flushMergedRealtime, 30);
            }
          }, function (error) {
            console.warn("Firestore market shard realtime warning:", error);
          });
        });
        marketPricesUnsubscribe = function () {
          if (mergeTimer) {
            clearTimeout(mergeTimer);
            mergeTimer = 0;
          }
          unsubs.forEach(function (u) { try { u(); } catch (e) { } });
        };
        return;
      }

      // Auto-sync mode: check localStorage TTL + tiny sync_status before downloading shards,
      // and re-check on tab visibility/focus or UTC day rollover so long-lived desktop tabs stay fresh.
      var SUMMARY_TTL_MS = 15 * 60 * 1000;
      var MISSING_TODAY_TTL_MS = 2 * 60 * 1000;
      var PERIODIC_CHECK_MS = 5 * 60 * 1000;
      var autoSyncInFlight = null;
      var autoSyncActive = true;

      var checkAutoSyncMarketPrices = function () {
        if (!autoSyncActive) return Promise.resolve();
        if (autoSyncInFlight) return autoSyncInFlight;

        autoSyncInFlight = (async function () {
          try {
            var metaRaw = safeStorageGet('fishao_price_summary_meta_v2');
            var meta = metaRaw ? JSON.parse(metaRaw) : null;

            // If another open tab already fetched newer prices into localStorage, hydrate locally (0 reads).
            if (meta && typeof meta.lastUpdated === "string" && meta.lastUpdated && meta.lastUpdated !== lastAppliedLastUpdated) {
              var freshLocalRaw = safeStorageGet('fishao_price_summary_v2');
              if (freshLocalRaw) {
                var freshLocalParsed = JSON.parse(freshLocalRaw);
                if (freshLocalParsed && typeof freshLocalParsed === "object" && Object.keys(freshLocalParsed).length > 0) {
                  applySummarySnapshot(freshLocalParsed, meta.lastUpdated);
                }
              }
            }

            var todayISO = (typeof getTodayISO === "function") ? getTodayISO() : new Date().toISOString().slice(0, 10);
            var isSundayToday = (typeof isMarketClosedToday === "function") ? isMarketClosedToday() : (new Date().getUTCDay() === 0);
            var isMissingToday = !isSundayToday && !hasSummaryPricesForDate(priceSummary, todayISO);
            var needsFetch = !priceSummary || Object.keys(priceSummary).length === 0;

            if (!needsFetch) {
              var fetchedAtMs = (meta && typeof meta.fetchedAt === "number") ? meta.fetchedAt : 0;
              var fetchedUtcDate = fetchedAtMs ? new Date(fetchedAtMs).toISOString().slice(0, 10) : "";
              var effectiveTtlMs = isMissingToday ? MISSING_TODAY_TTL_MS : SUMMARY_TTL_MS;
              var isSameUtcDay = !!(fetchedUtcDate && fetchedUtcDate === todayISO);
              var ageMs = fetchedAtMs ? (Date.now() - fetchedAtMs) : -1;
              var isFreshTtl = !!(fetchedAtMs && isSameUtcDay && ageMs >= 0 && ageMs < effectiveTtlMs);

              if (!isFreshTtl) {
                var statusSnap = await firestoreModule.getDoc(syncStatusDocRef);
                var statusData = statusSnap.exists() ? statusSnap.data() : null;
                var statusHasNewerTs = !!(statusData && statusData.lastSuccessAt && (!meta || !meta.lastUpdated || statusData.lastSuccessAt > meta.lastUpdated));
                var statusHasTodayMissingLocally = !!(isMissingToday && statusData && statusData.lastSuccessDate === todayISO);

                if (!statusData || !meta || !meta.lastUpdated || statusHasNewerTs || statusHasTodayMissingLocally) {
                  needsFetch = true;
                } else {
                  safeStorageSet('fishao_price_summary_meta_v2', JSON.stringify({
                    lastUpdated: meta.lastUpdated || "",
                    fetchedAt: Date.now()
                  }));
                }
              }
            }

            if (needsFetch) {
              await fetchMarketSummaryShards();
            }
          } catch (e) {
            var hasHydratedSummary = !!(priceSummary && Object.keys(priceSummary).length > 0);
            var isOfflineOrQuota = (typeof navigator !== "undefined" && navigator.onLine === false)
              || (typeof isFirestoreAvailabilityError === "function" && isFirestoreAvailabilityError(e));
            if (!(isOfflineOrQuota && hasHydratedSummary)) {
              await fetchMarketSummaryShards();
            }
          } finally {
            autoSyncInFlight = null;
          }
        })();

        return autoSyncInFlight;
      };

      var onAutoSyncVisibility = function () {
        if (document.visibilityState === "visible") {
          checkAutoSyncMarketPrices();
        }
      };
      var onAutoSyncFocus = function () {
        checkAutoSyncMarketPrices();
      };
      var autoSyncIntervalId = setInterval(function () {
        if (document.visibilityState === "visible") {
          checkAutoSyncMarketPrices();
        }
      }, PERIODIC_CHECK_MS);

      document.addEventListener("visibilitychange", onAutoSyncVisibility);
      window.addEventListener("focus", onAutoSyncFocus);

      marketPricesUnsubscribe = function () {
        autoSyncActive = false;
        clearInterval(autoSyncIntervalId);
        document.removeEventListener("visibilitychange", onAutoSyncVisibility);
        window.removeEventListener("focus", onAutoSyncFocus);
      };

      await checkAutoSyncMarketPrices();
    };

    var _lastSignedInUid = "";

    function clearSignedInPrivateStorage(uid) {
      var keys = [
        'fishao_backyard_fish_ids',
        'fishao_friends_uids',
        'fishao_reminders_v1',
        'fishao_basket_v1',
        'fishao_players_cache_v3',
        'fishao_guide_tree_from',
        'fishao_guide_tree_to',
        'fishao_guide_tree_saved',
        'fishao_guide_line_from',
        'fishao_guide_line_to',
        'fishao_guide_line_saved'
      ];
      if (uid) {
        keys.push(
          'fishao_dir_sync_sig_' + uid,
          'fishao_last_login_sync_' + uid,
          'fishao_chat_rules_v1_' + uid
        );
      }
      keys.forEach(function (k) { safeStorageRemove(k); });
    }

    authModule.onAuthStateChanged(auth, function (user) {
      var prevUid = _lastSignedInUid;
      currentUser = user;
      var isInitialGuest = !hasHandledInitialAuth && !user && !wasSignedIn;
      hasHandledInitialAuth = true;

      if (user) {
        _lastSignedInUid = user.uid;
        wasSignedIn = true;
        var hadCached = hydrateProfileFromCache(user.uid);
        var cachedClubId = (hadCached && userProfile && userProfile.clubId) ? userProfile.clubId : "";
        if (hadCached) {
          if (cachedClubId) {
            bindClubListener(cachedClubId);
          }
          scheduleViewRefresh({ auth: true, stats: true, filters: true });
        } else {
          updateAuthUI();
        }
        loadUserProfile(user, hadCached, cachedClubId);
        if (typeof initChatSync === 'function') {
          initChatSync();
        }
        return;
      } else {
        _lastSignedInUid = "";
        wasSignedIn = false;
        if (typeof _guideCloudSyncAttempted !== "undefined") {
          _guideCloudSyncAttempted = false;
        }
        if (typeof unbindChatListeners === 'function') {
          unbindChatListeners();
        }
        if (typeof clearBackyardOwnersCache === 'function') {
          clearBackyardOwnersCache();
        }
        if (typeof cancelPendingPlayersDirectorySync === 'function') {
          cancelPendingPlayersDirectorySync();
        }
        if (typeof cancelPendingCaughtSync === 'function') {
          cancelPendingCaughtSync();
        }
        if (typeof cancelPendingBasketSync === 'function') {
          cancelPendingBasketSync();
        }
        if (typeof allPlayersList !== 'undefined') {
          allPlayersList = [];
        }
        if (typeof lastPlayersFetchTime !== 'undefined') {
          lastPlayersFetchTime = 0;
        }
        clearProfileCache();
        if (isInitialGuest) {
          try {
            localStorage.removeItem('fishao_backyard_fish_ids');
            localStorage.removeItem('fishao_friends_uids');
          } catch (e) { }
          if (window._pendingClubViewRoute) {
            window._pendingClubViewRoute = false;
            if (currentView === "club" && typeof switchView === "function") {
              switchView("all", true);
            }
          }
          updateAuthUI();
          if (typeof checkRemindersOnStartup === 'function') {
            checkRemindersOnStartup(false);
          }
          return;
        }
        clearSignedInPrivateStorage(prevUid);
        userProfile = null;
        isAdmin = false;
        caughtFishIds = new Set();
        shinyFishIds = new Set();
        backyardFishIds = new Set();
        friendUids = new Set();
        if (typeof basketFishIds !== 'undefined' && basketFishIds && typeof basketFishIds.clear === 'function') {
          basketFishIds.clear();
        }
        if (typeof ownedDecorationIds !== 'undefined' && ownedDecorationIds && typeof ownedDecorationIds.clear === 'function') {
          ownedDecorationIds.clear();
        }
        if (typeof ownedFossilPieces !== 'undefined' && ownedFossilPieces && typeof ownedFossilPieces.clear === 'function') {
          ownedFossilPieces.clear();
        }
        if (typeof cancelPendingLuckyRaftSync === 'function') {
          cancelPendingLuckyRaftSync();
        }
        if (typeof luckyRaftFishIds !== 'undefined' && luckyRaftFishIds && typeof luckyRaftFishIds.clear === 'function') {
          luckyRaftFishIds.clear();
        }
        if (typeof luckyRaftFilterMode !== 'undefined') {
          luckyRaftFilterMode = 'all';
        }
        if (typeof clearBaitRecCache === 'function') {
          clearBaitRecCache();
        }
        if (typeof invalidateToolsOptionsCache === 'function') {
          invalidateToolsOptionsCache();
        }
        if (typeof guideDecOwnedFilter !== 'undefined') {
          guideDecOwnedFilter = '';
        }
        if (typeof guideFossilStatusFilter !== 'undefined') {
          guideFossilStatusFilter = '';
        }
        if (typeof filterOnlyBasket !== 'undefined') {
          filterOnlyBasket = false;
        }
        if (typeof filterOnlyClubUnlocked !== 'undefined') {
          filterOnlyClubUnlocked = false;
        }
        if (typeof filterOnlyFossilUnlocked !== 'undefined') {
          filterOnlyFossilUnlocked = false;
        }
        if (typeof filterOnlyFactoryUnlocked !== 'undefined') {
          filterOnlyFactoryUnlocked = false;
        }
        if (typeof activePlayerBackyardFilter !== 'undefined') {
          activePlayerBackyardFilter = null;
        }
        if (typeof resetRemindersStartupState === 'function') {
          resetRemindersStartupState();
        }
        if (typeof userReminders !== 'undefined') {
          userReminders = [];
        }
        if (typeof updateRemindersBellBadge === 'function') {
          updateRemindersBellBadge();
        }
        if (userUnsubscribe) {
          userUnsubscribe();
          userUnsubscribe = null;
        }
        if (userPrivateUnsubscribe) {
          userPrivateUnsubscribe();
          userPrivateUnsubscribe = null;
        }
        if (clubUnsubscribe) {
          clubUnsubscribe();
          clubUnsubscribe = null;
        }
        currentClubId = "";
        currentClubName = "";
        currentClubPoints = 0;
        currentClubMemberCount = 1;
        currentClubMembersMap = {};
        if (typeof currentClubCreatorId !== 'undefined') {
          currentClubCreatorId = "";
        }
        currentClubUnlockedFcFishIds.clear();
        currentClubUnlockedMonsterIds.clear();
        var ptsManage = document.getElementById("clubPointsManageInput");
        if (ptsManage) ptsManage.value = 0;
      }
      scheduleViewRefresh({ auth: true, stats: true, filters: true });
    });

    // Resolve market config without blocking initial sync_status / prices_summary fetch (cached TTL + parallel check)
    (async function syncMarketConfigAndPrices() {
      var CONFIG_CACHE_KEY = 'fishao_market_config_v1';
      var CONFIG_TTL_MS = 5 * 60 * 1000;
      var marketConfigUnsubscribe = null;
      var cachedCfg = null;
      try {
        var rawCfg = safeStorageGet(CONFIG_CACHE_KEY);
        if (rawCfg) cachedCfg = JSON.parse(rawCfg);
      } catch (e) { }

      var bindConfigRealtime = function () {
        if (marketConfigUnsubscribe) return;
        marketConfigUnsubscribe = firestoreModule.onSnapshot(marketConfigDocRef, function (docSnap) {
          var d = docSnap.exists() ? docSnap.data() : null;
          var nextFlag = !!(d && d.manualImportEnabled === true);
          var nextFbFlag = d ? (d.feedbackPromptEnabled !== false) : true;
          safeStorageSet(CONFIG_CACHE_KEY, JSON.stringify({ manualImportEnabled: nextFlag, feedbackPromptEnabled: nextFbFlag, ts: Date.now() }));
          if (nextFlag !== manualImportEnabled) {
            manualImportEnabled = nextFlag;
            if (typeof syncManualImportVisibility === "function") syncManualImportVisibility();
            syncMarketPricesMode(nextFlag);
          }
          if (nextFbFlag !== feedbackPromptEnabled) {
            feedbackPromptEnabled = nextFbFlag;
            if (typeof syncFeedbackPromptVisibility === "function") syncFeedbackPromptVisibility();
          }
        }, function (error) {
          console.warn("Firestore market config warning:", error);
        });
      };

      window._applyManualImportFlagChange = function (nextFlag) {
        var normalized = !!nextFlag;
        manualImportEnabled = normalized;
        safeStorageSet(CONFIG_CACHE_KEY, JSON.stringify({ manualImportEnabled: normalized, feedbackPromptEnabled: feedbackPromptEnabled !== false, ts: Date.now() }));
        if (typeof syncManualImportVisibility === "function") syncManualImportVisibility();
        syncMarketPricesMode(normalized);
        if (normalized) {
          bindConfigRealtime();
        } else if (marketConfigUnsubscribe) {
          try { marketConfigUnsubscribe(); } catch (e) { }
          marketConfigUnsubscribe = null;
        }
      };

      window._applyFeedbackPromptFlagChange = function (nextFbFlag) {
        var normalized = (nextFbFlag !== false);
        feedbackPromptEnabled = normalized;
        safeStorageSet(CONFIG_CACHE_KEY, JSON.stringify({ manualImportEnabled: !!manualImportEnabled, feedbackPromptEnabled: normalized, ts: Date.now() }));
        if (typeof syncFeedbackPromptVisibility === "function") syncFeedbackPromptVisibility();
      };

      var initialManualFlag = !!(cachedCfg && cachedCfg.manualImportEnabled === true);
      var initialFeedbackFlag = cachedCfg ? (cachedCfg.feedbackPromptEnabled !== false) : true;
      manualImportEnabled = initialManualFlag;
      feedbackPromptEnabled = initialFeedbackFlag;
      if (typeof syncManualImportVisibility === "function") {
        syncManualImportVisibility();
      }
      if (typeof syncFeedbackPromptVisibility === "function") {
        syncFeedbackPromptVisibility();
      }

      var cfgAgeMs = (cachedCfg && typeof cachedCfg.ts === "number") ? (Date.now() - cachedCfg.ts) : -1;
      var hasFreshCfgCache = !!(cachedCfg && cfgAgeMs >= 0 && cfgAgeMs < CONFIG_TTL_MS && !initialManualFlag);
      // Kick off market sync immediately using cached flag (avoids waiting on config roundtrip)
      syncMarketPricesMode(initialManualFlag);

      if (hasFreshCfgCache) return;

      if (initialManualFlag) {
        bindConfigRealtime();
        return;
      }

      try {
        var cfgSnap = await firestoreModule.getDoc(marketConfigDocRef);
        var cfgData = cfgSnap.exists() ? cfgSnap.data() : null;
        var liveFlag = !!(cfgData && cfgData.manualImportEnabled === true);
        var liveFbFlag = cfgData ? (cfgData.feedbackPromptEnabled !== false) : true;
        safeStorageSet(CONFIG_CACHE_KEY, JSON.stringify({ manualImportEnabled: liveFlag, feedbackPromptEnabled: liveFbFlag, ts: Date.now() }));
        if (liveFlag !== manualImportEnabled) {
          manualImportEnabled = liveFlag;
          if (typeof syncManualImportVisibility === "function") syncManualImportVisibility();
          syncMarketPricesMode(liveFlag);
        }
        if (liveFbFlag !== feedbackPromptEnabled) {
          feedbackPromptEnabled = liveFbFlag;
          if (typeof syncFeedbackPromptVisibility === "function") syncFeedbackPromptVisibility();
        }
        if (liveFlag) {
          bindConfigRealtime();
        }
      } catch (error) {
        console.warn("Firestore market config warning:", error);
      }
    })();

  } catch (err) {
    console.error("Firebase initialization failed:", err);
    updateAuthUI();
    checkCookieConsentBanner();
    if (!safeStorageGet(PROFILE_CACHE_KEY) && typeof checkRemindersOnStartup === 'function') {
      checkRemindersOnStartup(false);
    }
  }
}

/**
 * Firebase Analytics & Cookie Consent Management
 * Strictly opt-in: Analytics is NOT initialized unless user explicitly accepts.
 */
async function initFirebaseAnalytics() {
  if (firebaseAnalytics) return firebaseAnalytics;
  var consent = safeStorageGet("fishao_cookie_consent");
  if (consent !== "granted") {
    console.log("[FISHAO Analytics] Waiting for consent (status: " + consent + ")");
    return null;
  }
  if (!firebaseApp || !firebaseConfig || !firebaseConfig.measurementId) {
    console.warn("[FISHAO Analytics] Missing firebaseApp or measurementId");
    return null;
  }

  try {
    var analyticsModule = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-analytics.js");
    var supported = await analyticsModule.isSupported();
    if (!supported) {
      console.warn("[FISHAO Analytics] isSupported() returned false (cookies/IndexedDB may be blocked by browser or adblock)");
      return null;
    }

    analyticsModuleRef = analyticsModule;
    firebaseAnalytics = analyticsModule.getAnalytics(firebaseApp);

    analyticsModule.logEvent(firebaseAnalytics, "app_open");
    analyticsModule.logEvent(firebaseAnalytics, "page_view", {
      page_title: document.title,
      page_location: window.location.href
    });

    console.log("[FISHAO Analytics] Active & tracking:", firebaseConfig.measurementId);
    return firebaseAnalytics;
  } catch (err) {
    console.warn("[FISHAO Analytics] Failed to initialize:", err);
    return null;
  }
}

function logAnalyticsEvent(eventName, eventParams) {
  if (!firebaseAnalytics || !analyticsModuleRef) return;
  try {
    analyticsModuleRef.logEvent(firebaseAnalytics, eventName, eventParams || {});
  } catch (e) {
    console.debug("Analytics event failed:", e);
  }
}

function checkCookieConsentBanner() {
  var consent = safeStorageGet("fishao_cookie_consent");
  var banner = document.getElementById("cookieConsentBanner");
  if (!banner) return;

  if (!consent) {
    banner.style.display = "flex";
  } else {
    banner.style.display = "none";
  }
  if (typeof updateScrollTopButton === "function") updateScrollTopButton();
}

function acceptCookieConsent(fromPrivacyModal) {
  safeStorageSet("fishao_cookie_consent", "granted");
  var banner = document.getElementById("cookieConsentBanner");
  if (banner) banner.style.display = "none";
  if (typeof updateScrollTopButton === "function") updateScrollTopButton();

  if (firebaseApp) {
    initFirebaseAnalytics();
  }
  updatePrivacyConsentStatusUI();
  if (typeof showToast === "function") {
    showToast(t("cookies_accepted_toast"), "success");
  }
}

function declineCookieConsent(fromPrivacyModal) {
  safeStorageSet("fishao_cookie_consent", "denied");
  var banner = document.getElementById("cookieConsentBanner");
  if (banner) banner.style.display = "none";
  if (typeof updateScrollTopButton === "function") updateScrollTopButton();

  if (typeof firebaseConfig !== "undefined" && firebaseConfig && firebaseConfig.measurementId) {
    window["ga-disable-" + firebaseConfig.measurementId] = true;
  }
  if (analyticsModuleRef && firebaseAnalytics && typeof analyticsModuleRef.setAnalyticsCollectionEnabled === "function") {
    try {
      analyticsModuleRef.setAnalyticsCollectionEnabled(firebaseAnalytics, false);
    } catch (e) { }
  }

  firebaseAnalytics = null;
  clearAnalyticsCookies();
  updatePrivacyConsentStatusUI();
  if (typeof showToast === "function") {
    showToast(t("cookies_declined_toast"), "info");
  }
}

function clearAnalyticsCookies() {
  try {
    var cookies = document.cookie.split(";");
    for (var i = 0; i < cookies.length; i++) {
      var cookie = cookies[i].trim();
      var eqPos = cookie.indexOf("=");
      var name = eqPos > -1 ? cookie.substr(0, eqPos) : cookie;
      if (name.indexOf("_ga") === 0) {
        document.cookie = name + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=" + window.location.hostname;
        document.cookie = name + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/";
      }
    }
  } catch (e) {
    console.debug("Could not clear analytics cookies:", e);
  }
}

function updatePrivacyConsentStatusUI() {
  var badge = document.getElementById("privacyConsentStatusBadge");
  var btnAccept = document.getElementById("privacyBtnAccept");
  var btnDecline = document.getElementById("privacyBtnDecline");
  if (!badge) return;

  var consent = safeStorageGet("fishao_cookie_consent");
  if (consent === "granted") {
    badge.textContent = t("cookie_status_granted");
    badge.style.background = "rgba(16, 185, 129, 0.2)";
    badge.style.color = "#34d399";
    badge.style.border = "1px solid rgba(16, 185, 129, 0.4)";
    if (btnAccept) btnAccept.style.display = "none";
    if (btnDecline) btnDecline.style.display = "inline-flex";
  } else if (consent === "denied") {
    badge.textContent = t("cookie_status_denied");
    badge.style.background = "rgba(239, 68, 68, 0.15)";
    badge.style.color = "#f87171";
    badge.style.border = "1px solid rgba(239, 68, 68, 0.3)";
    if (btnAccept) btnAccept.style.display = "inline-flex";
    if (btnDecline) btnDecline.style.display = "none";
  } else {
    badge.textContent = t("cookie_status_undecided");
    badge.style.background = "rgba(148, 163, 184, 0.15)";
    badge.style.color = "#94a3b8";
    badge.style.border = "1px solid rgba(148, 163, 184, 0.3)";
    if (btnAccept) btnAccept.style.display = "inline-flex";
    if (btnDecline) btnDecline.style.display = "inline-flex";
  }
}

async function signIn() {
  if (!_firebaseInitPromise) {
    initFirebaseSync();
  }
  if (!auth && _firebaseInitPromise) {
    try {
      await _firebaseInitPromise;
    } catch (e) { }
  }
  if (!auth) {
    showAuthNotice(t('auth_need_config'));
    showToast(t('auth_need_config'), "error");
    return;
  }
  try {
    var authModule = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
    var provider = new authModule.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await authModule.signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      return;
    }
    console.error("Sign-in error:", err);
    if (err.code === 'auth/unauthorized-domain') {
      showToast(t('auth_unauth_domain', { domain: window.location.hostname }), "error");
    } else {
      showToast(t('auth_signin_failed', { msg: err.message }), "error");
    }
  }
}

async function signOut() {
  if (!auth) return;
  try {
    if (typeof flushPendingCaughtSync === "function") {
      try { await flushPendingCaughtSync(); } catch (e) { }
    }
    if (typeof flushPendingBasketSync === "function") {
      try { await flushPendingBasketSync(); } catch (e) { }
    }
    var authModule = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
    await authModule.signOut(auth);
  } catch (err) {
    console.error("Sign-out error:", err);
  }
}

function haveSameFishIdSet(currentSet, incomingArr) {
  if (!(currentSet instanceof Set)) return false;
  var nextSet = new Set(Array.isArray(incomingArr) ? incomingArr : []);
  if (currentSet.size !== nextSet.size) return false;
  var allMatch = true;
  nextSet.forEach(function (id) {
    if (!currentSet.has(id)) allMatch = false;
  });
  return allMatch;
}

async function loadUserProfile(user, hadCachedProfile, cachedClubId) {
  if (!db) return;
  try {
    var fsModule = await getFirestoreModule();
    var userDocRef = fsModule.doc(db, "users", user.uid);
    var privDocRef = fsModule.doc(db, "users", user.uid, "private", "settings");

    if (userUnsubscribe) {
      userUnsubscribe();
      userUnsubscribe = null;
    }
    if (userPrivateUnsubscribe) {
      userPrivateUnsubscribe();
      userPrivateUnsubscribe = null;
    }

    var handledFirstSnapshot = false;
    var handledServerLoginSync = false;
    var handledServerRemindersSync = false;
    var isBootstrappingNewUser = false;
    var userDocExists = false;
    var lastAppliedProfileMetaSig = "";
    var activeBoundClubId = cachedClubId || "";
    var profileLoadErrorNotified = false;
    var notifyProfileLoadFailed = function (err) {
      if (profileLoadErrorNotified) return;
      if (!currentUser || currentUser.uid !== user.uid) return;
      if (typeof isFirestoreAvailabilityError === "function" && isFirestoreAvailabilityError(err)) return;
      profileLoadErrorNotified = true;
      if (typeof showToast === "function") {
        showToast(t('auth_profile_load_failed'), "error");
      }
    };

    var buildProfileMetaSig = function (prof, friendsArr) {
      if (!prof) return "";
      try {
        return JSON.stringify({
          displayName: prof.displayName || "",
          avatarUrl: prof.avatarUrl || "",
          preferredLang: prof.preferredLang || "",
          playerLevel: typeof normalizePlayerLevel === "function" ? normalizePlayerLevel(prof.playerLevel) : null,
          role: prof.role || "member",
          toolsAccess: prof.toolsAccess === true,
          badges: Array.isArray(prof.badges) ? prof.badges : [],
          clubId: prof.clubId || "",
          friendUids: Array.isArray(friendsArr) ? friendsArr : []
        });
      } catch (e) {
        return "";
      }
    };

    if (hadCachedProfile && userProfile) {
      lastAppliedProfileMetaSig = buildProfileMetaSig(userProfile, userProfile.friendUids || []);
    }

    userPrivateUnsubscribe = fsModule.onSnapshot(privDocRef, async function (privSnap) {
      var privData = privSnap.exists() ? (privSnap.data() || {}) : {};
      var isFromCache = !!(privSnap.metadata && privSnap.metadata.fromCache);
      var hasPendingWrites = !!(privSnap.metadata && privSnap.metadata.hasPendingWrites);
      var privChanged = false;

      if (Array.isArray(privData.friendUids)) {
        friendUids = new Set(privData.friendUids);
        if (userProfile) userProfile.friendUids = privData.friendUids;
        privChanged = true;
      }
      if (typeof syncRemindersFromProfile === "function") {
        if (Array.isArray(privData.reminders)) {
          var shouldCheckRemindersStartup = !isFromCache && !handledServerRemindersSync;
          if (!isFromCache) handledServerRemindersSync = true;
          syncRemindersFromProfile({ reminders: privData.reminders }, {
            checkStartup: shouldCheckRemindersStartup
          });
        } else if (!isFromCache && !handledServerRemindersSync && !isBootstrappingNewUser) {
          handledServerRemindersSync = true;
          syncRemindersFromProfile(privData, { checkStartup: true });
        }
      }
      if (typeof syncGuideLevelsFromProfile === "function") {
        syncGuideLevelsFromProfile(privData, isFromCache || hasPendingWrites);
      }
      if (typeof syncBasketFromProfile === "function") {
        syncBasketFromProfile(privData);
      }
      if (typeof syncOwnedCollectionsFromProfile === "function") {
        syncOwnedCollectionsFromProfile(privData);
      }
      if (typeof syncLuckyRaftFromProfile === "function") {
        syncLuckyRaftFromProfile(privData);
      }
      if (typeof syncToolsAccessFromProfile === "function") {
        syncToolsAccessFromProfile(privData, isFromCache, hasPendingWrites);
      }

      if (!isFromCache && !privSnap.exists() && !isBootstrappingNewUser && handledFirstSnapshot && userDocExists && userProfile) {
        try {
          await fsModule.setDoc(privDocRef, {
            friendUids: Array.from(friendUids || []),
            reminders: (typeof userReminders !== "undefined" && Array.isArray(userReminders)) ? userReminders : [],
            lastLogin: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }, { merge: true });
        } catch (privCreateErr) {
          console.warn("Failed creating private settings doc:", privCreateErr);
        }
      }

      if (userProfile && !hasPendingWrites) {
        saveProfileToCache(user.uid, userProfile, privData);
      }
      if (privChanged && typeof currentView !== "undefined" && currentView === "players" && typeof renderPlayersList === "function") {
        renderPlayersList();
      }
    }, function (privErr) {
      console.warn("Private settings snapshot warning:", privErr);
    });

    userUnsubscribe = fsModule.onSnapshot(userDocRef, async function (snap) {
      var isFromCache = !!(snap.metadata && snap.metadata.fromCache);

      // Never treat a missing cache snapshot (e.g. offline/mobile wake-up) as a brand-new user;
      // wait for a confirmed server snapshot before deciding whether the profile exists.
      if (!snap.exists() && isFromCache) {
        return;
      }

      if (!snap.exists() && isBootstrappingNewUser) {
        return;
      }

      var isFirst = !handledFirstSnapshot;
      var isNewUser = !snap.exists();
      var oldClubId = userProfile ? userProfile.clubId : activeBoundClubId;

      if (snap.exists()) {
        handledFirstSnapshot = true;
        userDocExists = true;
        var rawData = snap.data() || {};
        userProfile = rawData;

        // Throttle lastLogin write (onto private settings) to once every 15 minutes
        if (!isFromCache && !handledServerLoginSync) {
          handledServerLoginSync = true;
          var loginSyncKey = 'fishao_last_login_sync_' + user.uid;
          var lastSync = parseInt(safeStorageGet(loginSyncKey) || '0', 10);
          if (!lastSync || (Date.now() - lastSync) > 15 * 60 * 1000) {
            safeStorageSet(loginSyncKey, String(Date.now()));
            savePrivateUserSettings({ lastLogin: new Date().toISOString() }).catch(function () { });
          }
        }
      } else {
        // Privacy / GDPR: zero PII on public profile (NO email, NO avatar photo from OAuth).
        // Use a server-side transaction so an existing profile can NEVER be overwritten.
        isBootstrappingNewUser = true;
        try {
          var txOutcome = await fsModule.runTransaction(db, async function (tx) {
            var serverSnap = await tx.get(userDocRef);
            if (serverSnap.exists()) {
              return { created: false, data: serverSnap.data() || {} };
            }
            var defaultNick = t('user_default_player') + " #" + Math.floor(1000 + Math.random() * 9000);
            var newProfile = {
              displayName: defaultNick,
              role: "member",
              clubId: "",
              clubName: "",
              caughtFishIds: Array.from(caughtFishIds),
              shinyFishIds: Array.from(shinyFishIds),
              backyardFishIds: Array.from(backyardFishIds),
              createdAt: new Date().toISOString()
            };
            tx.set(userDocRef, newProfile);
            return { created: true, data: newProfile };
          });

          if (!currentUser || currentUser.uid !== user.uid) {
            return;
          }

          handledFirstSnapshot = true;
          handledServerLoginSync = true;
          userDocExists = true;
          isNewUser = txOutcome.created;
          userProfile = txOutcome.data;

          if (txOutcome.created) {
            try {
              await fsModule.setDoc(privDocRef, {
                friendUids: Array.from(friendUids || []),
                reminders: (typeof userReminders !== 'undefined' && Array.isArray(userReminders)) ? userReminders : [],
                lastLogin: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              }, { merge: true });
            } catch (privInitErr) {
              console.warn("Failed initializing private settings doc:", privInitErr);
            }
          }
        } catch (bootstrapErr) {
          console.warn("User profile bootstrap skipped/failed:", bootstrapErr);
          notifyProfileLoadFailed(bootstrapErr);
          return;
        } finally {
          isBootstrappingNewUser = false;
        }
      }

      isAdmin = (userProfile.role === "admin");
      var caughtSyncPending = (typeof hasPendingCaughtSync === "function" && hasPendingCaughtSync());
      var backyardSyncPending = (typeof hasPendingBackyardSync === "function" && hasPendingBackyardSync());
      var caughtChanged = false;
      var shinyChanged = false;
      var backyardChanged = false;

      if (caughtSyncPending) {
        userProfile.caughtFishIds = Array.from(caughtFishIds);
        userProfile.shinyFishIds = Array.from(shinyFishIds);
      } else {
        if (userProfile.caughtFishIds && Array.isArray(userProfile.caughtFishIds)) {
          if (!haveSameFishIdSet(caughtFishIds, userProfile.caughtFishIds)) {
            caughtFishIds = new Set(userProfile.caughtFishIds);
            caughtChanged = true;
          }
        }
        var incomingShinyArr = Array.isArray(userProfile.shinyFishIds) ? userProfile.shinyFishIds : [];
        if (!haveSameFishIdSet(shinyFishIds, incomingShinyArr)) {
          shinyFishIds = new Set(incomingShinyArr);
          shinyChanged = true;
        }
      }

      if (backyardSyncPending) {
        userProfile.backyardFishIds = Array.from(backyardFishIds);
      } else if (userProfile.backyardFishIds && Array.isArray(userProfile.backyardFishIds)) {
        if (!haveSameFishIdSet(backyardFishIds, userProfile.backyardFishIds)) {
          backyardFishIds = new Set(userProfile.backyardFishIds);
          backyardChanged = true;
          if (typeof clearBaitRecCache === "function") clearBaitRecCache();
          if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
        }
      }

      saveProfileToCache(user.uid, userProfile);
      if (typeof scheduleSyncOwnPlayersDirectory === "function" && userDocExists) {
        scheduleSyncOwnPlayersDirectory(user.uid, userProfile, isNewUser);
      }
      if (userDocExists && typeof allPlayersList !== "undefined" && Array.isArray(allPlayersList) &&
          typeof buildDirectoryPlayerEntry === "function" && typeof directoryEntryToPlayerRow === "function" &&
          (allPlayersList.length > 0 || (typeof lastPlayersFetchTime !== "undefined" && lastPlayersFetchTime > 0) ||
            (typeof currentView !== "undefined" && currentView === "players" &&
              (typeof _playersLoadPromise === "undefined" || !_playersLoadPromise)))) {
        var ownIdx = allPlayersList.findIndex(function (p) { return p && p.uid === user.uid; });
        var ownRow = directoryEntryToPlayerRow(user.uid, buildDirectoryPlayerEntry(userProfile));
        if (ownIdx !== -1) {
          allPlayersList[ownIdx] = ownRow;
        } else {
          allPlayersList.push(ownRow);
        }
        if (typeof savePlayersSessionCache === "function" && typeof lastPlayersFetchTime !== "undefined" && lastPlayersFetchTime > 0) {
          savePlayersSessionCache(lastPlayersFetchTime);
        }
        if (typeof currentView !== "undefined" && currentView === "players" && typeof renderPlayersList === "function") {
          renderPlayersList();
        }
      }

      if (userProfile.clubId) {
        if (userProfile.clubId !== activeBoundClubId) {
          activeBoundClubId = userProfile.clubId;
          bindClubListener(userProfile.clubId);
        }
      } else if (activeBoundClubId || oldClubId) {
        activeBoundClubId = "";
        unbindClubListener();
      }

      var nextMetaSig = buildProfileMetaSig(userProfile, Array.from(friendUids || []));
      var metaChanged = (!nextMetaSig || nextMetaSig !== lastAppliedProfileMetaSig);
      var collectionsChanged = caughtChanged || shinyChanged || backyardChanged;

      if (metaChanged || collectionsChanged) {
        lastAppliedProfileMetaSig = nextMetaSig;
        scheduleViewRefresh({ auth: true, stats: true, filters: true });
      }
      if (window._pendingClubViewRoute) {
        window._pendingClubViewRoute = false;
        if (currentClubId && typeof switchView === "function") {
          switchView("club", true);
        }
      }

      if (isFirst) {
        // Automatically prompt new users to set their custom nickname and avatar
        var nickStorageKey = 'fishao_nick_prompted_' + user.uid;
        var hasDefaultNick = userProfile && userProfile.displayName && (
          userProfile.displayName.startsWith(t('user_default_player')) ||
          userProfile.displayName.startsWith("Rybář #") ||
          userProfile.displayName.startsWith("Angler #") ||
          userProfile.displayName.startsWith("Gracz #") ||
          userProfile.displayName.startsWith("Wędkarz #") ||
          userProfile.displayName.startsWith("Player #")
        );
        if (isNewUser || (hasDefaultNick && safeStorageGet(nickStorageKey) !== '1')) {
          safeStorageSet(nickStorageKey, '1');
          setTimeout(function () {
            openProfileModal();
            var nickInput = document.getElementById("inputProfileNickname");
            if (nickInput) {
              nickInput.focus();
              nickInput.select();
            }
            showToast(t('auth_welcome_new_user'), 'info');
          }, 450);
        }
      }
    }, function (err) {
      console.warn("User profile snapshot warning:", err);
      notifyProfileLoadFailed(err);
    });

  } catch (err) {
    console.error("Failed to load profile:", err);
    if (typeof showToast === "function" && currentUser && currentUser.uid === user.uid) {
      showToast(t('auth_profile_load_failed'), "error");
    }
  }
}

function updateAuthUI() {
  if (typeof onToolsProfileChanged === "function") {
    onToolsProfileChanged();
  }
  var benModalEl = document.getElementById("benModalOverlay");
  if (benModalEl && benModalEl.classList.contains("active") && typeof renderBenModal === "function") {
    renderBenModal();
  }
  var tabClub = document.getElementById("tabClub");
  var subNavClub = document.getElementById("subNavClub");
  var isInClub = !!(currentUser && currentClubId);
  if (tabClub) {
    var wantClubDisplay = isInClub ? "" : "none";
    if (tabClub.style.display !== wantClubDisplay) tabClub.style.display = wantClubDisplay;
  }
  if (subNavClub) {
    var wantSubNavDisplay = (isInClub && (currentView === "club_manage" || currentView === "club")) ? "flex" : "none";
    if (subNavClub.style.display !== wantSubNavDisplay) subNavClub.style.display = wantSubNavDisplay;
  }
  if (!isInClub && currentView === "club") {
    switchView("all");
  }

  var signInBtn = document.getElementById("signInBtn");
  var userInfoBar = document.getElementById("userInfoBar");
  var adminBadge = document.getElementById("adminBadge");

  var gateClub = document.getElementById("gateClubManage");
  var manageContent = document.getElementById("manageClubContent");

  updateNavClubBadge();

  var collBannerAuth = document.getElementById("collBannerAuth");
  var collBannerGuest = document.getElementById("collBannerGuest");
  if (collBannerAuth && collBannerGuest) {
    var wantAuthDisp = currentUser ? "flex" : "none";
    var wantGuestDisp = currentUser ? "none" : "flex";
    if (collBannerAuth.style.display !== wantAuthDisp) collBannerAuth.style.display = wantAuthDisp;
    if (collBannerGuest.style.display !== wantGuestDisp) collBannerGuest.style.display = wantGuestDisp;
  }

  var lrBannerAuth = document.getElementById("luckyRaftBannerAuth");
  var lrBannerGuest = document.getElementById("luckyRaftBannerGuest");
  if (lrBannerAuth && lrBannerGuest) {
    var wantLrAuth = currentUser ? "flex" : "none";
    var wantLrGuest = currentUser ? "none" : "flex";
    if (lrBannerAuth.style.display !== wantLrAuth) lrBannerAuth.style.display = wantLrAuth;
    if (lrBannerGuest.style.display !== wantLrGuest) lrBannerGuest.style.display = wantLrGuest;
  }
  if (typeof updateLuckyRaftStats === "function") {
    updateLuckyRaftStats();
  }

  var btnOnlyCaught = document.getElementById("btnOnlyCaught");
  if (btnOnlyCaught) {
    var wantCaughtBtnDisp = (currentUser && currentView !== "moray" && currentView !== "lucky_raft") ? "" : "none";
    if (btnOnlyCaught.style.display !== wantCaughtBtnDisp) {
      btnOnlyCaught.style.display = wantCaughtBtnDisp;
    }
    if (!currentUser) {
      filterOnlyCaught = false;
      btnOnlyCaught.classList.remove("active");
    }
  }

  if (typeof updateBasketUI === "function") {
    updateBasketUI();
  }
  if (typeof updatePlayerLevelFilterBtn === "function") {
    updatePlayerLevelFilterBtn();
  }

  var gatePlayers = document.getElementById("gatePlayers");
  var playersContent = document.getElementById("playersContent");
  if (gatePlayers && playersContent) {
    var wantGateDisp = currentUser ? "none" : "block";
    var wantPlayersDisp = currentUser ? "block" : "none";
    if (gatePlayers.style.display !== wantGateDisp) gatePlayers.style.display = wantGateDisp;
    if (playersContent.style.display !== wantPlayersDisp) playersContent.style.display = wantPlayersDisp;
  }

  if (typeof updateChatHeaderBadge === "function") {
    updateChatHeaderBadge();
  }
  if (typeof syncAdminReportsWatcher === "function") {
    syncAdminReportsWatcher();
  }

  if (!isFirebaseConfigured) {
    if (signInBtn) signInBtn.style.display = "none";
    if (userInfoBar) userInfoBar.style.display = "none";
    if (adminBadge) adminBadge.style.display = "none";
    if (collBannerAuth) collBannerAuth.style.display = "none";
    if (collBannerGuest) collBannerGuest.style.display = "none";
    if (btnOnlyCaught) btnOnlyCaught.style.display = "none";
    var specialScopeOffline = document.getElementById("specialScopeWrap");
    if (specialScopeOffline) specialScopeOffline.style.display = "none";
    var btnPlayerLevelOffline = document.getElementById("btnPlayerLevel");
    if (btnPlayerLevelOffline) btnPlayerLevelOffline.style.display = "none";
    return;
  }

  if (currentUser) {
    if (signInBtn) signInBtn.style.display = "none";
    if (userInfoBar) userInfoBar.style.display = "inline-flex";

    var nameEl = document.getElementById("userName");
    if (nameEl) nameEl.innerText = (userProfile && userProfile.displayName) ? userProfile.displayName : t('user_default_player');

    var userLangFlagEl = document.getElementById("userLangFlag");
    if (userLangFlagEl) {
      userLangFlagEl.innerHTML = renderPlayerLangFlag(getPlayerLang(userProfile));
    }

    var avatarImg = document.getElementById("userAvatarImg");
    var avatarBadge = document.getElementById("userAvatarBadge");
    var uAv = (userProfile && userProfile.avatarUrl) ? userProfile.avatarUrl : "";
    if (isValidHttpsUrl(uAv)) {
      if (avatarImg) {
        avatarImg.src = uAv;
        avatarImg.style.display = "block";
      }
      if (avatarBadge) avatarBadge.style.display = "none";
    } else {
      if (avatarImg) {
        avatarImg.removeAttribute("src");
        avatarImg.style.display = "none";
      }
      if (avatarBadge) {
        avatarBadge.innerText = /^https?:\/\//i.test(uAv) ? "🎣" : (uAv || "🎣");
        avatarBadge.style.display = "flex";
      }
    }

    if (adminBadge) adminBadge.style.display = isAdmin ? "inline-block" : "none";
    var exportBtn = document.getElementById("btnExportPrices");
    if (exportBtn) exportBtn.style.display = isAdmin ? "inline-block" : "none";

    // Admin-only action column/buttons inside fish modal
    if (typeof syncManualImportVisibility === "function") syncManualImportVisibility();
    if (selectedModalFishId && typeof renderModalHistory === "function") {
      renderModalHistory(selectedModalFishId);
    }

    if (currentView === "club_manage") {
      if (gateClub) gateClub.style.display = "none";
      if (manageContent) manageContent.style.display = "block";
      var noClubSt = document.getElementById("clubNoClubState");
      var activeSt = document.getElementById("clubActiveState");
      if (currentClubId) {
        if (noClubSt) noClubSt.style.display = "none";
        if (activeSt) activeSt.style.display = "block";
        var acName = document.getElementById("activeClubName");
        if (acName) acName.innerText = currentClubName || "Klub";
        var acMemb = document.getElementById("activeClubMembers");
        if (acMemb) acMemb.innerText = '👥 ' + formatClubMemberCount(currentClubMemberCount);
        var acPtsDisplay = document.getElementById("activeClubPtsDisplay");
        if (acPtsDisplay) acPtsDisplay.innerText = currentClubPoints.toLocaleString(getLocale());
        var ptsManage = document.getElementById("clubPointsManageInput");
        if (ptsManage) ptsManage.value = currentClubPoints;
      } else {
        if (activeSt) activeSt.style.display = "none";
        if (noClubSt) noClubSt.style.display = "block";
        var resEl = document.getElementById("clubSearchResults");
        if (resEl && !resEl.children.length) {
          searchClubs("");
        }
      }
    } else if (currentView === "players") {
      var bPlayersOn = document.getElementById("bannerPlayers");
      var gatePlayersOn = document.getElementById("gatePlayers");
      var playersContentOn = document.getElementById("playersContent");
      if (bPlayersOn) bPlayersOn.style.display = "flex";
      if (gatePlayersOn) gatePlayersOn.style.display = "none";
      if (playersContentOn) playersContentOn.style.display = "block";
      if (typeof loadAllPlayers === "function" &&
          (allPlayersList.length === 0 || (Date.now() - lastPlayersFetchTime >= PLAYERS_CACHE_TTL_MS))) {
        loadAllPlayers(false);
      }
    }
  } else {
    if (signInBtn) signInBtn.style.display = "inline-flex";
    if (userInfoBar) userInfoBar.style.display = "none";
    if (adminBadge) adminBadge.style.display = "none";
    var exportBtnOff = document.getElementById("btnExportPrices");
    if (exportBtnOff) exportBtnOff.style.display = "none";

    collectionFilterMode = "all";
    var collAll = document.getElementById("collFilterAll");
    var collCaught = document.getElementById("collFilterCaught");
    var collMissing = document.getElementById("collFilterMissing");
    var collMissingShiny = document.getElementById("collFilterMissingShiny");
    if (collAll) collAll.classList.add("active");
    if (collCaught) collCaught.classList.remove("active");
    if (collMissing) collMissing.classList.remove("active");
    if (collMissingShiny) collMissingShiny.classList.remove("active");

    if (currentView === "club_manage") {
      if (gateClub) gateClub.style.display = "block";
      if (manageContent) manageContent.style.display = "none";
    } else if (currentView === "players") {
      var bPlayersOff = document.getElementById("bannerPlayers");
      var gatePlayersOff = document.getElementById("gatePlayers");
      var playersContentOff = document.getElementById("playersContent");
      if (bPlayersOff) bPlayersOff.style.display = "none";
      if (gatePlayersOff) gatePlayersOff.style.display = "block";
      if (playersContentOff) playersContentOff.style.display = "none";
    }
  }

  if (typeof onFeedbackAuthChanged === "function") {
    onFeedbackAuthChanged();
  }

  if ((currentView === "guide_tree" || currentView === "guide_line" || currentView === "guide_shop" || currentView === "guide_decorations" || currentView === "guide_breeding" || currentView === "guide_fossils") && typeof renderGuideView === "function") {
    renderGuideView(
      currentView === "guide_line" ? "line"
        : (currentView === "guide_shop" ? "shop"
          : (currentView === "guide_decorations" ? "decorations"
            : (currentView === "guide_breeding" ? "breeding"
              : (currentView === "guide_fossils" ? "fossils" : "tree"))))
    );
  }
}

var _profileCountryDropdownOpen = false;
var _profileCountryQuery = "";

function isProfileCountryDropdownOpen() {
  return _profileCountryDropdownOpen === true;
}

function closeProfileCountryDropdown() {
  _profileCountryDropdownOpen = false;
  var menu = document.getElementById("profileCountryMenu");
  var trigger = document.getElementById("profileCountryTrigger");
  if (menu) menu.style.display = "none";
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function renderProfileCountryList(query) {
  var listEl = document.getElementById("profileCountryList");
  if (!listEl) return;

  var q = typeof query === "string" ? query : _profileCountryQuery;
  var normQ = (typeof normStr === "function") ? normStr(q.trim()) : q.trim().toLowerCase();
  var entries = (typeof getAllCountryEntries === "function") ? getAllCountryEntries() : [];
  var noneLabel = t('profile_lang_none');
  var normNone = (typeof normStr === "function") ? normStr(noneLabel) : noneLabel.toLowerCase();

  var html = [];
  if (!normQ || normNone.indexOf(normQ) !== -1) {
    var noneActive = !selectedProfileLang;
    html.push(
      '<button type="button" class="profile-country-option profile-country-option-none' + (noneActive ? ' active' : '') + '" ' +
      'role="option" aria-selected="' + (noneActive ? 'true' : 'false') + '" data-country="" ' +
      'onclick="window.fishaoApp.selectPreferredLang(\'\')">' +
      '<span class="profile-country-none-icon" aria-hidden="true">🚫</span>' +
      '<span class="profile-country-name">' + escapeHtml(noneLabel) + '</span>' +
      '</button>'
    );
  }

  var matched = 0;
  for (var i = 0; i < entries.length; i++) {
    var item = entries[i];
    if (normQ && item.searchKey.indexOf(normQ) === -1) continue;
    matched++;
    var isActive = selectedProfileLang === item.code;
    var flagHtml = renderPlayerLangFlag(item.code);
    html.push(
      '<button type="button" class="profile-country-option' + (isActive ? ' active' : '') + '" ' +
      'role="option" aria-selected="' + (isActive ? 'true' : 'false') + '" data-country="' + item.code + '" ' +
      'onclick="window.fishaoApp.selectPreferredLang(\'' + item.code + '\')">' +
      flagHtml +
      '<span class="profile-country-name">' + escapeHtml(item.label) + '</span>' +
      '<span class="profile-country-code">' + item.code + '</span>' +
      '</button>'
    );
  }

  if (!html.length || (normQ && matched === 0 && html.length === 0)) {
    html.push('<div class="profile-country-empty">' + escapeHtml(t('profile_country_empty')) + '</div>');
  }

  listEl.innerHTML = html.join('');
}

function toggleProfileCountryDropdown(forceState) {
  var nextOpen = (typeof forceState === "boolean") ? forceState : !_profileCountryDropdownOpen;
  if (!nextOpen) {
    closeProfileCountryDropdown();
    return;
  }
  _profileCountryDropdownOpen = true;
  _profileCountryQuery = "";
  var menu = document.getElementById("profileCountryMenu");
  var trigger = document.getElementById("profileCountryTrigger");
  var searchInput = document.getElementById("profileCountrySearch");
  if (searchInput) searchInput.value = "";
  renderProfileCountryList("");
  if (menu) menu.style.display = "block";
  if (trigger) trigger.setAttribute("aria-expanded", "true");
  if (searchInput) {
    setTimeout(function () { searchInput.focus(); }, 10);
  }
  var listEl = document.getElementById("profileCountryList");
  if (listEl) {
    var activeOpt = listEl.querySelector(".profile-country-option.active");
    if (activeOpt && typeof activeOpt.scrollIntoView === "function") {
      activeOpt.scrollIntoView({ block: "nearest" });
    } else {
      listEl.scrollTop = 0;
    }
  }
}

function onProfileCountrySearchInput(val) {
  _profileCountryQuery = String(val || "");
  renderProfileCountryList(_profileCountryQuery);
}

function onProfileCountrySearchKeyDown(e) {
  if (!e) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeProfileCountryDropdown();
    var trigger = document.getElementById("profileCountryTrigger");
    if (trigger) trigger.focus();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    var listEl = document.getElementById("profileCountryList");
    if (!listEl) return;
    var firstOpt = listEl.querySelector(".profile-country-option");
    if (firstOpt) {
      selectPreferredLang(firstOpt.getAttribute("data-country") || "");
    }
    return;
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    var listEl2 = document.getElementById("profileCountryList");
    if (!listEl2) return;
    var opts = listEl2.querySelectorAll(".profile-country-option");
    if (!opts.length) return;
    var target = (e.key === "ArrowDown") ? opts[0] : opts[opts.length - 1];
    if (target) target.focus();
  }
}

function syncProfileLangPicker() {
  var valEl = document.getElementById("profileCountryTriggerValue");
  if (valEl) {
    if (selectedProfileLang) {
      var label = getPlayerLangLabel(selectedProfileLang);
      valEl.innerHTML = renderPlayerLangFlag(selectedProfileLang) +
        '<span class="profile-country-trigger-label">' + escapeHtml(label) + '</span>' +
        '<span class="profile-country-code">' + escapeHtml(selectedProfileLang) + '</span>';
    } else {
      valEl.innerHTML = '<span class="profile-country-none-icon" aria-hidden="true">🚫</span>' +
        '<span class="profile-country-trigger-label profile-country-trigger-placeholder">' +
        escapeHtml(t('profile_lang_none')) + '</span>';
    }
  }
  if (_profileCountryDropdownOpen) {
    renderProfileCountryList(_profileCountryQuery);
  }
}

var _profileAutoSaveTimers = {};
var _profileAutoSaveStatusTimer = null;
var _activeProfileTab = "general";

function setProfileFieldError(elId, msg) {
  var el = document.getElementById(elId);
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.style.display = "block";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function setProfileAutoSaveStatus(state, customMsg) {
  var el = document.getElementById("profileAutoSaveStatus");
  if (!el) return;
  if (_profileAutoSaveStatusTimer) {
    clearTimeout(_profileAutoSaveStatusTimer);
    _profileAutoSaveStatusTimer = null;
  }
  el.classList.remove("is-saving", "is-saved", "is-error");
  if (!state || state === "idle") {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  if (state === "saving") {
    el.classList.add("is-saving");
    el.textContent = customMsg || t('profile_autosave_saving');
    el.style.display = "inline-flex";
  } else if (state === "saved") {
    el.classList.add("is-saved");
    el.textContent = "✓ " + (customMsg || t('profile_autosave_saved'));
    el.style.display = "inline-flex";
    _profileAutoSaveStatusTimer = setTimeout(function () {
      setProfileAutoSaveStatus("idle");
    }, 2400);
  } else if (state === "error") {
    el.classList.add("is-error");
    el.textContent = customMsg || t('profile_autosave_error');
    el.style.display = "inline-flex";
  }
}

function switchProfileTab(tabName) {
  var validTabs = ["general", "backyard", "account"];
  var target = validTabs.indexOf(tabName) !== -1 ? tabName : "general";
  _activeProfileTab = target;
  if (target !== "general") closeProfileCountryDropdown();

  var btnMap = {
    general: "profileTabBtnGeneral",
    backyard: "profileTabBtnBackyard",
    account: "profileTabBtnAccount"
  };
  var panelMap = {
    general: "profileTabGeneral",
    backyard: "profileTabBackyard",
    account: "profileTabAccount"
  };

  validTabs.forEach(function (k) {
    var btn = document.getElementById(btnMap[k]);
    var panel = document.getElementById(panelMap[k]);
    var isActive = (k === target);
    if (btn) {
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
      if (isActive && typeof btn.scrollIntoView === "function") {
        try { btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }); } catch (e) { }
      }
    }
    if (panel) {
      panel.classList.toggle("is-active", isActive);
    }
  });

  if (target === "account" && userProfile && userProfile.role === "admin" && typeof loadAdminChatReports === "function") {
    loadAdminChatReports();
  }
}

/**
 * Persists a strictly allowlisted subset of profile fields to Firestore & local caches (Issue #12).
 * Allowed patch keys: displayName, avatarUrl, preferredLang, playerLevel.
 */
async function persistProfilePatch(patch, opts) {
  if (!patch || !currentUser) return false;
  var options = opts || {};
  var hasNick = Object.prototype.hasOwnProperty.call(patch, "displayName");
  var hasAvatar = Object.prototype.hasOwnProperty.call(patch, "avatarUrl");
  var hasLang = Object.prototype.hasOwnProperty.call(patch, "preferredLang");
  var hasLevel = Object.prototype.hasOwnProperty.call(patch, "playerLevel");
  if (!hasNick && !hasAvatar && !hasLang && !hasLevel) return false;

  // Skip no-op writes if values already match userProfile
  if (userProfile) {
    var changed = false;
    if (hasNick && (userProfile.displayName || "") !== patch.displayName) changed = true;
    if (hasAvatar && (userProfile.avatarUrl || "🎣") !== patch.avatarUrl) changed = true;
    if (hasLang && normalizePlayerLang(userProfile.preferredLang) !== normalizePlayerLang(patch.preferredLang)) changed = true;
    if (hasLevel) {
      var curLvl = typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null;
      if (curLvl !== patch.playerLevel) changed = true;
    }
    if (!changed) return true;
  }

  setProfileAutoSaveStatus("saving");
  try {
    if (db) {
      var fsModule = await getFirestoreModule();
      var userDocRef = fsModule.doc(db, "users", currentUser.uid);
      var fsUpdate = {};
      if (hasNick) fsUpdate.displayName = patch.displayName;
      if (hasAvatar) fsUpdate.avatarUrl = patch.avatarUrl;
      if (hasLang) {
        var normL = normalizePlayerLang(patch.preferredLang);
        fsUpdate.preferredLang = normL ? normL : fsModule.deleteField();
      }
      if (hasLevel) {
        fsUpdate.playerLevel = (patch.playerLevel !== null && patch.playerLevel !== undefined)
          ? patch.playerLevel
          : fsModule.deleteField();
      }
      await fsModule.updateDoc(userDocRef, fsUpdate);

      if (currentClubId && (hasNick || hasAvatar || hasLang)) {
        try {
          var clubDocRef = fsModule.doc(db, "clubs", currentClubId);
          var memUp = {};
          if (hasNick) memUp["members." + currentUser.uid + ".displayName"] = patch.displayName;
          if (hasAvatar) memUp["members." + currentUser.uid + ".avatarUrl"] = patch.avatarUrl;
          if (hasLang) {
            var clubLang = normalizePlayerLang(patch.preferredLang);
            memUp["members." + currentUser.uid + ".preferredLang"] = clubLang ? clubLang : fsModule.deleteField();
          }
          await fsModule.updateDoc(clubDocRef, memUp);
        } catch (clubErr) {
          console.warn("Could not sync member profile to club doc:", clubErr);
        }
      }
    }

    var finalLang = hasLang ? normalizePlayerLang(patch.preferredLang) : normalizePlayerLang(userProfile && userProfile.preferredLang);
    var finalLevel = hasLevel ? patch.playerLevel : (typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null);

    if (userProfile) {
      if (hasNick) userProfile.displayName = patch.displayName;
      if (hasAvatar) userProfile.avatarUrl = patch.avatarUrl;
      if (hasLang) {
        if (finalLang) userProfile.preferredLang = finalLang;
        else delete userProfile.preferredLang;
      }
      if (hasLevel) {
        if (finalLevel !== null && finalLevel !== undefined) userProfile.playerLevel = finalLevel;
        else delete userProfile.playerLevel;
      }
      saveProfileToCache(currentUser.uid, userProfile);
    }

    if (typeof allPlayersList !== "undefined" && Array.isArray(allPlayersList)) {
      var meEntry = allPlayersList.find(function (p) { return p.uid === currentUser.uid; });
      if (meEntry) {
        if (hasNick) meEntry.displayName = patch.displayName;
        if (hasAvatar) meEntry.avatarUrl = patch.avatarUrl;
        if (hasLang) {
          if (finalLang) meEntry.preferredLang = finalLang;
          else delete meEntry.preferredLang;
        }
        if (hasLevel) {
          if (finalLevel !== null && finalLevel !== undefined) meEntry.playerLevel = finalLevel;
          else delete meEntry.playerLevel;
        }
        if (currentView === "players" && typeof renderPlayersList === "function") {
          renderPlayersList();
        }
      }
    }

    if (typeof updateUserInBackyardOwnersCache === "function") {
      updateUserInBackyardOwnersCache(currentUser.uid, {
        displayName: userProfile ? userProfile.displayName : "",
        avatarUrl: userProfile ? userProfile.avatarUrl : "🎣",
        preferredLang: finalLang || "",
        playerLevel: finalLevel
      });
    }

    if (hasNick) {
      safeStorageSet('fishao_nick_prompted_' + currentUser.uid, '1');
    }

    updateAuthUI();

    if (typeof onToolsProfileChanged === "function") {
      onToolsProfileChanged();
    }

    if (hasLevel) {
      var postAction = _pendingPostLevelAction;
      if (finalLevel !== null && postAction) {
        _pendingPostLevelAction = null;
        if (postAction === "fishdex" && typeof applyPlayerLevelFilter === "function") {
          applyPlayerLevelFilter(true);
        } else if (postAction === "locations" && typeof setLocUnlockedOnly === "function") {
          setLocUnlockedOnly(true);
        }
      } else if (typeof filterPlayerLevelActive !== "undefined" && filterPlayerLevelActive && typeof applyPlayerLevelFilter === "function") {
        applyPlayerLevelFilter(finalLevel !== null);
      }
      if (currentView === "locations" && typeof renderLocationsView === "function") {
        renderLocationsView();
      }
    }

    setProfileAutoSaveStatus("saved");
    if (options.toastSuccess) {
      showToast(t('profile_saved_success'), "success");
    }
    return true;
  } catch (err) {
    console.error("Failed to auto-save profile:", err);
    setProfileAutoSaveStatus("error");
    showToast(t('err_save') + err.message, "error");
    return false;
  }
}

function scheduleProfileFieldAutoSave(fieldKey, delayMs) {
  if (_profileAutoSaveTimers[fieldKey]) {
    clearTimeout(_profileAutoSaveTimers[fieldKey]);
    _profileAutoSaveTimers[fieldKey] = null;
  }
  _profileAutoSaveTimers[fieldKey] = setTimeout(function () {
    _profileAutoSaveTimers[fieldKey] = null;
    flushProfileFieldSave(fieldKey, { silentInvalid: true });
  }, typeof delayMs === "number" ? delayMs : 700);
}

function flushProfileFieldSave(fieldKey, opts) {
  var silentInvalid = !!(opts && opts.silentInvalid);
  if (_profileAutoSaveTimers[fieldKey]) {
    clearTimeout(_profileAutoSaveTimers[fieldKey]);
    _profileAutoSaveTimers[fieldKey] = null;
  }
  if (!currentUser) return Promise.resolve(false);

  if (fieldKey === "displayName") {
    var nickInput = document.getElementById("inputProfileNickname");
    var newNick = (nickInput ? nickInput.value : "").trim();
    if (newNick.length < 2) {
      if (!silentInvalid) setProfileFieldError("profileNickError", t('nick_too_short'));
      return Promise.resolve(false);
    }
    if (newNick.length > 40) {
      if (!silentInvalid) setProfileFieldError("profileNickError", t('nick_too_long'));
      return Promise.resolve(false);
    }
    setProfileFieldError("profileNickError", "");
    return persistProfilePatch({ displayName: newNick });
  }

  if (fieldKey === "avatarUrl") {
    var urlInput = document.getElementById("inputProfileAvatarUrl");
    var avatarUrlVal = (urlInput ? urlInput.value : "").trim();
    if (!avatarUrlVal) {
      setProfileFieldError("profileAvatarUrlError", "");
      return persistProfilePatch({ avatarUrl: selectedProfilePresetEmoji || "🎣" });
    }
    if (avatarUrlVal.length > 500) {
      if (!silentInvalid) setProfileFieldError("profileAvatarUrlError", t('avatar_url_too_long'));
      return Promise.resolve(false);
    }
    if (!isValidHttpsUrl(avatarUrlVal)) {
      if (!silentInvalid) setProfileFieldError("profileAvatarUrlError", t('avatar_url_https_only'));
      return Promise.resolve(false);
    }
    setProfileFieldError("profileAvatarUrlError", "");
    return persistProfilePatch({ avatarUrl: avatarUrlVal });
  }

  if (fieldKey === "playerLevel") {
    var levelInput = document.getElementById("inputProfileLevel");
    var rawLevel = levelInput ? String(levelInput.value).trim() : "";
    var finalLevel = null;
    if (rawLevel !== "") {
      if (!/^\d+$/.test(rawLevel)) {
        if (!silentInvalid) setProfileFieldError("profileLevelError", t('profile_level_invalid'));
        return Promise.resolve(false);
      }
      var parsedLvl = parseInt(rawLevel, 10);
      if (!isFinite(parsedLvl) || parsedLvl < 1 || parsedLvl > 999) {
        if (!silentInvalid) setProfileFieldError("profileLevelError", t('profile_level_invalid'));
        return Promise.resolve(false);
      }
      finalLevel = parsedLvl;
    }
    setProfileFieldError("profileLevelError", "");
    return persistProfilePatch({ playerLevel: finalLevel });
  }

  return Promise.resolve(false);
}

function onProfileNicknameInput() {
  setProfileFieldError("profileNickError", "");
  scheduleProfileFieldAutoSave("displayName", 750);
}

function onProfileLevelInput() {
  setProfileFieldError("profileLevelError", "");
  scheduleProfileFieldAutoSave("playerLevel", 650);
}

function selectPreferredLang(code) {
  selectedProfileLang = normalizePlayerLang(code);
  syncProfileLangPicker();
  closeProfileCountryDropdown();
  persistProfilePatch({ preferredLang: selectedProfileLang });
}

function buildProfileGuideLevelOptionsHtml(type, selectedLevel) {
  var isLine = type === "line";
  var dataList = isLine
    ? (typeof GUIDE_LINE_DATA !== "undefined" && Array.isArray(GUIDE_LINE_DATA) ? GUIDE_LINE_DATA : null)
    : (typeof GUIDE_TREE_DATA !== "undefined" && Array.isArray(GUIDE_TREE_DATA) ? GUIDE_TREE_DATA : null);
  var fmtInt = typeof formatGuideInt === "function" ? formatGuideInt : function (n) { return String(n); };
  var unsetLabel = typeof t === "function" ? t("profile_guide_level_unset") : "—";
  var html = '<option value=""' + (selectedLevel === null ? ' selected' : '') + '>' + escapeHtml(unsetLabel) + '</option>';
  for (var lvl = 1; lvl <= 20; lvl++) {
    var item = dataList ? dataList[lvl - 1] : null;
    var suffix = "";
    if (item) {
      suffix = isLine
        ? (" (" + fmtInt(item.length_cm) + " cm)")
        : (" (🪙 " + item.fc + " FC / " + fmtInt(item.fb) + " FB)");
    }
    var sel = selectedLevel === lvl ? ' selected' : '';
    html += '<option value="' + lvl + '"' + sel + '>Lvl ' + lvl + escapeHtml(suffix) + '</option>';
  }
  return html;
}

function syncProfileGuideLevelPickers() {
  var treeSel = document.getElementById("selectProfileTreeLevel");
  var lineSel = document.getElementById("selectProfileLineLevel");
  if (!treeSel && !lineSel) return;

  var savedTree = (safeStorageGet("fishao_guide_tree_saved") === "1" && typeof guideTreeFromLevel === "number" && guideTreeFromLevel >= 1 && guideTreeFromLevel <= 20)
    ? guideTreeFromLevel
    : null;
  var savedLine = (safeStorageGet("fishao_guide_line_saved") === "1" && typeof guideLineFromLevel === "number" && guideLineFromLevel >= 1 && guideLineFromLevel <= 20)
    ? guideLineFromLevel
    : null;

  if (treeSel) {
    treeSel.innerHTML = buildProfileGuideLevelOptionsHtml("tree", savedTree);
    treeSel.value = savedTree !== null ? String(savedTree) : "";
  }
  if (lineSel) {
    lineSel.innerHTML = buildProfileGuideLevelOptionsHtml("line", savedLine);
    lineSel.value = savedLine !== null ? String(savedLine) : "";
  }
}

async function onProfileGuideLevelChange(type, rawVal) {
  if (type !== "tree" && type !== "line") return false;
  if (!currentUser) return false;

  var isLine = type === "line";
  var fieldKey = isLine ? "lineLevel" : "treeLevel";
  var savedFlagKey = isLine ? "fishao_guide_line_saved" : "fishao_guide_tree_saved";
  var trimmed = rawVal === null || rawVal === undefined ? "" : String(rawVal).trim();

  var finalLevel = null;
  if (trimmed !== "") {
    if (!/^\d+$/.test(trimmed)) return false;
    var parsed = parseInt(trimmed, 10);
    if (!isFinite(parsed) || parsed < 1 || parsed > 20) return false;
    finalLevel = parsed;
  }

  if (finalLevel === null) {
    safeStorageRemove(savedFlagKey);
    if (typeof setGuideRangeState === "function") {
      setGuideRangeState(type, 1, 20);
    } else if (isLine) {
      if (typeof guideLineFromLevel !== "undefined") guideLineFromLevel = 1;
      safeStorageSet("fishao_guide_line_from", "1");
      safeStorageSet("fishao_guide_line_to", "20");
    } else {
      if (typeof guideTreeFromLevel !== "undefined") guideTreeFromLevel = 1;
      safeStorageSet("fishao_guide_tree_from", "1");
      safeStorageSet("fishao_guide_tree_to", "20");
    }
  } else {
    if (typeof getGuideRangeState === "function" && typeof setGuideRangeState === "function") {
      var st = getGuideRangeState(type);
      var nextTo = (finalLevel === 20) ? 20 : (st.to <= finalLevel ? Math.min(20, finalLevel + 1) : st.to);
      setGuideRangeState(type, finalLevel, nextTo);
    } else if (isLine) {
      if (typeof guideLineFromLevel !== "undefined") guideLineFromLevel = finalLevel;
      safeStorageSet("fishao_guide_line_from", String(finalLevel));
    } else {
      if (typeof guideTreeFromLevel !== "undefined") guideTreeFromLevel = finalLevel;
      safeStorageSet("fishao_guide_tree_from", String(finalLevel));
    }
    safeStorageSet(savedFlagKey, "1");
  }

  setProfileAutoSaveStatus("saving");
  try {
    if (db) {
      var fsModule = await getFirestoreModule();
      var payload = {};
      payload[fieldKey] = finalLevel !== null ? finalLevel : fsModule.deleteField();
      await savePrivateUserSettings(payload);
    }
    if (userProfile) {
      saveProfileToCache(currentUser.uid, userProfile);
    }
    if (typeof currentView !== "undefined" && typeof renderGuideView === "function") {
      if (!isLine && currentView === "guide_tree") renderGuideView("tree");
      if (isLine && currentView === "guide_line") renderGuideView("line");
    }
    setProfileAutoSaveStatus("saved");
    return true;
  } catch (err) {
    console.error("Failed to save guide level from profile:", err);
    setProfileAutoSaveStatus("error");
    showToast(t("err_save") + err.message, "error");
    return false;
  }
}

var _pendingPostLevelAction = null;

function openProfileModal(scrollToAdminOrOpts) {
  if (!currentUser) {
    signIn();
    return;
  }
  var opts = (scrollToAdminOrOpts && typeof scrollToAdminOrOpts === "object")
    ? scrollToAdminOrOpts
    : (typeof scrollToAdminOrOpts === "string"
      ? { tab: scrollToAdminOrOpts }
      : { scrollToAdmin: scrollToAdminOrOpts === true });
  var scrollToAdmin = !!opts.scrollToAdmin;
  var focusLevel = !!opts.focusLevel;
  _pendingPostLevelAction = opts.onLevelSavedAction || null;

  var overlay = document.getElementById("profileModalOverlay");
  var nickInput = document.getElementById("inputProfileNickname");
  var urlInput = document.getElementById("inputProfileAvatarUrl");
  var levelInput = document.getElementById("inputProfileLevel");

  setProfileFieldError("profileNickError", "");
  setProfileFieldError("profileAvatarUrlError", "");
  setProfileFieldError("profileLevelError", "");
  setProfileAutoSaveStatus("idle");

  var curName = (userProfile && userProfile.displayName) ? userProfile.displayName : "";
  var curAv = (userProfile && userProfile.avatarUrl) ? userProfile.avatarUrl : "🎣";
  var curLvl = typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null;

  if (nickInput) nickInput.value = curName;
  if (levelInput) levelInput.value = curLvl !== null ? String(curLvl) : "";

  if (isValidHttpsUrl(curAv)) {
    if (urlInput) urlInput.value = curAv;
    selectedProfilePresetEmoji = "🎣";
    updateProfileModalPreview(curAv);
  } else {
    if (urlInput) urlInput.value = "";
    selectedProfilePresetEmoji = /^https?:\/\//i.test(curAv) ? "🎣" : (curAv || "🎣");
    updateProfileModalPreview(selectedProfilePresetEmoji);
  }

  var btns = document.querySelectorAll(".emoji-pick-btn");
  btns.forEach(function (b) {
    b.classList.toggle("active", b.innerText.trim() === selectedProfilePresetEmoji);
  });

  selectedProfileLang = normalizePlayerLang(userProfile && userProfile.preferredLang);
  syncProfileLangPicker();
  syncProfileGuideLevelPickers();

  if (typeof renderBackyardProfilePicker === 'function') {
    renderBackyardProfilePicker();
  }

  var adminSection = document.getElementById("profileAdminSection");
  var isProfileAdmin = !!(userProfile && userProfile.role === 'admin');
  if (adminSection) {
    adminSection.style.display = isProfileAdmin ? "flex" : "none";
  }
  var accountTabLabel = document.getElementById("profileTabAccountLabel");
  if (accountTabLabel) {
    accountTabLabel.setAttribute("data-i18n", isProfileAdmin ? "profile_tab_account_admin" : "profile_tab_account");
    accountTabLabel.textContent = t(isProfileAdmin ? "profile_tab_account_admin" : "profile_tab_account");
  }
  if (isProfileAdmin) {
    var adminJsonDateEl = document.getElementById("adminJsonImportDate");
    if (adminJsonDateEl && !adminJsonDateEl.value && typeof getTodayISO === "function") {
      adminJsonDateEl.value = getTodayISO();
    }
    if (typeof setAdminJsonImportStatus === "function") {
      setAdminJsonImportStatus("", "");
    }
  }
  if (typeof syncManualImportVisibility === "function") {
    syncManualImportVisibility();
  }
  if (typeof syncFeedbackPromptVisibility === "function") {
    syncFeedbackPromptVisibility();
  }
  if (typeof updateAdminReportsAlertUI === "function") {
    updateAdminReportsAlertUI();
  }

  var initialTab = opts.tab || (isProfileAdmin && scrollToAdmin ? "account" : "general");
  switchProfileTab(initialTab);

  if (overlay) {
    overlay.classList.add("active");
    var modalBody = overlay.querySelector ? overlay.querySelector(".profile-modal-body") : null;
    if (modalBody) modalBody.scrollTop = 0;
  }
  if (typeof window.syncModalBodyLock === "function") {
    window.syncModalBodyLock();
  }

  if (focusLevel && levelInput) {
    var levelBlock = document.getElementById("profileLevelBlock");
    if (levelBlock) {
      levelBlock.classList.remove("profile-level-highlight");
      void levelBlock.offsetWidth;
      levelBlock.classList.add("profile-level-highlight");
    }
    setTimeout(function () {
      levelInput.focus();
      levelInput.select();
    }, 80);
  }
}

function closeProfileModal() {
  // Flush any pending valid text/number auto-saves before closing so nothing is lost
  ["displayName", "avatarUrl", "playerLevel"].forEach(function (k) {
    if (_profileAutoSaveTimers[k]) {
      flushProfileFieldSave(k, { silentInvalid: true });
    }
  });
  _pendingPostLevelAction = null;
  closeProfileCountryDropdown();
  var overlay = document.getElementById("profileModalOverlay");
  if (overlay) overlay.classList.remove("active");
  if (typeof window.syncModalBodyLock === "function") {
    window.syncModalBodyLock();
  }
}

function selectPresetAvatar(emoji) {
  selectedProfilePresetEmoji = emoji;
  var urlInput = document.getElementById("inputProfileAvatarUrl");
  if (urlInput) urlInput.value = "";
  setProfileFieldError("profileAvatarUrlError", "");
  var btns = document.querySelectorAll(".emoji-pick-btn");
  btns.forEach(function (b) {
    b.classList.toggle("active", b.innerText.trim() === emoji);
  });
  updateProfileModalPreview(emoji);
  persistProfilePatch({ avatarUrl: emoji });
}

function onAvatarUrlInput(val) {
  var trimmed = (val || "").trim();
  setProfileFieldError("profileAvatarUrlError", "");
  if (isValidHttpsUrl(trimmed)) {
    var btns = document.querySelectorAll(".emoji-pick-btn");
    btns.forEach(function (b) { b.classList.remove("active"); });
    updateProfileModalPreview(trimmed);
    scheduleProfileFieldAutoSave("avatarUrl", 750);
  } else {
    updateProfileModalPreview(selectedProfilePresetEmoji);
    if (!trimmed) {
      scheduleProfileFieldAutoSave("avatarUrl", 750);
    }
  }
}

function updateProfileModalPreview(val) {
  var img = document.getElementById("profilePreviewImg");
  var badge = document.getElementById("profilePreviewBadge");
  if (!img || !badge) return;

  if (isValidHttpsUrl(val)) {
    img.src = val;
    img.style.display = "block";
    badge.style.display = "none";
  } else {
    img.style.display = "none";
    badge.innerText = /^https?:\/\//i.test(val) ? "🎣" : (val || "🎣");
    badge.style.display = "flex";
  }
}

async function deleteAccount() {
  if (!currentUser || !db) return;

  var ok = await showConfirmModal(
    t('profile_delete_title'),
    t('profile_delete_confirm'),
    t('profile_delete_btn'),
    true
  );
  if (!ok) return;

  try {
    var userToDelete = currentUser;
    var authModule = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
    var buildReauthProvider = function () {
      var p = new authModule.GoogleAuthProvider();
      if (userToDelete && userToDelete.email) {
        p.setCustomParameters({ login_hint: userToDelete.email });
      }
      return p;
    };
    var deleteAuthUser = async function (u) {
      if (typeof authModule.deleteUser === 'function') {
        await authModule.deleteUser(u);
      } else if (u && typeof u.delete === 'function') {
        await u.delete();
      } else {
        throw new Error("Auth deleteUser API is unavailable");
      }
    };

    var lastSignInMs = (userToDelete.metadata && userToDelete.metadata.lastSignInTime)
      ? Date.parse(userToDelete.metadata.lastSignInTime)
      : 0;
    // Use a conservative 3-minute window to account for client/server clock skew
    if (!lastSignInMs || (Date.now() - lastSignInMs) > 3 * 60 * 1000) {
      if (typeof authModule.reauthenticateWithPopup === "function") {
        showToast(t('auth_reauth_required'), "info");
        try {
          await authModule.reauthenticateWithPopup(userToDelete, buildReauthProvider());
        } catch (reauthErr) {
          if (reauthErr && (reauthErr.code === "auth/popup-closed-by-user" || reauthErr.code === "auth/cancelled-popup-request")) {
            return;
          }
          showToast(t('auth_reauth_required'), "error");
          return;
        }
      }
    }

    var fsModule = await getFirestoreModule();
    var uid = userToDelete.uid;
    var clubIdToLeave = (userProfile && userProfile.clubId) || currentClubId;

    // 1. Immediately detach club & user real-time listeners and clear local state
    // This prevents onSnapshot listeners from executing any self-heal re-registration
    if (userUnsubscribe) {
      userUnsubscribe();
      userUnsubscribe = null;
    }
    if (userPrivateUnsubscribe) {
      userPrivateUnsubscribe();
      userPrivateUnsubscribe = null;
    }
    if (typeof unbindClubListener === 'function') {
      unbindClubListener();
    }
    currentClubId = "";
    currentClubName = "";
    currentClubMembersMap = {};
    if (userProfile) {
      userProfile.clubId = "";
      userProfile.clubName = "";
    }

    // 2. If user was in a club, clean up member entry from club document
    if (clubIdToLeave && typeof removeMemberFromClubDoc === 'function') {
      try {
        await removeMemberFromClubDoc(fsModule, clubIdToLeave, uid);
      } catch (e) {
        console.warn("Could not clean up club membership on account deletion:", e);
      }
    }

    // 3. Delete private settings subdoc & public user profile document from Firestore, then anonymize user's chats
    if (typeof unbindChatListeners === 'function') {
      unbindChatListeners();
    }
    try {
      var privDocRef = fsModule.doc(db, "users", uid, "private", "settings");
      await fsModule.deleteDoc(privDocRef);
    } catch (e) { }
    try {
      await fsModule.deleteDoc(fsModule.doc(db, "redesign_feedback", uid));
    } catch (e) { }
    safeStorageRemove('fishao_redesign_fb_v1_' + uid);
    if (typeof removeUserFromPlayersDirectory === 'function') {
      await removeUserFromPlayersDirectory(uid);
    }
    var userDocRef = fsModule.doc(db, "users", uid);
    await fsModule.deleteDoc(userDocRef);
    if (typeof cleanupUserChatsOnAccountDelete === 'function') {
      await cleanupUserChatsOnAccountDelete(uid);
    }

    // 4. Clear local storage, profile cache, and session caches
    clearProfileCache();
    safeStorageRemove('fishao_caught_fish_ids');
    safeStorageRemove('fishao_backyard_fish_ids');
    safeStorageRemove('fishao_friends_uids');
    safeStorageRemove('fishao_reminders_v1');
    safeStorageRemove('fishao_basket_v1');
    safeStorageRemove('fishao_guide_tree_from');
    safeStorageRemove('fishao_guide_tree_to');
    safeStorageRemove('fishao_guide_tree_saved');
    safeStorageRemove('fishao_guide_line_from');
    safeStorageRemove('fishao_guide_line_to');
    safeStorageRemove('fishao_guide_line_saved');
    safeStorageRemove('fishao_nick_prompted_' + uid);
    safeStorageRemove('fishao_last_login_sync_' + uid);
    safeStorageRemove('fishao_chat_rules_v1_' + uid);
    safeStorageRemove('fishao_players_cache_v1');
    safeStorageRemove('fishao_players_cache_v2');
    safeStorageRemove('fishao_players_cache_v3');
    try {
      sessionStorage.removeItem('fishao_players_cache_v1');
    } catch (e) { }

    // 5. Remove from in-memory allPlayersList & per-fish backyard owners cache
    if (typeof allPlayersList !== 'undefined' && Array.isArray(allPlayersList)) {
      allPlayersList = allPlayersList.filter(function (p) { return p.uid !== uid; });
    }
    if (typeof clearBackyardOwnersCache === 'function') {
      clearBackyardOwnersCache();
    }

    caughtFishIds.clear();
    shinyFishIds.clear();
    backyardFishIds.clear();
    friendUids.clear();
    if (typeof ownedDecorationIds !== 'undefined' && ownedDecorationIds && typeof ownedDecorationIds.clear === 'function') {
      ownedDecorationIds.clear();
    }
    if (typeof ownedFossilPieces !== 'undefined' && ownedFossilPieces && typeof ownedFossilPieces.clear === 'function') {
      ownedFossilPieces.clear();
    }
    if (typeof cancelPendingLuckyRaftSync === 'function') {
      cancelPendingLuckyRaftSync();
    }
    if (typeof luckyRaftFishIds !== 'undefined' && luckyRaftFishIds && typeof luckyRaftFishIds.clear === 'function') {
      luckyRaftFishIds.clear();
    }
    if (typeof userReminders !== 'undefined') userReminders = [];
    if (typeof updateRemindersBellBadge === 'function') updateRemindersBellBadge();
    userProfile = null;
    currentClubId = "";
    currentClubName = "";
    isAdmin = false;

    // 6. Delete Firebase Auth user (with automatic reauth retry on requires-recent-login), fallback to signOut
    try {
      await deleteAuthUser(userToDelete);
    } catch (authErr) {
      if (authErr && authErr.code === "auth/requires-recent-login" && typeof authModule.reauthenticateWithPopup === "function") {
        try {
          showToast(t('auth_reauth_required'), "info");
          await authModule.reauthenticateWithPopup(userToDelete, buildReauthProvider());
          await deleteAuthUser(userToDelete);
        } catch (retryErr) {
          console.warn("Auth user deletion failed after reauth retry, signing out instead:", retryErr);
          await signOut();
        }
      } else {
        console.warn("Auth user deletion failed, signing out instead:", authErr);
        await signOut();
      }
    }

    closeProfileModal();
    scheduleViewRefresh({ auth: true, stats: true, filters: true });
    showToast(t('profile_deleted_success'), "info");
  } catch (err) {
    console.error("Failed to delete account:", err);
    showToast(t('err_delete_account') + err.message, "error");
  }
}

async function exportFirestoreBackup() {
  if (!currentUser || !userProfile || userProfile.role !== 'admin') {
    showToast(t('auth_notice_default'), 'error');
    return;
  }
  if (!db) {
    showToast(t('auth_need_config'), 'error');
    return;
  }

  var btn = document.getElementById("btnAdminExportBackup");
  var oldHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '⏳ ' + t('admin_backup_progress');
  }

  try {
    var firestoreModule = await getFirestoreModule();

    // 1. Fetch Market docs (4 summary shards, config, sync_status, herb_daily)
    var readOptDoc = async function (docId) {
      try {
        var s = await firestoreModule.getDoc(firestoreModule.doc(db, "fishao_market", docId));
        return s.exists() ? s.data() : null;
      } catch (e) {
        return null;
      }
    };
    var marketDocs = await Promise.all([
      readOptDoc("prices_summary_0"),
      readOptDoc("prices_summary_1"),
      readOptDoc("prices_summary_2"),
      readOptDoc("prices_summary_3"),
      readOptDoc("config"),
      readOptDoc("sync_status"),
      readOptDoc("herb_daily")
    ]);
    var shardDocs = marketDocs.slice(0, 4);
    var configData = marketDocs[4];
    var syncStatusData = marketDocs[5];
    var herbDailyData = marketDocs[6];

    // Fetch monthly daily archives (/fishao_market_daily)
    var dailySnap = await firestoreModule.getDocs(firestoreModule.collection(db, "fishao_market_daily"));
    var dailyArchive = {};
    dailySnap.forEach(function (d) {
      dailyArchive[d.id] = d.data();
    });

    // 2. Fetch Clubs (/clubs)
    var clubsSnap = await firestoreModule.getDocs(firestoreModule.collection(db, "clubs"));
    var clubsList = [];
    clubsSnap.forEach(function (doc) {
      clubsList.push(Object.assign({ id: doc.id }, doc.data()));
    });

    // 3. Fetch Users (/users) and their private settings (/users/{uid}/private/settings)
    var usersSnap = await firestoreModule.getDocs(firestoreModule.collection(db, "users"));
    var usersList = [];
    usersSnap.forEach(function (doc) {
      usersList.push(Object.assign({ id: doc.id }, doc.data()));
    });

    var usersPrivateMap = {};
    var PRIV_BATCH_SIZE = 20;
    for (var ui = 0; ui < usersList.length; ui += PRIV_BATCH_SIZE) {
      var userBatch = usersList.slice(ui, ui + PRIV_BATCH_SIZE);
      await Promise.all(userBatch.map(async function (u) {
        try {
          var pSnap = await firestoreModule.getDoc(firestoreModule.doc(db, "users", u.id, "private", "settings"));
          if (pSnap.exists()) {
            usersPrivateMap[u.id] = pSnap.data();
          }
        } catch (e) { }
      }));
    }

    // 4. Fetch Moderation & Feedback Collections (/chat_reports, /chat_bans, /feedback_items, /redesign_feedback)
    // Private /chats are intentionally excluded.
    var readOptCollection = async function (colName) {
      try {
        var colSnap = await firestoreModule.getDocs(firestoreModule.collection(db, colName));
        var items = [];
        colSnap.forEach(function (d) {
          items.push(Object.assign({ id: d.id }, d.data()));
        });
        return items;
      } catch (e) {
        console.warn("Backup skipped collection " + colName + ":", e);
        return [];
      }
    };
    var extraCols = await Promise.all([
      readOptCollection("chat_reports"),
      readOptCollection("chat_bans"),
      readOptCollection("feedback_items"),
      readOptCollection("redesign_feedback")
    ]);
    var chatReportsList = extraCols[0];
    var chatBansList = extraCols[1];
    var feedbackItemsList = extraCols[2];
    var redesignFeedbackList = extraCols[3];

    var summaryFishCount = shardDocs.reduce(function (acc, s) {
      return acc + ((s && s.prices) ? Object.keys(s.prices).length : 0);
    }, 0);

    // Compile backup payload
    var backupData = {
      app: "FISHAO Tracker",
      version: "2.3",
      exportedAt: new Date().toISOString(),
      stats: {
        usersCount: usersList.length,
        usersPrivateCount: Object.keys(usersPrivateMap).length,
        clubsCount: clubsList.length,
        marketSummaryFishCount: summaryFishCount,
        dailyMonthsCount: Object.keys(dailyArchive).length,
        chatReportsCount: chatReportsList.length,
        chatBansCount: chatBansList.length,
        feedbackItemsCount: feedbackItemsList.length,
        redesignFeedbackCount: redesignFeedbackList.length
      },
      collections: {
        fishao_market: {
          prices_summary_0: shardDocs[0],
          prices_summary_1: shardDocs[1],
          prices_summary_2: shardDocs[2],
          prices_summary_3: shardDocs[3],
          config: configData,
          sync_status: syncStatusData,
          herb_daily: herbDailyData
        },
        fishao_market_daily: dailyArchive,
        clubs: clubsList,
        users: usersList,
        users_private: usersPrivateMap,
        chat_reports: chatReportsList,
        chat_bans: chatBansList,
        feedback_items: feedbackItemsList,
        redesign_feedback: redesignFeedbackList
      }
    };

    var jsonStr = JSON.stringify(backupData, null, 2);
    var blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = "fishao_firestore_backup_" + dateStr + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(t('admin_backup_success', { users: usersList.length, clubs: clubsList.length }), 'info');
  } catch (err) {
    console.error("Backup failed:", err);
    showToast(t('admin_backup_error', { msg: err.message }), 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }
  }
}

