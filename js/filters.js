/**
 * FISHAO - Filtering, Search & Sorting Logic (js/filters.js)
 * -------------------------------------------------------------
 * Dynamic filtering of fish records by name, location, specific area,
 * rarity/rating, active time, mission sizes, and market prices.
 */

var _filterDebounceTimer = null;
var _autoScopesByLevel = { backyard: false, club: false, fossils: false, factory: false };

function resetAutoScopesByLevel() {
  _autoScopesByLevel.backyard = false;
  _autoScopesByLevel.club = false;
  _autoScopesByLevel.fossils = false;
  _autoScopesByLevel.factory = false;
}

function scheduleApplyFilters(delayMs) {
  if (_filterDebounceTimer) {
    clearTimeout(_filterDebounceTimer);
  }
  _filterDebounceTimer = setTimeout(function () {
    _filterDebounceTimer = null;
    applyFilters();
  }, typeof delayMs === 'number' ? delayMs : 150);
}

function onSearchInput() {
  scheduleApplyFilters(150);
}

function onRangeSizeInput() {
  document.querySelectorAll(".pill-btn-size").forEach(function (p) { p.classList.remove("active"); });
  scheduleApplyFilters(150);
}

function setSizeFilter(min, max, btn) {
  var minEl = document.getElementById("minSizeInput");
  var maxEl = document.getElementById("maxSizeInput");

  var isAlreadyActive = btn && btn.classList.contains("active");

  document.querySelectorAll(".pill-btn-size").forEach(function (p) { p.classList.remove("active"); });

  if (isAlreadyActive) {
    if (minEl) minEl.value = "";
    if (maxEl) maxEl.value = "";
  } else {
    if (minEl) minEl.value = (min !== null && min !== undefined) ? min : "";
    if (maxEl) maxEl.value = (max !== null && max !== undefined) ? max : "";
    if (btn) btn.classList.add("active");
  }

  applyFilters();
}

function getTodayHighPricePct() {
  var el = document.getElementById("todayHighPricePct");
  if (!el) return 90;
  var val = parseFloat(el.value);
  return (isFinite(val) && val > 0) ? val : 90;
}

function syncTodayHighPriceUI() {
  var isEst = (typeof getPriceDisplayMode === "function") && getPriceDisplayMode() === "estimated";
  var btn = document.getElementById("btnTodayHighPrice");
  if (btn) {
    btn.classList.toggle("active", filterTodayHighPrice);
    if (typeof t === "function") {
      btn.setAttribute("title", t(isEst ? "filter_btn_today_high_price_est_title" : "filter_btn_today_high_price_title"));
    }
  }
  var grp = document.getElementById("todayHighPriceGroup");
  if (grp) grp.classList.toggle("is-active", filterTodayHighPrice);
  var pctEl = document.getElementById("todayHighPricePct");
  var pctWrap = pctEl ? pctEl.parentElement : null;
  if (pctWrap && typeof t === "function") {
    pctWrap.setAttribute("title", t(isEst ? "filter_today_high_pct_est_title" : "filter_today_high_pct_title"));
  }
}

function onTodayHighPricePctInput() {
  var el = document.getElementById("todayHighPricePct");
  var val = el ? parseFloat(el.value) : NaN;
  if (isFinite(val) && val > 0 && !filterTodayHighPrice) {
    filterTodayHighPrice = true;
    syncTodayHighPriceUI();
  }
  if (filterTodayHighPrice) {
    scheduleApplyFilters(150);
  }
}

function toggleTodayHighPrice() {
  filterTodayHighPrice = !filterTodayHighPrice;
  syncTodayHighPriceUI();
  applyFilters();
}

function toggleOnlyCaught() {
  if (!currentUser) {
    showAuthNotice(t('coll_gate_title'));
    return;
  }
  filterOnlyCaught = !filterOnlyCaught;
  var btn = document.getElementById("btnOnlyCaught");
  if (btn) btn.classList.toggle("active", filterOnlyCaught);
  applyFilters();
}

function stripScopeLeadingEmoji(str, emoji) {
  var s = String(str || "");
  if (emoji && s.indexOf(emoji) === 0) return s.slice(emoji.length).trim();
  return s;
}

function getActiveSpecialScopes() {
  var list = [];
  if (filterOnlyBackyard) list.push("backyard");
  if (filterOnlyClubUnlocked) list.push("club");
  if (filterOnlyFossilUnlocked) list.push("fossils");
  if (filterOnlyFactoryUnlocked) list.push("factory");
  return list;
}

function getActiveSpecialScope() {
  var list = getActiveSpecialScopes();
  if (list.length === 1) return list[0];
  return list.length > 1 ? "multi" : "";
}

function closeSpecialScopeMenu() {
  var wrap = document.getElementById("specialScopeWrap");
  var btn = document.getElementById("btnSpecialScope");
  var menu = document.getElementById("specialScopeMenu");
  if (wrap) wrap.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
  if (menu) menu.style.left = "";
}

function openSpecialScopeMenu() {
  var wrap = document.getElementById("specialScopeWrap");
  var btn = document.getElementById("btnSpecialScope");
  var menu = document.getElementById("specialScopeMenu");
  if (!wrap || !btn || !menu) return;
  updateSpecialScopeUI();
  if (typeof closeAllMultiSelects === "function") closeAllMultiSelects();
  if (typeof closeBaitCustomMenu === "function") closeBaitCustomMenu();
  menu.classList.remove("align-right");
  menu.style.left = "";
  wrap.classList.add("open");
  btn.setAttribute("aria-expanded", "true");
  try {
    var rect = wrap.getBoundingClientRect();
    var menuW = menu.offsetWidth || 268;
    var overflowsRight = (rect.left + menuW > window.innerWidth - 12);
    var fitsAlignRight = (rect.right - menuW >= 8);
    if (overflowsRight && fitsAlignRight) {
      menu.classList.add("align-right");
    } else if (overflowsRight) {
      var clampedLeft = Math.max(8 - rect.left, window.innerWidth - 12 - menuW - rect.left);
      menu.style.left = Math.round(clampedLeft) + "px";
    }
  } catch (e) { }
}

function toggleSpecialScopeMenu(ev) {
  if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
  var wrap = document.getElementById("specialScopeWrap");
  if (!wrap) return;
  if (wrap.classList.contains("open")) {
    closeSpecialScopeMenu();
  } else {
    openSpecialScopeMenu();
  }
}

function setSpecialScopeFilter(scope, opts) {
  var options = opts || {};
  var rawList = Array.isArray(scope) ? scope : (scope ? [scope] : []);
  var validKeys = { backyard: true, club: true, fossils: true, factory: true };
  var wanted = [];
  for (var i = 0; i < rawList.length; i++) {
    var k = rawList[i];
    if (validKeys[k] && wanted.indexOf(k) === -1) wanted.push(k);
  }

  if (wanted.length && (typeof currentUser === "undefined" || !currentUser)) {
    closeSpecialScopeMenu();
    if (typeof showAuthNotice === "function") {
      var onlyClub = wanted.length === 1 && wanted[0] === "club";
      showAuthNotice(t(onlyClub ? "auth_notice_club" : "coll_gate_title"));
    }
    return false;
  }
  if (wanted.indexOf("club") !== -1 && (typeof currentClubId === "undefined" || !currentClubId)) {
    wanted = wanted.filter(function (k) { return k !== "club"; });
    if (!wanted.length) {
      closeSpecialScopeMenu();
      if (typeof showAuthNotice === "function") showAuthNotice(t("auth_notice_club"));
      return false;
    }
  }
  if (currentView !== "all") {
    wanted = wanted.filter(function (k) { return k === "backyard"; });
  }

  if (!options.fromPlayerLevel) {
    resetAutoScopesByLevel();
  }
  filterOnlyBackyard = wanted.indexOf("backyard") !== -1;
  filterOnlyClubUnlocked = wanted.indexOf("club") !== -1;
  filterOnlyFossilUnlocked = wanted.indexOf("fossils") !== -1;
  filterOnlyFactoryUnlocked = wanted.indexOf("factory") !== -1;

  if (!options.keepOpen) {
    closeSpecialScopeMenu();
  }
  updateSpecialScopeUI();
  if (!options.skipRender && typeof applyFilters === "function") {
    applyFilters();
  }
  return true;
}

