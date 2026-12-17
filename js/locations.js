/**
 * FISHAO - Locations Overview & Progress Dashboard (js/locations.js)
 * ------------------------------------------------------------------
 * Renders an interactive overview of all 24 fishing locations,
 * per-location catch progress, live biting fish counts, sub-area
 * breakdowns, and one-click deep links into the Fishdex table.
 */

var locCategoryFilter = 'all'; // 'all' | 'main' | 'special' | 'events'
var locIncompleteOnly = false;
var locUnlockedOnly = false;
var locSearchQuery = '';

var LOCATION_ICONS = {
  location_1: '🏡',
  location_2: '🌴',
  location_3: '🏖️',
  location_4: '🏔️',
  location_5: '🏜️',
  location_6: '❄️',
  location_7: '⛩️',
  location_8: '⚓',
  location_9: '🦁',
  location_10: '🐊',
  location_11: '🏝️',
  location_12: '🛶',
  location_101: '🐟',
  location_104: '🔺',
  location_108: '🏞️',
  location_110: '🌿',
  location_111: '🏴‍☠️',
  location_112: '🏰',
  location_113: '🏭',
  location_201: '⛵',
  location_202: '🏃',
  location_203: '🏁',
  location_204: '🐍',
  location_300: '🏡'
};

var LOCATION_PREVIEW_IMAGE_IDS = {
  1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true, 10: true, 11: true,
  12: true, 104: true, 108: true, 110: true, 112: true, 201: true, 202: true, 204: true, 300: true
};

function getLocationPreviewImage(locKey) {
  var num = getLocationNumericId(locKey);
  if (!LOCATION_PREVIEW_IMAGE_IDS[num]) return null;
  var isSquareIcon = (num === 12);
  return {
    src: '/images/location_preview_' + num + '.webp',
    isIconImg: isSquareIcon
  };
}

var LOCATION_UNLOCK_INFO = {
  location_1: { type: 'free', sortOrder: 1 },
  location_2: { type: 'free', sortOrder: 2 },
  location_3: { type: 'free', sortOrder: 3 },
  location_4: { type: 'level', level: 10, sortOrder: 4 },
  location_5: { type: 'level', level: 20, sortOrder: 5 },
  location_6: { type: 'fish', fishId: 96, sortOrder: 6 },
  location_7: { type: 'level', level: 40, sortOrder: 7 },
  location_8: { type: 'level', level: 60, sortOrder: 8 },
  location_9: { type: 'level', level: 80, sortOrder: 9 },
  location_12: { type: 'level', level: 100, sortOrder: 10 },
  location_10: { type: 'level', level: 120, sortOrder: 11 },
  location_11: { type: 'fc', fc: 50, days: 30, sortOrder: 12 },
  location_101: { type: 'fc', fc: 3 },
  location_104: { type: 'level', level: 20 },
  location_108: { type: 'level', level: 125 },
  location_110: { type: 'free' },
  location_111: { type: 'backyard', count: 50 },
  location_112: { type: 'club' },
  location_113: { type: 'level', level: 20 },
  location_300: { type: 'home' }
};

function getLocationNumericId(locKey) {
  var match = /^location_(\d+)$/.exec(String(locKey || ''));
  return match ? parseInt(match[1], 10) : 9999;
}

function getLocationSortOrder(locKey) {
  var u = LOCATION_UNLOCK_INFO[locKey];
  if (u && typeof u.sortOrder === 'number') return u.sortOrder;
  return getLocationNumericId(locKey);
}

function getLocationLockState(locKey) {
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  if (!isLoggedIn) {
    return { known: false, isLocked: false, isUnlocked: false, reasonType: '' };
  }
  var u = LOCATION_UNLOCK_INFO[locKey];
  if (!u) {
    return { known: false, isLocked: false, isUnlocked: true, reasonType: 'event' };
  }
  if (u.type === 'free' || u.type === 'home') {
    return { known: true, isLocked: false, isUnlocked: true, reasonType: u.type };
  }
  if (u.type === 'level') {
    var myLvl = typeof getCurrentPlayerLevel === 'function' ? getCurrentPlayerLevel() : null;
    if (myLvl === null) {
      return { known: false, isLocked: false, isUnlocked: false, reasonType: 'level', needsProfileLevel: true, needLevel: u.level };
    }
    var lvlOk = myLvl >= u.level;
    return { known: true, isLocked: !lvlOk, isUnlocked: lvlOk, reasonType: 'level', needLevel: u.level, myLevel: myLvl };
  }
  if (u.type === 'fish') {
    var hasFish = Boolean(typeof caughtFishIds !== 'undefined' && caughtFishIds && caughtFishIds.has(u.fishId));
    return { known: true, isLocked: !hasFish, isUnlocked: hasFish, reasonType: 'fish', fishId: u.fishId };
  }
  if (u.type === 'club') {
    var hasClub = Boolean(
      (typeof userProfile !== 'undefined' && userProfile && userProfile.clubId) ||
      (typeof currentClubId !== 'undefined' && currentClubId)
    );
    return { known: true, isLocked: !hasClub, isUnlocked: hasClub, reasonType: 'club' };
  }
  if (u.type === 'backyard') {
    var byCount = (typeof backyardFishIds !== 'undefined' && backyardFishIds && typeof backyardFishIds.size === 'number')
      ? backyardFishIds.size
      : 0;
    var needCount = u.count || 0;
    var byOk = byCount >= needCount;
    return { known: true, isLocked: !byOk, isUnlocked: byOk, reasonType: 'backyard', haveCount: byCount, needCount: needCount };
  }
  if (u.type === 'fc') {
    return { known: false, isLocked: false, isUnlocked: false, reasonType: 'fc' };
  }
  return { known: false, isLocked: false, isUnlocked: false, reasonType: '' };
}

