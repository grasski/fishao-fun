/**
 * FISHAO - Application Controller & Bootstrap (js/main.js)
 * -------------------------------------------------------------
 * Tab view switching, clock/timezone management, static translations,
 * modal dialog controls, window.fishaoApp exports, and application boot.
 */

function updateTzButtonsUI() {
  var tzLocalBtn = document.getElementById("tzLocalBtn");
  var tzUtcBtn = document.getElementById("tzUtcBtn");
  var clockLabel = document.getElementById("clockLabel");
  var city = getLocalizedTzCity();

  if (tzLocalBtn) {
    tzLocalBtn.classList.toggle("active", userTimezone === "local");
    tzLocalBtn.textContent = city || t('tz_local_short');
    tzLocalBtn.title = t('tz_local_btn_title', { tz: detectedTzName || t('tz_local_city_default') });
  }
  if (tzUtcBtn) {
    tzUtcBtn.classList.toggle("active", userTimezone === "utc");
    tzUtcBtn.textContent = "UTC";
  }
  if (clockLabel) {
    clockLabel.innerText = userTimezone === "local" ? city : t('tz_game_utc');
  }
}

function setTimezone(tz) {
  userTimezone = tz;
  safeStorageSet('fishao_tz', tz);
  updateTzButtonsUI();
  updateClock();
  updateMarketTabStatus();
  applyFilters();
  if (currentView === 'locations' && typeof renderLocationsView === 'function') renderLocationsView();
  if (currentView === 'calendar' && typeof renderCalendarView === 'function') renderCalendarView();
  if (typeof refreshToolsViewIfVisible === 'function') refreshToolsViewIfVisible();
  var remModal = document.getElementById("remindersModalOverlay");
  if (remModal && remModal.classList.contains("active") && typeof renderRemindersModal === 'function') {
    renderRemindersModal();
  }
  var remAlert = document.getElementById("remindersAlertModalOverlay");
  if (remAlert && remAlert.classList.contains("active") && typeof renderRemindersAlertModal === 'function') {
    renderRemindersAlertModal();
  }
  if (typeof renderHerbHeaderWidget === 'function') {
    renderHerbHeaderWidget();
  }
  if (typeof renderBenHeaderWidget === 'function') {
    renderBenHeaderWidget();
  }
  if (typeof updateSibiriTimerUI === 'function') {
    updateSibiriTimerUI();
  }
  var herbModal = document.getElementById("herbModalOverlay");
  if (herbModal && herbModal.classList.contains("active") && typeof renderHerbModal === 'function') {
    renderHerbModal();
  }
  var benModalTz = document.getElementById("benModalOverlay");
  if (benModalTz && benModalTz.classList.contains("active") && typeof renderBenModal === 'function') {
    renderBenModal();
  }
}

var _lastClockLabelText = "";
var _lastSibiriThawedState = null;

function updateSibiriTimerUI(nowDate) {
  if (typeof getSibiriTimerState !== 'function') return;
  var now = (nowDate instanceof Date) ? nowDate : new Date();
  var st = getSibiriTimerState(now);
  var win = typeof getSibiriThawMinuteWindow === 'function' ? getSibiriThawMinuteWindow() : { label: ':00–:20' };
  var tooltip = (typeof getSibiriTooltipText === 'function') ? getSibiriTooltipText(st) : '';
  var headerTooltip = tooltip ? (tooltip + ' • ' + t('sibiri_header_click_hint')) : '';

  var pill = document.getElementById('sibiriHeaderWidget');
  if (pill) {
    pill.classList.toggle('is-thawed', st.isThawed);
    pill.classList.toggle('is-frozen', !st.isThawed);
    pill.title = headerTooltip;
    pill.setAttribute('aria-label', headerTooltip);
    var iconEl = document.getElementById('sibiriHeaderIcon');
    if (iconEl) {
      iconEl.innerHTML = st.isThawed
        ? '<svg class="ui-icon ui-icon-sm"><use href="#icon-droplet"/></svg>'
        : '<svg class="ui-icon ui-icon-sm"><use href="#icon-snowflake"/></svg>';
    }
    var stateEl = document.getElementById('sibiriHeaderState');
    if (stateEl) stateEl.textContent = st.isThawed ? t('sibiri_header_thawed') : t('sibiri_header_frozen');
    var cdEl = document.getElementById('sibiriHeaderCountdown');
    if (cdEl) cdEl.textContent = st.countdownText;
    var winEl = document.getElementById('sibiriHeaderWindow');
    if (winEl) winEl.textContent = win.label;
  }

  // Live-update any visible Sibiri table/modal/basket badges
  if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
    var badges = document.querySelectorAll('.js-sibiri-badge');
    for (var i = 0; i < badges.length; i++) {
      var b = badges[i];
      var mode = b.getAttribute('data-sibiri-mode') || 'only';
      b.classList.toggle('is-thawed', st.isThawed);
      b.classList.toggle('is-frozen', !st.isThawed);
      b.title = tooltip;
      var bIcon = b.querySelector('.sibiri-badge-icon');
      if (bIcon) bIcon.textContent = st.isThawed ? '💧' : '❄️';
      var bTxt = b.querySelector('.sibiri-badge-text');
      if (bTxt && typeof getSibiriBadgeText === 'function') {
        bTxt.textContent = getSibiriBadgeText(mode, st);
      }
    }

    var locCards = document.querySelectorAll('.js-sibiri-loc-card');
    for (var j = 0; j < locCards.length; j++) {
      var card = locCards[j];
      card.classList.toggle('is-thawed', st.isThawed);
      card.classList.toggle('is-frozen', !st.isThawed);
      card.title = tooltip;
      var cIcon = card.querySelector('.loc-sibiri-icon');
      if (cIcon) cIcon.textContent = st.isThawed ? '💧' : '❄️';
      var cState = card.querySelector('.loc-sibiri-state');
      if (cState) cState.textContent = st.isThawed ? t('sibiri_status_thawed') : t('sibiri_status_frozen');
      var cWin = card.querySelector('.loc-sibiri-window');
      if (cWin) cWin.textContent = '(' + t('time_sibiri_hourly', { window: win.label }) + ')';
      var cCd = card.querySelector('.loc-sibiri-countdown');
      if (cCd) {
        cCd.textContent = st.isThawed
          ? t('sibiri_freezes_in', { time: st.countdownText })
          : t('sibiri_thaws_in', { time: st.countdownText });
      }
    }

    var advWarns = document.querySelectorAll('.js-sibiri-advisor-warn');
    for (var k = 0; k < advWarns.length; k++) {
      advWarns[k].textContent = t('advisor_sibiri_frozen_warn', {
        time: st.countdownText,
        window: win.label
      });
    }
  }

  // On boundary transition (:00 thaw or :20 freeze), refresh active views automatically
  if (_lastSibiriThawedState !== null && _lastSibiriThawedState !== st.isThawed) {
    _lastSibiriThawedState = st.isThawed;
    if (typeof applyFilters === 'function') applyFilters();
    if (typeof currentView !== 'undefined' && currentView === 'locations' && typeof renderLocationsView === 'function') {
      renderLocationsView();
    }
    if (typeof currentView !== 'undefined' && currentView === 'calendar' && typeof renderCalendarView === 'function') {
      renderCalendarView();
    }
    if (typeof refreshToolsViewIfVisible === 'function') {
      refreshToolsViewIfVisible();
    }
    var priceModal = document.getElementById('priceModalOverlay');
    if (priceModal && priceModal.classList.contains('active') && typeof selectedModalFishId !== 'undefined' && selectedModalFishId && typeof openPriceModal === 'function') {
      openPriceModal(selectedModalFishId, true);
    }
    var basketModal = document.getElementById('basketModalOverlay');
    if (basketModal && basketModal.classList.contains('active') && typeof renderBasketModal === 'function') {
      renderBasketModal();
    }
  } else {
    _lastSibiriThawedState = st.isThawed;
  }
}

function updateClock() {
  var now = new Date();
  var h, m, s;
  var labelEl = document.getElementById("clockLabel");
  var city = getLocalizedTzCity();
  var nextLabelText = "";

  if (userTimezone === "utc") {
    h = now.getUTCHours();
    m = now.getUTCMinutes();
    s = now.getUTCSeconds();
    nextLabelText = t('clock_utc_server');
  } else {
    h = now.getHours();
    m = now.getMinutes();
    s = now.getSeconds();
    nextLabelText = t('clock_local_time') + (detectedCityRaw ? " (" + city + ")" : "");
  }
  if (labelEl && nextLabelText !== _lastClockLabelText) {
    _lastClockLabelText = nextLabelText;
    labelEl.innerText = nextLabelText;
  }
  var clockEl = document.getElementById("liveClock");
  if (clockEl) {
    clockEl.innerText = h.toString().padStart(2, '0') + ":" + m.toString().padStart(2, '0') + ":" + s.toString().padStart(2, '0');
  }
  if (typeof updateMarketSundayCountdown === 'function') {
    updateMarketSundayCountdown();
  }
  if (typeof updateHerbCountdown === 'function') {
    updateHerbCountdown();
  }
  if (typeof updateBenCountdown === 'function') {
    updateBenCountdown();
  }
  updateSibiriTimerUI(now);
}
setInterval(function () {
  if (typeof document === 'undefined' || !document.hidden) {
    updateClock();
  }
}, 1000);
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) updateClock();
  });
}

var isHandlingRoute = false;
var _pendingLocalHash = '';
var _pendingLocalHashTimer = null;

var VIEW_TO_CLEAN_SLUG = {
  all: '',
  locations: 'locations',
  calendar: 'calendar',
  moray: 'moray',
  lucky_raft: 'lucky-raft',
  guide_fossils: 'fossils',
  tools_planner: 'tools',
  market: 'market',
  tools_profit: 'profit',
  club_manage: 'club',
  club: 'club-fishes',
  players: 'players',
  guide_tree: 'guide',
  guide_line: 'line',
  guide_shop: 'shop',
  guide_decorations: 'decorations',
  guide_breeding: 'breeding'
};