function toggleSpecialScopeOption(scope, evOrOpts) {
  var isEvent = evOrOpts && typeof evOrOpts.stopPropagation === "function";
  if (isEvent) evOrOpts.stopPropagation();
  var options = (!isEvent && evOrOpts && typeof evOrOpts === "object") ? evOrOpts : {};

  if (scope !== "backyard" && scope !== "club" && scope !== "fossils" && scope !== "factory") return false;

  var isCurrentlyOn = (scope === "backyard" && filterOnlyBackyard) ||
    (scope === "club" && filterOnlyClubUnlocked) ||
    (scope === "fossils" && filterOnlyFossilUnlocked) ||
    (scope === "factory" && filterOnlyFactoryUnlocked);
  var nextOn = !isCurrentlyOn;

  if (nextOn) {
    if (typeof currentUser === "undefined" || !currentUser) {
      closeSpecialScopeMenu();
      if (typeof showAuthNotice === "function") {
        showAuthNotice(t(scope === "club" ? "auth_notice_club" : "coll_gate_title"));
      }
      return false;
    }
    if (scope === "club" && (typeof currentClubId === "undefined" || !currentClubId)) {
      closeSpecialScopeMenu();
      if (typeof showAuthNotice === "function") showAuthNotice(t("auth_notice_club"));
      return false;
    }
    if (currentView !== "all" && scope !== "backyard") {
      return false;
    }
  }

  _autoScopesByLevel[scope] = false;
  if (scope === "backyard") filterOnlyBackyard = nextOn;
  else if (scope === "club") filterOnlyClubUnlocked = nextOn;
  else if (scope === "fossils") filterOnlyFossilUnlocked = nextOn;
  else if (scope === "factory") filterOnlyFactoryUnlocked = nextOn;

  if (options.closeMenu) {
    closeSpecialScopeMenu();
  }
  updateSpecialScopeUI();
  if (!options.skipRender && typeof applyFilters === "function") {
    applyFilters();
  }
  return true;
}

function updateSpecialScopeUI() {
  var wrap = document.getElementById("specialScopeWrap");
  var btn = document.getElementById("btnSpecialScope");
  var iconEl = document.getElementById("btnSpecialScopeIcon");
  var textEl = document.getElementById("btnSpecialScopeText");
  var clearEl = document.getElementById("btnSpecialScopeClear");
  var menuEl = document.getElementById("specialScopeMenu");

  var isLoggedIn = Boolean(typeof currentUser !== "undefined" && currentUser);
  var showWrap = isLoggedIn && currentView === "all";
  var hasClub = isLoggedIn && Boolean(typeof currentClubId !== "undefined" && currentClubId);
  var splitGroup = document.getElementById("myLocationsSplitGroup");
  var countEl = document.getElementById("btnSpecialScopeCount");

  if (!showWrap) {
    if (filterOnlyBackyard) filterOnlyBackyard = false;
    if (filterOnlyClubUnlocked) filterOnlyClubUnlocked = false;
    if (filterOnlyFossilUnlocked) filterOnlyFossilUnlocked = false;
    if (filterOnlyFactoryUnlocked) filterOnlyFactoryUnlocked = false;
    resetAutoScopesByLevel();
    closeSpecialScopeMenu();
  } else if (!hasClub && filterOnlyClubUnlocked) {
    filterOnlyClubUnlocked = false;
    _autoScopesByLevel.club = false;
  }

  if (splitGroup) {
    splitGroup.classList.toggle("is-hidden", !showWrap);
  }
  if (!wrap || !btn) return;
  wrap.style.display = showWrap ? "" : "none";
  if (!showWrap) {
    if (splitGroup) splitGroup.classList.remove("has-scope-active");
    return;
  }

  var activeScopes = getActiveSpecialScopes();
  btn.classList.remove("active", "scope-backyard", "scope-club", "scope-fossils", "scope-factory", "scope-multi");
  if (splitGroup) splitGroup.classList.toggle("has-scope-active", activeScopes.length > 0);
  if (countEl) {
    countEl.textContent = String(activeScopes.length);
  }

  var scopeMeta = {
    backyard: { icon: '<svg class="ui-icon ui-icon-sm"><use href="#icon-home"/></svg>', label: stripScopeLeadingEmoji(t("filter_btn_only_backyard"), "🏡"), cls: "scope-backyard" },
    club: { icon: '<svg class="ui-icon ui-icon-sm"><use href="#icon-trophy"/></svg>', label: stripScopeLeadingEmoji(t("filter_btn_only_club_unlocked"), "🏆"), cls: "scope-club" },
    fossils: { icon: '<svg class="ui-icon ui-icon-sm"><use href="#icon-fossil"/></svg>', label: stripScopeLeadingEmoji(t("filter_btn_only_fossil_unlocked"), "🦴"), cls: "scope-fossils" },
    factory: { icon: '🛋️', label: stripScopeLeadingEmoji(t("filter_btn_only_factory_unlocked"), "🛋️"), cls: "scope-factory" }
  };

  if (activeScopes.length === 1 && scopeMeta[activeScopes[0]]) {
    var m = scopeMeta[activeScopes[0]];
    btn.classList.add("active", m.cls);
    if (iconEl) iconEl.innerHTML = '<svg class="ui-icon ui-icon-sm"><use href="#icon-unlock"/></svg>';
    if (textEl) textEl.textContent = m.label;
    if (clearEl) clearEl.style.display = "";
    btn.title = t("filter_btn_special_scope") + ": " + m.label;
  } else if (activeScopes.length > 1) {
    btn.classList.add("active", "scope-multi");
    if (iconEl) iconEl.innerHTML = '<svg class="ui-icon ui-icon-sm"><use href="#icon-unlock"/></svg>';
    if (textEl) {
      textEl.textContent = t("filter_btn_special_scope") + " (" + activeScopes.length + ")";
    }
    if (clearEl) clearEl.style.display = "";
    btn.title = t("filter_btn_special_scope") + ": " + activeScopes.map(function (k) { return scopeMeta[k].label; }).join(", ");
  } else {
    if (iconEl) iconEl.innerHTML = '<svg class="ui-icon ui-icon-sm"><use href="#icon-unlock"/></svg>';
    if (textEl) textEl.textContent = t("filter_btn_special_scope");
    if (clearEl) clearEl.style.display = "none";
    btn.title = t("filter_scope_trigger_title") || t("filter_btn_special_scope_title");
  }

  if (!menuEl) return;

  var backyardCount = (typeof backyardFishIds !== "undefined" && backyardFishIds) ? backyardFishIds.size : 0;
  var clubUnlockedCount = (hasClub && typeof getUnlockedClubFishIds === "function") ? getUnlockedClubFishIds().length : 0;
  var clubTotalCount = (typeof clubFishes !== "undefined" && Array.isArray(clubFishes)) ? clubFishes.length : 80;
  var fossilUnlockedCount = (typeof getUnlockedFossilFishIds === "function") ? getUnlockedFossilFishIds().length : 0;
  var fossilTotalCount = 0;
  if (typeof allFishes !== "undefined" && Array.isArray(allFishes)) {
    for (var fi = 0; fi < allFishes.length; fi++) {
      if (allFishes[fi] && allFishes[fi].fossil_collection) fossilTotalCount++;
    }
  }
  if (!fossilTotalCount) fossilTotalCount = 45;

  var options = [
    {
      key: "backyard",
      cls: "opt-backyard",
      icon: scopeMeta.backyard.icon,
      title: scopeMeta.backyard.label,
      desc: t("filter_scope_desc_backyard"),
      count: String(backyardCount)
    }
  ];
  if (hasClub) {
    options.push({
      key: "club",
      cls: "opt-club",
      icon: scopeMeta.club.icon,
      title: scopeMeta.club.label,
      desc: t("filter_scope_desc_club"),
      count: clubUnlockedCount + "/" + clubTotalCount
    });
  }
  var factoryPoolForMenu = (typeof getActiveFactoryPool === "function") ? getActiveFactoryPool() : null;
  var factoryUnlockedCount = factoryPoolForMenu ? factoryPoolForMenu.size : 0;
  var factoryTotalCount = 0;
  if (typeof allFishes !== "undefined" && Array.isArray(allFishes)) {
    for (var facI = 0; facI < allFishes.length; facI++) {
      if (allFishes[facI] && typeof requiresFactoryUnlock === "function" && requiresFactoryUnlock(allFishes[facI])) {
        factoryTotalCount++;
      }
    }
  }
  if (!factoryTotalCount) factoryTotalCount = 5;

  options.push({
    key: "fossils",
    cls: "opt-fossils",
    icon: scopeMeta.fossils.icon,
    title: scopeMeta.fossils.label,
    desc: t("filter_scope_desc_fossils"),
    count: fossilUnlockedCount + "/" + fossilTotalCount
  });
  options.push({
    key: "factory",
    cls: "opt-factory",
    icon: scopeMeta.factory.icon,
    title: scopeMeta.factory.label,
    desc: t("filter_scope_desc_factory"),
    count: factoryUnlockedCount + "/" + factoryTotalCount
  });

  var html = '<div class="special-scope-menu-header">' + escapeHtml(t("filter_scope_menu_header")) + '</div>';
  html += options.map(function (opt) {
    var isActive = activeScopes.indexOf(opt.key) !== -1;
    return '<button type="button" role="menuitemcheckbox" aria-checked="' + (isActive ? "true" : "false") + '" ' +
      'class="special-scope-option ' + opt.cls + (isActive ? " active" : "") + '" ' +
      'onclick="window.fishaoApp.toggleSpecialScopeOption(\'' + opt.key + '\', event)">' +
      '<span class="special-scope-opt-icon" aria-hidden="true">' + opt.icon + '</span>' +
      '<span class="special-scope-opt-body">' +
      '<span class="special-scope-opt-title">' + escapeHtml(opt.title) + '</span>' +
      '<span class="special-scope-opt-desc">' + escapeHtml(opt.desc) + '</span>' +
      '</span>' +
      '<span class="special-scope-opt-meta">' +
      '<span class="special-scope-opt-count">' + escapeHtml(opt.count) + '</span>' +
      (isActive ? '<span class="special-scope-opt-check" aria-hidden="true">✓</span>' : '') +
      '</span>' +
      '</button>';
  }).join('');

  if (activeScopes.length) {
    html += '<button type="button" role="menuitem" class="special-scope-reset" onclick="window.fishaoApp.setSpecialScopeFilter(\'\')">' +
      '✕ ' + escapeHtml(t("filter_scope_reset")) +
      '</button>';
  }
  menuEl.innerHTML = html;
}