function getLocationUnlockBadgeData(locKey, lockState) {
  var u = LOCATION_UNLOCK_INFO[locKey];
  if (!u) return null;
  var ls = lockState || getLocationLockState(locKey);
  if (u.type === 'free') {
    var freeText = t('loc_unlock_free');
    return {
      type: 'free',
      cls: 'unlock-free',
      text: '🔓 ' + freeText,
      title: freeText
    };
  }
  if (u.type === 'home') {
    var homeText = t('loc_unlock_home');
    return {
      type: 'home',
      cls: 'unlock-free',
      text: '🏡 ' + homeText,
      title: homeText
    };
  }
  if (u.type === 'level') {
    var lvlText = t('loc_unlock_level', { level: u.level });
    var lvlTitle = t('loc_unlock_level_title', { level: u.level });
    if (ls && ls.isLocked) {
      return {
        type: 'level',
        cls: 'unlock-level is-locked is-clickable',
        clickableProfile: true,
        text: '🔒 ' + lvlText,
        title: t('loc_locked_level_title', { need: u.level, have: ls.myLevel })
      };
    }
    if (ls && ls.isUnlocked) {
      return {
        type: 'level',
        cls: 'unlock-level is-unlocked',
        text: '🔓 ' + lvlText,
        title: t('loc_unlocked_level_title', { need: u.level, have: ls.myLevel })
      };
    }
    if (ls && ls.needsProfileLevel) {
      return {
        type: 'level',
        cls: 'unlock-level is-clickable',
        clickableProfile: true,
        text: '⭐ ' + lvlText,
        title: t('loc_level_click_to_set_title', { need: u.level })
      };
    }
    return {
      type: 'level',
      cls: 'unlock-level',
      text: '⭐ ' + lvlText,
      title: lvlTitle
    };
  }
  if (u.type === 'fish') {
    var fishObj = (typeof getFishById === 'function') ? getFishById(u.fishId) : null;
    var fishName = (fishObj && window.FISHAO_I18N && typeof window.FISHAO_I18N.getFishName === 'function')
      ? window.FISHAO_I18N.getFishName(fishObj)
      : (fishObj && fishObj.name ? fishObj.name : ('#' + u.fishId));
    var fishText = t('loc_unlock_fish', { fish: fishName, id: u.fishId });
    var fishTitle = t('loc_unlock_fish_title', { fish: fishName, id: u.fishId });
    var fishPrefix = '🐟 ';
    var fishCls = 'unlock-fish';
    if (ls && ls.isLocked) {
      fishPrefix = '🔒 ';
      fishCls += ' is-locked';
      fishTitle = t('loc_locked_fish_title', { fish: fishName, id: u.fishId });
    } else if (ls && ls.isUnlocked) {
      fishPrefix = '🔓 ';
      fishCls += ' is-unlocked';
      fishTitle = t('loc_unlocked_fish_title', { fish: fishName, id: u.fishId });
    }
    return {
      type: 'fish',
      cls: fishCls,
      fishId: u.fishId,
      text: fishPrefix + fishText,
      title: fishTitle
    };
  }
  if (u.type === 'fc') {
    var hasDays = typeof u.days === 'number';
    var fcText = hasDays
      ? t('loc_unlock_fc_days', { fc: u.fc, days: u.days })
      : t('loc_unlock_fc', { fc: u.fc });
    var fcTitle = hasDays
      ? t('loc_unlock_fc_days_title', { fc: u.fc, days: u.days })
      : t('loc_unlock_fc_title', { fc: u.fc });
    return {
      type: 'fc',
      cls: 'unlock-fc',
      text: '🪙 ' + fcText,
      title: fcTitle
    };
  }
  if (u.type === 'club') {
    var clubText = t('loc_unlock_club');
    var clubTitle = t('loc_unlock_club_title');
    var clubPrefix = '🏰 ';
    var clubCls = 'unlock-club';
    if (ls && ls.isLocked) {
      clubPrefix = '🔒 ';
      clubCls += ' is-locked';
      clubTitle = t('loc_locked_club_title');
    } else if (ls && ls.isUnlocked) {
      clubPrefix = '🔓 ';
      clubCls += ' is-unlocked';
      clubTitle = t('loc_unlocked_club_title');
    }
    return {
      type: 'club',
      cls: clubCls,
      text: clubPrefix + clubText,
      title: clubTitle
    };
  }
  if (u.type === 'backyard') {
    var byText = t('loc_unlock_backyard', { count: u.count });
    var byTitle = t('loc_unlock_backyard_title', { count: u.count });
    var byPrefix = '🏡 ';
    var byCls = 'unlock-backyard is-clickable';
    if (ls && ls.isLocked) {
      byPrefix = '🔒 ';
      byCls += ' is-locked';
      byTitle = t('loc_locked_backyard_title', { need: ls.needCount, have: ls.haveCount });
    } else if (ls && ls.isUnlocked) {
      byPrefix = '🔓 ';
      byCls += ' is-unlocked';
      byTitle = t('loc_unlocked_backyard_title', { need: ls.needCount, have: ls.haveCount });
    }
    return {
      type: 'backyard',
      cls: byCls,
      clickableBackyard: true,
      text: byPrefix + byText,
      title: byTitle
    };
  }
  return null;
}

/**
 * Returns canonical location_* keys available for a given player level and profile state.
 * Used by the Level input to pre-check available locations in MULTI_SELECT.location.
 */