function getCleanPathSegment(pathname) {
  var p = String(pathname || '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!p || p.toLowerCase() === 'index.html') return '';
  p = p.replace(/^(en|pl|nl|ro|tr)(?:\/|$)/i, '');
  p = p.replace(/\/?index\.html$/i, '').replace(/^\/+|\/+$/g, '');
  if (!p || p.indexOf('/') !== -1) return '';
  return p.toLowerCase();
}

function mapRouteSlugToView(rawTab) {
  if (!rawTab) return null;
  var slug = String(rawTab).trim().toLowerCase();
  if (!slug) return null;
  if (slug === 'market' || slug === 'trh' || slug === 'targ') {
    return 'market';
  } else if (slug === 'club' || slug === 'klub' || slug === 'club_manage' || slug === 'club-manage') {
    return 'club_manage';
  } else if (slug === 'club-fishes' || slug === 'klubove-ryby' || slug === 'ryby-klubowe') {
    return 'club';
  } else if (slug === 'players' || slug === 'hraci' || slug === 'komunita' || slug === 'dvorek' || slug === 'gracze' || slug === 'podworko') {
    return 'players';
  } else if (slug === 'moray' || slug === 'turnaj' || slug === 'turniej' || slug === 'toernooi' || slug === 'turneu' || slug === 'turnuva') {
    return 'moray';
  } else if (slug === 'lucky_raft' || slug === 'lucky-raft' || slug === 'luckyraft' || slug === 'raft') {
    return 'lucky_raft';
  } else if (slug === 'locations' || slug === 'lokace' || slug === 'mapa' || slug === 'lokalizacje') {
    return 'locations';
  } else if (slug === 'calendar' || slug === 'kalendar' || slug === 'sezona' || slug === 'seasonal' || slug === 'sezon' || slug === 'kalendarz') {
    return 'calendar';
  } else if (slug === 'guide' || slug === 'pruvodce' || slug === 'poradnik' || slug === 'tree' || slug === 'stromecek' || slug === 'guide_tree' || slug === 'guide-tree') {
    return 'guide_tree';
  } else if (slug === 'line' || slug === 'vlasec' || slug === 'zyka' || slug === 'zylka' || slug === 'guide_line' || slug === 'guide-line') {
    return 'guide_line';
  } else if (slug === 'shop' || slug === 'obchod' || slug === 'sklep' || slug === 'guide_shop' || slug === 'guide-shop') {
    return 'guide_shop';
  } else if (slug === 'decorations' || slug === 'dekorace' || slug === 'dekoracje' || slug === 'decoratie' || slug === 'decoratiuni' || slug === 'dekorasyon' || slug === 'guide_decorations' || slug === 'guide-decorations') {
    return 'guide_decorations';
  } else if (slug === 'breeding' || slug === 'chov' || slug === 'chov-za-domem' || slug === 'rex' || slug === 'backyard-breeding' || slug === 'hodowla' || slug === 'kweken' || slug === 'crestere' || slug === 'yetistirme' || slug === 'guide_breeding' || slug === 'guide-breeding') {
    return 'guide_breeding';
  } else if (slug === 'fossils' || slug === 'fosilie' || slug === 'zkameneliny' || slug === 'skamienialosci' || slug === 'fossielen' || slug === 'fosile' || slug === 'fosiller' || slug === 'guide_fossils' || slug === 'guide-fossils') {
    return 'guide_fossils';
  } else if (slug === 'tools' || slug === 'nastroje' || slug === 'planner' || slug === 'planovac' || slug === 'tools_planner' || slug === 'tools-planner') {
    return 'tools_planner';
  } else if (slug === 'profit' || slug === 'zisk' || slug === 'tools_profit' || slug === 'tools-profit') {
    return 'tools_profit';
  } else if (slug === 'all' || slug === 'encyklopedie' || slug === 'ryby') {
    return 'all';
  }
  return null;
}

function getHashOrQueryRoute() {
  var tab = null;
  var fishId = null;
  var shopItem = null;

  try {
    var params = new URLSearchParams(window.location.search);
    var fishQuery = params.get('fish') || params.get('ryba');
    var tabQuery = params.get('tab') || params.get('view');

    var hash = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
    var p = String(window.location.pathname || '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (p.toLowerCase() === 'index.html') p = '';
    p = p.replace(/^(en|pl|nl|ro|tr)(?:\/|$)/i, '').replace(/\/?index\.html$/i, '').replace(/^\/+|\/+$/g, '');
    var pathSeg = (p && p.indexOf('/') === -1) ? p.toLowerCase() : '';

    // 1. Check for fish route: #fish-123, #ryba-123 or ?fish=123
    if (fishQuery && !isNaN(parseInt(fishQuery, 10))) {
      fishId = parseInt(fishQuery, 10);
    } else if (hash.indexOf('fish-') === 0 || hash.indexOf('ryba-') === 0) {
      var rawId = hash.replace(/^(fish-|ryba-)/, '');
      if (!isNaN(parseInt(rawId, 10))) {
        fishId = parseInt(rawId, 10);
      }
    }

    // 1b. Check for guide shop / decoration detail modal route: #shop-<kind>-<id> or #decoration-<id>
    if (!fishId && hash) {
      var shopMatch = /^shop-(bait|rod|float|resource|energy)-(\d+)$/.exec(hash);
      var decMatch = !shopMatch ? /^decoration-(\d+)$/.exec(hash) : null;
      if (shopMatch) {
        shopItem = { kind: shopMatch[1], id: parseInt(shopMatch[2], 10) };
        tab = 'guide_shop';
      } else if (decMatch) {
        shopItem = { kind: 'decoration', id: parseInt(decMatch[1], 10) };
        tab = 'guide_decorations';
      }
    }

    // 2. Check for tab route: ?tab=..., #hash, or clean URL pathname (/market/, /en/locations/, etc.)
    var mapSlug = function (raw) {
      var s = String(raw || '').trim().toLowerCase();
      if (!s) return null;
      if (s === 'market' || s === 'trh' || s === 'targ') return 'market';
      if (s === 'club' || s === 'klub' || s === 'club_manage' || s === 'club-manage') return 'club_manage';
      if (s === 'club-fishes' || s === 'klubove-ryby' || s === 'ryby-klubowe') return 'club';
      if (s === 'players' || s === 'hraci' || s === 'komunita' || s === 'dvorek' || s === 'gracze' || s === 'podworko') return 'players';
      if (s === 'moray' || s === 'turnaj' || s === 'turniej' || s === 'toernooi' || s === 'turneu' || s === 'turnuva') return 'moray';
      if (s === 'lucky_raft' || s === 'lucky-raft' || s === 'luckyraft' || s === 'raft') return 'lucky_raft';
      if (s === 'locations' || s === 'lokace' || s === 'mapa' || s === 'lokalizacje') return 'locations';
      if (s === 'calendar' || s === 'kalendar' || s === 'sezona' || s === 'seasonal' || s === 'sezon' || s === 'kalendarz') return 'calendar';
      if (s === 'guide' || s === 'pruvodce' || s === 'poradnik' || s === 'tree' || s === 'stromecek' || s === 'guide_tree' || s === 'guide-tree') return 'guide_tree';
      if (s === 'line' || s === 'vlasec' || s === 'zyka' || s === 'zylka' || s === 'guide_line' || s === 'guide-line') return 'guide_line';
      if (s === 'shop' || s === 'obchod' || s === 'sklep' || s === 'guide_shop' || s === 'guide-shop') return 'guide_shop';
      if (s === 'decorations' || s === 'dekorace' || s === 'dekoracje' || s === 'decoratie' || s === 'decoratiuni' || s === 'dekorasyon' || s === 'guide_decorations' || s === 'guide-decorations') return 'guide_decorations';
      if (s === 'breeding' || s === 'chov' || s === 'chov-za-domem' || s === 'rex' || s === 'backyard-breeding' || s === 'hodowla' || s === 'kweken' || s === 'crestere' || s === 'yetistirme' || s === 'guide_breeding' || s === 'guide-breeding') return 'guide_breeding';
      if (s === 'fossils' || s === 'fosilie' || s === 'zkameneliny' || s === 'skamienialosci' || s === 'fossielen' || s === 'fosile' || s === 'fosiller' || s === 'guide_fossils' || s === 'guide-fossils') return 'guide_fossils';
      if (s === 'tools' || s === 'nastroje' || s === 'planner' || s === 'planovac' || s === 'tools_planner' || s === 'tools-planner') return 'tools_planner';
      if (s === 'profit' || s === 'zisk' || s === 'tools_profit' || s === 'tools-profit') return 'tools_profit';
      if (s === 'all' || s === 'encyklopedie' || s === 'ryby') return 'all';
      return null;
    };
    if (!tab) {
      tab = mapSlug(tabQuery) || (!fishId ? mapSlug(hash) : null) || mapSlug(pathSeg);
    }
  } catch (e) { }

  return { tab: tab, fishId: fishId, shopItem: shopItem };
}

function syncUrlRoute(view, fishId, replace, shopItem) {
  if (isHandlingRoute) return;
  try {
    var curView = view || 'all';
    var useCleanPaths = !!window.FISHAO_APP_VERSION;
    var targetPath = window.location.pathname || '/';
    var targetHash = '';

    if (useCleanPaths) {
      var activeLang = (window.FISHAO_I18N && window.FISHAO_I18N.currentLang) || 'cs';
      var langPrefix = (activeLang === 'cs') ? '/' : ('/' + activeLang + '/');
      var cleanSlug = VIEW_TO_CLEAN_SLUG[curView] || '';
      targetPath = cleanSlug ? (langPrefix + cleanSlug + '/') : langPrefix;
    }

    if (fishId) {
      targetHash = '#fish-' + fishId;
    } else if (shopItem && shopItem.kind && shopItem.id) {
      targetHash = (shopItem.kind === 'decoration')
        ? ('#decoration-' + shopItem.id)
        : ('#shop-' + shopItem.kind + '-' + shopItem.id);
    } else if (!useCleanPaths && curView && curView !== 'all') {
      targetHash = '#' + (curView === 'club' ? 'club-fishes' : curView);
    }

    var urlObj = new URL(window.location.href);
    var hadStaleQuery = false;
    ['tab', 'view', 'fish', 'ryba'].forEach(function (qk) {
      if (urlObj.searchParams.has(qk)) {
        urlObj.searchParams.delete(qk);
        hadStaleQuery = true;
      }
    });

    var curPath = window.location.pathname || '/';
    var curHash = window.location.hash || '';
    var pathChanged = (curPath !== targetPath);
    if (!hadStaleQuery && !pathChanged && (curHash === targetHash || (curHash === '' && targetHash === ''))) return;

    var cleanSearch = urlObj.searchParams.toString();
    var newUrl = targetPath + (cleanSearch ? ('?' + cleanSearch) : '') + targetHash;

    var stateObj = { view: curView, fishId: fishId || null, shopItem: shopItem || null };
    if (replace && window.history && window.history.replaceState) {
      _pendingLocalHash = '';
      if (_pendingLocalHashTimer) { clearTimeout(_pendingLocalHashTimer); _pendingLocalHashTimer = null; }
      window.history.replaceState(stateObj, '', newUrl);
    } else if (!hadStaleQuery && !pathChanged && targetHash && targetHash !== curHash) {
      // Native fragment navigation ensures Android WebView / Mi Browser PWA registers canGoBack() for Back gesture
      _pendingLocalHash = targetHash;
      if (_pendingLocalHashTimer) clearTimeout(_pendingLocalHashTimer);
      _pendingLocalHashTimer = setTimeout(function () {
        _pendingLocalHash = '';
        _pendingLocalHashTimer = null;
      }, 250);
      window.location.hash = targetHash;
    } else if (window.history && window.history.pushState) {
      _pendingLocalHash = '';
      if (_pendingLocalHashTimer) { clearTimeout(_pendingLocalHashTimer); _pendingLocalHashTimer = null; }
      window.history.pushState(stateObj, '', newUrl);
    }

    var canLink = document.getElementById('canonicalLink');
    if (canLink) {
      var canPath = targetPath || '/';
      if (!canPath.endsWith('/') && !canPath.endsWith('.html')) canPath += '/';
      canLink.setAttribute('href', window.location.origin + canPath);
    }
  } catch (e) { }
}

function handleRoute() {
  if (_pendingLocalHash && (window.location.hash || '') === _pendingLocalHash) {
    _pendingLocalHash = '';
    if (_pendingLocalHashTimer) { clearTimeout(_pendingLocalHashTimer); _pendingLocalHashTimer = null; }
    return;
  }
  if (isHandlingRoute) return;
  isHandlingRoute = true;
  try {
    var route = getHashOrQueryRoute();

    // 1. Switch tab if needed
    if (route.tab && route.tab !== currentView) {
      switchView(route.tab, true);
    } else if (!route.tab && !route.fishId && !route.shopItem && currentView !== 'all') {
      switchView('all', true);
    }

    // 2. Open or close fish modal
    var modal = document.getElementById('priceModalOverlay');
    var isModalActive = modal && modal.classList.contains('active');

    if (route.fishId) {
      if (typeof openPriceModal === 'function') {
        openPriceModal(route.fishId, true);
      }
    } else if (isModalActive) {
      if (typeof closePriceModal === 'function') {
        closePriceModal(true);
      }
    }

    // 3. Open or close guide shop / decoration detail modal
    var shopModal = document.getElementById('shopItemModalOverlay');
    var isShopModalActive = shopModal && shopModal.classList.contains('active');

    if (route.shopItem) {
      if (typeof openGuideShopItemModal === 'function') {
        openGuideShopItemModal(route.shopItem.kind, route.shopItem.id, true);
      }
    } else if (isShopModalActive) {
      if (typeof closeGuideShopItemModal === 'function') {
        closeGuideShopItemModal(true);
      }
    }
  } catch (e) {
  } finally {
    isHandlingRoute = false;
  }
}

function syncMobileNavTrigger() {
  var navBar = document.getElementById("mainNavBar");
  var tabsWrap = document.getElementById("mainNavTabs");
  if (!navBar || !tabsWrap) return;

  var activeTab = tabsWrap.querySelector(".nav-tab.active");
  if (!activeTab) return;

  var themes = ["blue", "yellow", "purple", "teal", "gold", "green", "cyan", "orange"];
  var theme = "blue";
  for (var i = 0; i < themes.length; i++) {
    if (activeTab.classList.contains(themes[i])) {
      theme = themes[i];
      break;
    }
  }
  navBar.setAttribute("data-active-theme", theme);

  tabsWrap.querySelectorAll(".nav-tab").forEach(function (btn) {
    if (btn === activeTab) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  var iconEl = document.getElementById("mobileNavCurrentIcon");
  var titleEl = document.getElementById("mobileNavCurrentTitle");
  var pillEl = document.getElementById("mobileNavCurrentPill");
  var srcIcon = activeTab.querySelector(".tab-icon");
  var srcTitle = activeTab.querySelector(".tab-title");
  var srcPill = activeTab.querySelector(".tab-pill");

  if (iconEl && srcIcon) iconEl.innerHTML = srcIcon.innerHTML;
  if (titleEl && srcTitle) titleEl.textContent = srcTitle.textContent.trim();
  if (pillEl) {
    var pillText = srcPill ? srcPill.textContent.trim() : "";
    if (pillText) {
      pillEl.textContent = pillText;
      pillEl.classList.remove("is-empty");
      pillEl.classList.toggle("pill-closed", !!(srcPill && srcPill.classList.contains("pill-closed")));
    } else {
      pillEl.textContent = "";
      pillEl.classList.add("is-empty");
      pillEl.classList.remove("pill-closed");
    }
  }

  var isOpen = navBar.classList.contains("mobile-open");
  var labelEl = document.getElementById("mobileNavHamburgerLabel");
  if (labelEl) {
    var lblKey = isOpen ? "nav_menu_close" : "nav_menu_btn";
    var lblText = t(lblKey);
    labelEl.setAttribute("data-i18n", lblKey);
    if (lblText && lblText !== lblKey) labelEl.textContent = lblText;
  }
}

function toggleMobileNav(forceOpen) {
  var navBar = document.getElementById("mainNavBar");
  var trigger = document.getElementById("mobileNavTrigger");
  if (!navBar) return;
  var nextOpen = (typeof forceOpen === "boolean") ? forceOpen : !navBar.classList.contains("mobile-open");
  navBar.classList.toggle("mobile-open", nextOpen);
  if (trigger) trigger.setAttribute("aria-expanded", nextOpen ? "true" : "false");
  syncMobileNavTrigger();
}

function closeMobileNav() {
  var navBar = document.getElementById("mainNavBar");
  if (navBar && navBar.classList.contains("mobile-open")) {
    toggleMobileNav(false);
  }
}

function applyMorayViewChrome(isMoray) {
  ["timeFilterGroup", "btnNow", "todayHighPriceGroup", "btnPlayerLevel", "btnOnlyCaught", "specialScopeWrap", "myLocationsSplitGroup"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    if (isMoray) { el.dataset.morayHidden = "1"; el.style.display = "none"; }
    else if (el.dataset.morayHidden) { delete el.dataset.morayHidden; el.style.display = ""; }
  });
  if (isMoray && typeof closeSpecialScopeMenu === "function") closeSpecialScopeMenu();
  var resetBtn = document.getElementById("btnResetMorayCaught");
  if (resetBtn) resetBtn.style.display = isMoray ? "" : "none";
  var locGroup = document.getElementById("locationFilterGroup");
  if (isMoray && locGroup) locGroup.style.display = "none";
  var missionSizeRow = document.getElementById("missionSizeRow");
  if (isMoray && missionSizeRow) {
    missionSizeRow.style.display = "flex";
    var sc = missionSizeRow.querySelector(".size-filter-cluster");
    if (sc) sc.style.display = "flex";
  }
}

function updateMorayStats() {
  var moray = allFishes.filter(function (f) { return (f.locations || []).indexOf(MORAY_LOCATION_KEY) !== -1; });
  var n = 0;
  moray.forEach(function (f) { if (morayCaughtIds.has(f.id)) n++; });
  var total = moray.length || 18;
  var c = document.getElementById("morayCaughtCount");
  if (c) c.innerText = n;
  var pct = total ? n / total * 100 : 0;
  var pt = document.getElementById("morayPctText");
  if (pt) pt.innerText = pct.toFixed(0) + "%";
  var fill = document.getElementById("morayProgressFill");
  if (fill) fill.style.width = pct.toFixed(1) + "%";
}

function setMorayFilter(mode) {
  morayFilterMissingLocal = (mode === "missing_local");
  morayFilterMissingCollection = (mode === "missing_collection");
  morayFilterMissingShiny = (mode === "missing_shiny");
  var map = { all: "morayFilterAll", missing_local: "morayFilterMissingLocal", missing_collection: "morayFilterMissingCollection", missing_shiny: "morayFilterMissingShiny" };
  Object.keys(map).forEach(function (k) {
    var el = document.getElementById(map[k]);
    if (el) el.classList.toggle("active", k === mode);
  });
  applyFilters();
}

function toggleMorayCaughtFish(fishId) {
  if (morayCaughtIds.has(fishId)) {
    morayCaughtIds.delete(fishId);
    saveMorayCaught();
  } else {
    morayCaughtIds.add(fishId);
    saveMorayCaught();
    if (currentUser && !caughtFishIds.has(fishId)) {
      setFishCatchState(fishId, "caught");
    }
  }
  refreshMorayAfterChange(fishId);
}

function refreshMorayAfterChange(fishId) {
  updateMorayStats();
  if (currentView === "moray") {
    if (morayFilterMissingLocal) applyFilters();
    else if (fishId !== undefined && typeof updateCaughtRowInPlace === "function") updateCaughtRowInPlace(fishId);
    else applyFilters();
  }
}

function resetMorayCaught() {
  morayCaughtIds.clear();
  saveMorayCaught();
  updateMorayStats();
  if (currentView === "moray") applyFilters();
  if (typeof showToast === "function") showToast(t("moray_reset_toast"));
}

// -------------------------------------------------------------
// Lucky Raft (location_12) Wheel-of-Fortune Unlock Tracker
// -------------------------------------------------------------
var _luckyRaftSyncTimer = null;
var _luckyRaftSyncDirty = false;
var _luckyRaftBaseArr = null;
var _luckyRaftSyncUid = "";

function cancelPendingLuckyRaftSync() {
  if (_luckyRaftSyncTimer) {
    clearTimeout(_luckyRaftSyncTimer);
    _luckyRaftSyncTimer = null;
  }
  _luckyRaftSyncDirty = false;
  _luckyRaftBaseArr = null;
  _luckyRaftSyncUid = "";
}

function flushPendingLuckyRaftSync() {
  if (_luckyRaftSyncTimer) {
    clearTimeout(_luckyRaftSyncTimer);
    _luckyRaftSyncTimer = null;
  }
  if (!_luckyRaftSyncDirty || !currentUser || !db || typeof savePrivateUserSettings !== "function") return;
  _luckyRaftSyncDirty = false;
  var uid = currentUser.uid;
  var snapshot = sanitizeLuckyRaftFishIds(Array.from(luckyRaftFishIds));
  var rollbackBase = (_luckyRaftSyncUid === uid && Array.isArray(_luckyRaftBaseArr)) ? _luckyRaftBaseArr : null;
  _luckyRaftBaseArr = null;
  savePrivateUserSettings({ luckyRaftFishIds: snapshot }).catch(function (err) {
    console.error("Failed saving luckyRaftFishIds:", err);
    if (Array.isArray(rollbackBase) && currentUser && currentUser.uid === uid) {
      luckyRaftFishIds = new Set(sanitizeLuckyRaftFishIds(rollbackBase));
      if (userProfile && typeof saveProfileToCache === "function") {
        saveProfileToCache(uid, userProfile, { luckyRaftFishIds: Array.from(luckyRaftFishIds) });
      }
      refreshAfterLuckyRaftChange();
    }
    if (typeof showToast === "function") {
      showToast(t("guide_tracker_save_error"), "error");
    }
  });
}

function scheduleLuckyRaftSync() {
  if (typeof currentUser === "undefined" || !currentUser) return;
  var uid = currentUser.uid;
  if (_luckyRaftSyncUid && _luckyRaftSyncUid !== uid) {
    _luckyRaftBaseArr = null;
  }
  _luckyRaftSyncUid = uid;
  var snapshot = sanitizeLuckyRaftFishIds(Array.from(luckyRaftFishIds));
  if (userProfile && typeof saveProfileToCache === "function") {
    saveProfileToCache(uid, userProfile, { luckyRaftFishIds: snapshot });
  }
  if (typeof db === "undefined" || !db || typeof savePrivateUserSettings !== "function") return;
  _luckyRaftSyncDirty = true;
  if (_luckyRaftSyncTimer) clearTimeout(_luckyRaftSyncTimer);
  _luckyRaftSyncTimer = setTimeout(function () {
    _luckyRaftSyncTimer = null;
    flushPendingLuckyRaftSync();
  }, 250);
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && _luckyRaftSyncDirty) {
      flushPendingLuckyRaftSync();
    }
  });
  window.addEventListener("pagehide", function () {
    if (_luckyRaftSyncDirty) flushPendingLuckyRaftSync();
  });
}

function syncLuckyRaftFromProfile(privData) {
  if (!privData || typeof privData !== "object") return;
  if (!Array.isArray(privData.luckyRaftFishIds) || _luckyRaftSyncTimer || _luckyRaftSyncDirty) return;
  var nextSet = new Set(sanitizeLuckyRaftFishIds(privData.luckyRaftFishIds));
  var changed = nextSet.size !== luckyRaftFishIds.size;
  if (!changed) {
    nextSet.forEach(function (id) {
      if (!luckyRaftFishIds.has(id)) changed = true;
    });
  }
  if (!changed) {
    updateLuckyRaftStats();
    return;
  }
  luckyRaftFishIds = nextSet;
  refreshAfterLuckyRaftChange();
}