if (typeof document !== "undefined") {
  document.addEventListener("click", function (ev) {
    var wrap = document.getElementById("specialScopeWrap");
    if (wrap && wrap.classList.contains("open") && !wrap.contains(ev.target)) {
      closeSpecialScopeMenu();
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      var wrap = document.getElementById("specialScopeWrap");
      if (wrap && wrap.classList.contains("open")) {
        closeSpecialScopeMenu();
      }
    }
  });
}

function toggleOnlyBackyard() {
  toggleSpecialScopeOption("backyard", { closeMenu: true });
}

function syncMissingShinyUI() {
  var cb = document.getElementById("filterMissingShinyCheckbox");
  if (cb) cb.checked = (collectionFilterMode === "missing_shiny");
  var groupBtn = document.getElementById("collFilterMissingShiny");
  if (groupBtn) groupBtn.classList.toggle("active", collectionFilterMode === "missing_shiny");
}

function toggleMissingShiny(force) {
  if (!currentUser) {
    if (collectionFilterMode === "missing_shiny") collectionFilterMode = "all";
    syncMissingShinyUI();
    showAuthNotice(t('coll_gate_title'));
    return;
  }
  var want = (typeof force === "boolean") ? force : (collectionFilterMode !== "missing_shiny");
  collectionFilterMode = want ? "missing_shiny" : "all";
  syncMissingShinyUI();
  applyFilters();
}

function toggleNowActive() {
  filterNowActive = !filterNowActive;
  document.getElementById("btnNow").classList.toggle("active", filterNowActive);
  document.getElementById("timeFilter").value = filterNowActive ? "now" : "";
  applyFilters();
}

function onSortByChange() {
  applyFilters();
}

function toggleBestChanceSort() {
  if (currentView === "market" || currentView === "lucky_raft") return;
  var sortEl = document.getElementById("sortBy");
  if (!sortEl) return;
  if (sortEl.value === "chance_desc") {
    sortEl.value = "name_asc";
  } else {
    sortEl.value = "chance_desc";
  }
  applyFilters();
}

function setCollectionFilter(mode, btn) {
  if (mode !== 'all' && !currentUser) {
    showAuthNotice(t('coll_gate_title'));
    return;
  }
  collectionFilterMode = mode;
  document.querySelectorAll("#bannerCollection .btn-group-pills .pill-btn").forEach(function (b) {
    b.classList.remove("active");
  });
  if (btn) btn.classList.add("active");
  applyFilters();
}

