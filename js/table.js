/**
 * FISHAO - Table & Display Rendering (js/table.js)
 * -------------------------------------------------------------
 * Fish table rendering (Club / All / Market / Collection),
 * time formatting (UTC / Local), price cells, rating badges,
 * and caught collection toggling.
 */

function utcToLocalStr(utcH, utcM) {
  var d = new Date();
  d.setUTCHours(utcH, utcM || 0, 0, 0);
  return d.getHours().toString().padStart(2, '0') + ":" + d.getMinutes().toString().padStart(2, '0');
}

function formatCatchTime(rawTimes, fish) {
  if (!rawTimes || rawTimes.length === 0) {
    if (fish && typeof isSibiriOnlyFish === 'function' && isSibiriOnlyFish(fish) && typeof getSibiriThawMinuteWindow === 'function') {
      var win = getSibiriThawMinuteWindow();
      return {
        primary: t('time_sibiri_hourly', { window: win.label }),
        sub: win.differsFromUtc ? "(UTC: " + win.utcLabel + ")" : "",
        isSibiriHourly: true
      };
    }
    return { primary: t('time_all_day'), sub: "", isSibiriHourly: false };
  }
  if (userTimezone === "utc") {
    return { primary: rawTimes.join(', ') + " UTC", sub: "", isSibiriHourly: false };
  }
  var converted = rawTimes.map(function (part) {
    var clean = part.trim();
    if (!clean.includes('-')) return clean;
    var parts = clean.split('-');
    var sParts = parts[0].split(':').map(Number);
    var eParts = parts[1].split(':').map(Number);
    var sLocal = utcToLocalStr(sParts[0], sParts[1] || 0);
    var eLocal = utcToLocalStr(eParts[0], eParts[1] || 0);
    return sLocal + " - " + eLocal;
  });
  return {
    primary: converted.join(', '),
    sub: "(UTC: " + rawTimes.join(', ') + ")",
    isSibiriHourly: false
  };
}

function getSibiriTooltipText(state) {
  var st = state || (typeof getSibiriTimerState === 'function' ? getSibiriTimerState() : null);
  if (!st) return '';
  var rangeStr = typeof formatSibiriWindowRange === 'function' ? formatSibiriWindowRange(st) : '';
  return st.isThawed
    ? t('sibiri_tooltip_thawed', { window: rangeStr, time: st.countdownText })
    : t('sibiri_tooltip_frozen', { window: rangeStr, time: st.countdownText });
}

function getSibiriBadgeText(mode, state) {
  var st = state || (typeof getSibiriTimerState === 'function' ? getSibiriTimerState() : null);
  if (!st) return '';
  var win = typeof getSibiriThawMinuteWindow === 'function' ? getSibiriThawMinuteWindow() : { label: ':00–:20' };
  if (mode === 'window') {
    return st.isThawed
      ? t('sibiri_badge_window_thawed', { window: win.label, time: st.countdownText })
      : t('sibiri_badge_window_frozen', { window: win.label, time: st.countdownText });
  }
  if (mode === 'multi') {
    return st.isThawed
      ? t('sibiri_badge_multi_thawed', { window: win.label, time: st.countdownText })
      : t('sibiri_badge_multi_frozen', { window: win.label, time: st.countdownText });
  }
  return st.isThawed
    ? t('sibiri_badge_thawed_short', { time: st.countdownText })
    : t('sibiri_badge_frozen_short', { time: st.countdownText });
}

function renderSibiriTimeBadge(fish, activeLocKey, opts) {
  if (!fish || typeof isFishInSibiri !== 'function' || !isFishInSibiri(fish)) return '';
  var isOnly = typeof isSibiriOnlyFish === 'function' && isSibiriOnlyFish(fish);
  var hasRawTimes = Array.isArray(fish.raw_times) && fish.raw_times.length > 0;
  var mode = '';
  if (isOnly) {
    mode = hasRawTimes ? 'window' : 'only';
  } else if (activeLocKey === SIBIRI_LOCATION_KEY) {
    mode = 'window';
  } else if (opts && opts.includeMulti) {
    mode = 'multi';
  } else {
    return '';
  }
  var st = getSibiriTimerState();
  return '<div class="sibiri-time-badge js-sibiri-badge ' + (st.isThawed ? 'is-thawed' : 'is-frozen') +
    '" data-sibiri-mode="' + mode + '" title="' + escapeHtml(getSibiriTooltipText(st)) + '">' +
    '<span class="sibiri-badge-icon" aria-hidden="true">' + (st.isThawed ? '💧' : '❄️') + '</span> ' +
    '<span class="sibiri-badge-text">' + escapeHtml(getSibiriBadgeText(mode, st)) + '</span></div>';
}

function formatCatchDate(rawDates) {
  if (!rawDates || rawDates.length === 0) {
    return {
      text: t('date_all_year'),
      isSeasonal: false,
      inSeason: true
    };
  }

  var formatted = rawDates.map(function (dStr) {
    var clean = dStr.trim();
    if (!clean.includes('-')) return clean;
    var parts = clean.split('-');
    var s = parts[0].split('.').map(Number);
    var e = parts[1].split('.').map(Number);
    if (window.FISHAO_I18N && typeof window.FISHAO_I18N.formatDayMonth === 'function') {
      return window.FISHAO_I18N.formatDayMonth(s[0], s[1]) + " – " + window.FISHAO_I18N.formatDayMonth(e[0], e[1]);
    }
    return s[1] + ". " + s[0] + ". – " + e[1] + ". " + e[0] + ".";
  });

  var inSeason = isFishInSeasonNow(rawDates);
  return {
    text: formatted.join(', '),
    isSeasonal: true,
    inSeason: inSeason
  };
}

function renderRatingBadge(r) {
  var ratingNum = Math.max(1, Math.min(5, parseInt(r) || 1));
  var filledStars = "★".repeat(ratingNum);
  var emptyStars = "★".repeat(5 - ratingNum);
  return '<span class="rating-badge rate-' + ratingNum + '" title="' + t('rating_title', { rating: ratingNum }) + '">' +
    '<span class="rating-num">' + ratingNum + '★</span>' +
    '<span class="rating-stars-track">' +
    '<span class="stars-active">' + filledStars + '</span>' +
    '<span class="stars-inactive">' + emptyStars + '</span>' +
    '</span>' +
    '</span>';
}