function applyLuckyRaftViewChrome(isLuckyRaft) {
  var filterCard = document.getElementById("filterCard");
  if (filterCard) {
    filterCard.classList.toggle("lucky-raft-mode", !!isLuckyRaft);
  }
  var missionSizeRow = document.getElementById("missionSizeRow");
  if (isLuckyRaft && missionSizeRow) {
    missionSizeRow.style.display = "flex";
  }
}

function updateLuckyRaftStats() {
  var unlockable = getLuckyRaftFishes().filter(function (f) { return requiresLuckyRaftUnlock(f); });
  var total = unlockable.length || 20;
  var unlocked = 0;
  var caughtButLocked = 0;
  unlockable.forEach(function (f) {
    if (luckyRaftFishIds.has(f.id)) unlocked++;
    else if (typeof caughtFishIds !== "undefined" && caughtFishIds && caughtFishIds.has(f.id)) caughtButLocked++;
  });
  var c = document.getElementById("luckyRaftUnlockedCount");
  if (c) c.innerText = unlocked;
  var pct = total ? (unlocked / total) * 100 : 0;
  var pt = document.getElementById("luckyRaftPctText");
  if (pt) pt.innerText = pct.toFixed(0) + "%";
  var fill = document.getElementById("luckyRaftProgressFill");
  if (fill) fill.style.width = pct.toFixed(1) + "%";

  var syncBtn = document.getElementById("btnSyncCaughtLuckyRaft");
  if (syncBtn) {
    if (currentUser && caughtButLocked > 0) {
      syncBtn.style.display = "";
      syncBtn.textContent = t("lucky_raft_sync_caught_btn", { count: caughtButLocked });
      syncBtn.title = t("lucky_raft_sync_caught_title");
    } else {
      syncBtn.style.display = "none";
    }
  }

  var map = {
    all: "luckyRaftFilterAll",
    unlocked: "luckyRaftFilterUnlocked",
    locked: "luckyRaftFilterLocked",
    missing: "luckyRaftFilterMissing",
    missing_shiny: "luckyRaftFilterMissingShiny"
  };
  Object.keys(map).forEach(function (k) {
    var el = document.getElementById(map[k]);
    if (el) el.classList.toggle("active", k === luckyRaftFilterMode);
  });
}

function setLuckyRaftFilter(mode) {
  var allowed = ["all", "unlocked", "locked", "missing", "missing_shiny"];
  luckyRaftFilterMode = allowed.indexOf(mode) !== -1 ? mode : "all";
  updateLuckyRaftStats();
  applyFilters();
}

function refreshAfterLuckyRaftChange(changedFishId) {
  if (typeof clearBaitRecCache === "function") clearBaitRecCache();
  if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
  updateLuckyRaftStats();

  if (typeof selectedModalFishId !== "undefined" && selectedModalFishId) {
    if (typeof updateModalLuckyRaftBtn === "function") {
      updateModalLuckyRaftBtn(selectedModalFishId);
    }
    var modalFish = getFishById(selectedModalFishId);
    if (modalFish && isLuckyRaftFish(modalFish) && typeof renderModalBaitAdvisor === "function") {
      var rec = renderModalBaitAdvisor(selectedModalFishId);
      if (typeof renderModalHeaderBaits === "function") {
        renderModalHeaderBaits(modalFish, rec);
      }
    }
  }
  if (typeof refreshOpenBasketModal === "function") {
    refreshOpenBasketModal();
  }

  if (typeof isTableViewActive === "function" && isTableViewActive()) {
    var sortEl = document.getElementById("sortBy");
    var sortVal = sortEl ? sortEl.value : "";
    var needsFilterRebuild = Boolean(
      changedFishId === undefined ||
      sortVal === "chance_desc" ||
      sortVal === "chance_asc" ||
      (currentView === "lucky_raft" && (luckyRaftFilterMode === "unlocked" || luckyRaftFilterMode === "locked")) ||
      (currentView === "all" && typeof filterPlayerLevelActive !== "undefined" && filterPlayerLevelActive &&
        typeof locationFilterValues !== "undefined" && Array.isArray(locationFilterValues) &&
        locationFilterValues.indexOf(LUCKY_RAFT_LOCATION_KEY) !== -1)
    );
    if (needsFilterRebuild) {
      if (typeof applyFilters === "function") applyFilters();
    } else {
      if (typeof updateCaughtRowInPlace === "function") updateCaughtRowInPlace(changedFishId);
      if (typeof refreshRenderedBaitCellsForLocation === "function") {
        refreshRenderedBaitCellsForLocation(LUCKY_RAFT_LOCATION_KEY);
      }
    }
  } else if (currentView === "locations" && typeof renderLocationsView === "function") {
    renderLocationsView();
  } else if (currentView === "calendar" && typeof renderCalendarView === "function") {
    renderCalendarView();
  } else if ((currentView === "tools_planner" || currentView === "tools_profit") && typeof renderToolsView === "function") {
    renderToolsView(currentView === "tools_profit" ? "profit" : "planner");
  }
}

function toggleLuckyRaftFish(fishId) {
  var fid = Number(fishId);
  if (!currentUser) {
    if (typeof showAuthNotice === "function") showAuthNotice(t("auth_notice_collection"));
    else if (typeof showToast === "function") showToast(t("auth_notice_collection"), "info");
    return false;
  }
  if (!requiresLuckyRaftUnlock(fid)) return false;

  if (_luckyRaftBaseArr === null) {
    _luckyRaftBaseArr = Array.from(luckyRaftFishIds);
  }
  if (luckyRaftFishIds.has(fid)) {
    luckyRaftFishIds.delete(fid);
  } else {
    luckyRaftFishIds.add(fid);
  }
  scheduleLuckyRaftSync();
  refreshAfterLuckyRaftChange(fid);
  return true;
}

function unlockCaughtLuckyRaftFishes() {
  if (!currentUser) {
    if (typeof showAuthNotice === "function") showAuthNotice(t("auth_notice_collection"));
    return;
  }
  var unlockable = getLuckyRaftFishes().filter(function (f) { return requiresLuckyRaftUnlock(f); });
  var added = 0;
  if (_luckyRaftBaseArr === null) {
    _luckyRaftBaseArr = Array.from(luckyRaftFishIds);
  }
  unlockable.forEach(function (f) {
    if (caughtFishIds.has(f.id) && !luckyRaftFishIds.has(f.id)) {
      luckyRaftFishIds.add(f.id);
      added++;
    }
  });
  if (added > 0) {
    scheduleLuckyRaftSync();
    refreshAfterLuckyRaftChange();
    if (typeof showToast === "function") {
      showToast(t("lucky_raft_sync_caught_toast", { count: added }), "success");
    }
  }
}

function switchView(view, skipSync, skipRender) {
  var prevView = currentView;
  var isInClub = !!(currentUser && currentClubId);
  if (view === "club" && !isInClub) {
    view = "all";
  }
  if (view === "guide") {
    if (typeof currentGuideSubTab === "string" && currentGuideSubTab === "line") view = "guide_line";
    else if (typeof currentGuideSubTab === "string" && currentGuideSubTab === "shop") view = "guide_shop";
    else if (typeof currentGuideSubTab === "string" && currentGuideSubTab === "decorations") view = "guide_decorations";
    else if (typeof currentGuideSubTab === "string" && currentGuideSubTab === "breeding") view = "guide_breeding";
    else view = "guide_tree";
  }
  if (view === "tools") {
    if (typeof currentToolsSubTab === "string" && currentToolsSubTab === "profit") view = "tools_profit";
    else view = "tools_planner";
  }
  var isTableTarget = (view === "all" || view === "market" || view === "club" || view === "moray" || view === "lucky_raft");
  if (!isTableTarget && typeof basketPickMode !== "undefined" && basketPickMode && typeof setBasketPickMode === "function") {
    setBasketPickMode(false);
  }
  currentView = view;

  if (!skipSync) {
    syncUrlRoute(view, null);
  }

  if (typeof logAnalyticsEvent === "function") {
    logAnalyticsEvent("screen_view", { screen_name: view });
  }

  var isEncyclopediaView = (view === "all" || view === "locations" || view === "calendar" || view === "moray" || view === "lucky_raft" || view === "guide_fossils" || view === "tools_planner");
  var isMarketGroupView = (view === "market" || view === "tools_profit");
  var isClubView = (view === "club_manage" || view === "club");
  var isGuideView = (view === "guide_tree" || view === "guide_line" || view === "guide_shop" || view === "guide_decorations" || view === "guide_breeding");
  var isGuideSectionView = (isGuideView || view === "guide_fossils");
  var isToolsTabView = (view === "tools_planner" || view === "tools_profit");

  var tabAllEl = document.getElementById("tabAll");
  var tabMarketEl = document.getElementById("tabMarket");
  var tabClubManageEl = document.getElementById("tabClubManage");
  var tabPlayersEl = document.getElementById("tabPlayers");
  var tabGuideEl = document.getElementById("tabGuide");
  if (tabAllEl) tabAllEl.classList.toggle("active", isEncyclopediaView);
  if (tabMarketEl) tabMarketEl.classList.toggle("active", isMarketGroupView);
  if (tabClubManageEl) tabClubManageEl.classList.toggle("active", isClubView);
  if (tabPlayersEl) tabPlayersEl.classList.toggle("active", view === "players");
  if (tabGuideEl) tabGuideEl.classList.toggle("active", isGuideView);
  syncMobileNavTrigger();
  closeMobileNav();

  var subTabMap = {
    "all": "subTabAll",
    "locations": "tabLocations",
    "calendar": "tabCalendar",
    "moray": "tabMoray",
    "lucky_raft": "tabLuckyRaft",
    "market": "subTabMarket",
    "club_manage": "subTabClubManage",
    "club": "tabClub",
    "guide_tree": "subTabGuideTree",
    "guide_line": "subTabGuideLine",
    "guide_shop": "subTabGuideShop",
    "guide_decorations": "subTabGuideDecorations",
    "guide_breeding": "subTabGuideBreeding",
    "guide_fossils": "tabFishdexFossils",
    "tools_planner": "subTabToolsPlanner",
    "tools_profit": "subTabToolsProfit"
  };
  ["subTabAll", "tabLocations", "tabCalendar", "tabMoray", "tabLuckyRaft", "tabFishdexFossils", "subTabMarket", "subTabClubManage", "tabClub", "subTabGuideTree", "subTabGuideLine", "subTabGuideShop", "subTabGuideDecorations", "subTabGuideBreeding", "subTabToolsPlanner", "subTabToolsProfit"].forEach(function (tId) {
    var el = document.getElementById(tId);
    if (el) el.classList.toggle("active", subTabMap[view] === tId);
  });

  var subNavEncyclopedia = document.getElementById("subNavEncyclopedia");
  var subNavMarket = document.getElementById("subNavMarket");
  var subNavClub = document.getElementById("subNavClub");
  var subNavGuide = document.getElementById("subNavGuide");
  if (subNavEncyclopedia) subNavEncyclopedia.style.display = isEncyclopediaView ? "flex" : "none";
  if (subNavMarket) subNavMarket.style.display = isMarketGroupView ? "flex" : "none";
  if (subNavClub) subNavClub.style.display = (isClubView && isInClub) ? "flex" : "none";
  if (subNavGuide) subNavGuide.style.display = isGuideView ? "flex" : "none";
  scheduleSubNavScrollIntoView(false);

  var bClub = document.getElementById("bannerClub");
  var bCollection = document.getElementById("bannerCollection");
  var bMarket = document.getElementById("bannerMarket");
  var bMoray = document.getElementById("bannerMoray");
  var bLuckyRaft = document.getElementById("bannerLuckyRaft");
  var bPlayers = document.getElementById("bannerPlayers");
  var secManage = document.getElementById("sectionClubManage");
  var secTable = document.getElementById("sectionFishTable");
  var secPlayers = document.getElementById("sectionPlayers");
  var secLocations = document.getElementById("sectionLocations");
  var secCalendar = document.getElementById("sectionCalendar");
  var secGuide = document.getElementById("sectionGuide");
  var secTools = document.getElementById("sectionTools");
  var filterCard = document.getElementById("filterCard");
  var gateClub = document.getElementById("gateClubManage");
  var manageContent = document.getElementById("manageClubContent");
  var gatePlayers = document.getElementById("gatePlayers");
  var playersContent = document.getElementById("playersContent");

  if (bClub) bClub.style.display = (view === "club") ? "flex" : "none";
  if (bCollection) bCollection.style.display = (view === "all") ? "flex" : "none";
  if (bMarket) bMarket.style.display = (view === "market") ? "flex" : "none";
  if (bMoray) bMoray.style.display = (view === "moray") ? "flex" : "none";
  if (bLuckyRaft) bLuckyRaft.style.display = (view === "lucky_raft") ? "flex" : "none";
  if (bPlayers) bPlayers.style.display = (view === "players" && currentUser) ? "flex" : "none";
  if (secGuide) secGuide.style.display = isGuideSectionView ? "block" : "none";
  if (secTools) secTools.style.display = isToolsTabView ? "block" : "none";

  var subNoticePlayers = document.getElementById("subNoticePlayers");
  var subNoticeClubs = document.getElementById("subNoticeClubs");
  var subNoticeLuckyRaft = document.getElementById("subNoticeLuckyRaft");
  if (subNoticePlayers) subNoticePlayers.style.display = (view === "players") ? "flex" : "none";
  if (subNoticeClubs) subNoticeClubs.style.display = isClubView ? "flex" : "none";
  if (subNoticeLuckyRaft) subNoticeLuckyRaft.style.display = (view === "lucky_raft") ? "flex" : "none";

  updateMarketTabStatus();
  if (typeof updateCalendarTabPill === 'function') updateCalendarTabPill();

  if (isToolsTabView) {
    if (secPlayers) secPlayers.style.display = "none";
    if (secManage) secManage.style.display = "none";
    if (secLocations) secLocations.style.display = "none";
    if (secCalendar) secCalendar.style.display = "none";
    if (secGuide) secGuide.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (filterCard) filterCard.style.display = "none";
    if (typeof renderToolsView === 'function') {
      renderToolsView(view === "tools_profit" ? "profit" : "planner");
    }
    updateCaughtStats();
    updateScrollTopButton();
    return;
  }

  if (isGuideSectionView) {
    if (secPlayers) secPlayers.style.display = "none";
    if (secManage) secManage.style.display = "none";
    if (secLocations) secLocations.style.display = "none";
    if (secCalendar) secCalendar.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (filterCard) filterCard.style.display = "none";
    if (typeof renderGuideView === 'function') {
      renderGuideView(
        view === "guide_line" ? "line"
          : (view === "guide_shop" ? "shop"
            : (view === "guide_decorations" ? "decorations"
              : (view === "guide_breeding" ? "breeding"
                : (view === "guide_fossils" ? "fossils" : "tree"))))
      );
    }
    updateCaughtStats();
    updateScrollTopButton();
    return;
  }

  if (view === "players") {
    if (secPlayers) secPlayers.style.display = "block";
    if (secLocations) secLocations.style.display = "none";
    if (secCalendar) secCalendar.style.display = "none";
    if (secManage) secManage.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (filterCard) filterCard.style.display = "none";
    if (typeof resetPlayerFilters === 'function') resetPlayerFilters(true);

    if (!currentUser) {
      if (bPlayers) bPlayers.style.display = "none";
      if (gatePlayers) gatePlayers.style.display = "block";
      if (playersContent) playersContent.style.display = "none";
    } else {
      if (bPlayers) bPlayers.style.display = "flex";
      if (gatePlayers) gatePlayers.style.display = "none";
      if (playersContent) playersContent.style.display = "block";
      if (typeof loadAllPlayers === 'function') loadAllPlayers();
    }
    updateScrollTopButton();
    return;
  } else {
    if (secPlayers) secPlayers.style.display = "none";
  }

  if (view === "club_manage") {
    if (secManage) secManage.style.display = "block";
    if (secLocations) secLocations.style.display = "none";
    if (secCalendar) secCalendar.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (typeof resetClubManageFilters === 'function') resetClubManageFilters(true);

    if (!currentUser) {
      if (gateClub) gateClub.style.display = "block";
      if (manageContent) manageContent.style.display = "none";
    } else {
      if (gateClub) gateClub.style.display = "none";
      if (manageContent) manageContent.style.display = "block";
      updateAuthUI();
      renderClubMilestones();
      renderClubSpecialFishes();
      updateCaughtStats();
    }
    updateScrollTopButton();
    return;
  } else {
    if (secManage) secManage.style.display = "none";
  }

  if (view === "locations") {
    if (secLocations) secLocations.style.display = "block";
    if (secCalendar) secCalendar.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (filterCard) filterCard.style.display = "none";
    if (typeof resetLocationsFilters === 'function') resetLocationsFilters(true);
    if (typeof preloadLocationImages === 'function') preloadLocationImages();
    updateCaughtStats();
    updateScrollTopButton();
    return;
  } else {
    if (secLocations) secLocations.style.display = "none";
  }

  if (view === "calendar") {
    if (secCalendar) secCalendar.style.display = "block";
    if (secLocations) secLocations.style.display = "none";
    if (secTable) secTable.style.display = "none";
    if (filterCard) filterCard.style.display = "none";
    if (typeof resetCalendarFilters === 'function') resetCalendarFilters(true);
    updateCaughtStats();
    updateScrollTopButton();
    return;
  } else {
    if (secCalendar) secCalendar.style.display = "none";
  }

  if (secTable) secTable.style.display = "block";
  if (filterCard) {
    filterCard.style.display = "flex";
    filterCard.classList.toggle("market-mode", view === "market");
    filterCard.classList.toggle("lucky-raft-mode", view === "lucky_raft");
    var advancedDrawer = document.getElementById("advancedFiltersDrawer");
    if (advancedDrawer) {
      var drawerVisibleInView = (view === "market" || view === "lucky_raft" || filterCard.classList.contains("filters-expanded"));
      advancedDrawer.setAttribute("aria-hidden", drawerVisibleInView ? "false" : "true");
    }
  }

  var locationFilterGroup = document.getElementById("locationFilterGroup");
  var missionSizeRow = document.getElementById("missionSizeRow");
  var quickStatusToggles = document.getElementById("quickStatusToggles");
  var btnOnlyCaught = document.getElementById("btnOnlyCaught");

  if (locationFilterGroup) locationFilterGroup.style.display = (view !== "club") ? "flex" : "none";
  if (quickStatusToggles) {
    quickStatusToggles.style.display = (view === "club") ? "none" : "";
  }
  if (btnOnlyCaught) {
    btnOnlyCaught.style.display = (typeof currentUser !== "undefined" && currentUser && view !== "moray" && view !== "lucky_raft") ? "" : "none";
  }
  if (missionSizeRow) {
    missionSizeRow.style.display = (view === "all") ? "flex" : "none";
    var sizeCluster = missionSizeRow.querySelector(".size-filter-cluster");
    if (sizeCluster) sizeCluster.style.display = (view === "all") ? "flex" : "none";
  }

  if (view === "market" && typeof updateMarketSundayCountdown === "function") {
    updateMarketSundayCountdown();
  }

  updateSortByOptions();
  morayFilterMissingLocal = false;
  morayFilterMissingCollection = false;
  morayFilterMissingShiny = false;
  luckyRaftFilterMode = "all";
  resetFilters(skipRender);
  if (view !== "moray") applyMorayViewChrome(false);
  if (view !== "lucky_raft") applyLuckyRaftViewChrome(false);
  if (view === "moray") {
    applyMorayViewChrome(true);
    updateMorayStats();
  }
  if (view === "lucky_raft") {
    applyLuckyRaftViewChrome(true);
    updateLuckyRaftStats();
  }
  updateCaughtStats();
  if (typeof updateBasketUI === 'function') updateBasketUI();
  if (typeof updatePlayerLevelFilterBtn === 'function') updatePlayerLevelFilterBtn();
  updateScrollTopButton();
}