function applyFilters() {
  if (typeof isTableViewActive === "function" && !isTableViewActive()) {
    _tableViewDirty = true;
    updateCaughtStats();
    return;
  }
  _tableViewDirty = false;
  updateClubStats();
  syncBaitSelectIcon('baitFilter', 'baitFilterIcon');

  var searchEl = document.getElementById("search");
  var q = searchEl ? searchEl.value.trim() : "";
  var bait = document.getElementById("baitFilter").value;
  var ratingValues = ratingFilterValues;
  var selectedLocations = locationFilterValues;
  var location = selectedLocations.length === 1 ? selectedLocations[0] : "";
  var areaEl = document.getElementById("areaFilter");
  var area = areaEl ? areaEl.value : "";
  var timeVal = document.getElementById("timeFilter").value;
  var sortBy = document.getElementById("sortBy").value;
  var hideLockedCheckbox = document.getElementById("hideLockedCheckbox");
  var hideLocked = hideLockedCheckbox ? hideLockedCheckbox.checked : false;
  var filterUncaught = document.getElementById("filterUncaughtCheckbox") ? document.getElementById("filterUncaughtCheckbox").checked : false;

  // Keep the club-view toggle and the collection pill in sync with the global flag.
  syncMissingShinyUI();

  var minEl = document.getElementById("minSizeInput");
  var maxEl = document.getElementById("maxSizeInput");
  var minSize = minEl && minEl.value !== "" ? parseFloat(minEl.value) : NaN;
  var maxSize = maxEl && maxEl.value !== "" ? parseFloat(maxEl.value) : NaN;

  filterNowActive = (timeVal === "now");
  var btnNow = document.getElementById("btnNow");
  if (btnNow) btnNow.classList.toggle("active", filterNowActive);

  var btnBestChance = document.getElementById("btnBestChance");
  if (btnBestChance) btnBestChance.classList.toggle("active", sortBy === "chance_desc");

  var dataset = currentView === "club" ? clubFishes : allFishes;
  if (currentView === "moray") {
    dataset = allFishes.filter(function (f) { return (f.locations || []).indexOf(MORAY_LOCATION_KEY) !== -1; });
    location = MORAY_LOCATION_KEY;
    selectedLocations = [];
  } else if (currentView === "lucky_raft") {
    dataset = (typeof getLuckyRaftFishes === "function")
      ? getLuckyRaftFishes()
      : allFishes.filter(function (f) { return (f.locations || []).indexOf(LUCKY_RAFT_LOCATION_KEY) !== -1; });
    location = LUCKY_RAFT_LOCATION_KEY;
    selectedLocations = [];
  }
  var todayISO = filterTodayHighPrice ? getTodayISO() : "";
  var todayHighPct = filterTodayHighPrice ? getTodayHighPricePct() : 90;
  var priceMode = (typeof getPriceDisplayMode === "function") ? getPriceDisplayMode() : "known";
  var filterNowCtx = (timeVal === "now" && typeof createTimeNowContext === "function")
    ? createTimeNowContext()
    : null;
  var isScopedBackyardMode = Boolean(
    filterOnlyBackyard &&
    selectedLocations.length &&
    currentView !== "club" &&
    selectedLocations.indexOf("location_300") !== -1
  );
  var isScopedClubMode = Boolean(
    filterOnlyClubUnlocked &&
    selectedLocations.length &&
    currentView !== "club" &&
    selectedLocations.indexOf("location_112") !== -1
  );
  var isScopedFossilMode = Boolean(
    filterOnlyFossilUnlocked &&
    selectedLocations.length &&
    currentView !== "club" &&
    selectedLocations.indexOf("location_108") !== -1
  );
  var isScopedFactoryMode = Boolean(
    filterOnlyFactoryUnlocked &&
    selectedLocations.length &&
    currentView !== "club" &&
    selectedLocations.indexOf("location_113") !== -1
  );
  var standaloneBackyard = Boolean(filterOnlyBackyard && !isScopedBackyardMode);
  var standaloneClub = Boolean(filterOnlyClubUnlocked && currentView === "all" && !isScopedClubMode);
  var standaloneFossils = Boolean(filterOnlyFossilUnlocked && currentView === "all" && !isScopedFossilMode);
  var standaloneFactory = Boolean(filterOnlyFactoryUnlocked && currentView === "all" && !isScopedFactoryMode);
  var hasStandaloneScope = standaloneBackyard || standaloneClub || standaloneFossils || standaloneFactory;
  var timeLocFilter = (currentView === "club")
    ? "location_112"
    : (selectedLocations.length ? selectedLocations : location);

  var filtered = dataset.filter(function (f) {
    if (currentView === "club") {
      if (hideLocked) {
        var status = getUnlockStatus(f, currentClubPoints);
        if (!status.isUnlocked) return false;
      }
    }

    if (q) {
      var isMatch = (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function')
        ? window.FISHAO_I18N.matchesFishSearch(f, q)
        : (normStr(f.name).includes(normStr(q)));
      if (!isMatch) return false;
    }

    if (bait && (!Array.isArray(f.baits) || !f.baits.includes(bait))) return false;

    if (ratingValues.length && !matchesFishRatingFilter(f, ratingValues)) return false;

    if (selectedLocations.length && currentView !== "club") {
      var matchesAnyLoc = selectedLocations.some(function (loc) {
        if (loc === "location_300" && isScopedBackyardMode) {
          return Boolean(f.locations && f.locations.includes("location_300") && backyardFishIds.has(f.id));
        }
        if (loc === "location_112" && isScopedClubMode) {
          return Boolean(
            f.locations && f.locations.includes("location_112") &&
            (typeof getUnlockStatus !== "function" || getUnlockStatus(f, currentClubPoints).isUnlocked)
          );
        }
        if (loc === "location_12" && filterPlayerLevelActive && typeof currentUser !== "undefined" && currentUser && typeof isLuckyRaftFishUnlocked === "function") {
          return Boolean(f.locations && f.locations.includes("location_12") && isLuckyRaftFishUnlocked(f));
        }
        if (loc === "location_108" && isScopedFossilMode && typeof isFossilFishUnlocked === "function") {
          return Boolean(f.locations && f.locations.includes("location_108") && isFossilFishUnlocked(f));
        }
        if (loc === "location_113" && isScopedFactoryMode && typeof isFactoryFishUnlocked === "function") {
          return Boolean(f.locations && f.locations.includes("location_113") && isFactoryFishUnlocked(f));
        }
        return (f.locations && f.locations.includes(loc)) ||
          (f.places && f.places.includes(loc));
      });
      if (!matchesAnyLoc) return false;
    }
    if (area === AREA_FILTER_ANY) {
      // "Anywhere": keep only fish with no specific area in the selected location.
      if (getFishPlacesForLocation(f, location).indexOf(null) === -1) return false;
    } else if (area && !(f.places && f.places.includes(area))) return false;

    if (!isNaN(minSize) && f.max_l < minSize) return false;
    if (!isNaN(maxSize) && f.min_l > maxSize) return false;

    if (timeVal && !matchesFishTimeFilter(f, timeVal, filterNowCtx, timeLocFilter)) return false;

    if (filterTodayHighPrice) {
      var entries = (typeof getNormalizedFishPrices === "function")
        ? getNormalizedFishPrices(f.id)
        : normalizePriceEntries(getFishPrices(f.id));
      if (!entries.length) return false;
      var todayMax = 0;
      for (var ti = 0; ti < entries.length; ti++) {
        if (entries[ti].date === todayISO && entries[ti].price > todayMax) {
          todayMax = entries[ti].price;
        }
      }
      if (!(todayMax > 0)) return false;
      var hasTodayHigh = (typeof isTodayPriceHigh === "function")
        ? isTodayPriceHigh(todayMax, entries, f.id, todayHighPct, priceMode)
        : (function () {
            var refMax = 0;
            if (priceMode === "estimated") {
              var estPrice = (typeof getEstimatedPrice === "function") ? getEstimatedPrice(f.id) : null;
              if (estPrice && estPrice.max > 0) refMax = estPrice.max;
            } else {
              for (var ei = 0; ei < entries.length; ei++) {
                if (entries[ei].price > refMax) refMax = entries[ei].price;
              }
            }
            return refMax > 0 && todayMax >= refMax * (todayHighPct / 100);
          })();
      if (!hasTodayHigh) return false;
    }

    if (currentView === "moray") {
      if (morayFilterMissingLocal && morayCaughtIds.has(f.id)) return false;
      if (morayFilterMissingCollection && caughtFishIds.has(f.id)) return false;
      if (morayFilterMissingShiny && shinyFishIds.has(f.id)) return false;
    }
    if (currentView === "lucky_raft" && typeof currentUser !== "undefined" && currentUser) {
      if (luckyRaftFilterMode === "unlocked" && !isLuckyRaftFishUnlocked(f)) return false;
      if (luckyRaftFilterMode === "locked" && (!requiresLuckyRaftUnlock(f) || isLuckyRaftFishUnlocked(f))) return false;
      if (luckyRaftFilterMode === "missing" && caughtFishIds.has(f.id)) return false;
      if (luckyRaftFilterMode === "missing_shiny" && shinyFishIds.has(f.id)) return false;
    }
    if (filterUncaught && caughtFishIds.has(f.id)) return false;
    if (filterOnlyCaught && !caughtFishIds.has(f.id)) return false;
    if (collectionFilterMode === "missing_shiny" && shinyFishIds.has(f.id)) return false;
    if (hasStandaloneScope) {
      var matchesStandalone = false;
      if (standaloneBackyard && backyardFishIds.has(f.id)) matchesStandalone = true;
      if (!matchesStandalone && standaloneClub && f.is_club && (typeof getUnlockStatus !== "function" || getUnlockStatus(f, currentClubPoints).isUnlocked)) {
        matchesStandalone = true;
      }
      if (!matchesStandalone && standaloneFossils && f.fossil_collection && (typeof isFossilFishUnlocked !== "function" || isFossilFishUnlocked(f))) {
        matchesStandalone = true;
      }
      if (!matchesStandalone && standaloneFactory && typeof requiresFactoryUnlock === "function" && requiresFactoryUnlock(f) && (typeof isFactoryFishUnlocked !== "function" || isFactoryFishUnlocked(f))) {
        matchesStandalone = true;
      }
      if (!matchesStandalone) return false;
    }
    if (filterOnlyBasket && !basketFishIds.has(f.id)) return false;
    if (activePlayerBackyardFilter && activePlayerBackyardFilter.fishIds && !activePlayerBackyardFilter.fishIds.has(f.id)) return false;

    if (currentView === "all" || currentView === "market") {
      if (collectionFilterMode === "caught" && !caughtFishIds.has(f.id)) return false;
      if (collectionFilterMode === "missing" && caughtFishIds.has(f.id)) return false;
    }

    return true;
  });

  // Sorting
  var curLang = getLang();
  if (sortBy === "chance_desc" || sortBy === "chance_asc") {
    var chanceMap = new Map();
    var timeModeForSort = filterNowActive ? 'now' : 'overlap';
    var sortNowCtx = (timeModeForSort === 'now')
      ? (filterNowCtx || (typeof createTimeNowContext === "function" ? createTimeNowContext() : null))
      : null;
    var locForSort = (currentView === "club") ? "location_112" : (location || "");
    var backyardPoolForSort = (typeof getActiveBackyardPool === "function") ? getActiveBackyardPool() : null;
    var luckyRaftPoolForSort = (typeof getActiveLuckyRaftPool === "function") ? getActiveLuckyRaftPool() : null;
    var fossilPoolForSort = (typeof getActiveFossilPool === "function") ? getActiveFossilPool() : null;
    var factoryPoolForSort = (typeof getActiveFactoryPool === "function") ? getActiveFactoryPool() : null;
    var getChanceData = function (f) {
      if (chanceMap.has(f.id)) return chanceMap.get(f.id);
      var rec = (typeof computeFishBaitRecommendations === "function")
        ? computeFishBaitRecommendations(f, {
          timeMode: timeModeForSort,
          filterLoc: locForSort,
          filterArea: area || "",
          onlyUnlockedClub: (currentView === "club" && hideLocked) || (currentView === "all" && filterOnlyClubUnlocked),
          backyardPool: backyardPoolForSort,
          luckyRaftPool: luckyRaftPoolForSort,
          fossilPool: fossilPoolForSort,
          factoryPool: factoryPoolForSort,
          nowCtx: sortNowCtx
        })
        : null;
      var topSpot = (rec && rec.spots && rec.spots.length) ? rec.spots[0] : null;
      var topBait = (topSpot && topSpot.bestBait) ? topSpot.bestBait : null;
      var data = {
        topBait: topBait,
        rawChance: topBait ? (typeof topBait.rawChance === "number" ? topBait.rawChance : topBait.chancePct) : 0,
        chancePct: topBait ? topBait.chancePct : 0
      };
      chanceMap.set(f.id, data);
      return data;
    };

    var compareTopBait = function (ca, cb) {
      if (!ca.topBait && !cb.topBait) return 0;
      if (!ca.topBait) return 1;
      if (!cb.topBait) return -1;
      if (typeof compareBaitScores === "function") {
        return compareBaitScores(ca.topBait, cb.topBait);
      }
      return (ca.topBait.competitorWeight - cb.topBait.competitorWeight) ||
        (ca.topBait.competitorCount - cb.topBait.competitorCount);
    };

    if (sortBy === "chance_desc") {
      filtered.sort(function (a, b) {
        var ca = getChanceData(a);
        var cb = getChanceData(b);
        return (cb.chancePct - ca.chancePct) ||
          (cb.rawChance - ca.rawChance) ||
          compareTopBait(ca, cb) ||
          (b.rating - a.rating) ||
          (b.id - a.id);
      });
    } else {
      filtered.sort(function (a, b) {
        var ca = getChanceData(a);
        var cb = getChanceData(b);
        return (ca.chancePct - cb.chancePct) ||
          (ca.rawChance - cb.rawChance) ||
          compareTopBait(cb, ca) ||
          (a.rating - b.rating) ||
          (a.id - b.id);
      });
    }
  } else if (sortBy === "price_desc" || sortBy === "price_asc") {
    var maxPriceMap = Object.create(null);
    for (var mpi = 0; mpi < filtered.length; mpi++) {
      var mpf = filtered[mpi];
      if (priceMode === "estimated") {
        var estSort = (typeof getEstimatedPrice === "function") ? getEstimatedPrice(mpf.id) : null;
        maxPriceMap[mpf.id] = (estSort && estSort.max > 0) ? estSort.max : 0;
      } else {
        maxPriceMap[mpf.id] = (getMaxPrice(mpf.id) || {}).price || 0;
      }
    }
    if (sortBy === "price_desc") {
      filtered.sort(function (a, b) {
        return maxPriceMap[b.id] - maxPriceMap[a.id] || b.rating - a.rating;
      });
    } else {
      filtered.sort(function (a, b) {
        var pa = maxPriceMap[a.id] || 999999;
        var pb = maxPriceMap[b.id] || 999999;
        return pa - pb || b.rating - a.rating;
      });
    }
  } else if (sortBy === "name_asc") {
    var useMarketNameSort = (currentView === "market");
    filtered.sort(function (a, b) {
      var nameA = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(a) : a.name;
      var nameB = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(b) : b.name;
      return (useMarketNameSort && window.FISHAO_I18N && window.FISHAO_I18N.compareFishNames)
        ? window.FISHAO_I18N.compareFishNames(nameA, nameB)
        : nameA.localeCompare(nameB, curLang);
    });
  } else if (sortBy === "name_desc") {
    var useMarketNameSortDesc = (currentView === "market");
    filtered.sort(function (a, b) {
      var nameA = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(a) : a.name;
      var nameB = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(b) : b.name;
      return (useMarketNameSortDesc && window.FISHAO_I18N && window.FISHAO_I18N.compareFishNames)
        ? window.FISHAO_I18N.compareFishNames(nameB, nameA)
        : nameB.localeCompare(nameA, curLang);
    });
  } else if (sortBy === "rating_desc") {
    filtered.sort(function (a, b) { return b.rating - a.rating || b.avg_l - a.avg_l; });
  } else if (sortBy === "rating_asc") {
    filtered.sort(function (a, b) { return a.rating - b.rating || a.avg_l - b.avg_l; });
  } else if (sortBy === "avg_desc") {
    filtered.sort(function (a, b) { return b.avg_l - a.avg_l; });
  } else if (sortBy === "avg_asc") {
    filtered.sort(function (a, b) { return a.avg_l - b.avg_l; });
  } else if (sortBy === "max_desc" || sortBy === "length_desc") {
    filtered.sort(function (a, b) { return b.max_l - a.max_l; });
  } else if (sortBy === "max_asc" || sortBy === "length_asc") {
    filtered.sort(function (a, b) { return a.max_l - b.max_l; });
  } else if (sortBy === "points_desc") {
    filtered.sort(function (a, b) { return (b.points || 0) - (a.points || 0); });
  } else if (sortBy === "points_asc") {
    filtered.sort(function (a, b) { return (a.points || 999999) - (b.points || 999999); });
  } else {
    var useMarketNameSortFallback = (currentView === "market");
    filtered.sort(function (a, b) {
      var nameA = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(a) : a.name;
      var nameB = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(b) : b.name;
      return (useMarketNameSortFallback && window.FISHAO_I18N && window.FISHAO_I18N.compareFishNames)
        ? window.FISHAO_I18N.compareFishNames(nameA, nameB)
        : nameA.localeCompare(nameB, curLang);
    });
  }

  // Localized active filter summary
  var filterNotes = [];
  if (currentView === "club" && hideLocked) filterNotes.push(t('filter_note_unlocked'));
  if (sortBy === "chance_desc") filterNotes.push(t('filter_note_sort_chance'));
  if (filterTodayHighPrice) {
    filterNotes.push(t(priceMode === "estimated" ? 'filter_note_today_high_price_est' : 'filter_note_today_high_price', { pct: todayHighPct }));
  }
  if (filterOnlyCaught) {
    filterNotes.push(t('filter_note_only_caught'));
  }
  if (standaloneBackyard) {
    filterNotes.push(t('filter_note_only_backyard'));
  }
  if (standaloneClub) {
    filterNotes.push(t('filter_note_only_club_unlocked'));
  }
  if (standaloneFossils) {
    filterNotes.push(t('filter_note_only_fossil_unlocked'));
  }
  if (filterOnlyBasket) {
    filterNotes.push(t('filter_note_only_basket', { count: basketFishIds.size }));
  }
  if (activePlayerBackyardFilter && activePlayerBackyardFilter.displayName) {
    filterNotes.push(t('filter_note_player_backyard', { name: activePlayerBackyardFilter.displayName }));
  }
  if (collectionFilterMode === "missing_shiny") {
    filterNotes.push(t('filter_note_missing_shiny'));
  }
  if (selectedLocations.length && currentView !== "club") {
    var locNames = selectedLocations.map(function (loc) {
      var label = window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(loc) : loc;
      if (loc === "location_300" && isScopedBackyardMode) {
        return label + " (" + t('filter_note_only_backyard') + ")";
      }
      if (loc === "location_112" && isScopedClubMode) {
        return label + " (" + stripScopeLeadingEmoji(t('filter_note_only_club_unlocked'), "🏆") + ")";
      }
      if (loc === "location_108" && isScopedFossilMode) {
        return label + " (" + stripScopeLeadingEmoji(t('filter_note_only_fossil_unlocked'), "🦴") + ")";
      }
      return label;
    }).join(', ');
    filterNotes.push(t('filter_note_location', { name: locNames }));
  }
  if (area) {
    var areaName = area === AREA_FILTER_ANY
      ? t('opt_area_any')
      : (window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(area) : area);
    filterNotes.push(t('filter_note_area', { name: areaName }));
  }
  if (bait) {
    filterNotes.push('__BAIT_INLINE__');
  }
  if (ratingValues.length) {
    var starStr = sortMultiSelectValuesDesc(ratingValues).map(function (v) {
      return getMultiSelectLabel(v, 'opt_rating_all');
    }).join(', ');
    filterNotes.push(t('filter_note_rating', { stars: starStr }));
  }
  if (filterUncaught) filterNotes.push(t('filter_note_uncaught'));

  if (!isNaN(minSize) && !isNaN(maxSize)) {
    filterNotes.push(t('filter_note_size_range', { min: minSize, max: maxSize }));
  } else {
    if (!isNaN(minSize)) filterNotes.push(t('filter_note_size_min', { min: minSize }));
    if (!isNaN(maxSize)) filterNotes.push(t('filter_note_size_max', { max: maxSize }));
  }

  if (timeVal) {
    if (timeVal === "now") {
      var now = new Date();
      var nowH = userTimezone === "utc" ? now.getUTCHours() : now.getHours();
      var nowM = userTimezone === "utc" ? now.getUTCMinutes() : now.getMinutes();
      var timeStr = nowH.toString().padStart(2, '0') + ":" + nowM.toString().padStart(2, '0') + (userTimezone === "utc" ? " UTC" : "");
      filterNotes.push(t('filter_note_now', { time: timeStr }));
    } else if (timeVal === "seasonal") {
      filterNotes.push(t('filter_note_time_seasonal'));
    } else if (timeVal === "day") {
      filterNotes.push(t('filter_note_time_day'));
    } else if (timeVal === "night") {
      filterNotes.push(t('filter_note_time_night'));
    } else if (timeVal === "morning") {
      filterNotes.push(t('filter_note_time_morning'));
    } else if (timeVal === "afternoon") {
      filterNotes.push(t('filter_note_time_afternoon'));
    } else if (timeVal === "evening") {
      filterNotes.push(t('filter_note_time_evening'));
    } else if (timeVal === "deepnight") {
      filterNotes.push(t('filter_note_time_deepnight'));
    }
  }

  var activeDescEl = document.getElementById("activeFilterDesc");
  if (activeDescEl) {
    if (filterNotes.length) {
      var baitHtml = bait
        ? escapeHtml(t('filter_note_bait', { name: '__B__' })).replace('__B__', renderBaitInline(bait))
        : '';
      activeDescEl.innerHTML = escapeHtml(t('filter_active_wrapper', { notes: filterNotes.join(', ') }))
        .replace('__BAIT_INLINE__', baitHtml);
    } else {
      activeDescEl.innerHTML = "";
    }
  }

  syncMoreFiltersUI({
    q: q,
    bait: bait,
    ratingValues: ratingValues,
    timeVal: timeVal,
    minSize: minSize,
    maxSize: maxSize,
    selectedLocations: selectedLocations,
    area: area,
    sortBy: sortBy
  });

  renderTableBody(filtered);
}

var _filtersDrawerSettleTimer = null;

function toggleMoreFiltersDrawer(forceOpen) {
  var card = document.getElementById("filterCard");
  var btn = document.getElementById("btnMoreFilters");
  var drawer = document.getElementById("advancedFiltersDrawer");
  if (!card) return;
  var nextOpen = (typeof forceOpen === "boolean") ? forceOpen : !card.classList.contains("filters-expanded");

  if (_filtersDrawerSettleTimer) {
    clearTimeout(_filtersDrawerSettleTimer);
    _filtersDrawerSettleTimer = null;
  }

  if (nextOpen) {
    card.classList.add("filters-expanded");
    if (drawer) drawer.setAttribute("aria-hidden", "false");
    _filtersDrawerSettleTimer = setTimeout(function () {
      if (card.classList.contains("filters-expanded")) {
        card.classList.add("filters-drawer-settled");
      }
      _filtersDrawerSettleTimer = null;
    }, 270);
  } else {
    card.classList.remove("filters-drawer-settled");
    card.classList.remove("filters-expanded");
    if (drawer) drawer.setAttribute("aria-hidden", "true");
  }

  if (btn) {
    btn.classList.toggle("is-open", nextOpen);
    btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
  }
}

function clearSearchInput() {
  var searchEl = document.getElementById("search");
  if (searchEl) {
    searchEl.value = "";
    searchEl.focus();
  }
  applyFilters();
}

function syncMoreFiltersUI(ctx) {
  var searchClearBtn = document.getElementById("btnClearSearch");
  if (searchClearBtn) {
    searchClearBtn.classList.toggle("visible", !!(ctx && ctx.q));
  }

  var drawerCount = 0;
  if (ctx) {
    if (ctx.ratingValues && ctx.ratingValues.length) drawerCount++;
    if (ctx.timeVal && ctx.timeVal !== "now") drawerCount++;
    if (!isNaN(ctx.minSize) || !isNaN(ctx.maxSize)) drawerCount++;
    if (filterTodayHighPrice) drawerCount++;
    if (ctx.sortBy === "chance_desc") drawerCount++;
  }

  var moreBtn = document.getElementById("btnMoreFilters");
  var badge = document.getElementById("moreFiltersCountBadge");
  if (moreBtn) {
    moreBtn.classList.toggle("has-active", drawerCount > 0);
  }
  if (badge) {
    badge.textContent = String(drawerCount);
    badge.style.display = drawerCount > 0 ? "inline-flex" : "none";
  }

  var card = document.getElementById("filterCard");
  if (card && ctx) {
    var hasAny = Boolean(
      ctx.q ||
      (ctx.selectedLocations && ctx.selectedLocations.length) ||
      ctx.area ||
      ctx.bait ||
      drawerCount > 0 ||
      filterNowActive ||
      filterPlayerLevelActive ||
      filterOnlyBackyard ||
      filterOnlyClubUnlocked ||
      filterOnlyFossilUnlocked ||
      filterOnlyFactoryUnlocked ||
      filterOnlyCaught ||
      (ctx.sortBy && ctx.sortBy !== "name_asc")
    );
    card.classList.toggle("has-active-filters", hasAny);
  }

  syncAreaSpotPillsActive(ctx ? ctx.area : "");
}

function resetFilters(skipRender) {
  var searchEl = document.getElementById("search");
  if (searchEl) searchEl.value = "";
  var baitEl = document.getElementById("baitFilter");
  if (baitEl) baitEl.value = "";
  syncBaitSelectIcon('baitFilter', 'baitFilterIcon');
  ratingFilterValues = [];
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.rating) MULTI_SELECT.rating.reset();
  locationFilterValues = [];
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.location) MULTI_SELECT.location.reset();
  filterPlayerLevelActive = false;
  if (typeof updatePlayerLevelFilterBtn === 'function') updatePlayerLevelFilterBtn();
  var areaSelect = document.getElementById("areaFilter");
  if (areaSelect) areaSelect.value = "";
  updateAreaFilterOptions();
  var timeEl = document.getElementById("timeFilter");
  if (timeEl) timeEl.value = "";

  var sortEl = document.getElementById("sortBy");
  if (sortEl) {
    sortEl.value = "name_asc";
  }

  var minEl = document.getElementById("minSizeInput");
  if (minEl) minEl.value = "";
  var maxEl = document.getElementById("maxSizeInput");
  if (maxEl) maxEl.value = "";

  filterNowActive = false;
  var btnNow = document.getElementById("btnNow");
  if (btnNow) btnNow.classList.remove("active");

  var btnBestChance = document.getElementById("btnBestChance");
  if (btnBestChance) btnBestChance.classList.remove("active");

  filterTodayHighPrice = false;
  syncTodayHighPriceUI();
  var pctEl = document.getElementById("todayHighPricePct");
  if (pctEl) pctEl.value = "90";

  filterOnlyCaught = false;
  var btnOnlyCaught = document.getElementById("btnOnlyCaught");
  if (btnOnlyCaught) btnOnlyCaught.classList.remove("active");

  filterOnlyBackyard = false;
  resetAutoScopesByLevel();
  filterOnlyClubUnlocked = false;
  filterOnlyFossilUnlocked = false;
  filterOnlyFactoryUnlocked = false;
  closeSpecialScopeMenu();
  updateSpecialScopeUI();

  filterOnlyBasket = false;
  activePlayerBackyardFilter = null;
  if (typeof updateBasketUI === 'function') updateBasketUI();

  var uncaughtCb = document.getElementById("filterUncaughtCheckbox");
  if (uncaughtCb) uncaughtCb.checked = false;

  var hideLockedCb = document.getElementById("hideLockedCheckbox");
  if (hideLockedCb) {
    try {
      var savedHideLocked = localStorage.getItem('fishao_hide_locked');
      hideLockedCb.checked = (savedHideLocked === 'true');
    } catch (e) {
      hideLockedCb.checked = false;
    }
  }

  collectionFilterMode = "all";
  var collAll = document.getElementById("collFilterAll");
  var collCaught = document.getElementById("collFilterCaught");
  var collMissing = document.getElementById("collFilterMissing");
  var collMissingShiny = document.getElementById("collFilterMissingShiny");
  if (collAll) collAll.classList.add("active");
  if (collCaught) collCaught.classList.remove("active");
  if (collMissing) collMissing.classList.remove("active");
  if (collMissingShiny) collMissingShiny.classList.remove("active");

  document.querySelectorAll(".pill-btn-size").forEach(function (p) { p.classList.remove("active"); });

  var activeDesc = document.getElementById("activeFilterDesc");
  if (activeDesc) activeDesc.innerText = "";

  renderTableHead();
  if (!skipRender) {
    applyFilters();
  }
}