function renderPriceCell(fid, priceCtx) {
  // Display-only normalization: one row per distinct known price value.
  var list = (typeof getNormalizedFishPrices === "function")
    ? getNormalizedFishPrices(fid)
    : normalizePriceEntries(getFishPrices(fid));
  var locale = (priceCtx && priceCtx.locale) ? priceCtx.locale : getLocale();
  var priceMode = (priceCtx && priceCtx.priceMode)
    ? priceCtx.priceMode
    : ((typeof getPriceDisplayMode === "function") ? getPriceDisplayMode() : "known");
  var est = (typeof getEstimatedPrice === "function") ? getEstimatedPrice(fid) : null;
  var estRangeStr = est ? (est.min.toLocaleString(locale) + '–' + est.max.toLocaleString(locale)) : '';
  var estTitleText = est ? t('price_est_cell_title', { min: est.min.toLocaleString(locale), max: est.max.toLocaleString(locale) }) : '';
  var estTitleSuffix = estTitleText ? ('\n' + estTitleText) : '';

  var estSubHtml = est
    ? '<span class="price-est-sub" title="' + escapeHtml(estTitleText) + '">' + estRangeStr + ' FB</span>'
    : '';

  var todayISO = (priceCtx && priceCtx.todayISO !== undefined)
    ? priceCtx.todayISO
    : ((typeof getTodayISO === "function") ? getTodayISO() : "");
  var todayEntries = todayISO ? list.filter(function (x) { return x.date === todayISO; }) : [];

  var highPct = (priceCtx && typeof priceCtx.highPct === "number")
    ? priceCtx.highPct
    : ((typeof getTodayHighPricePct === "function") ? getTodayHighPricePct() : 90);

  if (priceMode === "estimated" && est) {
    var count = list.length;
    var histCountEst = count > 0
      ? '<span class="price-history-count" title="' + t('price_history_count_title') + '">' + count + 'x</span>'
      : '';
    var knownInfoTitle = '';
    if (count > 0) {
      var kPrices = list.map(function (x) { return x.price; });
      var kMin = Math.min.apply(null, kPrices);
      var kMax = Math.max.apply(null, kPrices);
      knownInfoTitle = (kMin === kMax)
        ? ('\n' + t('price_cell_single_title', { price: kMin.toLocaleString(locale), date: formatPriceDate(list[0].date) }))
        : ('\n' + t('price_cell_range_title', { min: kMin.toLocaleString(locale), max: kMax.toLocaleString(locale), count: count }));
    }

    if (todayEntries.length > 0) {
      var todayPricesEst = todayEntries.map(function (x) { return x.price; });
      var minTEst = Math.min.apply(null, todayPricesEst);
      var maxTEst = Math.max.apply(null, todayPricesEst);
      var todayPriceEstStr = (minTEst === maxTEst)
        ? minTEst.toLocaleString(locale)
        : (minTEst.toLocaleString(locale) + '–' + maxTEst.toLocaleString(locale));
      var isHighTodayEst = (typeof isTodayPriceHigh === "function")
        ? isTodayPriceHigh(maxTEst, list, fid, highPct, "estimated")
        : !!(est.max > 0 && maxTEst >= est.max * (highPct / 100));
      var estTodayTitle = t('price_today_sub', { price: todayPriceEstStr }) + estTitleSuffix + knownInfoTitle;
      var estTodayHtml = '<span class="price-range-single price-today-val' + (isHighTodayEst ? ' is-high' : '') + '">' + todayPriceEstStr + '</span>' +
        '<span class="price-unit">FB</span>';
      return '<div class="price-cell price-cell-stack" title="' + escapeHtml(estTodayTitle) + '">' +
        '<span class="price-inline">' + estTodayHtml + histCountEst + '</span>' +
        estSubHtml +
        '</div>';
    }

    var estPrimaryTitle = estTitleText + (count > 0 ? knownInfoTitle : ('\n' + t('price_cell_add_title')));
    var estPrimaryHtml = '<span class="price-range-min price-est-primary">' +
      est.min.toLocaleString(locale) + '</span>' +
      '<span class="price-range-sep">–</span>' +
      '<span class="price-range-max price-est-primary">' + est.max.toLocaleString(locale) + '</span>' +
      '<span class="price-unit">FB</span>';
    return '<div class="price-cell price-cell-stack" title="' + escapeHtml(estPrimaryTitle) + '">' +
      '<span class="price-inline">' + estPrimaryHtml + histCountEst + '</span>' +
      '</div>';
  }

  if (list.length === 0) {
    var emptyTitle = t('price_cell_add_title') + estTitleSuffix;
    return '<div class="price-cell price-cell-stack" title="' + escapeHtml(emptyTitle) + '">' +
      '<span class="price-empty">+ ' + t('price_add_btn') + '</span>' +
      estSubHtml +
      '</div>';
  }

  var pricesNum = list.map(function (x) { return x.price; });
  var minP = Math.min.apply(null, pricesNum);
  var maxP = Math.max.apply(null, pricesNum);
  var count = list.length;

  var histCount = '<span class="price-history-count" title="' + t('price_history_count_title') + '">' + count + 'x</span>';

  var cellTitle;
  var valuesHtml;
  var subRangeHtml = '';
  if (todayEntries.length > 0) {
    var todayPrices = todayEntries.map(function (x) { return x.price; });
    var minT = Math.min.apply(null, todayPrices);
    var maxT = Math.max.apply(null, todayPrices);
    var todayPriceStr = (minT === maxT)
      ? minT.toLocaleString(locale)
      : (minT.toLocaleString(locale) + '–' + maxT.toLocaleString(locale));
    var isHighToday = (typeof isTodayPriceHigh === "function")
      ? isTodayPriceHigh(maxT, list, fid, highPct, "known")
      : !!(maxP > 0 && maxT >= maxP * (highPct / 100));
    var knownRangeTitle = t('price_cell_range_title', {
      min: minP.toLocaleString(locale),
      max: maxP.toLocaleString(locale),
      count: count
    });
    var knownRangeStr = (minP === maxP)
      ? minP.toLocaleString(locale)
      : (minP.toLocaleString(locale) + '–' + maxP.toLocaleString(locale));
    cellTitle = t('price_today_sub', { price: todayPriceStr }) + '\n' +
      knownRangeTitle + estTitleSuffix;
    valuesHtml = '<span class="price-range-single price-today-val' + (isHighToday ? ' is-high' : '') + '">' + todayPriceStr + '</span>' +
      '<span class="price-unit">FB</span>';
    subRangeHtml = '<span class="price-known-sub" title="' + escapeHtml(knownRangeTitle) + '">' + knownRangeStr + ' FB</span>';
  } else if (minP === maxP) {
    cellTitle = t('price_cell_single_title', {
      price: minP.toLocaleString(locale),
      date: formatPriceDate(list[0].date)
    }) + estTitleSuffix;
    valuesHtml = '<span class="price-range-single">' + minP.toLocaleString(locale) + '</span>' +
      '<span class="price-unit">FB</span>';
  } else {
    cellTitle = t('price_cell_range_title', {
      min: minP.toLocaleString(locale),
      max: maxP.toLocaleString(locale),
      count: count
    }) + estTitleSuffix;
    valuesHtml = '<span class="price-range-min">' + minP.toLocaleString(locale) + '</span>' +
      '<span class="price-range-sep">–</span>' +
      '<span class="price-range-max">' + maxP.toLocaleString(locale) + '</span>' +
      '<span class="price-unit">FB</span>';
  }

  return '<div class="price-cell price-cell-stack" title="' + escapeHtml(cellTitle) + '">' +
    '<span class="price-inline">' + valuesHtml + histCount + '</span>' +
    subRangeHtml +
    '</div>';
}

var _distinctPriceCountVer = -1;
var _distinctPriceCountVal = 0;

function countDistinctRecordedPrices() {
  if (typeof _priceDataVersion !== 'undefined' && _distinctPriceCountVer === _priceDataVersion) {
    return _distinctPriceCountVal;
  }
  var total = Object.keys(priceHistory).reduce(function (sum, fid) {
    var list = (typeof getNormalizedFishPrices === "function")
      ? getNormalizedFishPrices(fid)
      : normalizePriceEntries(getFishPrices(fid));
    return sum + list.length;
  }, 0);
  if (typeof _priceDataVersion !== 'undefined') {
    _distinctPriceCountVer = _priceDataVersion;
    _distinctPriceCountVal = total;
  }
  return total;
}

/**
 * Catch state of a fish: 'none' | 'caught' | 'shiny'.
 * A shiny is always also caught, so shinyFishIds is stored as a subset.
 */
function getFishCatchState(fishId) {
  if (shinyFishIds.has(fishId)) return "shiny";
  if (caughtFishIds.has(fishId)) return "caught";
  return "none";
}

function getCaughtBtnTitle(state) {
  if (!currentUser) return t('auth_notice_collection');
  if (state === "shiny") return t('caught_btn_shiny_unmark_title');
  if (state === "caught") return t('caught_btn_shiny_mark_title');
  return t('caught_btn_mark_title');
}

function getCaughtBtnGlyph(state) {
  if (state === "shiny") return "✨";
  if (state === "caught") return "✓";
  return "";
}

function renderCaughtBtn(fishId) {
  var state = getFishCatchState(fishId);
  var title = getCaughtBtnTitle(state);
  return '<button type="button" class="caught-btn' + (state === "none" ? '' : ' ' + state) + '" data-catch-id="' + fishId + '" data-catch-state="' + state + '" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '">' +
    getCaughtBtnGlyph(state) + '</button>';
}

function renderMorayCaughtCell(fishId) {
  var on = morayCaughtIds.has(fishId);
  var title = t(on ? 'moray_btn_unmark_title' : 'moray_btn_mark_title');
  return '<div class="moray-caught-cell">' + renderCaughtBtn(fishId) +
    '<button type="button" class="moray-caught-btn' + (on ? ' caught' : '') + '" data-moray-catch-id="' + fishId + '" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '">' +
    (on ? '✓' : '') + '</button></div>';
}

function renderLuckyRaftBadge(fish) {
  if (!fish || typeof requiresLuckyRaftUnlock !== 'function' || !requiresLuckyRaftUnlock(fish)) return '';
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  var unlocked = isLoggedIn && isLuckyRaftFishUnlocked(fish);
  var cls = 'badge-lucky-raft-tag' + (unlocked ? ' is-unlocked' : '');
  var title = isLoggedIn
    ? t(unlocked ? 'lucky_raft_badge_unlocked_title' : 'lucky_raft_badge_locked_title')
    : t('lucky_raft_badge_guest_title');
  var glyph = isLoggedIn ? (unlocked ? '🎡' : '🔒') : '🎡';
  return '<span class="' + cls + '" title="' + escapeHtml(title) + '">' + glyph + '</span>';
}

var SVG_ICON_LOCK_CLOSED = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
var SVG_ICON_LOCK_OPEN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/></svg>';
var SVG_ICON_HOME = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/></svg>';

function renderLuckyRaftActionCell(fishId) {
  var needsUnlock = (typeof requiresLuckyRaftUnlock === 'function') ? requiresLuckyRaftUnlock(fishId) : true;
  if (!needsUnlock) {
    var freeTitle = t('lucky_raft_free_fish_title');
    return '<div class="lucky-raft-cell">' + renderCaughtBtn(fishId) +
      '<span class="lucky-raft-free-badge" title="' + escapeHtml(freeTitle) + '" aria-label="' + escapeHtml(freeTitle) + '">' + SVG_ICON_LOCK_OPEN + '</span></div>';
  }
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  var unlocked = isLoggedIn && isLuckyRaftFishUnlocked(fishId);
  var title = !isLoggedIn
    ? t('auth_notice_collection')
    : t(unlocked ? 'lucky_raft_btn_lock_title' : 'lucky_raft_btn_unlock_title');
  return '<div class="lucky-raft-cell">' + renderCaughtBtn(fishId) +
    '<button type="button" class="lucky-raft-unlock-btn' + (unlocked ? ' unlocked' : '') + '" data-lucky-raft-id="' + fishId + '" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '" aria-pressed="' + (unlocked ? 'true' : 'false') + '">' +
    (unlocked ? SVG_ICON_LOCK_OPEN : SVG_ICON_LOCK_CLOSED) + '</button></div>';
}