var _baseDocumentTitle = (typeof document !== 'undefined' && document.title)
  ? document.title.replace(/^\(\d+\+?\)\s+/, '')
  : 'FISHAO Tracker';
var _browserActivityCount = 0;
var _browserOrigFaviconLinks = null;
var _browserFaviconBaseImg = null;
var _browserFaviconBaseLoading = false;
var _browserFaviconBaseFailed = false;
var _browserFaviconCache = Object.create(null);
var _browserAppliedFaviconKey = '';

function setBaseDocumentTitle(title) {
  if (typeof title !== 'string' || !title) return;
  _baseDocumentTitle = title.replace(/^\(\d+\+?\)\s+/, '');
  applyBrowserTabTitle(_browserActivityCount);
}

function getBrowserActivityCount() {
  var unreadChat = (typeof getUnreadChatCount === 'function') ? getUnreadChatCount() : 0;
  var dueReminders = (typeof getDueReminders === 'function') ? getDueReminders().length : 0;
  return Math.max(0, (unreadChat || 0) + (dueReminders || 0));
}

function applyBrowserTabTitle(count) {
  if (typeof document === 'undefined') return;
  var base = _baseDocumentTitle || 'FISHAO Tracker';
  var nextTitle = count > 0
    ? ('(' + (count > 99 ? '99+' : String(count)) + ') ' + base)
    : base;
  if (document.title !== nextTitle) {
    document.title = nextTitle;
  }
}

function captureOriginalFaviconLinks() {
  if (_browserOrigFaviconLinks !== null || typeof document === 'undefined' || !document.head) return;
  var nodes = document.head.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
  _browserOrigFaviconLinks = [];
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    if (el.getAttribute('data-fishao-badge-icon') === '1') continue;
    _browserOrigFaviconLinks.push({
      rel: el.getAttribute('rel') || 'icon',
      type: el.getAttribute('type') || '',
      sizes: el.getAttribute('sizes') || '',
      href: el.getAttribute('href') || ''
    });
  }
}

function getPreferredFaviconHref() {
  captureOriginalFaviconLinks();
  var list = _browserOrigFaviconLinks || [];
  var best = '';
  for (var i = 0; i < list.length; i++) {
    if (list[i].type === 'image/png' && list[i].sizes === '96x96' && list[i].href) return list[i].href;
  }
  for (var j = 0; j < list.length; j++) {
    if (list[j].type === 'image/png' && list[j].href) return list[j].href;
  }
  for (var k = 0; k < list.length; k++) {
    if (list[k].href) { best = list[k].href; break; }
  }
  return best || '/favicon-96x96.png';
}

function renderBadgedFaviconDataUrl(label, baseImg) {
  if (typeof document === 'undefined') return '';
  try {
    var size = 64;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    if (!ctx) return '';

    if (baseImg && baseImg.naturalWidth > 0) {
      ctx.drawImage(baseImg, 0, 0, size, size);
    } else {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 28, 0, Math.PI * 2);
      ctx.fillStyle = '#1e3a5f';
      ctx.fill();
    }

    var cx = 44;
    var cy = 20;
    var r = 19;

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = (label.length > 1 ? '800 21px ' : '800 27px ') + 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);

    return canvas.toDataURL('image/png');
  } catch (e) {
    return '';
  }
}

function setDocumentFaviconToDataUrl(dataUrl) {
  if (typeof document === 'undefined' || !document.head || !dataUrl) return;
  captureOriginalFaviconLinks();
  var existing = document.head.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
  for (var i = 0; i < existing.length; i++) {
    existing[i].parentNode.removeChild(existing[i]);
  }
  var link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/png';
  link.setAttribute('data-fishao-badge-icon', '1');
  link.href = dataUrl;
  document.head.appendChild(link);
}

function restoreOriginalFaviconLinks() {
  if (typeof document === 'undefined' || !document.head || !_browserOrigFaviconLinks) return;
  var existing = document.head.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
  for (var i = 0; i < existing.length; i++) {
    existing[i].parentNode.removeChild(existing[i]);
  }
  for (var j = 0; j < _browserOrigFaviconLinks.length; j++) {
    var spec = _browserOrigFaviconLinks[j];
    var link = document.createElement('link');
    link.rel = spec.rel || 'icon';
    if (spec.type) link.type = spec.type;
    if (spec.sizes) link.sizes = spec.sizes;
    if (spec.href) link.href = spec.href;
    document.head.appendChild(link);
  }
}

function updateBrowserFaviconBadge(count) {
  if (typeof document === 'undefined' || !document.head) return;
  if (count <= 0) {
    if (_browserAppliedFaviconKey !== '') {
      _browserAppliedFaviconKey = '';
      restoreOriginalFaviconLinks();
    }
    return;
  }

  var label = count > 9 ? '9+' : String(count);
  if (_browserAppliedFaviconKey === label) return;

  if (_browserFaviconCache[label]) {
    _browserAppliedFaviconKey = label;
    setDocumentFaviconToDataUrl(_browserFaviconCache[label]);
    return;
  }

  var paintAndApply = function (img) {
    if (_browserActivityCount <= 0) return;
    var curLabel = _browserActivityCount > 9 ? '9+' : String(_browserActivityCount);
    if (_browserAppliedFaviconKey === curLabel) return;
    var url = _browserFaviconCache[curLabel] || renderBadgedFaviconDataUrl(curLabel, img);
    if (!url) return;
    _browserFaviconCache[curLabel] = url;
    _browserAppliedFaviconKey = curLabel;
    setDocumentFaviconToDataUrl(url);
  };

  if (_browserFaviconBaseImg || _browserFaviconBaseFailed || typeof Image === 'undefined') {
    paintAndApply(_browserFaviconBaseImg);
    return;
  }

  if (_browserFaviconBaseLoading) return;
  _browserFaviconBaseLoading = true;
  captureOriginalFaviconLinks();

  var img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = function () {
    _browserFaviconBaseLoading = false;
    _browserFaviconBaseImg = img;
    paintAndApply(img);
  };
  img.onerror = function () {
    _browserFaviconBaseLoading = false;
    _browserFaviconBaseFailed = true;
    paintAndApply(null);
  };
  img.src = getPreferredFaviconHref();
}

function updateBrowserActivityIndicator() {
  var count = getBrowserActivityCount();
  _browserActivityCount = count;

  applyBrowserTabTitle(count);
  updateBrowserFaviconBadge(count);

  try {
    if (typeof navigator !== 'undefined') {
      if (count > 0 && typeof navigator.setAppBadge === 'function') {
        var p1 = navigator.setAppBadge(count);
        if (p1 && typeof p1.catch === 'function') p1.catch(function () { });
      } else if (count === 0 && typeof navigator.clearAppBadge === 'function') {
        var p2 = navigator.clearAppBadge();
        if (p2 && typeof p2.catch === 'function') p2.catch(function () { });
      }
    }
  } catch (e) { }
}

var SITE_LANG_FLAG_META = {
  cs: { cc: 'cz', code: 'CZ' },
  en: { cc: 'gb', code: 'EN' },
  pl: { cc: 'pl', code: 'PL' },
  nl: { cc: 'nl', code: 'NL' },
  ro: { cc: 'ro', code: 'RO' },
  tr: { cc: 'tr', code: 'TR' }
};