function initLocationOptions() {
  var locSet = new Set();
  allFishes.forEach(function (f) {
    if (f.locations && Array.isArray(f.locations)) {
      f.locations.forEach(function (l) { if (l) locSet.add(l); });
    }
  });
  var mount = document.getElementById("locationFilterMount");
  if (!mount) return;
  var curLang = getLang();
  var sortedLocs = Array.from(locSet).map(function (l) {
    return {
      value: l,
      label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(l) : l
    };
  }).sort(function (a, b) {
    return a.label.localeCompare(b.label, curLang);
  });
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.location) {
    MULTI_SELECT.location.setOptions(sortedLocs);
    MULTI_SELECT.location.setValues(locationFilterValues);
    return;
  }
  if (typeof createMultiSelect !== 'function') return;
  MULTI_SELECT.location = createMultiSelect({
    id: 'location',
    mountEl: mount,
    options: sortedLocs,
    selected: locationFilterValues,
    allLabelKey: 'opt_loc_all',
    ariaLabelKey: 'filter_loc_label',
    summaryMode: 'count',
    countLabelKey: 'filter_multi_count',
    onChange: function (values) {
      locationFilterValues = values;
      onLocationFilterChange();
    }
  });
}

function onLocationFilterChange(keepPlayerLevelActive) {
  if (!keepPlayerLevelActive) {
    resetAutoScopesByLevel();
    if (filterPlayerLevelActive) {
      filterPlayerLevelActive = false;
      updatePlayerLevelFilterBtn();
    }
  }
  updateAreaFilterOptions();
  applyFilters();
}