function renderBackyardActionCell(fishId) {
  var isLoggedIn = Boolean(typeof currentUser !== 'undefined' && currentUser);
  var isBred = isLoggedIn && typeof backyardFishIds !== 'undefined' && backyardFishIds.has(Number(fishId));
  var title = !isLoggedIn
    ? t('auth_notice_default')
    : t(isBred ? 'backyard_btn_remove_title' : 'backyard_btn_add_title');
  return '<div class="lucky-raft-cell">' + renderCaughtBtn(fishId) +
    '<button type="button" class="backyard-table-btn' + (isBred ? ' active' : '') + '" data-backyard-id="' + fishId + '" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '" aria-pressed="' + (isBred ? 'true' : 'false') + '">' +
    SVG_ICON_HOME + '</button></div>';
}

function updateModalCaughtBtn(fid) {
  var btn = document.getElementById("modalBtnCaught");
  if (!btn) return;
  var isCaught = caughtFishIds.has(fid);
  btn.className = "btn-caught-pill " + (isCaught ? "caught" : "");
  btn.innerHTML = isCaught ? t('modal_btn_caught_yes') : t('modal_btn_caught_no');
}

function updateModalShinyBtn(fid) {
  var btn = document.getElementById("modalBtnShiny");
  if (!btn) return;
  var isShiny = shinyFishIds.has(fid);
  btn.className = "btn-caught-pill" + (isShiny ? " shiny" : "");
  btn.innerHTML = isShiny ? t('modal_btn_shiny_yes') : t('modal_btn_shiny_no');
}

function toggleCaughtFromModal() {
  if (!selectedModalFishId) return;
  toggleCaughtFish(selectedModalFishId);
  updateModalCaughtBtn(selectedModalFishId);
  updateModalShinyBtn(selectedModalFishId);
}

function toggleShinyFromModal() {
  if (!selectedModalFishId) return;
  var nextState = (getFishCatchState(selectedModalFishId) === "shiny") ? "caught" : "shiny";
  setFishCatchState(selectedModalFishId, nextState);
  updateModalCaughtBtn(selectedModalFishId);
  updateModalShinyBtn(selectedModalFishId);
}

var _caughtSyncTimer = null;
var _caughtSyncPromise = null;
var _caughtSyncDirty = false;
var _pendingCaughtBaseArr = null;
var _pendingCaughtUid = "";

function applyCaughtBtnState(btn, fishId) {
  if (!btn) return;
  var state = getFishCatchState(fishId);
  var title = getCaughtBtnTitle(state);
  btn.classList.toggle('caught', state === 'caught');
  btn.classList.toggle('shiny', state === 'shiny');
  btn.dataset.catchState = state;
  btn.textContent = getCaughtBtnGlyph(state);
  btn.title = title;
  btn.setAttribute('aria-label', title);
}

function updateCaughtRowInPlace(fishId) {
  var state = getFishCatchState(fishId);
  var tbody = document.getElementById("tableBody");
  if (tbody) {
    var tr = tbody.querySelector('tr[data-fish-id="' + fishId + '"]');
    if (tr) {
      tr.classList.toggle('row-caught', state === 'caught');
      tr.classList.toggle('row-shiny', state === 'shiny');
      applyCaughtBtnState(tr.querySelector('.caught-btn[data-catch-id="' + fishId + '"]'), fishId);
      var mBtn = tr.querySelector('.moray-caught-btn[data-moray-catch-id="' + fishId + '"]');
      if (mBtn) {
        var mOn = morayCaughtIds.has(fishId);
        var mTitle = t(mOn ? 'moray_btn_unmark_title' : 'moray_btn_mark_title');
        mBtn.classList.toggle('caught', mOn);
        mBtn.textContent = mOn ? '✓' : '';
        mBtn.title = mTitle;
        mBtn.setAttribute('aria-label', mTitle);
        tr.classList.toggle('row-moray-caught', mOn);
      }
      var lrBtn = tr.querySelector('.lucky-raft-unlock-btn[data-lucky-raft-id="' + fishId + '"]');
      if (lrBtn) {
        var lrOn = Boolean(currentUser && isLuckyRaftFishUnlocked(fishId));
        var lrTitle = !currentUser ? t('auth_notice_collection') : t(lrOn ? 'lucky_raft_btn_lock_title' : 'lucky_raft_btn_unlock_title');
        lrBtn.classList.toggle('unlocked', lrOn);
        lrBtn.innerHTML = lrOn ? SVG_ICON_LOCK_OPEN : SVG_ICON_LOCK_CLOSED;
        lrBtn.title = lrTitle;
        lrBtn.setAttribute('aria-label', lrTitle);
        lrBtn.setAttribute('aria-pressed', lrOn ? 'true' : 'false');
        if (currentView === 'lucky_raft') {
          tr.classList.toggle('row-locked', Boolean(currentUser && !lrOn));
          tr.classList.toggle('row-lucky-raft-unlocked', lrOn);
        }
      }
      var byBtn = tr.querySelector('.backyard-table-btn[data-backyard-id="' + fishId + '"]');
      if (byBtn) {
        var byOn = Boolean(currentUser && typeof backyardFishIds !== 'undefined' && backyardFishIds.has(Number(fishId)));
        var byTitle = !currentUser ? t('auth_notice_default') : t(byOn ? 'backyard_btn_remove_title' : 'backyard_btn_add_title');
        byBtn.classList.toggle('active', byOn);
        byBtn.title = byTitle;
        byBtn.setAttribute('aria-label', byTitle);
        byBtn.setAttribute('aria-pressed', byOn ? 'true' : 'false');
      }
      tr._fishRowHtml = '';
    }
  }
  var calGrid = document.getElementById("calendarGrid");
  if (calGrid) {
    var card = calGrid.querySelector('.cal-fish-card[data-fish-id="' + fishId + '"]');
    if (card) {
      card.classList.toggle('is-caught', state !== 'none');
      card.classList.toggle('is-shiny', state === 'shiny');
      applyCaughtBtnState(card.querySelector('.caught-btn[data-catch-id="' + fishId + '"]'), fishId);
    }
  }
}

function syncOwnPlayerCacheCounts() {
  if (!currentUser) return;
  var clubCount = 0;
  clubFishes.forEach(function (f) { if (caughtFishIds.has(f.id)) clubCount++; });
  if (typeof allPlayersList !== "undefined" && Array.isArray(allPlayersList)) {
    var meInList = allPlayersList.find(function (p) { return p.uid === currentUser.uid; });
    if (meInList) {
      meInList.caughtCount = caughtFishIds.size;
      meInList.caughtClubCount = clubCount;
      meInList.shinyCount = shinyFishIds.size;
      if (typeof savePlayersSessionCache === "function" && typeof lastPlayersFetchTime !== "undefined") {
        savePlayersSessionCache(lastPlayersFetchTime);
      }
    }
  }
}

function refreshViewAfterCaughtChange(changedFishId) {
  if (typeof refreshOpenBasketModal === 'function') {
    refreshOpenBasketModal();
  }
  var isTable = (typeof isTableViewActive === "function") ? isTableViewActive() : (currentView === 'all' || currentView === 'market' || currentView === 'club' || currentView === 'moray');
  if (currentView === 'club_manage') {
    updateCaughtStats({ skipSubViewRender: true });
    renderClubMilestones();
    return;
  }
  if (currentView === 'calendar') {
    var needsCalRebuild = (typeof calStatusFilter !== 'undefined' && calStatusFilter === 'missing');
    if (needsCalRebuild) {
      updateCaughtStats();
    } else {
      updateCaughtStats({ skipSubViewRender: true });
      if (changedFishId !== undefined) updateCaughtRowInPlace(changedFishId);
    }
    return;
  }
  if (currentView === 'locations') {
    updateCaughtStats();
    return;
  }
  if (currentView === 'tools_planner' || currentView === 'tools_profit') {
    updateCaughtStats({ skipSubViewRender: true });
    if (typeof refreshToolsViewIfVisible === 'function') refreshToolsViewIfVisible();
    return;
  }
  if (currentView === 'players') {
    updateCaughtStats({ skipSubViewRender: true });
    if (typeof renderPlayersList === 'function') renderPlayersList();
    return;
  }
  if (currentView === 'guide_breeding') {
    updateCaughtStats({ skipSubViewRender: true });
    if (typeof refreshGuideBreedingAfterChange === 'function') refreshGuideBreedingAfterChange();
    return;
  }
  if (currentView === 'guide_fossils') {
    updateCaughtStats({ skipSubViewRender: true });
    if (typeof renderGuideFossilsBanner === 'function') renderGuideFossilsBanner();
    if (typeof renderGuideFossilsTable === 'function') renderGuideFossilsTable();
    return;
  }
  if (isTable) {
    var uncaughtEl = document.getElementById("filterUncaughtCheckbox");
    var hasUncaughtFilter = !!(uncaughtEl && uncaughtEl.checked);
    var hasCollectionFilter = collectionFilterMode !== 'all';
    if (currentView === 'moray') {
      updateMorayStats();
      if (morayFilterMissingCollection || morayFilterMissingShiny || filterOnlyCaught || hasUncaughtFilter) {
        updateCaughtStats({ skipSubViewRender: true });
        applyFilters();
        return;
      }
    }
    if (currentView === 'lucky_raft') {
      if (typeof updateLuckyRaftStats === 'function') updateLuckyRaftStats();
      if (luckyRaftFilterMode !== 'all' || filterOnlyCaught || hasUncaughtFilter) {
        updateCaughtStats({ skipSubViewRender: true });
        applyFilters();
        return;
      }
    }
    if (filterOnlyCaught || hasUncaughtFilter || hasCollectionFilter) {
      updateCaughtStats({ skipSubViewRender: true });
      applyFilters();
    } else {
      updateCaughtStats({ skipSubViewRender: true });
      if (changedFishId !== undefined) {
        updateCaughtRowInPlace(changedFishId);
      } else {
        applyFilters();
      }
    }
    return;
  }
  updateCaughtStats();
}