function syncLangSwitcherUI(lang) {
  var meta = SITE_LANG_FLAG_META[lang] || SITE_LANG_FLAG_META.cs;
  var flagEl = document.getElementById('langTriggerFlag');
  if (flagEl) {
    flagEl.src = 'https://flagcdn.com/w20/' + meta.cc + '.png';
    flagEl.srcset = 'https://flagcdn.com/w40/' + meta.cc + '.png 2x';
  }
  var codeEl = document.getElementById('langTriggerCode');
  if (codeEl) codeEl.textContent = meta.code;
  var menu = document.getElementById('langMenu');
  if (menu) {
    menu.querySelectorAll('.lang-option').forEach(function (btn) {
      var isAct = btn.getAttribute('data-lang') === lang;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
  }
}

function closeLangMenu() {
  var widget = document.getElementById('langWidget');
  var trigger = document.getElementById('langTrigger');
  if (widget) widget.classList.remove('open');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
}

function toggleLangMenu(ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  var widget = document.getElementById('langWidget');
  var trigger = document.getElementById('langTrigger');
  if (!widget) return;
  var nextOpen = !widget.classList.contains('open');
  widget.classList.toggle('open', nextOpen);
  if (trigger) trigger.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
}

function selectSiteLang(lang) {
  closeLangMenu();
  if (typeof setLanguage === 'function') setLanguage(lang);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', function (ev) {
    var widget = document.getElementById('langWidget');
    if (widget && widget.classList.contains('open') && !widget.contains(ev.target)) {
      closeLangMenu();
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeLangMenu();
  });
}

function updateStaticTranslations() {
  var lang = getLang();
  document.documentElement.lang = lang;

  var langSelect = document.getElementById("langSelect");
  if (langSelect && langSelect.value !== lang) langSelect.value = lang;
  syncLangSwitcherUI(lang);

  var wikiLink = document.getElementById("footerWikiLink");
  if (wikiLink) {
    var wikiPaths = { cs: "/ryby/", en: "/en/fish/", pl: "/pl/ryby/", nl: "/nl/vissen/", ro: "/ro/pesti/", tr: "/tr/baliklar/" };
    wikiLink.setAttribute("href", wikiPaths[lang] || "/ryby/");
  }

  // Dynamic SEO title & meta description update on language change
  try {
    var pageTitle = t("seo_page_title");
    if (pageTitle && pageTitle !== "seo_page_title") {
      setBaseDocumentTitle(pageTitle);
    }
    var metaDescEl = document.getElementById("metaDescription");
    var pageDesc = t("seo_meta_desc");
    if (metaDescEl && pageDesc && pageDesc !== "seo_meta_desc") {
      metaDescEl.setAttribute("content", pageDesc);
    }
  } catch (e) { }

  document.querySelectorAll("[data-i18n]").forEach(function (el) {
    if (el.id === "tzLocalBtn" || el.id === "tzUtcBtn" || el.id === "clockLabel" || el.id === "marketSundayNoticeDesc") return;
    var key = el.getAttribute("data-i18n");
    var val = t(key);
    if (val !== undefined && val !== null && val !== key) {
      if (val.indexOf('<') !== -1) {
        if (el.innerHTML !== val) el.innerHTML = val;
      } else {
        if (el.textContent.replace(/\s+/g, ' ').trim() !== val.replace(/\s+/g, ' ').trim()) {
          el.textContent = val;
        }
      }
    }
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
    var key = el.getAttribute("data-i18n-placeholder");
    var val = t(key);
    if (val && val !== key) el.placeholder = val;
  });

  document.querySelectorAll("[data-i18n-title]").forEach(function (el) {
    var key = el.getAttribute("data-i18n-title");
    var val = t(key);
    if (val && val !== key) el.title = val;
  });

  document.querySelectorAll("[data-i18n-aria-label]").forEach(function (el) {
    var key = el.getAttribute("data-i18n-aria-label");
    var val = t(key);
    if (val && val !== key) el.setAttribute("aria-label", val);
  });

  updateMarketTabStatus();
  if (typeof updateLuckyRaftStats === "function") updateLuckyRaftStats();
  syncMobileNavTrigger();
}

function setLanguage(lang, opts) {
  opts = opts || {};
  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.setLang === 'function') {
    lang = window.FISHAO_I18N.setLang(lang);
    if (!opts.skipEnsure &&
      typeof window.FISHAO_I18N.isLangLoaded === 'function' &&
      (typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function' || typeof window.FISHAO_I18N.ensureLangLoaded === 'function')) {
      var ensureFn = typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function'
        ? window.FISHAO_I18N.ensureLangChainLoaded
        : window.FISHAO_I18N.ensureLangLoaded;
      var chain = (window.FISHAO_I18N.LANGUAGES && window.FISHAO_I18N.LANGUAGES[lang] && window.FISHAO_I18N.LANGUAGES[lang].fallback) || [];
      var needsAny = !window.FISHAO_I18N.isLangLoaded(lang) || chain.some(function (c) { return !window.FISHAO_I18N.isLangLoaded(c); });
      if (needsAny) {
        ensureFn(lang).then(function (loaded) {
          if (loaded && window.FISHAO_I18N.currentLang === lang) {
            setLanguage(lang, { skipEnsure: true });
          }
        });
      }
    }
  } else {
    if (!lang) lang = 'cs';
    try {
      localStorage.setItem('fishao_lang', lang);
    } catch (e) { }
  }

  if (!opts.skipRender && typeof window !== 'undefined' && window.history && window.history.replaceState) {
    try {
      // Only rewrite the URL path to /<lang>/[<section>/] when running on the built site (or already on a localized subpath),
      // so raw local dev servers without /en/index.html never escape or 404 on F5 reload.
      var curPath = window.location.pathname || '/';
      var isBuiltOrSubpath = !!(window.FISHAO_APP_VERSION || /^\/(en|pl|nl|ro|tr)(\/|$)/i.test(curPath));
      var curSectionSeg = getCleanPathSegment(curPath);
      var isKnownAppPath = /^\/(en|pl|nl|ro|tr)?\/?(index\.html)?$/i.test(curPath) || !!mapRouteSlugToView(curSectionSeg);
      if (isBuiltOrSubpath && isKnownAppPath) {
        var langPrefix = (lang === 'cs') ? '/' : ('/' + lang + '/');
        var activeSlug = (typeof currentView !== 'undefined' && VIEW_TO_CLEAN_SLUG[currentView]) ? VIEW_TO_CLEAN_SLUG[currentView] : (mapRouteSlugToView(curSectionSeg) ? curSectionSeg : '');
        var nextPath = (window.FISHAO_APP_VERSION && activeSlug) ? (langPrefix + activeSlug + '/') : langPrefix;
        if (curPath !== nextPath && !(curPath === '/index.html' && nextPath === '/')) {
          var urlObj = new URL(window.location.href);
          urlObj.searchParams.delete('lang');
          var searchStr = urlObj.searchParams.toString();
          var targetUrl = nextPath + (searchStr ? ('?' + searchStr) : '') + (window.location.hash || '');
          window.history.replaceState(window.history.state, '', targetUrl);
          var canLink = document.getElementById('canonicalLink');
          if (canLink) canLink.setAttribute('href', window.location.origin + nextPath);
        }
      }
    } catch (e) { }
  }

  updateStaticTranslations();
  if (typeof syncTodayHighPriceUI === "function") syncTodayHighPriceUI();
  updateTzButtonsUI();
  updateClock();
  initLocationOptions();
  updateAreaFilterOptions();
  initBaitOptions();
  updateTimeFilterOptions();
  updateSortByOptions();
  initRatingFilterOptions();
  renderTableHead();

  if (opts.skipRender) return;

  updateAuthUI();
  updateCaughtStats();
  updateClubStats();
  renderClubMilestones();
  renderClubSpecialFishes();
  renderClubMembers(currentClubMembersMap, currentClubCreatorId);
  if (typeof updateBasketUI === 'function') updateBasketUI();
  if (typeof updatePlayerLevelFilterBtn === 'function') updatePlayerLevelFilterBtn();
  if (typeof refreshOpenBasketModal === 'function') refreshOpenBasketModal();
  applyFilters();

  if (typeof populatePlayerFishFilterDropdown === 'function') populatePlayerFishFilterDropdown();
  if (typeof renderPlayersActiveFiltersBar === 'function') renderPlayersActiveFiltersBar();
  if (typeof renderPlayersList === 'function' && currentView === 'players') renderPlayersList();
  if (typeof renderBackyardProfilePicker === 'function') renderBackyardProfilePicker();
  if (typeof syncProfileLangPicker === 'function') syncProfileLangPicker();
  if (typeof syncProfileGuideLevelPickers === 'function') syncProfileGuideLevelPickers();
  if (typeof updateCalendarTabPill === 'function') updateCalendarTabPill();
  if ((currentView === 'guide_tree' || currentView === 'guide_line' || currentView === 'guide_shop' || currentView === 'guide_decorations' || currentView === 'guide_breeding' || currentView === 'guide_fossils') && typeof renderGuideView === 'function') {
    renderGuideView(
      currentView === 'guide_line' ? 'line'
        : (currentView === 'guide_shop' ? 'shop'
          : (currentView === 'guide_decorations' ? 'decorations'
            : (currentView === 'guide_breeding' ? 'breeding'
              : (currentView === 'guide_fossils' ? 'fossils' : 'tree'))))
    );
  }

  if (typeof refreshToolsViewIfVisible === 'function') refreshToolsViewIfVisible();

  var pModal = document.getElementById("playerModalOverlay");
  if (pModal && pModal.classList.contains("active")) {
    var nameEl = document.getElementById("playerModalName");
    if (nameEl && nameEl.dataset.currentUid && typeof openPlayerModal === 'function') {
      openPlayerModal(nameEl.dataset.currentUid);
    }
  }

  if (selectedModalFishId) {
    var modal = document.getElementById("priceModalOverlay");
    if (modal && modal.classList.contains("active")) {
      openPriceModal(selectedModalFishId);
    }
  }

  if (typeof updatePrivacyConsentStatusUI === 'function') {
    updatePrivacyConsentStatusUI();
  }

  var remModal = document.getElementById("remindersModalOverlay");
  if (remModal && remModal.classList.contains("active") && typeof renderRemindersModal === 'function') {
    renderRemindersModal();
  }
  var remAlert = document.getElementById("remindersAlertModalOverlay");
  if (remAlert && remAlert.classList.contains("active") && typeof renderRemindersAlertModal === 'function') {
    renderRemindersAlertModal();
  }
  if (typeof renderHerbHeaderWidget === 'function') {
    renderHerbHeaderWidget();
  }
  if (typeof renderBenHeaderWidget === 'function') {
    renderBenHeaderWidget();
  }
  if (typeof updateSibiriTimerUI === 'function') {
    updateSibiriTimerUI();
  }
  var herbModal = document.getElementById("herbModalOverlay");
  if (herbModal && herbModal.classList.contains("active") && typeof renderHerbModal === 'function') {
    renderHerbModal();
  }
  var benModalLang = document.getElementById("benModalOverlay");
  if (benModalLang && benModalLang.classList.contains("active") && typeof renderBenModal === 'function') {
    renderBenModal();
  }
  var chatModal = document.getElementById("chatModalOverlay");
  if (chatModal && chatModal.classList.contains("active")) {
    if (typeof resetChatPaneRenderState === 'function') resetChatPaneRenderState();
    if (typeof renderChatSidebarList === 'function') renderChatSidebarList();
    if (typeof renderChatActivePane === 'function') renderChatActivePane();
  }
  var fbModal = document.getElementById("feedbackModalOverlay");
  if (fbModal && fbModal.classList.contains("active") && typeof renderFeedbackActiveTab === 'function') {
    renderFeedbackActiveTab(false);
  }
  if (typeof syncFeedbackPromptVisibility === 'function') {
    syncFeedbackPromptVisibility();
  }
  if (typeof renderWhatsNewReleaseDate === 'function') {
    renderWhatsNewReleaseDate();
  }
}

function openPrivacyModal() {
  if (typeof updatePrivacyConsentStatusUI === 'function') {
    updatePrivacyConsentStatusUI();
  }
  var modal = document.getElementById("privacyModalOverlay");
  if (modal) modal.classList.add("active");
}

function closePrivacyModal() {
  var modal = document.getElementById("privacyModalOverlay");
  if (modal) modal.classList.remove("active");
}

function closeAllModals() {
  closePriceModal();
  closeBulkModal();
  closeProfileModal();
  closePlayerModal();
  closePrivacyModal();
  if (typeof closeChatReportModal === 'function') closeChatReportModal();
  if (typeof closeChatRequestModal === 'function') closeChatRequestModal();
  if (typeof closeChatModal === 'function') closeChatModal();
  if (typeof closeChatIntroModal === 'function') closeChatIntroModal(false);
  var remModal = document.getElementById("remindersModalOverlay");
  if (remModal && remModal.classList.contains("active") && typeof closeRemindersModal === 'function') {
    closeRemindersModal();
  }
  var remAlert = document.getElementById("remindersAlertModalOverlay");
  if (remAlert && remAlert.classList.contains("active") && typeof closeRemindersAlertModal === 'function') {
    closeRemindersAlertModal(false);
  }
  if (typeof closeGuideShopItemModal === 'function') closeGuideShopItemModal();
  if (typeof closeGuideSnapshotModal === 'function') closeGuideSnapshotModal();
  if (typeof closeTableSnapshotModal === 'function') closeTableSnapshotModal();
  if (typeof closeFishSnapshotModal === 'function') closeFishSnapshotModal();
  if (typeof closeBasketModal === 'function') closeBasketModal();
  if (typeof closeHerbModal === 'function') closeHerbModal();
  if (typeof closeBenModal === 'function') closeBenModal();
  if (typeof closeFeedbackModal === 'function') closeFeedbackModal();
  if (typeof closeWhatsNewModal === 'function') closeWhatsNewModal();
  resolveConfirmModal(false);
}

function closeModalById(id) {
  if (id === 'priceModalOverlay') closePriceModal();
  else if (id === 'bulkModalOverlay') closeBulkModal();
  else if (id === 'profileModalOverlay') closeProfileModal();
  else if (id === 'playerModalOverlay') closePlayerModal();
  else if (id === 'privacyModalOverlay') closePrivacyModal();
  else if (id === 'chatModalOverlay' && typeof closeChatModal === 'function') closeChatModal();
  else if (id === 'chatIntroModalOverlay' && typeof closeChatIntroModal === 'function') closeChatIntroModal(false);
  else if (id === 'chatRequestModalOverlay' && typeof closeChatRequestModal === 'function') closeChatRequestModal();
  else if (id === 'chatReportModalOverlay' && typeof closeChatReportModal === 'function') closeChatReportModal();
  else if (id === 'remindersModalOverlay' && typeof closeRemindersModal === 'function') closeRemindersModal();
  else if (id === 'remindersAlertModalOverlay' && typeof closeRemindersAlertModal === 'function') closeRemindersAlertModal(false);
  else if (id === 'shopItemModalOverlay' && typeof closeGuideShopItemModal === 'function') closeGuideShopItemModal();
  else if (id === 'guideSnapshotModalOverlay' && typeof closeGuideSnapshotModal === 'function') closeGuideSnapshotModal();
  else if (id === 'tableSnapshotModalOverlay' && typeof closeTableSnapshotModal === 'function') closeTableSnapshotModal();
  else if (id === 'fishSnapshotModalOverlay' && typeof closeFishSnapshotModal === 'function') closeFishSnapshotModal();
  else if (id === 'basketModalOverlay' && typeof closeBasketModal === 'function') closeBasketModal();
  else if (id === 'herbModalOverlay' && typeof closeHerbModal === 'function') closeHerbModal();
  else if (id === 'benModalOverlay' && typeof closeBenModal === 'function') closeBenModal();
  else if (id === 'feedbackModalOverlay' && typeof closeFeedbackModal === 'function') closeFeedbackModal();
  else if (id === 'whatsNewModalOverlay' && typeof closeWhatsNewModal === 'function') closeWhatsNewModal();
  else if (id === 'confirmModalOverlay') resolveConfirmModal(false);
}

function getTopActiveModal() {
  if (typeof document === 'undefined') return null;
  var actives = document.querySelectorAll('.modal-overlay.active');
  if (!actives.length) return null;
  var best = actives[0];
  var bestZ = -Infinity;
  for (var i = 0; i < actives.length; i++) {
    var zRaw = window.getComputedStyle ? window.getComputedStyle(actives[i]).zIndex : '0';
    var zNum = parseInt(zRaw, 10);
    if (isNaN(zNum)) zNum = 0;
    if (zNum >= bestZ) {
      bestZ = zNum;
      best = actives[i];
    }
  }
  return best;
}

function onModalOverlayClick(e, id) {
  if (e.target.id === id) {
    closeModalById(id);
  }
}

(function initModalScrollLock() {
  if (typeof document === 'undefined') return;
  var _prevPaddingRight = '';
  var _isLocked = false;
  var _touchStartX = 0;
  var _touchStartY = 0;
  var _lastFocusedBeforeModal = null;

  function getModalFocusableElements(modalEl) {
    if (!modalEl) return [];
    var selector = 'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    var nodes = modalEl.querySelectorAll(selector);
    var visible = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0) {
        visible.push(el);
      }
    }
    return visible;
  }

  function focusActiveModal() {
    var modalEl = getTopActiveModal();
    if (!modalEl) return;
    requestAnimationFrame(function () {
      var curModal = getTopActiveModal();
      if (!curModal) return;
      if (curModal.contains(document.activeElement)) return;
      var autoEl = curModal.querySelector('[autofocus]');
      if (autoEl && (autoEl.offsetWidth > 0 || autoEl.offsetHeight > 0)) {
        try { autoEl.focus({ preventScroll: true }); } catch (e) { }
        return;
      }
      var dialogEl = curModal.matches('[role="dialog"]') ? curModal : (curModal.querySelector('[role="dialog"]') || curModal.querySelector('.modal-box') || curModal);
      if (dialogEl) {
        if (!dialogEl.hasAttribute('tabindex')) dialogEl.setAttribute('tabindex', '-1');
        try { dialogEl.focus({ preventScroll: true }); } catch (e) { }
      }
    });
  }

  function handleModalTouchStart(e) {
    if (_isLocked && e.touches && e.touches.length) {
      _touchStartX = e.touches[0].clientX;
      _touchStartY = e.touches[0].clientY;
    }
  }

  function handleModalTouchMove(e) {
    if (!_isLocked) return;
    if (!getTopActiveModal()) {
      syncModalBodyLock();
      return;
    }
    var target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    var deltaX = (e.touches && e.touches.length) ? (e.touches[0].clientX - _touchStartX) : 0;
    var deltaY = (e.touches && e.touches.length) ? (e.touches[0].clientY - _touchStartY) : 0;
    if (!canScrollInModal(target, deltaY, deltaX)) {
      e.preventDefault();
    }
  }

  function handleModalWheel(e) {
    if (!_isLocked) return;
    if (!getTopActiveModal()) {
      syncModalBodyLock();
      return;
    }
    if (!canScrollInModal(e.target, -e.deltaY, -e.deltaX)) {
      e.preventDefault();
    }
  }

  function syncModalBodyLock() {
    var activeModal = getTopActiveModal();
    var hasActive = !!activeModal;
    if (hasActive) {
      focusActiveModal();
    }
    if (hasActive === _isLocked) return;
    _isLocked = hasActive;

    var root = document.documentElement;
    var body = document.body;
    if (!root || !body) return;
    var pageContainer = document.querySelector('.container');

    if (hasActive) {
      var ae = document.activeElement;
      if (ae && ae !== body && ae !== root && !ae.closest('.modal-overlay')) {
        _lastFocusedBeforeModal = ae;
      }
      var widthBefore = root.clientWidth;
      _prevPaddingRight = body.style.paddingRight || '';
      root.classList.add('modal-open');
      body.classList.add('modal-open');
      var widthDelta = root.clientWidth - widthBefore;
      if (widthDelta > 0) {
        var computedPr = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = (computedPr + widthDelta) + 'px';
      }
      if (pageContainer) pageContainer.setAttribute('aria-hidden', 'true');
      document.addEventListener('touchstart', handleModalTouchStart, { passive: true });
      document.addEventListener('touchmove', handleModalTouchMove, { passive: false });
      document.addEventListener('wheel', handleModalWheel, { passive: false });
      focusActiveModal();
    } else {
      root.classList.remove('modal-open');
      body.classList.remove('modal-open');
      body.style.paddingRight = _prevPaddingRight;
      if (pageContainer) pageContainer.removeAttribute('aria-hidden');
      document.removeEventListener('touchstart', handleModalTouchStart);
      document.removeEventListener('touchmove', handleModalTouchMove);
      document.removeEventListener('wheel', handleModalWheel);
      var toRestore = _lastFocusedBeforeModal;
      _lastFocusedBeforeModal = null;
      if (toRestore && toRestore.isConnected && typeof toRestore.focus === 'function') {
        try { toRestore.focus({ preventScroll: true }); } catch (e) { }
      }
    }
    if (typeof updateScrollTopButton === 'function') updateScrollTopButton();
  }
  window.syncModalBodyLock = syncModalBodyLock;

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || !_isLocked) return;
    var modalEl = getTopActiveModal();
    if (!modalEl) return;
    var focusables = getModalFocusableElements(modalEl);
    if (!focusables.length) {
      e.preventDefault();
      return;
    }
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    var dialogEl = modalEl.matches('[role="dialog"]') ? modalEl : (modalEl.querySelector('[role="dialog"]') || modalEl.querySelector('.modal-box') || modalEl);
    if (!modalEl.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
      return;
    }
    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === modalEl || document.activeElement === dialogEl || focusables.indexOf(document.activeElement) === -1) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  function canScrollInModal(startEl, deltaY, deltaX) {
    var dx = deltaX || 0;
    var dy = deltaY || 0;
    var isHorizontalIntent = Math.abs(dx) >= Math.abs(dy);
    var el = (startEl && startEl.nodeType === 1) ? startEl : (startEl && startEl.parentElement);
    while (el && el !== document.body && el !== document.documentElement) {
      if (el.classList && el.classList.contains('modal-overlay')) return false;
      var style = window.getComputedStyle(el);
      if (style) {
        var ovX = style.overflowX;
        if (isHorizontalIntent && (ovX === 'auto' || ovX === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
          return true;
        }
        var ovY = style.overflowY;
        if ((ovY === 'auto' || ovY === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
          if (dy === 0) return true;
          if (dy > 0 && el.scrollTop > 0) return true;
          if (dy < 0 && (el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  if (typeof MutationObserver === 'function') {
    var observedOverlays = typeof WeakSet === 'function' ? new WeakSet() : null;
    var obs = new MutationObserver(syncModalBodyLock);
    var observeOverlay = function (el) {
      if (!el || el.nodeType !== 1 || !el.classList || !el.classList.contains('modal-overlay')) return;
      if (observedOverlays) {
        if (observedOverlays.has(el)) return;
        observedOverlays.add(el);
      }
      obs.observe(el, { attributes: true, attributeFilter: ['class'] });
    };
    document.querySelectorAll('.modal-overlay').forEach(observeOverlay);

    if (document.body) {
      var bodyObs = new MutationObserver(function (mutations) {
        var addedOverlay = false;
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node && node.nodeType === 1 && node.classList && node.classList.contains('modal-overlay')) {
              observeOverlay(node);
              addedOverlay = true;
            }
          }
        }
        if (addedOverlay) syncModalBodyLock();
      });
      bodyObs.observe(document.body, { childList: true });
    }
  }
  if (typeof window !== 'undefined') {
    window.syncModalBodyLock = syncModalBodyLock;
  }
  syncModalBodyLock();
})();

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    var navBar = document.getElementById("mainNavBar");
    if (navBar && navBar.classList.contains("mobile-open")) {
      closeMobileNav();
      var trigger = document.getElementById("mobileNavTrigger");
      if (trigger && typeof trigger.focus === 'function') trigger.focus();
      return;
    }
    if (typeof isProfileCountryDropdownOpen === 'function' && isProfileCountryDropdownOpen()) {
      closeProfileCountryDropdown();
      return;
    }
    if (typeof closeAllBaitDropdowns === 'function') closeAllBaitDropdowns();
    var topModal = getTopActiveModal();
    if (topModal && topModal.id) {
      closeModalById(topModal.id);
    } else if (typeof basketPickMode !== 'undefined' && basketPickMode && typeof setBasketPickMode === 'function') {
      setBasketPickMode(false);
    } else {
      closeAllModals();
    }
  }
});