function updatePlayerLevelFilterBtn() {
  var btn = document.getElementById("btnPlayerLevel");
  var splitGroup = document.getElementById("myLocationsSplitGroup");
  if (!btn) return;

  var isLoggedIn = Boolean(typeof currentUser !== "undefined" && currentUser);
  var showBtn = isLoggedIn && currentView === "all";
  btn.style.display = showBtn ? "" : "none";
  if (splitGroup) {
    splitGroup.classList.toggle("is-hidden", !showBtn);
  }

  if (!showBtn) {
    if (filterPlayerLevelActive) {
      filterPlayerLevelActive = false;
    }
    resetAutoScopesByLevel();
    btn.classList.remove("active");
    btn.classList.remove("needs-level");
    if (splitGroup) splitGroup.classList.remove("has-level-active");
    return;
  }

  var lvl = typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null;
  var textEl = document.getElementById("btnPlayerLevelText");
  var badgeEl = document.getElementById("btnPlayerLevelBadge");

  if (lvl !== null) {
    if (textEl) textEl.textContent = t('filter_level_btn');
    if (badgeEl) {
      badgeEl.textContent = t('filter_level_btn_badge', { level: lvl });
      badgeEl.style.display = "";
    }
    var setTitle = t('filter_level_title_set', { level: lvl });
    btn.title = setTitle;
    btn.setAttribute("aria-label", setTitle);
    btn.classList.remove("needs-level");
    btn.classList.toggle("active", !!filterPlayerLevelActive);
    btn.setAttribute("aria-pressed", filterPlayerLevelActive ? "true" : "false");
    if (splitGroup) splitGroup.classList.toggle("has-level-active", !!filterPlayerLevelActive);
  } else {
    if (filterPlayerLevelActive) filterPlayerLevelActive = false;
    if (textEl) textEl.textContent = t('filter_level_btn_setup');
    if (badgeEl) {
      badgeEl.textContent = "";
      badgeEl.style.display = "none";
    }
    var unsetTitle = t('filter_level_title_unset');
    btn.title = unsetTitle;
    btn.setAttribute("aria-label", unsetTitle);
    btn.classList.add("needs-level");
    btn.classList.remove("active");
    btn.setAttribute("aria-pressed", "false");
    if (splitGroup) splitGroup.classList.remove("has-level-active");
  }
}