function hasPendingCaughtSync() {
  return Boolean(_caughtSyncTimer || _caughtSyncDirty);
}

function cancelPendingCaughtSync() {
  if (_caughtSyncTimer) {
    clearTimeout(_caughtSyncTimer);
    _caughtSyncTimer = null;
  }
  _caughtSyncDirty = false;
  _pendingCaughtBaseArr = null;
  _pendingCaughtUid = "";
}

async function flushPendingCaughtSync() {
  if (_caughtSyncTimer) {
    clearTimeout(_caughtSyncTimer);
    _caughtSyncTimer = null;
  }
  if (_caughtSyncPromise) return _caughtSyncPromise;
  if (!_caughtSyncDirty || !currentUser || !db) return;

  _caughtSyncPromise = (async function () {
    while (_caughtSyncDirty && currentUser && db) {
      _caughtSyncDirty = false;
      var syncUid = currentUser.uid;
      var caughtSnapshotArr = Array.from(caughtFishIds);
      var shinySnapshotArr = Array.from(shinyFishIds);
      var rollbackBase = (_pendingCaughtUid === syncUid && _pendingCaughtBaseArr && !Array.isArray(_pendingCaughtBaseArr))
        ? _pendingCaughtBaseArr
        : null;

      try {
        var fsModule = await getFirestoreModule();
        var userDocRef = fsModule.doc(db, "users", syncUid);
        await fsModule.updateDoc(userDocRef, {
          caughtFishIds: caughtSnapshotArr,
          shinyFishIds: shinySnapshotArr
        });

        if (currentClubId && currentUser && currentUser.uid === syncUid) {
          try {
            var myClubCount = 0;
            clubFishes.forEach(function (f) { if (caughtFishIds.has(f.id)) myClubCount++; });
            var clubDocRef = fsModule.doc(db, "clubs", currentClubId);
            var mSync = {};
            mSync["members." + syncUid + ".caughtCount"] = caughtFishIds.size;
            mSync["members." + syncUid + ".caughtClubCount"] = myClubCount;
            await fsModule.updateDoc(clubDocRef, mSync);
          } catch (clubSyncErr) {
            console.warn("Could not sync member catch counts to club:", clubSyncErr);
          }
        }

        if (!_caughtSyncDirty && _pendingCaughtUid === syncUid) {
          _pendingCaughtBaseArr = null;
          _pendingCaughtUid = "";
        }
      } catch (err) {
        console.error("Failed to update caught fish:", err);
        _caughtSyncDirty = false;
        if (currentUser && currentUser.uid === syncUid && rollbackBase) {
          if (Array.isArray(rollbackBase.caught)) caughtFishIds = new Set(rollbackBase.caught);
          if (Array.isArray(rollbackBase.shiny)) shinyFishIds = new Set(rollbackBase.shiny);
          if (userProfile) {
            userProfile.caughtFishIds = Array.from(caughtFishIds);
            userProfile.shinyFishIds = Array.from(shinyFishIds);
            if (typeof saveProfileToCache === 'function') {
              saveProfileToCache(syncUid, userProfile);
            }
          }
          syncOwnPlayerCacheCounts();
          if (selectedModalFishId) {
            updateModalCaughtBtn(selectedModalFishId);
            updateModalShinyBtn(selectedModalFishId);
          }
          refreshViewAfterCaughtChange(undefined);
        }
        _pendingCaughtBaseArr = null;
        _pendingCaughtUid = "";
        if (typeof showToast === 'function') {
          showToast(t('err_save') + err.message, "error");
        }
        break;
      }
    }
  })().finally(function () {
    _caughtSyncPromise = null;
  });

  return _caughtSyncPromise;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && _caughtSyncDirty) {
      flushPendingCaughtSync();
    }
  });
  window.addEventListener('pagehide', function () {
    if (_caughtSyncDirty) flushPendingCaughtSync();
  });
}

/**
 * Set an explicit catch state ('none' | 'caught' | 'shiny') for a fish and
 * queue the debounced Firestore sync. Returns false when the user is a guest.
 */
function setFishCatchState(fishId, state) {
  if (!currentUser) {
    showAuthNotice(t('auth_notice_collection'));
    return false;
  }

  if (!_pendingCaughtBaseArr || Array.isArray(_pendingCaughtBaseArr) || _pendingCaughtUid !== currentUser.uid) {
    _pendingCaughtUid = currentUser.uid;
    _pendingCaughtBaseArr = {
      caught: Array.from(caughtFishIds),
      shiny: Array.from(shinyFishIds)
    };
  }

  if (state === "none") {
    caughtFishIds.delete(fishId);
    shinyFishIds.delete(fishId);
  } else if (state === "caught") {
    caughtFishIds.add(fishId);
    shinyFishIds.delete(fishId);
  } else {
    caughtFishIds.add(fishId);
    shinyFishIds.add(fishId);
  }

  if (currentView === "moray" && (state === "caught" || state === "shiny") && !morayCaughtIds.has(fishId)) {
    morayCaughtIds.add(fishId);
    saveMorayCaught();
  }

  // Catching a Lucky Raft fish implies it was already unlocked on the Wheel of Fortune.
  var autoUnlockedLuckyRaft = false;
  if ((state === "caught" || state === "shiny") &&
    typeof requiresLuckyRaftUnlock === "function" && requiresLuckyRaftUnlock(fishId) &&
    typeof luckyRaftFishIds !== "undefined" && !luckyRaftFishIds.has(fishId)) {
    luckyRaftFishIds.add(fishId);
    autoUnlockedLuckyRaft = true;
    if (typeof clearBaitRecCache === "function") clearBaitRecCache();
    if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
    if (typeof scheduleLuckyRaftSync === "function") scheduleLuckyRaftSync();
    if (typeof updateLuckyRaftStats === "function") updateLuckyRaftStats();
    if (typeof selectedModalFishId !== "undefined" && selectedModalFishId === fishId && typeof updateModalLuckyRaftBtn === "function") {
      updateModalLuckyRaftBtn(fishId);
    }
  }

  // Catching a Lost Valley fossil fish implies its 5-piece fossil collection is already complete.
  var autoUnlockedFossil = false;
  if ((state === "caught" || state === "shiny") &&
    typeof requiresFossilUnlock === "function" && requiresFossilUnlock(fishId) &&
    typeof isFossilFishUnlocked === "function" && !isFossilFishUnlocked(fishId) &&
    typeof ownedFossilPieces !== "undefined" && ownedFossilPieces) {
    var caughtFossilFish = getFishById(fishId);
    if (caughtFossilFish && caughtFossilFish.fossil_collection) {
      if (typeof _ownedFossilBaseArr !== "undefined" && _ownedFossilBaseArr === null) {
        _ownedFossilBaseArr = Array.from(ownedFossilPieces);
      }
      FOSSIL_PIECE_LETTERS.forEach(function (ltr) {
        ownedFossilPieces.add(caughtFossilFish.fossil_collection + ":" + ltr);
      });
      autoUnlockedFossil = true;
      if (typeof clearBaitRecCache === "function") clearBaitRecCache();
      if (typeof invalidateToolsOptionsCache === "function") invalidateToolsOptionsCache();
      if (typeof scheduleOwnedFossilsSync === "function") scheduleOwnedFossilsSync();
      if (typeof selectedModalFishId !== "undefined" && selectedModalFishId === fishId) {
        if (typeof renderModalFossilPieces === "function") renderModalFossilPieces(fishId);
        if (typeof renderModalBaitAdvisor === "function") renderModalBaitAdvisor(fishId);
      }
    }
  }

  if (userProfile) {
    userProfile.caughtFishIds = Array.from(caughtFishIds);
    userProfile.shinyFishIds = Array.from(shinyFishIds);
    if (typeof saveProfileToCache === 'function') {
      saveProfileToCache(currentUser.uid, userProfile);
    }
  }
  if (typeof onToolsProfileChanged === "function") onToolsProfileChanged();
  syncOwnPlayerCacheCounts();
  refreshViewAfterCaughtChange(fishId);
  if (autoUnlockedLuckyRaft && typeof LUCKY_RAFT_LOCATION_KEY !== "undefined") {
    refreshRenderedBaitCellsForLocation(LUCKY_RAFT_LOCATION_KEY);
  }
  if (autoUnlockedFossil) {
    refreshRenderedBaitCellsForLocation("location_108");
  }

  if (db) {
    _caughtSyncDirty = true;
    if (_caughtSyncTimer) clearTimeout(_caughtSyncTimer);
    _caughtSyncTimer = setTimeout(function () {
      _caughtSyncTimer = null;
      flushPendingCaughtSync();
    }, 300);
  }
  return true;
}

/**
 * Binary caught toggle (not caught -> caught, anything else -> not caught).
 * Kept for the fish modal "Mark as caught" button and club milestone cards.
 */
function toggleCaughtFish(fishId) {
  return setFishCatchState(fishId, getFishCatchState(fishId) === "none" ? "caught" : "none");
}

/**
 * Three-state circle toggle: not caught -> caught -> caught shiny -> not caught.
 */
function cycleCaughtState(fishId) {
  var state = getFishCatchState(fishId);
  if (state === "none") return setFishCatchState(fishId, "caught");
  if (state === "caught") return setFishCatchState(fishId, "shiny");
  return setFishCatchState(fishId, "none");
}