function getLocationsForPlayerLevel(level, profile) {
  var lvl = Number(level);
  if (!isFinite(lvl) || lvl < 1) return [];

  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  var hasClub = isLoggedIn && Boolean(
    (profile && profile.clubId) ||
    (typeof currentClubId !== 'undefined' && currentClubId)
  );
  var backyardCount = isLoggedIn
    ? (typeof backyardFishIds !== 'undefined' && backyardFishIds && typeof backyardFishIds.size === 'number'
      ? backyardFishIds.size
      : (profile && Array.isArray(profile.backyardFishIds) ? profile.backyardFishIds.length : 0))
    : 0;
  var hasCaughtFish = function (fishId) {
    if (!isLoggedIn) return false;
    if (typeof caughtFishIds !== 'undefined' && caughtFishIds && typeof caughtFishIds.has === 'function') {
      return caughtFishIds.has(fishId);
    }
    return Boolean(profile && Array.isArray(profile.caughtFishIds) && profile.caughtFishIds.indexOf(fishId) !== -1);
  };

  var availableLocSet = Object.create(null);
  if (typeof allFishes !== 'undefined' && Array.isArray(allFishes)) {
    allFishes.forEach(function (f) {
      if (f.locations && Array.isArray(f.locations)) {
        f.locations.forEach(function (l) { if (l) availableLocSet[l] = true; });
      }
    });
  }

  return Object.keys(LOCATION_UNLOCK_INFO).filter(function (locKey) {
    if (!availableLocSet[locKey]) return false;
    var u = LOCATION_UNLOCK_INFO[locKey];
    if (!u) return false;
    if (u.type === 'free' || u.type === 'home') return true;
    if (u.type === 'level') return lvl >= u.level;
    if (u.type === 'club') return hasClub;
    if (u.type === 'backyard') return backyardCount >= (u.count || 0);
    if (u.type === 'fish') return hasCaughtFish(u.fishId);
    return false;
  });
}

function getLocationCategoryInfo(locKey) {
  var num = getLocationNumericId(locKey);
  var icon = LOCATION_ICONS[locKey] || '📍';

  if (num >= 1 && num <= 99) {
    return { category: 'main', badgeKey: 'loc_badge_main', icon: icon, order: num };
  }
  if (num === 112) {
    return { category: 'special', badgeKey: 'loc_badge_club', icon: icon, order: num };
  }
  if (num >= 100 && num <= 199) {
    return { category: 'special', badgeKey: 'loc_badge_special', icon: icon, order: num };
  }
  if (num >= 200 && num <= 299) {
    return { category: 'events', badgeKey: 'loc_badge_tournament', icon: icon, order: num };
  }
  if (num === 300) {
    return { category: 'events', badgeKey: 'loc_badge_backyard', icon: icon, order: num };
  }
  return { category: 'special', badgeKey: 'loc_badge_special', icon: icon, order: num };
}

function sortAreaKeysForLocation(areas) {
  var curLang = typeof getLang === 'function' ? getLang() : 'cs';
  return areas.slice().sort(function (a, b) {
    if (typeof getPalmZoneLetter === 'function') {
      var zoneA = getPalmZoneLetter(a);
      var zoneB = getPalmZoneLetter(b);
      if (zoneA && zoneB) return zoneA.localeCompare(zoneB);
    }
    var nameA = (window.FISHAO_I18N && window.FISHAO_I18N.getLocationName) ? window.FISHAO_I18N.getLocationName(a) : a;
    var nameB = (window.FISHAO_I18N && window.FISHAO_I18N.getLocationName) ? window.FISHAO_I18N.getLocationName(b) : b;
    return String(nameA).localeCompare(String(nameB), curLang);
  });
}