function applyPlayerLevelFilter(enable) {
  if (typeof currentUser === "undefined" || !currentUser || currentView !== "all") return;
  var lvl = typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null;
  if (enable && lvl !== null) {
    var locs = (typeof getLocationsForPlayerLevel === "function")
      ? getLocationsForPlayerLevel(lvl, typeof userProfile !== "undefined" ? userProfile : null)
      : [];
    filterPlayerLevelActive = true;
    locationFilterValues = locs.slice();
    if (typeof MULTI_SELECT !== "undefined" && MULTI_SELECT.location) {
      MULTI_SELECT.location.setValues(locationFilterValues);
    }
    var hasBackyardInLocs = locs.indexOf("location_300") !== -1;
    var hasMyBackyardFish = typeof backyardFishIds !== "undefined" && backyardFishIds && backyardFishIds.size > 0;
    var hasClubInLocs = locs.indexOf("location_112") !== -1;
    var hasClub = Boolean(typeof currentClubId !== "undefined" && currentClubId);
    var hasLostValleyInLocs = locs.indexOf("location_108") !== -1;
    var hasFactoryInLocs = locs.indexOf("location_113") !== -1;
    var activeFactoryPoolForLevel = (typeof getActiveFactoryPool === "function") ? getActiveFactoryPool() : null;
    var hasMyFactoryFish = Boolean(activeFactoryPoolForLevel && activeFactoryPoolForLevel.size > 0);

    resetAutoScopesByLevel();
    if (hasBackyardInLocs && hasMyBackyardFish) {
      if (!filterOnlyBackyard) {
        _autoScopesByLevel.backyard = true;
        filterOnlyBackyard = true;
      }
    } else if (!hasBackyardInLocs && filterOnlyBackyard) {
      filterOnlyBackyard = false;
    }
    if (hasClubInLocs && hasClub) {
      if (!filterOnlyClubUnlocked) {
        _autoScopesByLevel.club = true;
        filterOnlyClubUnlocked = true;
      }
    } else if (!hasClubInLocs && filterOnlyClubUnlocked) {
      filterOnlyClubUnlocked = false;
    }
    if (hasLostValleyInLocs) {
      if (!filterOnlyFossilUnlocked) {
        _autoScopesByLevel.fossils = true;
        filterOnlyFossilUnlocked = true;
      }
    } else if (!hasLostValleyInLocs && filterOnlyFossilUnlocked) {
      filterOnlyFossilUnlocked = false;
    }
    if (hasFactoryInLocs && hasMyFactoryFish) {
      if (!filterOnlyFactoryUnlocked) {
        _autoScopesByLevel.factory = true;
        filterOnlyFactoryUnlocked = true;
      }
    } else if (!hasFactoryInLocs && filterOnlyFactoryUnlocked) {
      filterOnlyFactoryUnlocked = false;
    }
    updateSpecialScopeUI();
    updatePlayerLevelFilterBtn();
    onLocationFilterChange(true);
  } else {
    filterPlayerLevelActive = false;
    locationFilterValues = [];
    if (typeof MULTI_SELECT !== "undefined" && MULTI_SELECT.location) {
      MULTI_SELECT.location.setValues([]);
    }
    if (_autoScopesByLevel.backyard) filterOnlyBackyard = false;
    if (_autoScopesByLevel.club) filterOnlyClubUnlocked = false;
    if (_autoScopesByLevel.fossils) filterOnlyFossilUnlocked = false;
    if (_autoScopesByLevel.factory) filterOnlyFactoryUnlocked = false;
    resetAutoScopesByLevel();
    updateSpecialScopeUI();
    updatePlayerLevelFilterBtn();
    onLocationFilterChange(true);
  }
}

function onPlayerLevelBtnClick() {
  if (typeof currentUser === "undefined" || !currentUser) return;
  var lvl = typeof getCurrentPlayerLevel === "function" ? getCurrentPlayerLevel() : null;
  if (lvl === null) {
    if (typeof openProfileModal === "function") {
      openProfileModal({ focusLevel: true, onLevelSavedAction: "fishdex" });
    }
    if (typeof showToast === "function") {
      showToast(t('profile_level_prompt_toast'), "info");
    }
    return;
  }
  applyPlayerLevelFilter(!filterPlayerLevelActive);
}

function getPalmZoneLetter(place) {
  var match = /^EFPT_PALM_ISLAND_ZONE_([A-H])$/.exec(String(place || ""));
  return match ? match[1] : "";
}

function updateAreaFilterOptions() {
  var select = document.getElementById("areaFilter");
  if (!select) return;

  // Club fishes all share the parent location "Klubový revír", so their areas
  // are derived from the club dataset instead of the hidden location filter.
  var isClubView = currentView === "club";
  var location = (typeof locationFilterValues !== 'undefined' && locationFilterValues.length === 1)
    ? locationFilterValues[0]
    : "";
  if (currentView === "moray") location = MORAY_LOCATION_KEY;
  if (currentView === "lucky_raft") location = LUCKY_RAFT_LOCATION_KEY;
  var areas = isClubView
    ? getClubAreas()
    : (location ? getFishAreasForLocation(location) : []);
  var currentVal = select.value;

  var areaGroup = document.getElementById("areaFilterGroup");
  var spotStrip = document.getElementById("areaSpotStrip");
  var spotPills = document.getElementById("areaSpotPills");
  if (!areas.length) {
    select.innerHTML = '<option value="">' + t('opt_area_all') + '</option>';
    select.value = "";
    select.disabled = true;
    if (areaGroup) areaGroup.classList.add("is-disabled");
    if (spotStrip) {
      spotStrip.classList.remove("is-open");
      spotStrip.setAttribute("aria-hidden", "true");
    }
    if (spotPills) spotPills.innerHTML = "";
    return;
  }
  if (areaGroup) areaGroup.classList.remove("is-disabled");

  var sortedAreas = areas.map(function (a) {
    return {
      value: a,
      label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(a) : a
    };
  });
  if (!isClubView) {
    var areaLang = getLang();
    sortedAreas.sort(function (a, b) {
      // Palm Island zones stay in A..H order even though their labels no longer
      // carry the letter prefix.
      var zoneA = getPalmZoneLetter(a.value);
      var zoneB = getPalmZoneLetter(b.value);
      if (zoneA && zoneB) return zoneA.localeCompare(zoneB);
      return a.label.localeCompare(b.label, areaLang);
    });
  }

  // "Anywhere" (fish with no specific area) is offered only for locations that
  // actually have such fish; never in the club view (all club fish have areas).
  var hasAnywhere = !isClubView && Boolean(location) && locationHasArealessFish(location);

  select.innerHTML = '<option value="">' + t('opt_area_all') + '</option>' +
    (hasAnywhere ? '<option value="' + AREA_FILTER_ANY + '">' + t('opt_area_any') + '</option>' : '') +
    sortedAreas.map(function (a) {
      return '<option value="' + a.value + '">' + a.label + '</option>';
    }).join('');

  var keepValue = currentVal === AREA_FILTER_ANY
    ? hasAnywhere
    : sortedAreas.some(function (a) { return a.value === currentVal; });
  select.value = keepValue ? currentVal : "";
  select.disabled = false;

  renderAreaSpotPills(sortedAreas, hasAnywhere, select.value);
}