function updateCaughtStats(opts) {
  var skipSubViewRender = !!(opts && opts.skipSubViewRender);
  var clubCount = 0;
  var allCount = 0;
  var shinyCount = 0;

  clubFishes.forEach(function (f) {
    if (caughtFishIds.has(f.id)) clubCount++;
  });
  allFishes.forEach(function (f) {
    if (caughtFishIds.has(f.id)) allCount++;
    if (shinyFishIds.has(f.id)) shinyCount++;
  });

  var clubCountEl = document.getElementById("caughtClubCount");
  var allCountEl = document.getElementById("caughtAllCount");
  var shinyCountEl = document.getElementById("caughtShinyCount");
  var progressEl = document.getElementById("caughtProgressFill");
  var pctTextEl = document.getElementById("caughtPctText");

  if (clubCountEl) clubCountEl.innerText = clubCount;
  if (allCountEl) allCountEl.innerText = allCount;
  if (shinyCountEl) shinyCountEl.innerText = shinyCount;

  var pct = allFishes.length > 0 ? (allCount / allFishes.length * 100) : 0;
  if (currentView === "club") {
    pct = clubFishes.length > 0 ? (clubCount / clubFishes.length * 100) : 0;
  }

  if (progressEl) progressEl.style.width = pct.toFixed(1) + "%";
  if (pctTextEl) pctTextEl.innerText = pct.toFixed(0) + "%";

  updateNavClubBadge();

  var manageCaught = document.getElementById("manageCaughtClub");
  if (manageCaught) {
    manageCaught.innerText = t('status_caught_count', { caught: clubCount, total: clubFishes.length });
  }
  var manageFill = document.getElementById("manageProgressFill");
  if (manageFill) {
    var clubPct = clubFishes.length > 0 ? (clubCount / clubFishes.length * 100) : 0;
    manageFill.style.width = clubPct.toFixed(1) + "%";
  }

  var marketSummary = document.getElementById("marketStatsSummary");
  if (marketSummary) {
    marketSummary.innerText = buildMarketStatsSummaryText();
  }

  if (!skipSubViewRender) {
    if (currentView === 'locations' && typeof renderLocationsView === 'function') {
      renderLocationsView();
    } else if (currentView === 'calendar' && typeof renderCalendarView === 'function') {
      renderCalendarView();
    }
  }
}

function buildMarketStatsSummaryText(isSunday) {
  var priceCount = countDistinctRecordedPrices();
  var summaryText = t('market_recorded_prices', { count: priceCount }) + ' • ' + t('market_sorted_like_in_game');
  var closedToday = (typeof isSunday === 'boolean') ? isSunday : isMarketClosedToday();
  if (closedToday) {
    summaryText += ' • ' + t('market_closed_sunday_short');
  }
  return summaryText;
}

function updateMarketTabStatus() {
  var isSunday = isMarketClosedToday();
  if (typeof syncMobileNavTrigger === 'function') syncMobileNavTrigger();

  var bannerSunday = document.getElementById("bannerMarketSunday");
  if (bannerSunday) {
    bannerSunday.style.display = (currentView === "market" && isSunday) ? "flex" : "none";
  }

  var bannerTimers = document.getElementById("bannerMarketTimers");
  if (bannerTimers) {
    bannerTimers.style.display = (currentView === "market" && !isSunday) ? "flex" : "none";
  }

  if (typeof updateMarketResetAlertVisibility === 'function') {
    updateMarketResetAlertVisibility();
  }

  if (typeof updateMarketFloatingImportBtn === 'function') {
    updateMarketFloatingImportBtn();
  }

  var descEl = document.getElementById("marketSundayNoticeDesc");
  if (descEl) {
    var windowText = (typeof getMarketClosedWindowText === 'function') ? getMarketClosedWindowText() : t('market_window_utc');
    descEl.innerText = t('market_sunday_banner_desc', { window: windowText });
  }

  var marketSummary = document.getElementById("marketStatsSummary");
  if (marketSummary) {
    marketSummary.innerText = buildMarketStatsSummaryText(isSunday);
  }

  if (typeof updateMarketSundayCountdown === 'function') {
    updateMarketSundayCountdown();
  }
}

function renderTableHead() {
  var thead = document.getElementById("tableHead");
  if (!thead) return;
  var caughtCol = '<th style="width: 44px; text-align: center;" title="' + t('col_caught_title') + '">✓</th>';
  var isSunday = isMarketClosedToday();
  var sundayBadgeHtml = isSunday
    ? ' <span class="th-sunday-closed-pill" title="' + escapeHtml(t('market_closed_sunday_tooltip')) + '" aria-label="' + escapeHtml(t('market_closed_sunday_tooltip')) + '">🔒</span>'
    : '';
  var priceMode = (typeof getPriceDisplayMode === "function") ? getPriceDisplayMode() : "known";
  var isEstMode = (priceMode === "estimated");
  var modeLabel = t(isEstMode ? 'col_price_mode_est' : 'col_price_mode_known');
  var modeTitle = t(isEstMode ? 'col_price_mode_est_title' : 'col_price_mode_known_title');
  var switchIconSvg = '<svg class="th-price-mode-icon" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 2l3 3-3 3"/><path d="M14 5H3"/><path d="M5 14l-3-3 3-3"/><path d="M2 11h11"/></svg>';
  var priceColHtml = '<th title="' + t('col_price_title') + '">' +
    '<div class="th-price-wrap">' +
    '<div class="th-price-top"><span>' + t('col_price') + '</span>' + sundayBadgeHtml + '</div>' +
    '<button type="button" class="th-price-mode-switch ' + (isEstMode ? 'is-est' : 'is-known') + '" onclick="window.fishaoApp.togglePriceDisplayMode()" title="' + escapeHtml(modeTitle) + '" aria-label="' + escapeHtml(modeTitle) + '">' +
    '<span class="th-price-mode-label">' + escapeHtml(modeLabel) + '</span>' +
    switchIconSvg +
    '</button>' +
    '</div>' +
    '</th>';

  if (currentView === "club") {
    thead.innerHTML =
      '<tr>' +
      '<th style="width: 48px;">#</th>' +
      caughtCol +
      '<th style="width: 108px;">' + t('col_appearance') + '</th>' +
      '<th>' + t('col_area') + '</th>' +
      '<th>' + t('col_fish') + '</th>' +
      '<th>' + t('col_rarity') + '</th>' +
      priceColHtml +
      '<th>' + t('col_baits') + ' <span class="th-info-badge" title="' + escapeHtml(t('col_baits_info_tooltip')) + '">ℹ️</span></th>' +
      '<th>' + t('col_time') + '</th>' +
      '<th>' + t('col_size') + '</th>' +
      '<th style="min-width: 140px;">' + t('col_unlock') + '</th>' +
      '</tr>';
  } else {
    thead.innerHTML =
      '<tr>' +
      '<th style="width: 48px;">#</th>' +
      caughtCol +
      '<th style="width: 108px;">' + t('col_appearance') + '</th>' +
      '<th>' + t('col_fish') + '</th>' +
      '<th>' + t('col_rarity') + '</th>' +
      priceColHtml +
      '<th>' + t('col_loc') + '</th>' +
      '<th>' + t('col_baits') + ' <span class="th-info-badge" title="' + escapeHtml(t('col_baits_info_tooltip')) + '">ℹ️</span></th>' +
      '<th>' + t('col_time') + '</th>' +
      '<th>' + t('col_size') + '</th>' +
      '</tr>';
  }
}

var _tableRenderToken = 0;
var _fishRenderCacheKey = "";
var _fishRenderCache = new Map();

function getFishRenderData(f) {
  var cached = _fishRenderCache.get(f.id);
  if (cached) return cached;

  var fishName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f) : f.name;
  var areaLabels = getFishAreaLabels(f);
  var data = {
    fishName: fishName,
    safeFishName: escapeHtml(fishName),
    timeInfo: formatCatchTime(f.raw_times, f),
    dateInfo: formatCatchDate(f.raw_dates),
    locLabels: getFishLocationLabels(f),
    areaLabels: areaLabels,
    areaName: areaLabels[0] || ""
  };
  _fishRenderCache.set(f.id, data);
  return data;
}