document.addEventListener('click', function (e) {
  var drop = document.getElementById("bulkFishSuggestions");
  var input = document.getElementById("bulkFishInput");
  if (drop && drop.style.display !== "none") {
    if (!drop.contains(e.target) && e.target !== input) {
      drop.style.display = "none";
    }
  }
  if (typeof isProfileCountryDropdownOpen === 'function' && isProfileCountryDropdownOpen()) {
    var cDrop = document.getElementById("profileCountryDropdown");
    if (cDrop && !cDrop.contains(e.target)) {
      closeProfileCountryDropdown();
    }
  }
  var fbDrop = document.getElementById("feedbackFishSuggestions");
  var fbInput = document.getElementById("feedbackFishSearchInput");
  if (fbDrop && fbDrop.style.display !== "none") {
    if (!fbDrop.contains(e.target) && e.target !== fbInput) {
      fbDrop.style.display = "none";
    }
  }
  var navBar = document.getElementById("mainNavBar");
  if (navBar && navBar.classList.contains("mobile-open") && !navBar.contains(e.target)) {
    closeMobileNav();
  }
});

// Export to global window object
window.fishaoApp = {
  switchView: switchView,
  setMorayFilter: setMorayFilter,
  resetMorayCaught: resetMorayCaught,
  toggleMorayCaughtFish: toggleMorayCaughtFish,
  setLuckyRaftFilter: setLuckyRaftFilter,
  toggleLuckyRaftFish: toggleLuckyRaftFish,
  toggleLuckyRaftFromModal: typeof toggleLuckyRaftFromModal === 'function' ? toggleLuckyRaftFromModal : function () {},
  unlockCaughtLuckyRaftFishes: unlockCaughtLuckyRaftFishes,
  toggleMobileNav: toggleMobileNav,
  closeMobileNav: closeMobileNav,
  setTimezone: setTimezone,
  applyFilters: applyFilters,
  resetFilters: resetFilters,
  toggleMoreFiltersDrawer: typeof toggleMoreFiltersDrawer === 'function' ? toggleMoreFiltersDrawer : function () {},
  clearSearchInput: typeof clearSearchInput === 'function' ? clearSearchInput : function () {},
  selectAreaSpot: typeof selectAreaSpot === 'function' ? selectAreaSpot : function () {},
  onLocationFilterChange: onLocationFilterChange,
  onPlayerLevelBtnClick: typeof onPlayerLevelBtnClick === 'function' ? onPlayerLevelBtnClick : function () {},
  updateAreaFilterOptions: updateAreaFilterOptions,
  setSizeFilter: setSizeFilter,
  onRangeSizeInput: onRangeSizeInput,
  toggleNowActive: toggleNowActive,
  toggleBestChanceSort: toggleBestChanceSort,
  onSortByChange: onSortByChange,
  toggleTodayHighPrice: toggleTodayHighPrice,
  onTodayHighPricePctInput: onTodayHighPricePctInput,
  setPriceDisplayMode: typeof setPriceDisplayMode === 'function' ? setPriceDisplayMode : function () {},
  togglePriceDisplayMode: typeof togglePriceDisplayMode === 'function' ? togglePriceDisplayMode : function () {},
  toggleOnlyCaught: toggleOnlyCaught,
  toggleOnlyBackyard: toggleOnlyBackyard,
  toggleOnlyClubUnlocked: typeof toggleOnlyClubUnlocked === 'function' ? toggleOnlyClubUnlocked : function () {},
  toggleOnlyFossilUnlocked: typeof toggleOnlyFossilUnlocked === 'function' ? toggleOnlyFossilUnlocked : function () {},
  toggleSpecialScopeMenu: typeof toggleSpecialScopeMenu === 'function' ? toggleSpecialScopeMenu : function () {},
  setSpecialScopeFilter: typeof setSpecialScopeFilter === 'function' ? setSpecialScopeFilter : function () {},
  toggleSpecialScopeOption: typeof toggleSpecialScopeOption === 'function' ? toggleSpecialScopeOption : function () {},
  closeSpecialScopeMenu: typeof closeSpecialScopeMenu === 'function' ? closeSpecialScopeMenu : function () {},
  toggleOnlyBasket: typeof toggleOnlyBasket === 'function' ? toggleOnlyBasket : function () {},
  onBasketFabClick: typeof onBasketFabClick === 'function' ? onBasketFabClick : function () {},
  openBasketModal: typeof openBasketModal === 'function' ? openBasketModal : function () {},
  closeBasketModal: typeof closeBasketModal === 'function' ? closeBasketModal : function () {},
  setBasketPickMode: typeof setBasketPickMode === 'function' ? setBasketPickMode : function () {},
  startBasketTablePickMode: typeof startBasketTablePickMode === 'function' ? startBasketTablePickMode : function () {},
  toggleBasketModalFilter: typeof toggleBasketModalFilter === 'function' ? toggleBasketModalFilter : function () {},
  onBasketModalSortChange: typeof onBasketModalSortChange === 'function' ? onBasketModalSortChange : function () {},
  onBasketModalSearchInput: typeof onBasketModalSearchInput === 'function' ? onBasketModalSearchInput : function () {},
  selectBasketSearchFish: typeof selectBasketSearchFish === 'function' ? selectBasketSearchFish : function () {},
  openBasketInMainTable: typeof openBasketInMainTable === 'function' ? openBasketInMainTable : function () {},
  removeCaughtFromBasket: typeof removeCaughtFromBasket === 'function' ? removeCaughtFromBasket : function () {},
  toggleBasketFish: typeof toggleBasketFish === 'function' ? toggleBasketFish : function () {},
  toggleBasketFromModal: typeof toggleBasketFromModal === 'function' ? toggleBasketFromModal : function () {},
  clearFishBasket: typeof clearFishBasket === 'function' ? clearFishBasket : function () {},
  addOwnBackyardToBasket: typeof addOwnBackyardToBasket === 'function' ? addOwnBackyardToBasket : function () {},
  addUnlockedClubToBasket: typeof addUnlockedClubToBasket === 'function' ? addUnlockedClubToBasket : function () {},
  addUnlockedFossilsToBasket: typeof addUnlockedFossilsToBasket === 'function' ? addUnlockedFossilsToBasket : function () {},
  addFilteredFishesToBasket: typeof addFilteredFishesToBasket === 'function' ? addFilteredFishesToBasket : function () {},
  openPlayerBackyardInFishdex: typeof openPlayerBackyardInFishdex === 'function' ? openPlayerBackyardInFishdex : function () {},
  addPlayerBackyardToBasket: typeof addPlayerBackyardToBasket === 'function' ? addPlayerBackyardToBasket : function () {},
  clearPlayerBackyardFilter: typeof clearPlayerBackyardFilter === 'function' ? clearPlayerBackyardFilter : function () {},
  togglePlayerBackyardMissingQuick: typeof togglePlayerBackyardMissingQuick === 'function' ? togglePlayerBackyardMissingQuick : function () {},
  openPriceModal: openPriceModal,
  switchFishModalTab: switchFishModalTab,
  togglePriceChartVisibility: togglePriceChartVisibility,
  closePriceModal: closePriceModal,
  openBulkModal: openBulkModal,
  closeBulkModal: closeBulkModal,
  closeAllModals: closeAllModals,
  onModalOverlayClick: onModalOverlayClick,
  onBulkSearchInput: onBulkSearchInput,
  selectBulkFishSuggestion: selectBulkFishSuggestion,
  onBulkInputKeyDown: onBulkInputKeyDown,
  addFishToBulkList: addFishToBulkList,
  submitNewPrice: submitNewPrice,
  deletePriceEntry: deletePriceEntry,
  processBulkImport: processBulkImport,
  exportPricesJson: exportPricesJson,
  signIn: signIn,
  signOut: signOut,
  openProfileModal: openProfileModal,
  closeProfileModal: closeProfileModal,
  switchProfileTab: switchProfileTab,
  onProfileNicknameInput: onProfileNicknameInput,
  onProfileLevelInput: onProfileLevelInput,
  onProfileGuideLevelChange: onProfileGuideLevelChange,
  flushProfileFieldSave: flushProfileFieldSave,
  openPlayerModal: openPlayerModal,
  togglePlayerBadge: typeof togglePlayerBadge === 'function' ? togglePlayerBadge : function () {},
  closePlayerModal: closePlayerModal,
  openPrivacyModal: openPrivacyModal,
  closePrivacyModal: closePrivacyModal,
  acceptCookieConsent: acceptCookieConsent,
  declineCookieConsent: declineCookieConsent,
  updatePrivacyConsentStatusUI: updatePrivacyConsentStatusUI,
  logAnalyticsEvent: logAnalyticsEvent,
  selectPresetAvatar: selectPresetAvatar,
  selectPreferredLang: selectPreferredLang,
  toggleProfileCountryDropdown: toggleProfileCountryDropdown,
  onProfileCountrySearchInput: onProfileCountrySearchInput,
  onProfileCountrySearchKeyDown: onProfileCountrySearchKeyDown,
  onAvatarUrlInput: onAvatarUrlInput,
  deleteAccount: deleteAccount,
  exportFirestoreBackup: exportFirestoreBackup,
  toggleManualImportFlag: toggleManualImportFlag,
  triggerAdminJsonImport: triggerAdminJsonImport,
  onAdminJsonFileSelected: onAdminJsonFileSelected,
  resolveConfirmModal: resolveConfirmModal,
  showToast: showToast,
  dismissHeavyLoadBanner: dismissHeavyLoadBanner,
  toggleCaughtFish: toggleCaughtFish,
  cycleCaughtState: cycleCaughtState,
  toggleMissingShiny: toggleMissingShiny,
  searchClubs: searchClubs,
  createClub: createClub,
  joinClub: joinClub,
  leaveClub: leaveClub,
  renderClubMembers: renderClubMembers,
  setClubPoints: setClubPoints,
  addClubPoints: addClubPoints,
  toggleClubSpecialFish: toggleClubSpecialFish,
  filterSpecialFishes: filterSpecialFishes,
  renderClubSpecialFishes: renderClubSpecialFishes,
  setCollectionFilter: setCollectionFilter,
  filterMilestones: filterMilestones,
  renderClubMilestones: renderClubMilestones,
  renderRatingBadge: renderRatingBadge,
  toggleCaughtFromModal: toggleCaughtFromModal,
  toggleShinyFromModal: toggleShinyFromModal,
  toggleBackyardFish: toggleBackyardFish,
  toggleBackyardFromModal: toggleBackyardFromModal,
  addBackyardFish: addBackyardFish,
  removeBackyardFish: removeBackyardFish,
  onPlayerSearchInput: onPlayerSearchInput,
  clearPlayerSearch: clearPlayerSearch,
  togglePlayerBackyardFilter: togglePlayerBackyardFilter,
  togglePlayerFriendsFilter: togglePlayerFriendsFilter,
  togglePlayerActiveNowFilter: togglePlayerActiveNowFilter,
  onPlayerTimeFilterChange: onPlayerTimeFilterChange,
  onPlayerFishFilterChange: onPlayerFishFilterChange,
  onPlayerBaitFilterChange: onPlayerBaitFilterChange,
  onPlayerRatingSelectionChange: onPlayerRatingSelectionChange,
  onPlayerSortChange: onPlayerSortChange,
  resetPlayerFilters: resetPlayerFilters,
  toggleBackyardMenu: toggleBackyardMenu,
  closeBackyardMenu: closeBackyardMenu,
  toggleBackyardAllGrid: toggleBackyardAllGrid,
  filterBackyardCatalog: filterBackyardCatalog,
  toggleFriend: toggleFriend,
  onBackyardSearchInput: onBackyardSearchInput,
  selectBackyardSearchResult: selectBackyardSearchResult,
  loadAllPlayers: loadAllPlayers,
  refreshPlayersList: refreshPlayersList,
  setPlayerPage: setPlayerPage,
  kickMemberFromClub: kickMemberFromClub,
  unbindClubListener: unbindClubListener,
  openFishDetail: openPriceModal,
  onSearchInput: onSearchInput,
  onPriceDateChange: onPriceDateChange,
  onBulkDateChange: onBulkDateChange,
  isDateSunday: isDateSunday,
  getYesterdayISO: getYesterdayISO,
  getTodayISO: getTodayISO,
  setLanguage: setLanguage,
  toggleLangMenu: toggleLangMenu,
  selectSiteLang: selectSiteLang,
  isMarketClosedToday: isMarketClosedToday,
  getMarketClosedWindowText: getMarketClosedWindowText,
  getMaxPrice: getMaxPrice,
  updateMarketTabStatus: updateMarketTabStatus,
  updateMarketSundayCountdown: updateMarketSundayCountdown,
  dismissMarketResetAlert: dismissMarketResetAlert,
  syncUrlRoute: syncUrlRoute,
  handleRoute: handleRoute,
  getHashOrQueryRoute: getHashOrQueryRoute,
  setLocCategoryFilter: setLocCategoryFilter,
  toggleLocIncompleteFilter: toggleLocIncompleteFilter,
  toggleLocUnlockedFilter: typeof toggleLocUnlockedFilter === 'function' ? toggleLocUnlockedFilter : function () {},
  openProfileLevelSetup: typeof openProfileLevelSetup === 'function' ? openProfileLevelSetup : function () {},
  onLocSearchInput: onLocSearchInput,
  resetLocationsFilters: resetLocationsFilters,
  openLocationInFishdex: openLocationInFishdex,
  openLocationInCalendar: openLocationInCalendar,
  renderLocationsView: renderLocationsView,
  setCalStatusFilter: setCalStatusFilter,
  setCalMonthFilter: setCalMonthFilter,
  onCalLocationChange: onCalLocationChange,
  onCalSearchInput: onCalSearchInput,
  resetCalendarFilters: resetCalendarFilters,
  renderCalendarView: renderCalendarView,
  updateCalendarTabPill: updateCalendarTabPill,
  onGuideCalcChange: typeof onGuideCalcChange === 'function' ? onGuideCalcChange : function () {},
  onGuideRowClick: typeof onGuideRowClick === 'function' ? onGuideRowClick : function () {},
  renderGuideView: typeof renderGuideView === 'function' ? renderGuideView : function () {},
  renderToolsView: typeof renderToolsView === 'function' ? renderToolsView : function () {},
  setToolsPlannerMode: typeof setToolsPlannerMode === 'function' ? setToolsPlannerMode : function () {},
  toggleToolsPlannerInfo: typeof toggleToolsPlannerInfo === 'function' ? toggleToolsPlannerInfo : function () {},
  toggleToolsPlannerExpand: typeof toggleToolsPlannerExpand === 'function' ? toggleToolsPlannerExpand : function () {},
  toggleToolsPlannerBait: typeof toggleToolsPlannerBait === 'function' ? toggleToolsPlannerBait : function () {},
  resetToolsPlannerBaits: typeof resetToolsPlannerBaits === 'function' ? resetToolsPlannerBaits : function () {},
  toggleToolsFcLocations: typeof toggleToolsFcLocations === 'function' ? toggleToolsFcLocations : function () {},
  toggleToolsProfitShowAll: typeof toggleToolsProfitShowAll === 'function' ? toggleToolsProfitShowAll : function () {},
  toggleToolsProfitFcBaits: typeof toggleToolsProfitFcBaits === 'function' ? toggleToolsProfitFcBaits : function () {},
  onToolsProfitLocChange: typeof onToolsProfitLocChange === 'function' ? onToolsProfitLocChange : function () {},
  onToolsProfitBaitChange: typeof onToolsProfitBaitChange === 'function' ? onToolsProfitBaitChange : function () {},
  onToolsProfitEnergyChange: typeof onToolsProfitEnergyChange === 'function' ? onToolsProfitEnergyChange : function () {},
  onToolsProfitRodChange: typeof onToolsProfitRodChange === 'function' ? onToolsProfitRodChange : function () {},
  toggleToolsProfitInfo: typeof toggleToolsProfitInfo === 'function' ? toggleToolsProfitInfo : function () {},
  setToolsProfitPriceMode: typeof setToolsProfitPriceMode === 'function' ? setToolsProfitPriceMode : function () {},
  selectToolsProfitRow: typeof selectToolsProfitRow === 'function' ? selectToolsProfitRow : function () {},
  closeReleaseAnnouncementModal: typeof closeReleaseAnnouncementModal === 'function' ? closeReleaseAnnouncementModal : function () {},
  setGuideShopCategory: typeof setGuideShopCategory === 'function' ? setGuideShopCategory : function () {},
  onGuideShopSearchInput: typeof onGuideShopSearchInput === 'function' ? onGuideShopSearchInput : function () {},
  toggleGuideShopFbOnly: typeof toggleGuideShopFbOnly === 'function' ? toggleGuideShopFbOnly : function () {},
  onGuideShopBaitCatChange: typeof onGuideShopBaitCatChange === 'function' ? onGuideShopBaitCatChange : function () {},
  toggleGuideShopBestValue: typeof toggleGuideShopBestValue === 'function' ? toggleGuideShopBestValue : function () {},
  openGuideShopItemModal: typeof openGuideShopItemModal === 'function' ? openGuideShopItemModal : function () {},
  closeGuideShopItemModal: typeof closeGuideShopItemModal === 'function' ? closeGuideShopItemModal : function () {},
  setGuideDecType: typeof setGuideDecType === 'function' ? setGuideDecType : function () {},
  onGuideDecSearchInput: typeof onGuideDecSearchInput === 'function' ? onGuideDecSearchInput : function () {},
  onGuideDecCollectionChange: typeof onGuideDecCollectionChange === 'function' ? onGuideDecCollectionChange : function () {},
  openDecorationCollection: typeof openDecorationCollection === 'function' ? openDecorationCollection : function () {},
  openFactoryDecorations: typeof openFactoryDecorations === 'function' ? openFactoryDecorations : function () {},
  onGuideDecRarityChange: typeof onGuideDecRarityChange === 'function' ? onGuideDecRarityChange : function () {},
  onGuideDecSourceChange: typeof onGuideDecSourceChange === 'function' ? onGuideDecSourceChange : function () {},
  onGuideDecSeasonChange: typeof onGuideDecSeasonChange === 'function' ? onGuideDecSeasonChange : function () {},
  onGuideDecSortChange: typeof onGuideDecSortChange === 'function' ? onGuideDecSortChange : function () {},
  onGuideDecOwnedChange: typeof onGuideDecOwnedChange === 'function' ? onGuideDecOwnedChange : function () {},
  onGuideDecShowLegacyChange: typeof onGuideDecShowLegacyChange === 'function' ? onGuideDecShowLegacyChange : function () {},
  resetGuideDecFilters: typeof resetGuideDecFilters === 'function' ? resetGuideDecFilters : function () {},
  toggleOwnedDecoration: typeof toggleOwnedDecoration === 'function' ? toggleOwnedDecoration : function () {},
  toggleOwnedDecorationCollection: typeof toggleOwnedDecorationCollection === 'function' ? toggleOwnedDecorationCollection : function () {},
  onGuideFossilSearchInput: typeof onGuideFossilSearchInput === 'function' ? onGuideFossilSearchInput : function () {},
  setGuideFossilStatusFilter: typeof setGuideFossilStatusFilter === 'function' ? setGuideFossilStatusFilter : function () {},
  onGuideFossilSortChange: typeof onGuideFossilSortChange === 'function' ? onGuideFossilSortChange : function () {},
  resetGuideFossilFilters: typeof resetGuideFossilFilters === 'function' ? resetGuideFossilFilters : function () {},
  toggleOwnedFossilPiece: typeof toggleOwnedFossilPiece === 'function' ? toggleOwnedFossilPiece : function () {},
  toggleOwnedFossilCollection: typeof toggleOwnedFossilCollection === 'function' ? toggleOwnedFossilCollection : function () {},
  openUnlockedFossilsInFishdex: typeof openUnlockedFossilsInFishdex === 'function' ? openUnlockedFossilsInFishdex : function () {},
  toggleRexLearning: typeof toggleRexLearning === 'function' ? toggleRexLearning : function () {},
  openBreedingGuideFromModal: typeof openBreedingGuideFromModal === 'function' ? openBreedingGuideFromModal : function () {},
  onGuideBreedSearchInput: typeof onGuideBreedSearchInput === 'function' ? onGuideBreedSearchInput : function () {},
  onGuideBreedRatingChange: typeof onGuideBreedRatingChange === 'function' ? onGuideBreedRatingChange : function () {},
  setGuideBreedStatusFilter: typeof setGuideBreedStatusFilter === 'function' ? setGuideBreedStatusFilter : function () {},
  onGuideBreedSortChange: typeof onGuideBreedSortChange === 'function' ? onGuideBreedSortChange : function () {},
  toggleGuideBreedInfo: typeof toggleGuideBreedInfo === 'function' ? toggleGuideBreedInfo : function () {},
  resetGuideBreedFilters: typeof resetGuideBreedFilters === 'function' ? resetGuideBreedFilters : function () {},
  openGuideSnapshotModal: typeof openGuideSnapshotModal === 'function' ? openGuideSnapshotModal : function () {},
  selectGuideSnapshotLang: typeof selectGuideSnapshotLang === 'function' ? selectGuideSnapshotLang : function () {},
  closeGuideSnapshotModal: typeof closeGuideSnapshotModal === 'function' ? closeGuideSnapshotModal : function () {},
  downloadGuideSnapshotPng: typeof downloadGuideSnapshotPng === 'function' ? downloadGuideSnapshotPng : function () {},
  copyGuideSnapshotToClipboard: typeof copyGuideSnapshotToClipboard === 'function' ? copyGuideSnapshotToClipboard : function () {},
  openTableSnapshotModal: typeof openTableSnapshotModal === 'function' ? openTableSnapshotModal : function () {},
  closeTableSnapshotModal: typeof closeTableSnapshotModal === 'function' ? closeTableSnapshotModal : function () {},
  selectTableSnapshotLang: typeof selectTableSnapshotLang === 'function' ? selectTableSnapshotLang : function () {},
  toggleTableSnapshotHighlight: typeof toggleTableSnapshotHighlight === 'function' ? toggleTableSnapshotHighlight : function () {},
  clearTableSnapshotHighlight: typeof clearTableSnapshotHighlight === 'function' ? clearTableSnapshotHighlight : function () {},
  onTableSnapshotFishSearch: typeof onTableSnapshotFishSearch === 'function' ? onTableSnapshotFishSearch : function () {},
  selectTableSnapshotFishFromSearch: typeof selectTableSnapshotFishFromSearch === 'function' ? selectTableSnapshotFishFromSearch : function () {},
  setTableSnapshotScope: typeof setTableSnapshotScope === 'function' ? setTableSnapshotScope : function () {},
  shiftTableSnapshotWindow: typeof shiftTableSnapshotWindow === 'function' ? shiftTableSnapshotWindow : function () {},
  toggleTableSnapshotTz: typeof toggleTableSnapshotTz === 'function' ? toggleTableSnapshotTz : function () {},
  toggleTableSnapshotCaught: typeof toggleTableSnapshotCaught === 'function' ? toggleTableSnapshotCaught : function () {},
  downloadTableSnapshotPng: typeof downloadTableSnapshotPng === 'function' ? downloadTableSnapshotPng : function () {},
  copyTableSnapshotToClipboard: typeof copyTableSnapshotToClipboard === 'function' ? copyTableSnapshotToClipboard : function () {},
  openFishSnapshotModal: typeof openFishSnapshotModal === 'function' ? openFishSnapshotModal : function () {},
  closeFishSnapshotModal: typeof closeFishSnapshotModal === 'function' ? closeFishSnapshotModal : function () {},
  selectFishSnapshotLang: typeof selectFishSnapshotLang === 'function' ? selectFishSnapshotLang : function () {},
  toggleFishSnapshotTz: typeof toggleFishSnapshotTz === 'function' ? toggleFishSnapshotTz : function () {},
  downloadFishSnapshotPng: typeof downloadFishSnapshotPng === 'function' ? downloadFishSnapshotPng : function () {},
  copyFishSnapshotToClipboard: typeof copyFishSnapshotToClipboard === 'function' ? copyFishSnapshotToClipboard : function () {},
  setModalBaitAdvisorTimeMode: setModalBaitAdvisorTimeMode,
  toggleModalBaitAdvisorBackyard: toggleModalBaitAdvisorBackyard,
  toggleModalBaitAdvisorLuckyRaft: typeof toggleModalBaitAdvisorLuckyRaft === 'function' ? toggleModalBaitAdvisorLuckyRaft : function () {},
  toggleModalBaitAdvisorFossils: typeof toggleModalBaitAdvisorFossils === 'function' ? toggleModalBaitAdvisorFossils : function () {},
  toggleModalBaitAdvisorFactory: typeof toggleModalBaitAdvisorFactory === 'function' ? toggleModalBaitAdvisorFactory : function () {},
  toggleOtherBaitsVisibility: toggleOtherBaitsVisibility,
  toggleModalBaitAdvisorInfo: toggleModalBaitAdvisorInfo,
  toggleModalBaitCompetitors: toggleModalBaitCompetitors,
  openSpotBaitInFishdex: openSpotBaitInFishdex,
  openRemindersModal: openRemindersModal,
  closeRemindersModal: closeRemindersModal,
  openRemindersAlertModal: openRemindersAlertModal,
  closeRemindersAlertModal: closeRemindersAlertModal,
  applyReminderPreset: applyReminderPreset,
  setReminderQuickTime: setReminderQuickTime,
  setReminderQuickInterval: setReminderQuickInterval,
  submitReminderForm: submitReminderForm,
  completeReminder: completeReminder,
  editReminder: editReminder,
  resetReminderForm: resetReminderForm,
  deleteReminder: deleteReminder,
  openHerbModal: typeof openHerbModal === 'function' ? openHerbModal : function () {},
  closeHerbModal: typeof closeHerbModal === 'function' ? closeHerbModal : function () {},
  openHerbLocationInFishdex: typeof openHerbLocationInFishdex === 'function' ? openHerbLocationInFishdex : function () {},
  openHerbRecommendedSpot: typeof openHerbRecommendedSpot === 'function' ? openHerbRecommendedSpot : function () {},
  openHerbFishDetail: typeof openHerbFishDetail === 'function' ? openHerbFishDetail : function () {},
  onHerbPopupOptOutChange: typeof onHerbPopupOptOutChange === 'function' ? onHerbPopupOptOutChange : function () {},
  openBenModal: typeof openBenModal === 'function' ? openBenModal : function () {},
  closeBenModal: typeof closeBenModal === 'function' ? closeBenModal : function () {},
  submitBenStatus: typeof submitBenStatus === 'function' ? submitBenStatus : function () {},
  clearBenStatusAdmin: typeof clearBenStatusAdmin === 'function' ? clearBenStatusAdmin : function () {},
  openFeedbackModal: typeof openFeedbackModal === 'function' ? openFeedbackModal : function () {},
  openFishDataReportModal: typeof openFishDataReportModal === 'function' ? openFishDataReportModal : function () {},
  closeFeedbackModal: typeof closeFeedbackModal === 'function' ? closeFeedbackModal : function () {},
  switchFeedbackTab: typeof switchFeedbackTab === 'function' ? switchFeedbackTab : function () {},
  setFeedbackRoadmapFilter: typeof setFeedbackRoadmapFilter === 'function' ? setFeedbackRoadmapFilter : function () {},
  toggleFeedbackUpvote: typeof toggleFeedbackUpvote === 'function' ? toggleFeedbackUpvote : function () {},
  selectFeedbackSubmitType: typeof selectFeedbackSubmitType === 'function' ? selectFeedbackSubmitType : function () {},
  onFeedbackFishSearchInput: typeof onFeedbackFishSearchInput === 'function' ? onFeedbackFishSearchInput : function () {},
  selectFeedbackFish: typeof selectFeedbackFish === 'function' ? selectFeedbackFish : function () {},
  clearFeedbackFish: typeof clearFeedbackFish === 'function' ? clearFeedbackFish : function () {},
  updateFeedbackCharCounters: typeof updateFeedbackCharCounters === 'function' ? updateFeedbackCharCounters : function () {},
  submitFeedbackItem: typeof submitFeedbackItem === 'function' ? submitFeedbackItem : function () {},
  deleteOwnFeedbackItem: typeof deleteOwnFeedbackItem === 'function' ? deleteOwnFeedbackItem : function () {},
  setFeedbackAdminStatusFilter: typeof setFeedbackAdminStatusFilter === 'function' ? setFeedbackAdminStatusFilter : function () {},
  setFeedbackAdminTypeFilter: typeof setFeedbackAdminTypeFilter === 'function' ? setFeedbackAdminTypeFilter : function () {},
  setFeedbackAdminPollFilter: typeof setFeedbackAdminPollFilter === 'function' ? setFeedbackAdminPollFilter : function () {},
  loadAdminFeedbackData: typeof loadAdminFeedbackData === 'function' ? loadAdminFeedbackData : function () {},
  saveAdminFeedbackUpdate: typeof saveAdminFeedbackUpdate === 'function' ? saveAdminFeedbackUpdate : function () {},
  deleteAdminFeedbackItem: typeof deleteAdminFeedbackItem === 'function' ? deleteAdminFeedbackItem : function () {},
  toggleFeedbackPromptFlag: typeof toggleFeedbackPromptFlag === 'function' ? toggleFeedbackPromptFlag : function () {},
  submitRedesignRating: typeof submitRedesignRating === 'function' ? submitRedesignRating : function () {},
  submitRedesignComment: typeof submitRedesignComment === 'function' ? submitRedesignComment : function () {},
  hideRedesignFeedbackCard: typeof hideRedesignFeedbackCard === 'function' ? hideRedesignFeedbackCard : function () {},
  previewRedesignFeedbackCard: typeof previewRedesignFeedbackCard === 'function' ? previewRedesignFeedbackCard : function () {},
  submitModalRedesignRating: typeof submitModalRedesignRating === 'function' ? submitModalRedesignRating : function () {},
  submitModalRedesignComment: typeof submitModalRedesignComment === 'function' ? submitModalRedesignComment : function () {},
  hideModalRedesignPollBanner: typeof hideModalRedesignPollBanner === 'function' ? hideModalRedesignPollBanner : function () {},
  startEditModalRedesignRating: typeof startEditModalRedesignRating === 'function' ? startEditModalRedesignRating : function () {},
  cancelEditModalRedesignRating: typeof cancelEditModalRedesignRating === 'function' ? cancelEditModalRedesignRating : function () {},
  openWhatsNewModal: typeof openWhatsNewModal === 'function' ? openWhatsNewModal : function () {},
  closeWhatsNewModal: typeof closeWhatsNewModal === 'function' ? closeWhatsNewModal : function () {},
  setWhatsNewPage: typeof setWhatsNewPage === 'function' ? setWhatsNewPage : function () {},
  stepWhatsNewPage: typeof stepWhatsNewPage === 'function' ? stepWhatsNewPage : function () {},
  openChatModal: typeof openChatModal === 'function' ? openChatModal : null,
  closeChatModal: typeof closeChatModal === 'function' ? closeChatModal : null,
  openChatIntroModal: typeof openChatIntroModal === 'function' ? openChatIntroModal : null,
  closeChatIntroModal: typeof closeChatIntroModal === 'function' ? closeChatIntroModal : null,
  backToChatList: typeof backToChatList === 'function' ? backToChatList : null,
  setChatFilterMode: typeof setChatFilterMode === 'function' ? setChatFilterMode : null,
  onChatPlayerSearchInput: typeof onChatPlayerSearchInput === 'function' ? onChatPlayerSearchInput : null,
  clearChatPlayerSearch: typeof clearChatPlayerSearch === 'function' ? clearChatPlayerSearch : null,
  toggleChatSafetyPanel: typeof toggleChatSafetyPanel === 'function' ? toggleChatSafetyPanel : null,
  openChatWithPlayer: typeof openChatWithPlayer === 'function' ? openChatWithPlayer : null,
  openChatRequestModal: typeof openChatRequestModal === 'function' ? openChatRequestModal : null,
  closeChatRequestModal: typeof closeChatRequestModal === 'function' ? closeChatRequestModal : null,
  submitChatRequest: typeof submitChatRequest === 'function' ? submitChatRequest : null,
  selectChatThread: typeof selectChatThread === 'function' ? selectChatThread : null,
  acceptChatRequest: typeof acceptChatRequest === 'function' ? acceptChatRequest : null,
  rejectChatRequest: typeof rejectChatRequest === 'function' ? rejectChatRequest : null,
  cancelChatRequest: typeof cancelChatRequest === 'function' ? cancelChatRequest : null,
  blockChatUser: typeof blockChatUser === 'function' ? blockChatUser : null,
  unblockChatUser: typeof unblockChatUser === 'function' ? unblockChatUser : null,
  sendChatMessage: typeof sendChatMessage === 'function' ? sendChatMessage : null,
  updateChatCharCounter: typeof updateChatCharCounter === 'function' ? updateChatCharCounter : null,
  onChatInputKeyDown: typeof onChatInputKeyDown === 'function' ? onChatInputKeyDown : null,
  openChatReportModal: typeof openChatReportModal === 'function' ? openChatReportModal : null,
  closeChatReportModal: typeof closeChatReportModal === 'function' ? closeChatReportModal : null,
  submitChatReport: typeof submitChatReport === 'function' ? submitChatReport : null,
  loadAdminChatReports: typeof loadAdminChatReports === 'function' ? loadAdminChatReports : null,
  setAdminReportsFilterMode: typeof setAdminReportsFilterMode === 'function' ? setAdminReportsFilterMode : null,
  adminBanChatUser: typeof adminBanChatUser === 'function' ? adminBanChatUser : null,
  adminUpdateReportStatus: typeof adminUpdateReportStatus === 'function' ? adminUpdateReportStatus : null,
  adminUnbanChatUser: typeof adminUnbanChatUser === 'function' ? adminUnbanChatUser : null,
  dismissDeletedChatThread: typeof dismissDeletedChatThread === 'function' ? dismissDeletedChatThread : null,
  saveHideLockedClubPreference: typeof saveHideLockedClubPreference === 'function' ? saveHideLockedClubPreference : null,
  scrollToTop: scrollToTop,
  t: t
};