function computeLocationsData() {
  var byLoc = Object.create(null);
  var fishes = (typeof allFishes !== 'undefined' && Array.isArray(allFishes)) ? allFishes : [];

  fishes.forEach(function (f) {
    if (!f || !Array.isArray(f.locations)) return;
    f.locations.forEach(function (locKey) {
      if (!locKey) return;
      if (!byLoc[locKey]) byLoc[locKey] = [];
      byLoc[locKey].push(f);
    });
  });

  var locKeys = Object.keys(byLoc).sort(function (a, b) {
    return getLocationSortOrder(a) - getLocationSortOrder(b);
  });

  return locKeys.map(function (locKey) {
    var locFishes = byLoc[locKey];
    var info = getLocationCategoryInfo(locKey);
    var label = (window.FISHAO_I18N && window.FISHAO_I18N.getLocationName)
      ? window.FISHAO_I18N.getLocationName(locKey)
      : locKey;

    var isLoggedInForLoc = Boolean(typeof currentUser !== 'undefined' && currentUser);
    var caughtCount = 0;
    var bitingFishes = [];
    var missingBitingFishes = [];
    var seasonalCount = 0;
    var luckyRaftUnlockedCount = 0;
    var luckyRaftUnlockableTotal = 0;
    var fossilUnlockedCount = 0;
    var fossilUnlockableTotal = 0;
    var factoryUnlockedCount = 0;
    var factoryUnlockableTotal = 0;

    locFishes.forEach(function (f) {
      var isCaught = (typeof caughtFishIds !== 'undefined' && caughtFishIds.has(f.id));
      if (isCaught) caughtCount++;

      var isLockedLuckyRaft = false;
      if (locKey === 'location_12' && typeof requiresLuckyRaftUnlock === 'function' && requiresLuckyRaftUnlock(f)) {
        luckyRaftUnlockableTotal++;
        if (isLoggedInForLoc && typeof isLuckyRaftFishUnlocked === 'function' && isLuckyRaftFishUnlocked(f)) {
          luckyRaftUnlockedCount++;
        } else if (isLoggedInForLoc) {
          isLockedLuckyRaft = true;
        }
      }

      var isLockedFossil = false;
      if (locKey === 'location_108' && typeof requiresFossilUnlock === 'function' && requiresFossilUnlock(f)) {
        fossilUnlockableTotal++;
        if (isLoggedInForLoc && typeof isFossilFishUnlocked === 'function' && isFossilFishUnlocked(f)) {
          fossilUnlockedCount++;
        } else if (isLoggedInForLoc) {
          isLockedFossil = true;
        }
      }

      var isLockedFactory = false;
      if (locKey === 'location_113' && typeof requiresFactoryUnlock === 'function' && requiresFactoryUnlock(f)) {
        factoryUnlockableTotal++;
        if (isLoggedInForLoc && typeof isFactoryFishUnlocked === 'function' && isFactoryFishUnlocked(f)) {
          factoryUnlockedCount++;
        } else if (isLoggedInForLoc) {
          isLockedFactory = true;
        }
      }

      var isNow = (typeof isFishCatchableNow === 'function')
        ? isFishCatchableNow(f, null, locKey)
        : ((typeof isFishActiveNow === 'function') ? isFishActiveNow(f.raw_times, f.raw_dates) : false);
      if (isNow && !isLockedLuckyRaft && !isLockedFossil && !isLockedFactory) {
        bitingFishes.push(f);
        if (!isCaught) missingBitingFishes.push(f);
      }
      if (f.raw_dates && f.raw_dates.length > 0) {
        seasonalCount++;
      }
    });

    var rawAreaKeys = (typeof getFishAreasForLocation === 'function')
      ? getFishAreasForLocation(locKey)
      : [];
    var sortedAreaKeys = sortAreaKeysForLocation(rawAreaKeys);
    var areas = sortedAreaKeys.map(function (areaKey) {
      var areaLabel = (window.FISHAO_I18N && window.FISHAO_I18N.getLocationName)
        ? window.FISHAO_I18N.getLocationName(areaKey)
        : areaKey;
      var areaTotal = 0;
      var areaCaught = 0;
      var areaBiting = 0;

      locFishes.forEach(function (f) {
        if (!f.places || f.places.indexOf(areaKey) === -1) return;
        areaTotal++;
        if (typeof caughtFishIds !== 'undefined' && caughtFishIds.has(f.id)) areaCaught++;
        if (typeof isFishCatchableNow === 'function' ? isFishCatchableNow(f, null, locKey) : (typeof isFishActiveNow === 'function' && isFishActiveNow(f.raw_times, f.raw_dates))) areaBiting++;
      });

      return {
        areaKey: areaKey,
        label: areaLabel,
        total: areaTotal,
        caught: areaCaught,
        biting: areaBiting
      };
    });

    var total = locFishes.length;
    var pct = total > 0 ? Math.round((caughtCount / total) * 100) : 0;
    var lockState = getLocationLockState(locKey);

    return {
      locKey: locKey,
      label: label,
      category: info.category,
      badgeKey: info.badgeKey,
      icon: info.icon,
      image: getLocationPreviewImage(locKey),
      lockState: lockState,
      unlock: getLocationUnlockBadgeData(locKey, lockState),
      fishes: locFishes,
      total: total,
      caughtCount: caughtCount,
      missingCount: total - caughtCount,
      pct: pct,
      isComplete: total > 0 && caughtCount >= total,
      bitingFishes: bitingFishes,
      missingBitingFishes: missingBitingFishes,
      seasonalCount: seasonalCount,
      luckyRaftUnlockedCount: luckyRaftUnlockedCount,
      luckyRaftUnlockableTotal: luckyRaftUnlockableTotal,
      fossilUnlockedCount: fossilUnlockedCount,
      fossilUnlockableTotal: fossilUnlockableTotal,
      factoryUnlockedCount: factoryUnlockedCount,
      factoryUnlockableTotal: factoryUnlockableTotal,
      areas: areas
    };
  });
}

function setLocCategoryFilter(cat) {
  locCategoryFilter = cat || 'all';
  renderLocationsView();
}

function toggleLocIncompleteFilter() {
  locIncompleteOnly = !locIncompleteOnly;
  renderLocationsView();
}

function setLocUnlockedOnly(val) {
  locUnlockedOnly = !!val;
  renderLocationsView();
}

function toggleLocUnlockedFilter() {
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  if (!isLoggedIn) return;
  if (!locUnlockedOnly) {
    var myLvl = typeof getCurrentPlayerLevel === 'function' ? getCurrentPlayerLevel() : null;
    if (myLvl === null) {
      if (typeof openProfileModal === 'function') {
        openProfileModal({ focusLevel: true, onLevelSavedAction: 'locations' });
      }
      if (typeof showToast === 'function') {
        showToast(t('profile_level_prompt_toast'), 'info');
      }
      return;
    }
  }
  locUnlockedOnly = !locUnlockedOnly;
  renderLocationsView();
}

function openProfileLevelSetup() {
  if (typeof openProfileModal === 'function') {
    openProfileModal({ focusLevel: true });
  }
}

var _debouncedRenderLocations = (typeof debounce === 'function')
  ? debounce(function () { renderLocationsView(); }, 150)
  : function () { renderLocationsView(); };

function onLocSearchInput(val) {
  locSearchQuery = String(val || '');
  _debouncedRenderLocations();
}

function resetLocationsFilters(skipRender) {
  locCategoryFilter = 'all';
  locIncompleteOnly = false;
  locUnlockedOnly = false;
  locSearchQuery = '';
  var searchEl = document.getElementById('locSearchInput');
  if (searchEl) searchEl.value = '';
  if (!skipRender) {
    renderLocationsView();
  }
}