function renderFishRowHtml(f, idx, ctx) {
  var activeLocKey = (ctx && ctx.baitFilterCtx) ? ctx.baitFilterCtx.locFilter : '';
  var isNow = (typeof isFishCatchableNow === 'function')
    ? isFishCatchableNow(f, ctx.nowCtx, activeLocKey)
    : isFishActiveNow(f.raw_times, f.raw_dates, ctx.nowCtx);
  var rc = getFishRenderData(f);
  var timeInfo = rc.timeInfo;
  var dateInfo = rc.dateInfo;
  var sibiriBadgeHtml = renderSibiriTimeBadge(f, activeLocKey);
  var dateBadgeHtml = "";
  if (dateInfo.isSeasonal) {
    var sClass = dateInfo.inSeason ? "date-badge in-season" : "date-badge out-of-season";
    var sTitle = dateInfo.inSeason ? ctx.inSeasonTitle : ctx.outSeasonTitle;
    dateBadgeHtml = '<div class="' + sClass + '" title="' + sTitle + '"><span class="date-icon">📅</span> ' + dateInfo.text + '</div>';
  }

  var altMatch = (ctx.searchQ && window.FISHAO_I18N && typeof window.FISHAO_I18N.getMatchingFishAltName === 'function')
    ? window.FISHAO_I18N.getMatchingFishAltName(f, ctx.searchQ)
    : "";
  var altMatchHtml = altMatch ? '<div style="font-size: 11px; color: #38bdf8; font-weight: 500; margin-top: 2px;">' + escapeHtml(altMatch) + '</div>' : '';
  var safeFishName = rc.safeFishName;

  var fruitBadgeHtml = "";
  if (Array.isArray(f.fruit_recipe) && f.fruit_recipe.length) {
    var fruitRecipeText = f.fruit_recipe.map(function (fruitId) {
      return window.FISHAO_I18N ? window.FISHAO_I18N.getFruitName(fruitId) : String(fruitId);
    }).join(", ");
    fruitBadgeHtml = '<span class="badge-fruit-tag" title="' +
      escapeHtml(t('fruit_recipe_badge_title', { recipe: fruitRecipeText })) + '">🍹</span>';
  }

  var fossilBadgeHtml = "";
  if (f.fossil_collection) {
    var fossilTitle = t('fossil_requirement_badge_title');
    var fossilCls = 'badge-fossil-tag';
    if (typeof currentUser !== 'undefined' && currentUser && typeof getFossilCollectionProgress === 'function') {
      var fProg = getFossilCollectionProgress(f.fossil_collection);
      fossilTitle += ' (' + fProg.owned + '/' + fProg.total + ')';
      if (fProg.complete) fossilCls += ' is-complete';
    }
    fossilBadgeHtml = '<span class="' + fossilCls + '" title="' +
      escapeHtml(fossilTitle) + '">🦴</span>';
  }

  var decSetBadgeHtml = "";
  var reqDecCol = (typeof getDecorationCollectionByRewardFishId === 'function')
    ? getDecorationCollectionByRewardFishId(f.id)
    : null;
  if (reqDecCol) {
    var decColName = (typeof getDecorationCollectionName === 'function')
      ? getDecorationCollectionName(reqDecCol.id)
      : ('#' + reqDecCol.id);
    var decSetTitle = t('dec_set_requirement_badge_title', { set: decColName });
    var decSetCls = 'badge-dec-set-tag';
    if (typeof currentUser !== 'undefined' && currentUser && typeof computeDecorationCollectionProgress === 'function') {
      var dProg = computeDecorationCollectionProgress(reqDecCol.id);
      decSetTitle += ' (' + dProg.ownedCount + '/' + dProg.totalCount + ')';
      if (dProg.complete) decSetCls += ' is-complete';
    }
    decSetBadgeHtml = '<span class="' + decSetCls + '" title="' +
      escapeHtml(decSetTitle) + '">🛋️</span>';
  }

  var showInlineLuckyRaftUnlock = (currentView === "all" && typeof requiresLuckyRaftUnlock === "function" && requiresLuckyRaftUnlock(f));
  var showInlineBackyardToggle = (currentView === "all" && typeof isBackyardBreedable === "function" && isBackyardBreedable(f.id));
  var luckyRaftBadgeHtml = (currentView !== "lucky_raft" && !showInlineLuckyRaftUnlock) ? renderLuckyRaftBadge(f) : "";

  var inBasket = typeof basketFishIds !== 'undefined' && basketFishIds.has(f.id);
  var basketTagHtml = inBasket
    ? '<span class="badge-basket-tag" title="' + escapeHtml(t('modal_btn_basket_yes')) + '">🪣</span>'
    : '';

  if (ctx.isClubView) {
    var unlock = getUnlockStatus(f, currentClubPoints);
    var rowClass = [];
    if (!unlock.isUnlocked) rowClass.push("row-locked");
    var catchState = getFishCatchState(f.id);
    if (catchState === "caught") rowClass.push("row-caught");
    if (catchState === "shiny") rowClass.push("row-shiny");
    if (inBasket) rowClass.push("row-in-basket");
    var areaName = rc.areaName;

    return '<tr class="' + rowClass.join(' ') + '" tabindex="0" data-fish-id="' + f.id + '" title="' + ctx.rowClickTitle + '">' +
      '<td style="color: var(--text-muted); font-weight: 600;">' + f.order + '</td>' +
      '<td style="text-align: center;">' + renderCaughtBtn(f.id) + '</td>' +
      '<td class="fish-img-cell"><div class="fish-img-box"><img src="/images/fish_' + f.id + '.webp" alt="' + safeFishName + '" class="fish-img" width="92" height="52" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';"></div></td>' +
      '<td class="loc-box">' +
      (areaName ? '<span class="loc-tag">' + escapeHtml(areaName) + '</span>' : '<span class="loc-unspecified">' + ctx.unspecText + '</span>') +
      '</td>' +
      '<td><div class="fish-name-cell-line">' + safeFishName + basketTagHtml + '</div>' + altMatchHtml + '</td>' +
      '<td>' + renderRatingBadge(f.rating) + '</td>' +
      '<td>' + renderPriceCell(f.id, ctx.priceCtx) + '</td>' +
      '<td class="baits-cell">' + (typeof renderFishBaitsCell === 'function' ? renderFishBaitsCell(f, ctx.baitFilterCtx) : f.baits.map(function (b) {
        return renderBaitTag(b);
      }).join('')) + '</td>' +
      '<td><div class="time-cell"><span class="time-badge ' + (f.is_night ? 'time-night' : '') + '">' +
      (f.is_night ? '🌙 ' : '☀️ ') + timeInfo.primary +
      (isNow ? '<span class="time-now-active">' + ctx.activeNowLabel + '</span>' : '') +
      '</span>' + (timeInfo.sub ? '<span class="time-subtext">' + timeInfo.sub + '</span>' : '') +
      dateBadgeHtml + '</div></td>' +
      '<td class="len-box"><span class="len-dim">' + f.min_l + '</span> / <strong class="len-avg">' + f.avg_l + ' cm</strong> / <span class="len-dim">' + f.max_l + ' cm</span></td>' +
      '<td><div class="' + (unlock.isUnlocked ? 'status-unlocked' : 'status-locked') + '"><span class="status-cost">' + unlock.costText + '</span><span class="status-desc">' + unlock.desc + '</span></div></td>' +
      '</tr>';
  }

  var catchState = getFishCatchState(f.id);
  var stdRowCls = [];
  if (catchState === "shiny") stdRowCls.push("row-shiny");
  else if (catchState === "caught") stdRowCls.push("row-caught");
  if (inBasket) stdRowCls.push("row-in-basket");
  if (currentView === "moray" && morayCaughtIds.has(f.id)) stdRowCls.push("row-moray-caught");
  if (currentView === "lucky_raft" && typeof currentUser !== "undefined" && currentUser && typeof requiresLuckyRaftUnlock === "function" && requiresLuckyRaftUnlock(f)) {
    if (isLuckyRaftFishUnlocked(f)) stdRowCls.push("row-lucky-raft-unlocked");
    else stdRowCls.push("row-locked");
  }
  var rowCls = stdRowCls.join(' ');
  var locLabels = rc.locLabels;
  var areaLabels = rc.areaLabels;
  var locHtml = locLabels.map(function (locName) {
    return '<span class="loc-tag">' + escapeHtml(locName) + '</span>';
  }).join('') + areaLabels.map(function (areaName) {
    return '<span class="loc-area-chip" title="' +
      escapeHtml(t('modal_area_title', { name: areaName })) + '">📍 ' +
      escapeHtml(areaName) + '</span>';
  }).join('');

  var actionCellHtml = currentView === "moray"
    ? renderMorayCaughtCell(f.id)
    : ((currentView === "lucky_raft" || showInlineLuckyRaftUnlock)
      ? renderLuckyRaftActionCell(f.id)
      : (showInlineBackyardToggle ? renderBackyardActionCell(f.id) : renderCaughtBtn(f.id)));

  return '<tr class="' + rowCls + '" tabindex="0" data-fish-id="' + f.id + '" title="' + ctx.rowClickTitle + '">' +
    '<td style="color: var(--text-muted); font-weight: 600;">' + (idx + 1) + '</td>' +
    '<td style="text-align: center;">' + actionCellHtml + '</td>' +
    '<td class="fish-img-cell"><div class="fish-img-box"><img src="/images/fish_' + f.id + '.webp" alt="' + safeFishName + '" class="fish-img" width="92" height="52" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\';"></div></td>' +
    '<td><div class="fish-name-cell-line">' + safeFishName +
    (f.is_club ? '<span class="badge-club-tag">' + ctx.clubTagText + '</span>' : '') +
    fruitBadgeHtml +
    fossilBadgeHtml +
    decSetBadgeHtml +
    luckyRaftBadgeHtml +
    basketTagHtml +
    '</div>' + altMatchHtml + '</td>' +
    '<td>' + renderRatingBadge(f.rating) + '</td>' +
    '<td>' + renderPriceCell(f.id, ctx.priceCtx) + '</td>' +
    '<td class="loc-box">' +
    (locHtml || '<span class="loc-unspecified">' + ctx.unspecText + '</span>') +
    '</td>' +
    '<td class="baits-cell">' + (typeof renderFishBaitsCell === 'function' ? renderFishBaitsCell(f, ctx.baitFilterCtx) : f.baits.map(function (b) {
      return renderBaitTag(b);
    }).join('')) + '</td>' +
    '<td><div class="time-cell"><span class="time-badge ' + (f.is_night ? 'time-night' : (timeInfo.isSibiriHourly ? 'time-sibiri' : '')) + '">' +
    (f.is_night ? '🌙 ' : (timeInfo.isSibiriHourly ? '❄️ ' : '☀️ ')) + timeInfo.primary +
    (isNow ? '<span class="time-now-active">' + ctx.activeNowLabel + '</span>' : '') +
    '</span>' + (timeInfo.sub ? '<span class="time-subtext">' + timeInfo.sub + '</span>' : '') +
    sibiriBadgeHtml + dateBadgeHtml + '</div></td>' +
    '<td class="len-box"><span class="len-dim">' + f.min_l + '</span> / <strong class="len-avg">' + f.avg_l + ' cm</strong> / <span class="len-dim">' + f.max_l + ' cm</span></td>' +
    '</tr>';
}