var _scrollTopRaf = false;

function scrollToTop() {
  var reduceMotion = typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({
    top: 0,
    behavior: reduceMotion ? 'auto' : 'smooth'
  });
}

function updateScrollTopButton() {
  if (typeof updateTableSnapshotFab === 'function') {
    updateTableSnapshotFab();
  }
  if (typeof updateBasketFab === 'function') {
    updateBasketFab();
  }

  var scrollBtn = document.getElementById('scrollToTopBtn');
  var scrollY = window.scrollY || window.pageYOffset || 0;
  var isModalOpen = !!(document.body && document.body.classList.contains('modal-open'));
  if (scrollBtn) {
    scrollBtn.style.display = (scrollY > 320 && !isModalOpen) ? 'inline-flex' : 'none';
  }

  // Stack all visible bottom-right FABs dynamically without overlap
  var isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
  var cookieBanner = document.getElementById('cookieConsentBanner');
  var cookieVisible = !!(cookieBanner && cookieBanner.style.display !== 'none');
  var bottomY = isMobile ? 16 : 24;
  if (cookieVisible) {
    bottomY += isMobile ? 94 : 54;
  }

  var step = isMobile ? 48 : 54;
  var fabIds = ['marketFloatingImportBtn', 'tableSnapshotFab', 'basketFab', 'scrollToTopBtn'];
  for (var i = 0; i < fabIds.length; i++) {
    var el = document.getElementById(fabIds[i]);
    if (!el || el.style.display === 'none') continue;
    el.style.bottom = bottomY + 'px';
    bottomY += step;
  }
}