function renderAreaSpotPills(sortedAreas, hasAnywhere, activeVal) {
  var spotStrip = document.getElementById("areaSpotStrip");
  var spotPills = document.getElementById("areaSpotPills");
  if (!spotStrip || !spotPills) return;

  var items = [{ value: "", label: t('opt_area_all') }];
  if (hasAnywhere) {
    items.push({ value: AREA_FILTER_ANY, label: t('opt_area_any') });
  }
  for (var i = 0; i < sortedAreas.length; i++) {
    items.push(sortedAreas[i]);
  }

  spotPills.innerHTML = items.map(function (item) {
    var isActive = (item.value === (activeVal || ""));
    return '<button type="button" class="area-spot-pill' + (isActive ? ' active' : '') +
      '" data-area-val="' + escapeHtml(item.value) +
      '" aria-pressed="' + (isActive ? 'true' : 'false') +
      '" onclick="window.fishaoApp.selectAreaSpot(this.getAttribute(\'data-area-val\'))">' +
      escapeHtml(item.label) + '</button>';
  }).join('');

  spotStrip.classList.add("is-open");
  spotStrip.setAttribute("aria-hidden", "false");
}

function syncAreaSpotPillsActive(activeVal) {
  var spotPills = document.getElementById("areaSpotPills");
  if (!spotPills) return;
  var target = activeVal || "";
  spotPills.querySelectorAll(".area-spot-pill").forEach(function (btn) {
    var on = (btn.getAttribute("data-area-val") || "") === target;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function selectAreaSpot(areaVal) {
  var select = document.getElementById("areaFilter");
  if (!select) return;
  select.value = areaVal || "";
  syncAreaSpotPillsActive(select.value);
  applyFilters();
}

function initBaitOptions() {
  var select = document.getElementById("baitFilter");
  if (!select) return;
  var curVal = select.value;
  var allBaits = [
    'insects', 'vegetal', 'fish', 'dough', 'lures', 'meat', 'shark',
    'hook', 'monkfish', 'monster', 'pelican', 'prehistoric', 'star',
    'tuna', 'barracuda', 'marlin'
  ];
  select.innerHTML = '<option value="">' + t('opt_bait_all') + '</option>' +
    allBaits.map(function (b) {
      var bName = window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(b) : b;
      return '<option value="' + b + '">' + bName + '</option>';
    }).join('');
  select.value = curVal;
  syncBaitSelectIcon('baitFilter', 'baitFilterIcon');
}

function updateTimeFilterOptions() {
  var select = document.getElementById("timeFilter");
  if (!select) return;
  var curVal = select.value;
  select.innerHTML =
    '<option value="">' + t('opt_time_all') + '</option>' +
    '<option value="now">' + t('opt_time_now') + '</option>' +
    '<option value="seasonal">' + t('opt_time_seasonal') + '</option>' +
    '<option value="night">' + t('opt_time_night') + '</option>' +
    '<option value="day">' + t('opt_time_day') + '</option>' +
    '<option value="morning">' + t('opt_time_morning') + '</option>' +
    '<option value="afternoon">' + t('opt_time_afternoon') + '</option>' +
    '<option value="evening">' + t('opt_time_evening') + '</option>' +
    '<option value="deepnight">' + t('opt_time_deepnight') + '</option>';
  select.value = curVal;
}

function updateSortByOptions() {
  var select = document.getElementById("sortBy");
  if (!select) return;
  var curVal = select.value;

  if (currentView === "market") {
    select.innerHTML =
      '<option value="name_asc">' + t('opt_sort_name_asc') + '</option>' +
      '<option value="name_desc">' + t('opt_sort_name_desc') + '</option>' +
      '<option value="price_desc">' + t('opt_sort_price_desc') + '</option>' +
      '<option value="price_asc">' + t('opt_sort_price_asc') + '</option>';
    var allowed = ["name_asc", "name_desc", "price_desc", "price_asc"];
    select.value = allowed.indexOf(curVal) !== -1 ? curVal : "name_asc";
    return;
  }

  if (currentView === "lucky_raft") {
    select.innerHTML =
      '<option value="name_asc">' + t('opt_sort_name_asc') + '</option>' +
      '<option value="name_desc">' + t('opt_sort_name_desc') + '</option>' +
      '<option value="max_desc">' + t('opt_sort_max_desc') + '</option>' +
      '<option value="max_asc">' + t('opt_sort_max_asc') + '</option>' +
      '<option value="avg_desc">' + t('opt_sort_avg_desc') + '</option>' +
      '<option value="avg_asc">' + t('opt_sort_avg_asc') + '</option>' +
      '<option value="price_desc">' + t('opt_sort_price_desc') + '</option>' +
      '<option value="price_asc">' + t('opt_sort_price_asc') + '</option>';
    var lrAllowed = ["name_asc", "name_desc", "max_desc", "max_asc", "avg_desc", "avg_asc", "price_desc", "price_asc"];
    select.value = lrAllowed.indexOf(curVal) !== -1 ? curVal : "name_asc";
    return;
  }

  select.innerHTML =
    '<option value="name_asc">' + t('opt_sort_name_asc') + '</option>' +
    '<option value="name_desc">' + t('opt_sort_name_desc') + '</option>' +
    '<option value="chance_desc">' + t('opt_sort_chance_desc') + '</option>' +
    '<option value="chance_asc">' + t('opt_sort_chance_asc') + '</option>' +
    '<option value="price_desc">' + t('opt_sort_price_desc') + '</option>' +
    '<option value="price_asc">' + t('opt_sort_price_asc') + '</option>' +
    '<option value="rating_desc">' + t('opt_sort_rating_desc') + '</option>' +
    '<option value="rating_asc">' + t('opt_sort_rating_asc') + '</option>' +
    '<option value="max_desc">' + t('opt_sort_max_desc') + '</option>' +
    '<option value="max_asc">' + t('opt_sort_max_asc') + '</option>' +
    '<option value="avg_desc">' + t('opt_sort_avg_desc') + '</option>' +
    '<option value="avg_asc">' + t('opt_sort_avg_asc') + '</option>' +
    '<option value="points_asc">' + t('opt_sort_points_asc') + '</option>' +
    '<option value="points_desc">' + t('opt_sort_points_desc') + '</option>';
  select.value = (curVal && curVal !== "default") ? curVal : "name_asc";
}

function getRatingFilterOptions() {
  var opts = [];
  for (var n = 5; n >= 1; n--) {
    opts.push({
      value: String(n),
      label: '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n) + ' (' + n + ')'
    });
  }
  return opts;
}

function initRatingFilterOptions() {
  var mount = document.getElementById('ratingFilterMount');
  if (!mount || typeof createMultiSelect !== 'function') return;
  var opts = getRatingFilterOptions();
  if (typeof MULTI_SELECT !== 'undefined' && MULTI_SELECT.rating) {
    MULTI_SELECT.rating.setOptions(opts);
    MULTI_SELECT.rating.setValues(ratingFilterValues);
    return;
  }
  createMultiSelect({
    id: 'rating',
    mountEl: mount,
    options: opts,
    selected: ratingFilterValues,
    allLabelKey: 'opt_rating_all',
    ariaLabelKey: 'filter_rating_label',
    summaryMax: 4,
    onChange: function (values) {
      ratingFilterValues = values;
      applyFilters();
    }
  });
}