var _tableScrollState = {
  token: 0,
  data: [],
  offset: 0,
  ctx: null,
  observer: null,
  sentinel: null,
  rafScheduled: false
};

function bindTableDelegation(tbody) {
  if (!tbody || tbody.dataset.boundTableActions) return;
  tbody.dataset.boundTableActions = '1';

  tbody.addEventListener('click', function (ev) {
    var morayBtn = ev.target && ev.target.closest ? ev.target.closest('.moray-caught-btn[data-moray-catch-id]') : null;
    if (morayBtn) {
      ev.stopPropagation();
      toggleMorayCaughtFish(Number(morayBtn.dataset.morayCatchId));
      return;
    }
    var lrBtn = ev.target && ev.target.closest ? ev.target.closest('.lucky-raft-unlock-btn[data-lucky-raft-id]') : null;
    if (lrBtn) {
      ev.stopPropagation();
      if (typeof toggleLuckyRaftFish === 'function') {
        toggleLuckyRaftFish(Number(lrBtn.dataset.luckyRaftId));
      }
      return;
    }
    var byBtn = ev.target && ev.target.closest ? ev.target.closest('.backyard-table-btn[data-backyard-id]') : null;
    if (byBtn) {
      ev.stopPropagation();
      if (typeof toggleBackyardFish === 'function') {
        toggleBackyardFish(Number(byBtn.dataset.backyardId));
      }
      return;
    }
    var catchBtn = ev.target && ev.target.closest ? ev.target.closest('.caught-btn[data-catch-id]') : null;
    if (catchBtn) {
      ev.stopPropagation();
      cycleCaughtState(Number(catchBtn.dataset.catchId));
      return;
    }
    var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-fish-id]') : null;
    if (tr) {
      var fid = Number(tr.dataset.fishId);
      if (typeof basketPickMode !== 'undefined' && basketPickMode && typeof toggleBasketFish === 'function') {
        toggleBasketFish(fid);
        return;
      }
      openPriceModal(fid);
    }
  });

  tbody.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    if (ev.target && ev.target.closest && ev.target.closest('.caught-btn, .moray-caught-btn, .lucky-raft-unlock-btn, .backyard-table-btn')) return;
    var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-fish-id]') : null;
    if (tr && ev.target === tr) {
      ev.preventDefault();
      var fid = Number(tr.dataset.fishId);
      if (typeof basketPickMode !== 'undefined' && basketPickMode && typeof toggleBasketFish === 'function') {
        toggleBasketFish(fid);
        return;
      }
      openPriceModal(fid);
    }
  });
}

function ensureTableScrollSentinel(tbody) {
  if (_tableScrollState.sentinel && _tableScrollState.sentinel.isConnected) {
    return _tableScrollState.sentinel;
  }
  var existing = document.getElementById('tableScrollSentinel');
  if (!existing) {
    existing = document.createElement('div');
    existing.id = 'tableScrollSentinel';
    existing.setAttribute('aria-hidden', 'true');
    existing.style.width = '100%';
    existing.style.height = '1px';
    existing.style.pointerEvents = 'none';
    var tableWrap = tbody.closest ? tbody.closest('.table-container') : null;
    if (tableWrap && tableWrap.parentNode) {
      tableWrap.parentNode.insertBefore(existing, tableWrap.nextSibling);
    } else if (tbody.parentNode && tbody.parentNode.parentNode) {
      tbody.parentNode.parentNode.appendChild(existing);
    }
  }
  _tableScrollState.sentinel = existing;

  if (!_tableScrollState.observer && typeof IntersectionObserver === 'function') {
    _tableScrollState.observer = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          scheduleMoreTableRows();
          break;
        }
      }
    }, { rootMargin: '750px 0px' });
    _tableScrollState.observer.observe(existing);
  } else if (!window._tableScrollFallbackBound) {
    window._tableScrollFallbackBound = true;
    var checkScrollMore = function () {
      if (_tableScrollState.offset >= _tableScrollState.data.length) return;
      var s = _tableScrollState.sentinel;
      if (!s) return;
      var rect = s.getBoundingClientRect();
      if (rect.top <= (window.innerHeight || 800) + 750) {
        scheduleMoreTableRows();
      }
    };
    window.addEventListener('scroll', checkScrollMore, { passive: true });
    window.addEventListener('resize', checkScrollMore, { passive: true });
  }
  return existing;
}

function isSentinelNearViewport() {
  var s = _tableScrollState.sentinel;
  if (!s || s.style.display === 'none') return false;
  var rect = s.getBoundingClientRect();
  return rect.top <= (window.innerHeight || 800) + 750;
}

var _tablePatchTbody = null;

function getTablePatchTbody() {
  if (!_tablePatchTbody && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    var tbl = document.createElement('table');
    _tablePatchTbody = document.createElement('tbody');
    tbl.appendChild(_tablePatchTbody);
  }
  return _tablePatchTbody;
}

function createRowElementFromHtml(html) {
  var host = getTablePatchTbody();
  if (!host) return null;
  host.innerHTML = html;
  var tr = host.firstElementChild;
  if (tr) {
    if (tr.parentNode) tr.parentNode.removeChild(tr);
    tr._fishRowHtml = html;
  }
  return tr;
}

function patchTableRowInPlace(existingTr, html) {
  if (!existingTr) return;
  if (existingTr._fishRowHtml === html) return;
  var nextTr = createRowElementFromHtml(html);
  if (!nextTr) return;

  if (existingTr.className !== nextTr.className) {
    existingTr.className = nextTr.className;
  }
  var nextTitle = nextTr.getAttribute('title') || '';
  if ((existingTr.getAttribute('title') || '') !== nextTitle) {
    existingTr.setAttribute('title', nextTitle);
  }

  var oldCells = existingTr.children;
  var newCells = nextTr.children;
  if (oldCells && newCells && oldCells.length === newCells.length) {
    for (var c = 0; c < oldCells.length; c++) {
      var oldTd = oldCells[c];
      var newTd = newCells[c];
      if (oldTd.className !== newTd.className) {
        oldTd.className = newTd.className;
      }
      if (oldTd.classList && oldTd.classList.contains('fish-img-cell')) {
        var oldImg = oldTd.querySelector ? oldTd.querySelector('img') : null;
        var newImg = newTd.querySelector ? newTd.querySelector('img') : null;
        if (oldImg && newImg && oldImg.alt !== newImg.alt) {
          oldImg.alt = newImg.alt;
        }
        continue;
      }
      if (oldTd.innerHTML !== newTd.innerHTML) {
        oldTd.innerHTML = newTd.innerHTML;
      }
    }
  } else {
    existingTr.innerHTML = nextTr.innerHTML;
  }
  existingTr._fishRowHtml = html;
}

function refreshRenderedBaitCellsForLocation(locKey) {
  if (!locKey || typeof renderFishBaitsCell !== 'function') return;
  var tbody = document.getElementById("tableBody");
  if (!tbody || !tbody.children || !tbody.children.length) return;
  var ctx = _tableScrollState.ctx;
  if (!ctx || !ctx.baitFilterCtx) return;

  if (typeof getActiveBackyardPool === 'function') {
    ctx.baitFilterCtx.backyardPool = getActiveBackyardPool();
  }
  if (typeof getActiveLuckyRaftPool === 'function') {
    ctx.baitFilterCtx.luckyRaftPool = getActiveLuckyRaftPool();
  }
  if (typeof getActiveFossilPool === 'function') {
    ctx.baitFilterCtx.fossilPool = getActiveFossilPool();
  }
  if (typeof getActiveFactoryPool === 'function') {
    ctx.baitFilterCtx.factoryPool = getActiveFactoryPool();
  }

  for (var i = 0; i < tbody.children.length; i++) {
    var tr = tbody.children[i];
    var fid = tr && tr.dataset ? Number(tr.dataset.fishId) : NaN;
    if (!isFinite(fid) || fid <= 0) continue;
    var f = (typeof getFishById === 'function') ? getFishById(fid) : null;
    if (!f || !Array.isArray(f.locations) || f.locations.indexOf(locKey) === -1) continue;
    var td = tr.querySelector ? tr.querySelector('td.baits-cell') : null;
    if (!td) continue;
    var nextHtml = renderFishBaitsCell(f, ctx.baitFilterCtx);
    if (td.innerHTML !== nextHtml) {
      td.innerHTML = nextHtml;
      tr._fishRowHtml = '';
    }
  }
}