function scheduleUpdateScrollTopButton() {
  if (_scrollTopRaf) return;
  _scrollTopRaf = true;
  requestAnimationFrame(function () {
    _scrollTopRaf = false;
    if (typeof updateMarketFloatingImportBtn === 'function') {
      updateMarketFloatingImportBtn(true);
    }
    updateScrollTopButton();
  });
}

function syncSubNavScrollFades(bar) {
  if (!bar) return;
  var maxScroll = Math.max(0, (bar.scrollWidth || 0) - (bar.clientWidth || 0));
  bar.classList.toggle('can-scroll-left', maxScroll > 2 && (bar.scrollLeft || 0) > 4);
  bar.classList.toggle('can-scroll-right', maxScroll > 2 && (bar.scrollLeft || 0) < maxScroll - 4);
}

function scrollActiveSubNavTabIntoView(instant) {
  if (typeof document === 'undefined') return;
  var bars = document.querySelectorAll('.shell-subnav-band .sub-nav-bar');
  for (var i = 0; i < bars.length; i++) {
    var bar = bars[i];
    if (!bar || bar.style.display === 'none') continue;
    var activeTab = bar.querySelector('.sub-nav-tab.active');
    var maxScroll = Math.max(0, (bar.scrollWidth || 0) - (bar.clientWidth || 0));
    if (activeTab && maxScroll > 2) {
      var targetLeft = activeTab.offsetLeft - (bar.clientWidth - activeTab.offsetWidth) / 2;
      var clamped = Math.max(0, Math.min(maxScroll, Math.round(targetLeft)));
      var reduceMotion = !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (typeof bar.scrollTo === 'function') {
        bar.scrollTo({ left: clamped, behavior: (instant || reduceMotion) ? 'auto' : 'smooth' });
      } else {
        bar.scrollLeft = clamped;
      }
    }
    syncSubNavScrollFades(bar);
  }
}

function scheduleSubNavScrollIntoView(instant) {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(function () {
      scrollActiveSubNavTabIntoView(instant);
    });
  } else {
    scrollActiveSubNavTabIntoView(instant);
  }
}

function initSubNavScrollUX() {
  if (typeof document === 'undefined') return;
  var bars = document.querySelectorAll('.shell-subnav-band .sub-nav-bar');
  for (var i = 0; i < bars.length; i++) {
    (function (bar) {
      if (!bar || bar.dataset.scrollUxInit === '1') return;
      bar.dataset.scrollUxInit = '1';
      bar.addEventListener('scroll', function () {
        syncSubNavScrollFades(bar);
      }, { passive: true });
      syncSubNavScrollFades(bar);
    })(bars[i]);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('scroll', scheduleUpdateScrollTopButton, { passive: true });
  window.addEventListener('resize', function () {
    scheduleUpdateScrollTopButton();
    scrollActiveSubNavTabIntoView(true);
  }, { passive: true });
  initSubNavScrollUX();
}

// Initialize localization & application (avoid double initial render)
(async function bootApplication() {
  var initialLang = (window.FISHAO_I18N && window.FISHAO_I18N.currentLang) || safeStorageGet('fishao_lang') || 'cs';
  var ensureChainFn = (window.FISHAO_I18N && typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function')
    ? window.FISHAO_I18N.ensureLangChainLoaded
    : (window.FISHAO_I18N && window.FISHAO_I18N.ensureLangLoaded);
  var initialFallbackChain = (window.FISHAO_I18N && window.FISHAO_I18N.LANGUAGES && window.FISHAO_I18N.LANGUAGES[initialLang] && window.FISHAO_I18N.LANGUAGES[initialLang].fallback) || [];
  var needsLangFetch = !!(window.FISHAO_I18N &&
    typeof window.FISHAO_I18N.isLangLoaded === 'function' &&
    typeof ensureChainFn === 'function' &&
    (!window.FISHAO_I18N.isLangLoaded(initialLang) || initialFallbackChain.some(function (c) { return !window.FISHAO_I18N.isLangLoaded(c); })));

  var langPromise = null;
  if (needsLangFetch) {
    langPromise = ensureChainFn(initialLang);
    await Promise.race([
      langPromise,
      new Promise(function (resolve) { setTimeout(resolve, 450); })
    ]);
  }

  setLanguage(initialLang, { skipRender: true, skipEnsure: true });

  var initialRoute = getHashOrQueryRoute();
  var targetTab = (initialRoute.tab && initialRoute.tab !== "all") ? initialRoute.tab : "all";
  if (targetTab === "club" && !(currentUser && currentClubId)) {
    window._pendingClubViewRoute = true;
  }
  switchView(targetTab, true);

  updateAuthUI();
  updateCaughtStats();
  if (typeof populatePlayerFishFilterDropdown === 'function') populatePlayerFishFilterDropdown();

  if (initialRoute.fishId) {
    openPriceModal(initialRoute.fishId, true);
  } else if (initialRoute.shopItem && typeof openGuideShopItemModal === 'function') {
    openGuideShopItemModal(initialRoute.shopItem.kind, initialRoute.shopItem.id, true);
  }

  if (langPromise && !window.FISHAO_I18N.isLangLoaded(initialLang)) {
    langPromise.then(function (loaded) {
      if (loaded && window.FISHAO_I18N.currentLang === initialLang) {
        setLanguage(initialLang, { skipEnsure: true });
      }
    });
  }

  // Setup popstate & hashchange listeners for back/forward browser navigation
  window.addEventListener('popstate', handleRoute);
  window.addEventListener('hashchange', handleRoute);

  if (typeof updateRemindersBellBadge === 'function') {
    updateRemindersBellBadge();
  }
  if (typeof initHerbFromCache === 'function') {
    initHerbFromCache();
  }
  if (typeof initBenFromCache === 'function') {
    initBenFromCache();
  }
  if (typeof checkChatIntroOnStartup === 'function') {
    checkChatIntroOnStartup();
  }
  if (typeof scheduleWhatsNewOnStartup === 'function') {
    scheduleWhatsNewOnStartup();
  }

  if (typeof initFirebaseSync === 'function') {
    initFirebaseSync();
  } else if (typeof checkRemindersOnStartup === 'function') {
    checkRemindersOnStartup(false);
  }
})();

// Register Service Worker for offline/long-term image caching and prune stale hashed assets
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', function () {
    var hadController = !!navigator.serviceWorker.controller;
    var refreshingBySw = false;

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || refreshingBySw) return;
      refreshingBySw = true;
      if (typeof window.__fishaoShowUpdateBanner === 'function') {
        window.__fishaoShowUpdateBanner();
      }
    });

    navigator.serviceWorker.register('/sw.js').then(function (reg) {
      var sendPrune = function (worker) {
        if (!worker) return;
        try {
          var activeAssets = [];
          document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(function (el) {
            var rawUrl = el.getAttribute('src') || el.getAttribute('href') || '';
            if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
              activeAssets.push(new URL(rawUrl, window.location.href).pathname);
            }
          });
          if (window.FISHAO_I18N_BUNDLES && typeof window.FISHAO_I18N_BUNDLES === 'object') {
            Object.keys(window.FISHAO_I18N_BUNDLES).forEach(function (k) {
              var rawBundle = window.FISHAO_I18N_BUNDLES[k];
              if (rawBundle && typeof rawBundle === 'string' && !/^https?:\/\//i.test(rawBundle)) {
                activeAssets.push(new URL(rawBundle, window.location.href).pathname);
              }
            });
          }
          worker.postMessage({ type: 'PRUNE_STATIC', activeAssets: activeAssets });
        } catch (e) { }
      };
      if (reg.active) sendPrune(reg.active);
      else if (navigator.serviceWorker.controller) sendPrune(navigator.serviceWorker.controller);

      if (reg.waiting && navigator.serviceWorker.controller && typeof window.__fishaoShowUpdateBanner === 'function') {
        window.__fishaoShowUpdateBanner();
      }
      reg.addEventListener('updatefound', function () {
        var newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', function () {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller && typeof window.__fishaoShowUpdateBanner === 'function') {
            window.__fishaoShowUpdateBanner();
          }
        });
      });
    }).catch(function () { });
  });
}

// Check for new build reliably on desktop & mobile (initial delay, resume, bfcache, interval)
(function setupUpdateCheck() {
  var lastVersionCheck = 0;
  var CHECK_THROTTLE_MS = 45 * 1000;
  var PERIODIC_CHECK_MS = 3 * 60 * 1000;
  var initialVersion = window.FISHAO_APP_VERSION || null;
  var isBannerDismissed = false;

  function checkAppVersion(force) {
    if (window.location.protocol === 'file:' || isBannerDismissed) return;
    var now = Date.now();
    if (!force && lastVersionCheck && (now - lastVersionCheck) < CHECK_THROTTLE_MS) {
      return;
    }
    lastVersionCheck = now;

    fetch('/version.json?t=' + now, { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.version) return;
        if (!initialVersion) {
          initialVersion = data.version;
          return;
        }
        if (data.version !== initialVersion) {
          showUpdateBanner();
        }
      })
      .catch(function () { });
  }

  function forceHardReload() {
    var curUrl = window.location.href.split('#')[0];
    Promise.all([
      fetch(curUrl, { cache: 'reload' }).catch(function () { return null; }),
      ('serviceWorker' in navigator)
        ? navigator.serviceWorker.getRegistration().then(function (r) { return r ? r.update() : null; }).catch(function () { return null; })
        : Promise.resolve(null)
    ]).finally(function () {
      window.location.reload();
    });
  }

  function positionUpdateBanner() {
    var banner = document.getElementById('appUpdateBanner');
    if (!banner) return;
    var heavy = document.getElementById('heavyLoadBanner');
    if (heavy && heavy.classList.contains('active') && heavy.offsetHeight > 0) {
      var rect = heavy.getBoundingClientRect();
      if (rect.bottom > 0) {
        banner.style.top = (Math.round(rect.bottom) + 10) + 'px';
        return;
      }
    }
    banner.style.top = 'max(12px,env(safe-area-inset-top))';
  }

  function showUpdateBanner() {
    if (isBannerDismissed || document.getElementById('appUpdateBanner')) return;
    var banner = document.createElement('div');
    banner.id = 'appUpdateBanner';
    banner.setAttribute('role', 'status');
    banner.style.cssText = 'position:fixed;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:var(--z-toast, 10002);background:var(--surface-raised, #1d2738);color:var(--text-main, #eef1f5);border:1px solid var(--accent-border, rgba(69,160,240,0.38));border-radius:var(--radius-lg, 10px);padding:10px 14px;box-shadow:var(--shadow-popover, 0 14px 32px rgba(0,0,0,0.52));display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 10px;font-size:13px;width:calc(100vw - 24px);max-width:480px;box-sizing:border-box;transition:top 0.2s ease;';
    var msg = document.createElement('span');
    msg.style.cssText = 'flex:1 1 180px;line-height:1.35;';
    msg.textContent = '🔄 ' + (typeof t === 'function' && t('app_update_available') !== 'app_update_available' ? t('app_update_available') : 'Je dostupná nová verze webu.');
    var actions = document.createElement('div');
    actions.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-shrink:0;margin-left:auto;';
    var wnBtn = document.createElement('button');
    wnBtn.type = 'button';
    wnBtn.textContent = (typeof t === 'function' && t('wn_footer_link') !== 'wn_footer_link' ? t('wn_footer_link') : 'Co je nového');
    wnBtn.style.cssText = 'background:var(--surface-subnav, #151d2b);color:var(--text-main, #eef1f5);border:1px solid var(--border, rgba(255,255,255,0.14));border-radius:var(--radius-md, 8px);padding:6px 10px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = (typeof t === 'function' && t('app_update_reload') !== 'app_update_reload' ? t('app_update_reload') : 'Obnovit');
    btn.style.cssText = 'background:var(--accent-solid, #166ab8);color:var(--accent-ink, #ffffff);border:none;border-radius:var(--radius-md, 8px);padding:6px 12px;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0;';
    wnBtn.onclick = function () {
      wnBtn.disabled = true;
      btn.disabled = true;
      wnBtn.style.opacity = '0.7';
      btn.style.opacity = '0.7';
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('fishao_open_whats_new_after_reload', '1');
        }
      } catch (e) {}
      forceHardReload();
    };
    btn.onclick = function () {
      btn.disabled = true;
      wnBtn.disabled = true;
      btn.style.opacity = '0.7';
      forceHardReload();
    };
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.style.cssText = 'background:transparent;color:var(--text-muted, #828e9e);border:none;font-size:20px;line-height:1;cursor:pointer;padding:0 4px;flex-shrink:0;';
    closeBtn.onclick = function () {
      isBannerDismissed = true;
      banner.remove();
    };
    actions.appendChild(wnBtn);
    actions.appendChild(btn);
    actions.appendChild(closeBtn);
    banner.appendChild(msg);
    banner.appendChild(actions);
    document.body.appendChild(banner);
    positionUpdateBanner();
  }

  window.__fishaoShowUpdateBanner = showUpdateBanner;
  window.__fishaoPositionUpdateBanner = positionUpdateBanner;
  window.__fishaoCheckAppVersion = checkAppVersion;
  window.addEventListener('resize', positionUpdateBanner);

  // Check shortly after boot in case mobile/SW/HTTP cache served an older HTML shell
  setTimeout(function () {
    checkAppVersion(true);
  }, 2500);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      checkAppVersion(false);
    }
  });

  window.addEventListener('pageshow', function (ev) {
    if (ev && ev.persisted) {
      checkAppVersion(true);
    } else {
      checkAppVersion(false);
    }
  });

  window.addEventListener('focus', function () {
    checkAppVersion(false);
  });

  setInterval(function () {
    if (document.visibilityState === 'visible') {
      checkAppVersion(true);
    }
  }, PERIODIC_CHECK_MS);
})();