function openLocationInFishdex(locKey, areaKey, timeMode, collMode, skipRender) {
  if (typeof switchView === 'function') {
    switchView('all', false, true);
  }

  locationFilterValues = locKey ? [locKey] : [];
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.location) {
    MULTI_SELECT.location.setValues(locationFilterValues);
  }

  if (typeof updateAreaFilterOptions === 'function') {
    updateAreaFilterOptions();
  }

  var areaSelect = document.getElementById('areaFilter');
  if (areaSelect && areaKey) {
    areaSelect.value = areaKey;
  }

  if (timeMode) {
    var timeSelect = document.getElementById('timeFilter');
    if (timeSelect) timeSelect.value = timeMode;
    filterNowActive = (timeMode === 'now');
    var btnNow = document.getElementById('btnNow');
    if (btnNow) btnNow.classList.toggle('active', filterNowActive);
  }

  if (collMode && collMode !== 'all' && typeof currentUser !== 'undefined' && currentUser) {
    collectionFilterMode = collMode;
    var collAll = document.getElementById('collFilterAll');
    var collCaught = document.getElementById('collFilterCaught');
    var collMissing = document.getElementById('collFilterMissing');
    var collMissingShiny = document.getElementById('collFilterMissingShiny');
    if (collAll) collAll.classList.toggle('active', collMode === 'all');
    if (collCaught) collCaught.classList.toggle('active', collMode === 'caught');
    if (collMissing) collMissing.classList.toggle('active', collMode === 'missing');
    if (collMissingShiny) collMissingShiny.classList.toggle('active', collMode === 'missing_shiny');
  }

  if (!skipRender && typeof applyFilters === 'function') {
    applyFilters();
  }

  var secTable = document.getElementById('sectionFishTable');
  if (secTable && typeof secTable.scrollIntoView === 'function') {
    secTable.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function openLocationInCalendar(locKey) {
  if (typeof switchView === 'function') {
    switchView('calendar');
  }
  if (typeof calLocationFilter !== 'undefined') {
    calLocationFilter = locKey || '';
  }
  if (typeof calStatusFilter !== 'undefined') {
    calStatusFilter = 'all';
  }
  if (typeof calMonthFilter !== 'undefined') {
    calMonthFilter = 0;
  }
  if (typeof calSearchQuery !== 'undefined') {
    calSearchQuery = '';
  }
  var locSelect = document.getElementById('calLocationFilter');
  if (locSelect) locSelect.value = locKey || '';
  var searchEl = document.getElementById('calSearchInput');
  if (searchEl) searchEl.value = '';
  if (typeof renderCalendarView === 'function') {
    renderCalendarView();
  }
}

function renderLocationsView() {
  var gridEl = document.getElementById('locationsGrid');
  if (!gridEl) return;

  var allLocs = computeLocationsData();
  var isLoggedIn = (typeof currentUser !== 'undefined' && !!currentUser);

  var catCounts = { all: allLocs.length, main: 0, special: 0, events: 0 };
  var completedCount = 0;
  var uniqueBitingIds = new Set();
  var uniqueMissingBitingIds = new Set();

  allLocs.forEach(function (loc) {
    if (catCounts[loc.category] !== undefined) catCounts[loc.category]++;
    if (loc.isComplete) completedCount++;
    loc.bitingFishes.forEach(function (f) { uniqueBitingIds.add(f.id); });
    loc.missingBitingFishes.forEach(function (f) { uniqueMissingBitingIds.add(f.id); });
  });

  // Update summary bar stats
  var completedEl = document.getElementById('locSummaryCompleted');
  if (completedEl) {
    completedEl.innerText = t('loc_view_completed_stat', { done: completedCount, total: allLocs.length });
  }
  var bitingEl = document.getElementById('locSummaryBiting');
  if (bitingEl) {
    bitingEl.innerText = t('loc_view_biting_stat', { count: uniqueBitingIds.size });
  }
  var missingBitingEl = document.getElementById('locSummaryMissingBiting');
  if (missingBitingEl) {
    if (isLoggedIn) {
      missingBitingEl.style.display = 'inline-flex';
      missingBitingEl.innerText = t('loc_view_missing_biting_stat', { count: uniqueMissingBitingIds.size });
    } else {
      missingBitingEl.style.display = 'none';
    }
  }

  // Update category pill labels and active state
  var catBtnMap = [
    { id: 'locCatAll', cat: 'all', key: 'loc_cat_all' },
    { id: 'locCatMain', cat: 'main', key: 'loc_cat_main' },
    { id: 'locCatSpecial', cat: 'special', key: 'loc_cat_special' },
    { id: 'locCatEvents', cat: 'events', key: 'loc_cat_events' }
  ];
  catBtnMap.forEach(function (item) {
    var btn = document.getElementById(item.id);
    if (!btn) return;
    btn.innerText = t(item.key, { count: catCounts[item.cat] || 0 });
    btn.classList.toggle('active', locCategoryFilter === item.cat);
  });

  var incBtn = document.getElementById('locIncompleteBtn');
  if (incBtn) {
    incBtn.classList.toggle('active', locIncompleteOnly);
  }

  var unlockedBtn = document.getElementById('locUnlockedBtn');
  if (unlockedBtn) {
    if (!isLoggedIn && locUnlockedOnly) {
      locUnlockedOnly = false;
    }
    unlockedBtn.style.display = isLoggedIn ? '' : 'none';
    unlockedBtn.classList.toggle('active', isLoggedIn && locUnlockedOnly);
  }

  // Apply view filters
  var qNorm = normStr(locSearchQuery);
  var filtered = allLocs.filter(function (loc) {
    if (locCategoryFilter !== 'all' && loc.category !== locCategoryFilter) return false;
    if (locIncompleteOnly && loc.isComplete) return false;
    if (isLoggedIn && locUnlockedOnly && loc.lockState && loc.lockState.isLocked) return false;
    if (qNorm) {
      var nameMatch = normStr(loc.label).indexOf(qNorm) !== -1;
      var areaMatch = loc.areas.some(function (a) {
        return normStr(a.label).indexOf(qNorm) !== -1;
      });
      var fishMatch = loc.fishes.some(function (f) {
        if (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function') {
          return window.FISHAO_I18N.matchesFishSearch(f, locSearchQuery);
        }
        return normStr(f.name).indexOf(qNorm) !== -1;
      });
      var unlockMatch = !!(loc.unlock && normStr(loc.unlock.text).indexOf(qNorm) !== -1);
      if (!nameMatch && !areaMatch && !fishMatch && !unlockMatch) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    gridEl.innerHTML = '<div class="loc-empty-state">' + escapeHtml(t('loc_empty_state')) + '</div>';
    return;
  }

  var curLang = typeof getLang === 'function' ? getLang() : 'cs';

  gridEl.innerHTML = filtered.map(function (loc) {
    var safeLocKey = escapeHtml(loc.locKey);
    var safeLocName = escapeHtml(loc.label);
    var badgeLabel = escapeHtml(t(loc.badgeKey));

    // Areas HTML
    var areasHtml = '';
    if (loc.areas.length > 0) {
      areasHtml = '<div class="loc-areas-box">' +
        '<div class="loc-areas-title">' + escapeHtml(t('loc_areas_label')) + '</div>' +
        '<div class="loc-areas-list">' +
        loc.areas.map(function (a) {
          return '<button type="button" class="loc-subarea-chip" onclick="window.fishaoApp.openLocationInFishdex(\'' +
            safeLocKey + '\', \'' + escapeHtml(a.areaKey) + '\', \'\', \'all\')">' +
            '<span>📍 ' + escapeHtml(a.label) + '</span>' +
            '<span class="loc-subarea-count">' + a.caught + '/' + a.total + '</span>' +
            '</button>';
        }).join('') +
        '</div></div>';
    }

    // Preview fishes: prioritize missing & biting for logged-in users, else biting now
    var showMissingPreview = isLoggedIn && loc.missingBitingFishes.length > 0;
    var previewPool = showMissingPreview ? loc.missingBitingFishes : loc.bitingFishes;
    var previewTitleKey = showMissingPreview ? 'loc_preview_missing_now' : 'loc_preview_biting_now';
    var previewHtml = '';

    if (previewPool.length > 0) {
      var sortedPreview = previewPool.slice().sort(function (a, b) {
        if ((b.rating || 1) !== (a.rating || 1)) return (b.rating || 1) - (a.rating || 1);
        var na = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(a) : a.name;
        var nb = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(b) : b.name;
        return String(na).localeCompare(String(nb), curLang);
      }).slice(0, 5);

      previewHtml = '<div class="loc-preview-box">' +
        '<div class="loc-preview-title">' + escapeHtml(t(previewTitleKey)) + '</div>' +
        '<div class="loc-preview-chips">' +
        sortedPreview.map(function (f) {
          var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
          return '<button type="button" class="loc-fish-chip" onclick="window.fishaoApp.openPriceModal(' + f.id + ')" title="' + escapeHtml(fName + t('click_for_detail_suffix')) + '">' +
            '<img src="/images/fish_' + f.id + '.webp" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';">' +
            '<span class="loc-fish-chip-name">' + escapeHtml(fName) + '</span>' +
            '<span class="loc-fish-chip-stars">' + (f.rating || 1) + '★</span>' +
            '</button>';
        }).join('') +
        (previewPool.length > 5 ? '<span class="loc-preview-more">+' + (previewPool.length - 5) + '</span>' : '') +
        '</div></div>';
    }

    // Action buttons
    var actionsHtml = '<button type="button" class="pill-btn primary" onclick="window.fishaoApp.openLocationInFishdex(\'' + safeLocKey + '\', \'\', \'\', \'all\')">' +
      escapeHtml(t('loc_btn_show_all', { count: loc.total })) + '</button>';

    if (loc.bitingFishes.length > 0) {
      actionsHtml += '<button type="button" class="pill-btn green" onclick="window.fishaoApp.openLocationInFishdex(\'' + safeLocKey + '\', \'\', \'now\', \'all\')">' +
        escapeHtml(t('loc_btn_show_now', { count: loc.bitingFishes.length })) + '</button>';
    }

    if (isLoggedIn && loc.missingCount > 0) {
      actionsHtml += '<button type="button" class="pill-btn amber" onclick="window.fishaoApp.openLocationInFishdex(\'' + safeLocKey + '\', \'\', \'\', \'missing\')">' +
        escapeHtml(t('loc_btn_show_missing', { count: loc.missingCount })) + '</button>';
    }

    if (isLoggedIn && loc.missingBitingFishes.length > 0) {
      actionsHtml += '<button type="button" class="pill-btn amber" onclick="window.fishaoApp.openLocationInFishdex(\'' + safeLocKey + '\', \'\', \'now\', \'missing\')">' +
        escapeHtml(t('loc_btn_missing_now', { count: loc.missingBitingFishes.length })) + '</button>';
    }

    if (loc.seasonalCount > 0) {
      actionsHtml += '<button type="button" class="pill-btn" onclick="window.fishaoApp.openLocationInCalendar(\'' + safeLocKey + '\')">' +
        escapeHtml(t('loc_btn_seasonal', { count: loc.seasonalCount })) + '</button>';
    }

    if (loc.locKey === 'location_12' && loc.luckyRaftUnlockableTotal > 0) {
      var lrBtnLabel = isLoggedIn
        ? t('loc_btn_lucky_raft_progress', { unlocked: loc.luckyRaftUnlockedCount, total: loc.luckyRaftUnlockableTotal })
        : t('loc_btn_lucky_raft_open');
      actionsHtml += '<button type="button" class="pill-btn" onclick="window.fishaoApp.switchView(\'lucky_raft\')">🎡 ' +
        escapeHtml(lrBtnLabel) + '</button>';
    }

    if (loc.locKey === 'location_108' && loc.fossilUnlockableTotal > 0) {
      var fosBtnLabel = isLoggedIn
        ? t('loc_btn_fossils_progress', { unlocked: loc.fossilUnlockedCount, total: loc.fossilUnlockableTotal })
        : t('loc_btn_fossils_open');
      actionsHtml += '<button type="button" class="pill-btn" onclick="window.fishaoApp.switchView(\'guide_fossils\')">🦴 ' +
        escapeHtml(fosBtnLabel) + '</button>';
    }

    if (loc.locKey === 'location_113' && loc.factoryUnlockableTotal > 0) {
      var facBtnLabel = isLoggedIn
        ? t('loc_btn_factory_progress', { unlocked: loc.factoryUnlockedCount, total: loc.factoryUnlockableTotal })
        : t('loc_btn_factory_open');
      actionsHtml += '<button type="button" class="pill-btn" onclick="window.fishaoApp.openFactoryDecorations()">🛋️ ' +
        escapeHtml(facBtnLabel) + '</button>';
    }

    if (loc.locKey === 'location_300') {
      actionsHtml += '<button type="button" class="pill-btn" onclick="window.fishaoApp.switchView(\'guide_breeding\')" title="' +
        escapeHtml(t('players_open_breeding_guide_title')) + '">🐕 ' +
        escapeHtml(t('players_open_breeding_guide')) + '</button>';
    }

    var isLocLocked = Boolean(loc.lockState && loc.lockState.isLocked);
    var lockOverlayHtml = isLocLocked
      ? '<span class="loc-thumb-lock" aria-hidden="true" title="' + escapeHtml(loc.unlock ? loc.unlock.title : '') + '">🔒</span>'
      : '';

    var thumbHtml;
    if (loc.image) {
      thumbHtml = '<div class="loc-card-thumb' + (loc.image.isIconImg ? ' is-icon-img' : '') + (isLocLocked ? ' is-locked' : '') + '">' +
        '<img class="loc-card-thumb-img" src="' + escapeHtml(loc.image.src) + '" alt="' + safeLocName + '" loading="lazy" decoding="async" ' +
        'onerror="this.parentElement.classList.add(\'fallback-icon\');this.remove();">' +
        '<span class="loc-card-thumb-fallback" aria-hidden="true">' + loc.icon + '</span>' +
        lockOverlayHtml +
        '</div>';
    } else {
      thumbHtml = '<div class="loc-card-thumb fallback-icon' + (isLocLocked ? ' is-locked' : '') + '">' +
        '<span class="loc-card-thumb-fallback" aria-hidden="true">' + loc.icon + '</span>' +
        lockOverlayHtml +
        '</div>';
    }

    var unlockBadgeHtml = '';
    if (loc.unlock) {
      if (loc.unlock.type === 'fish' && loc.unlock.fishId) {
        unlockBadgeHtml = '<button type="button" class="loc-unlock-badge ' + loc.unlock.cls + '" ' +
          'onclick="window.fishaoApp.openPriceModal(' + Number(loc.unlock.fishId) + ')" ' +
          'title="' + escapeHtml(loc.unlock.title) + '">' + escapeHtml(loc.unlock.text) + '</button>';
      } else if (loc.unlock.clickableProfile) {
        unlockBadgeHtml = '<button type="button" class="loc-unlock-badge ' + loc.unlock.cls + '" ' +
          'onclick="window.fishaoApp.openProfileLevelSetup()" ' +
          'title="' + escapeHtml(loc.unlock.title) + '">' + escapeHtml(loc.unlock.text) + '</button>';
      } else if (loc.unlock.clickableBackyard) {
        unlockBadgeHtml = '<button type="button" class="loc-unlock-badge ' + loc.unlock.cls + '" ' +
          'onclick="window.fishaoApp.openProfileModal({ tab: \'backyard\' })" ' +
          'title="' + escapeHtml(loc.unlock.title) + '">' + escapeHtml(loc.unlock.text) + '</button>';
      } else {
        unlockBadgeHtml = '<span class="loc-unlock-badge ' + loc.unlock.cls + '" title="' +
          escapeHtml(loc.unlock.title) + '">' + escapeHtml(loc.unlock.text) + '</span>';
      }
    }

    var completeBadgeHtml = loc.isComplete
      ? '<span class="loc-complete-badge">' + escapeHtml(t('loc_badge_complete')) + '</span>'
      : '';
    var headerRightHtml = (unlockBadgeHtml || completeBadgeHtml)
      ? '<div class="loc-card-header-right">' + unlockBadgeHtml + completeBadgeHtml + '</div>'
      : '';

    var sibiriBannerHtml = '';
    if (loc.locKey === 'location_6' && typeof getSibiriTimerState === 'function') {
      var sibSt = getSibiriTimerState();
      var sibWin = typeof getSibiriThawMinuteWindow === 'function' ? getSibiriThawMinuteWindow() : { label: ':00–:20' };
      var sibStateText = sibSt.isThawed ? t('sibiri_status_thawed') : t('sibiri_status_frozen');
      var sibActionText = sibSt.isThawed
        ? t('sibiri_freezes_in', { time: sibSt.countdownText })
        : t('sibiri_thaws_in', { time: sibSt.countdownText });
      sibiriBannerHtml =
        '<div class="loc-sibiri-status js-sibiri-loc-card ' + (sibSt.isThawed ? 'is-thawed' : 'is-frozen') + '"' +
        ' title="' + escapeHtml(typeof getSibiriTooltipText === 'function' ? getSibiriTooltipText(sibSt) : '') + '">' +
        '<div class="loc-sibiri-left">' +
        '<span class="loc-sibiri-icon" aria-hidden="true">' + (sibSt.isThawed ? '💧' : '❄️') + '</span>' +
        '<span class="loc-sibiri-state">' + escapeHtml(sibStateText) + '</span>' +
        '<span class="loc-sibiri-window">(' + escapeHtml(t('time_sibiri_hourly', { window: sibWin.label })) + ')</span>' +
        '</div>' +
        '<span class="loc-sibiri-countdown">' + escapeHtml(sibActionText) + '</span>' +
        '</div>';
    }

    var accessGuideHtml = '';
    if (loc.locKey === 'location_108') {
      accessGuideHtml =
        '<details class="loc-access-guide">' +
        '<summary class="loc-access-guide-summary">' +
        '<span>🗺️ ' + escapeHtml(t('loc_lost_valley_guide_summary')) + '</span>' +
        '<span class="loc-access-guide-chevron" aria-hidden="true">▾</span>' +
        '</summary>' +
        '<div class="loc-access-guide-body">' +
        '<div class="loc-access-guide-section">' +
        '<div class="loc-access-guide-heading">' + escapeHtml(t('loc_lost_valley_quest_title')) + '</div>' +
        '<ol class="loc-access-guide-steps">' +
        '<li>' + escapeHtml(t('loc_lost_valley_step_1')) + '</li>' +
        '<li>' + escapeHtml(t('loc_lost_valley_step_2')) + '</li>' +
        '<li>' + escapeHtml(t('loc_lost_valley_step_3')) + '</li>' +
        '<li>' + escapeHtml(t('loc_lost_valley_step_4')) + '</li>' +
        '</ol>' +
        '</div>' +
        '<div class="loc-access-guide-section">' +
        '<div class="loc-access-guide-heading">' + escapeHtml(t('loc_lost_valley_entry_title')) + '</div>' +
        '<ol class="loc-access-guide-steps">' +
        '<li>' + escapeHtml(t('loc_lost_valley_entry_1')) + '</li>' +
        '<li>' + escapeHtml(t('loc_lost_valley_entry_2')) + '</li>' +
        '</ol>' +
        '</div>' +
        '</div>' +
        '</details>';
    } else if (loc.locKey === 'location_111') {
      accessGuideHtml =
        '<details class="loc-access-guide">' +
        '<summary class="loc-access-guide-summary">' +
        '<span>🗺️ ' + escapeHtml(t('loc_pirate_cave_guide_summary')) + '</span>' +
        '<span class="loc-access-guide-chevron" aria-hidden="true">▾</span>' +
        '</summary>' +
        '<div class="loc-access-guide-body">' +
        '<div class="loc-access-guide-section">' +
        '<div class="loc-access-guide-heading">' + escapeHtml(t('loc_pirate_cave_req_title')) + '</div>' +
        '<ol class="loc-access-guide-steps">' +
        '<li>' + escapeHtml(t('loc_pirate_cave_step_1')) + '</li>' +
        '<li>' + escapeHtml(t('loc_pirate_cave_step_2')) + '</li>' +
        '<li>' + escapeHtml(t('loc_pirate_cave_step_3')) + '</li>' +
        '<li>' + escapeHtml(t('loc_pirate_cave_step_4')) + '</li>' +
        '</ol>' +
        '</div>' +
        '</div>' +
        '</details>';
    }

    return '<article class="location-card' + (loc.isComplete ? ' is-complete' : '') + (isLocLocked ? ' is-locked' : '') + '">' +
      '<div class="loc-card-header">' +
      '<div class="loc-card-title-row">' +
      thumbHtml +
      '<div class="loc-card-titles">' +
      '<h2 class="loc-card-name">' + safeLocName + '</h2>' +
      '<span class="loc-category-badge cat-' + loc.category + '">' + badgeLabel + '</span>' +
      '</div>' +
      '</div>' +
      headerRightHtml +
      '</div>' +
      '<div class="loc-progress-block">' +
      '<div class="loc-progress-labels">' +
      '<span>' + escapeHtml(t('loc_caught_label')) + ' <strong>' + loc.caughtCount + '</strong> / ' + loc.total + '</span>' +
      '<span class="loc-progress-pct' + (loc.isComplete ? ' complete' : '') + '">' + loc.pct + '%</span>' +
      '</div>' +
      '<div class="caught-progress-track loc-progress-track">' +
      '<div class="caught-progress-fill' + (loc.isComplete ? ' complete' : '') + '" style="width: ' + loc.pct + '%;"></div>' +
      '</div>' +
      '</div>' +
      sibiriBannerHtml +
      accessGuideHtml +
      areasHtml +
      previewHtml +
      '<div class="loc-card-actions">' + actionsHtml + '</div>' +
      '</article>';
  }).join('');
}

/**
 * Preloading 20+ large WebP previews eagerly hurts mobile bandwidth; location cards
 * already use native `<img loading="lazy">` and decode on demand when scrolled into view.
 */
function preloadLocationImages() { }