function appendNextTableBatch() {
  _tableScrollState.rafScheduled = false;
  var st = _tableScrollState;
  if (st.token !== _tableRenderToken) return;
  if (st.offset >= st.data.length) {
    if (st.sentinel) st.sentinel.style.display = 'none';
    return;
  }

  var tbody = document.getElementById("tableBody");
  if (!tbody) return;

  var NEXT_BATCH = 45;
  var end = Math.min(st.data.length, st.offset + NEXT_BATCH);
  var chunk = [];
  for (var j = st.offset; j < end; j++) {
    chunk.push(renderFishRowHtml(st.data[j], j, st.ctx));
  }
  var host = getTablePatchTbody();
  if (host && typeof document.createDocumentFragment === 'function' && typeof tbody.appendChild === 'function') {
    host.innerHTML = chunk.join('');
    var frag = document.createDocumentFragment();
    var cIdx = 0;
    while (host.firstElementChild) {
      var appendedTr = host.firstElementChild;
      appendedTr._fishRowHtml = chunk[cIdx++] || '';
      frag.appendChild(appendedTr);
    }
    tbody.appendChild(frag);
  } else {
    tbody.insertAdjacentHTML('beforeend', chunk.join(''));
  }
  st.offset = end;

  if (st.offset >= st.data.length) {
    if (st.sentinel) st.sentinel.style.display = 'none';
  } else if (isSentinelNearViewport()) {
    scheduleMoreTableRows();
  }
}

function scheduleMoreTableRows() {
  if (_tableScrollState.rafScheduled) return;
  if (_tableScrollState.offset >= _tableScrollState.data.length) return;
  _tableScrollState.rafScheduled = true;
  requestAnimationFrame(appendNextTableBatch);
}

function renderTableBody(data) {
  var tbody = document.getElementById("tableBody");
  if (!tbody) return;
  bindTableDelegation(tbody);
  var sentinel = ensureTableScrollSentinel(tbody);

  var total = currentView === "club"
    ? clubFishes.length
    : (currentView === "moray"
      ? allFishes.filter(function (f) { return (f.locations || []).indexOf(MORAY_LOCATION_KEY) !== -1; }).length
      : (currentView === "lucky_raft"
        ? (typeof getLuckyRaftFishes === "function" ? getLuckyRaftFishes().length : 21)
        : allFishes.length));
  var token = ++_tableRenderToken;
  _tableScrollState.token = token;
  _tableScrollState.data = data || [];
  _tableScrollState.offset = 0;
  _tableScrollState.rafScheduled = false;

  var now = new Date();
  var langKey = (window.FISHAO_I18N && window.FISHAO_I18N.currentLang) || 'cs';
  var cacheKey = langKey + '|' + userTimezone + '|' + now.getUTCFullYear() + '-' + (now.getUTCMonth() + 1) + '-' + now.getUTCDate();
  if (cacheKey !== _fishRenderCacheKey) {
    _fishRenderCacheKey = cacheKey;
    _fishRenderCache.clear();
  }

  if (data.length === 0) {
    var colCount = currentView === "club" ? 11 : 10;
    var emptyKey = (typeof filterOnlyBasket !== 'undefined' && filterOnlyBasket && typeof basketFishIds !== 'undefined' && basketFishIds.size === 0)
      ? 'basket_empty_table_state'
      : 'table_empty_state';
    tbody.innerHTML = '<tr><td colspan="' + colCount + '" class="empty-state">' + t(emptyKey) + '</td></tr>';
    if (tbody.dataset) tbody.dataset.tableViewMode = '';
    sentinel.style.display = 'none';
    document.getElementById("counter").innerText = t('counter_showing', { shown: 0, total: total });
    if (typeof updateAddFilteredToBasketButton === 'function') updateAddFilteredToBasketButton();
    if (typeof renderFishSelectionBar === 'function') renderFishSelectionBar();
    if (typeof updateScrollTopButton === 'function') updateScrollTopButton();
    return;
  }

  var searchInput = document.getElementById("search");
  var areaEl = document.getElementById("areaFilter");
  var hideLockedEl = document.getElementById("hideLockedCheckbox");
  var nowCtx = (typeof createTimeNowContext === "function") ? createTimeNowContext(now) : null;
  var todayIsoStr = (typeof getTodayISO === "function") ? getTodayISO() : "";
  var ctx = {
    isClubView: currentView === "club",
    rowClickTitle: escapeHtml(t('price_cell_detail_title')),
    activeNowLabel: t('time_active_now_short'),
    inSeasonTitle: escapeHtml(t('date_in_season_title')),
    outSeasonTitle: escapeHtml(t('date_out_of_season_title')),
    clubTagText: t('badge_club_fish'),
    unspecText: t('loc_unspecified'),
    searchQ: searchInput ? searchInput.value.trim() : "",
    nowCtx: nowCtx,
    priceCtx: {
      locale: getLocale(),
      todayISO: todayIsoStr,
      highPct: (typeof getTodayHighPricePct === "function") ? getTodayHighPricePct() : 90,
      priceMode: (typeof getPriceDisplayMode === "function") ? getPriceDisplayMode() : "known"
    },
    baitFilterCtx: {
      locFilter: (currentView === 'club')
        ? 'location_112'
        : (currentView === 'moray'
          ? MORAY_LOCATION_KEY
          : (currentView === 'lucky_raft'
            ? LUCKY_RAFT_LOCATION_KEY
            : ((typeof locationFilterValues !== 'undefined' && locationFilterValues.length === 1) ? locationFilterValues[0] : ''))),
      areaFilter: (areaEl && areaEl.value) || '',
      timeMode: filterNowActive ? 'now' : 'overlap',
      hideLocked: (currentView === 'club' && hideLockedEl && hideLockedEl.checked) || (currentView === 'all' && typeof filterOnlyClubUnlocked !== 'undefined' && filterOnlyClubUnlocked),
      backyardPool: (typeof getActiveBackyardPool === 'function') ? getActiveBackyardPool() : null,
      luckyRaftPool: (typeof getActiveLuckyRaftPool === 'function') ? getActiveLuckyRaftPool() : null,
      fossilPool: (typeof getActiveFossilPool === 'function') ? getActiveFossilPool() : null,
      factoryPool: (typeof getActiveFactoryPool === 'function') ? getActiveFactoryPool() : null,
      nowCtx: nowCtx
    }
  };

  var FIRST_BATCH = 20;
  var viewMode = ctx.isClubView ? 'club' : 'std';
  var existingRows = new Map();
  var canReconcile = Boolean(
    tbody.dataset &&
    tbody.dataset.tableViewMode === viewMode &&
    tbody.children &&
    tbody.children.length > 0 &&
    typeof tbody.insertBefore === 'function' &&
    typeof tbody.removeChild === 'function' &&
    typeof document.createElement === 'function'
  );
  if (canReconcile) {
    for (var r = 0; r < tbody.children.length; r++) {
      var rowEl = tbody.children[r];
      var rowFid = rowEl && rowEl.dataset ? Number(rowEl.dataset.fishId) : NaN;
      if (isFinite(rowFid) && rowFid > 0) {
        existingRows.set(rowFid, rowEl);
      }
    }
    if (existingRows.size === 0) canReconcile = false;
  }

  var firstEnd = Math.min(data.length, FIRST_BATCH);
  if (canReconcile) {
    var scrollY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;
    var viewportH = (typeof window !== 'undefined' && typeof window.innerHeight === 'number') ? window.innerHeight : 900;
    var scrollKeep = Math.ceil((scrollY + viewportH + 800) / 60);
    var desiredKeep = Math.min(existingRows.size, Math.max(FIRST_BATCH, scrollKeep));
    firstEnd = Math.min(data.length, Math.max(FIRST_BATCH, desiredKeep));

    var desiredIds = new Set();
    for (var k = 0; k < firstEnd; k++) {
      desiredIds.add(data[k].id);
    }

    var node = tbody.firstElementChild;
    while (node) {
      var nextNode = node.nextElementSibling;
      var nFid = node.dataset ? Number(node.dataset.fishId) : NaN;
      if (!isFinite(nFid) || !desiredIds.has(nFid)) {
        tbody.removeChild(node);
      }
      node = nextNode;
    }

    var cursor = tbody.firstElementChild;
    for (var i = 0; i < firstEnd; i++) {
      var fish = data[i];
      var rowHtml = renderFishRowHtml(fish, i, ctx);
      var tr = existingRows.get(fish.id);
      if (tr) {
        patchTableRowInPlace(tr, rowHtml);
      } else {
        tr = createRowElementFromHtml(rowHtml);
      }
      if (!tr) continue;
      if (tr === cursor) {
        cursor = cursor.nextElementSibling;
      } else {
        tbody.insertBefore(tr, cursor || null);
      }
    }
  } else {
    var firstHtml = [];
    for (var i = 0; i < firstEnd; i++) {
      firstHtml.push(renderFishRowHtml(data[i], i, ctx));
    }
    tbody.innerHTML = firstHtml.join('');
    if (tbody.dataset) tbody.dataset.tableViewMode = viewMode;
    if (tbody.children) {
      for (var s = 0; s < tbody.children.length && s < firstHtml.length; s++) {
        tbody.children[s]._fishRowHtml = firstHtml[s];
      }
    }
  }
  document.getElementById("counter").innerText = t('counter_showing', { shown: data.length, total: total });

  _tableScrollState.offset = firstEnd;
  _tableScrollState.ctx = ctx;
  if (typeof updateAddFilteredToBasketButton === 'function') updateAddFilteredToBasketButton();
  if (typeof renderFishSelectionBar === 'function') renderFishSelectionBar();
  if (typeof updateScrollTopButton === 'function') updateScrollTopButton();

  if (firstEnd >= data.length) {
    sentinel.style.display = 'none';
    return;
  }

  sentinel.style.display = 'block';
  if (isSentinelNearViewport()) {
    scheduleMoreTableRows();
  }
}

