/**
 * FISHAO - Fish Table Snapshot Generator (js/table-snapshot.js)
 * -------------------------------------------------------------
 * Floating camera button and localized PNG snapshot studio for the
 * Fishdex, Fish Market, and Club Fishes tables with row highlighting.
 */

var _tableSnapshotState = {
  view: 'all',
  lang: 'cs',
  list: [],
  startIdx: 0,
  count: 6,
  viewportStartIdx: 0,
  viewportCount: 6,
  scopeMode: 'viewport', // 'viewport' | 'single' | 'fixed'
  highlightedIds: [],
  showCaught: false,
  tzMode: 'local', // 'local' | 'utc'
  baitFilterCtx: null,
  filterSummary: null,
  dataUrl: '',
  blob: null,
  canvas: null
};

var _tableSnapshotRenderSeq = 0;
var _tableSnapshotImgCache = Object.create(null);

function tsTranslate(lang, key, params, fallback) {
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.tForLang === 'function') {
    return window.FISHAO_I18N.tForLang(lang, key, params, fallback);
  }
  return t(key, params, fallback);
}

function tsGetLocale(lang) {
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.getLocale === 'function') {
    return window.FISHAO_I18N.getLocale(lang);
  }
  return getLocale();
}

function tsGetLanguages() {
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.getLanguages === 'function') {
    return window.FISHAO_I18N.getLanguages();
  }
  return [
    { code: 'cs', label: 'Čeština', short: 'CZ', flag: '🇨🇿' },
    { code: 'en', label: 'English', short: 'EN', flag: '🇬🇧' }
  ];
}

function tsNormalizeLang(lang) {
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.normalizeLang === 'function') {
    return window.FISHAO_I18N.normalizeLang(lang);
  }
  return lang || getLang();
}

function tsSlugify(str) {
  var s = String(str || '').replace(/ł/g, 'l').replace(/Ł/g, 'l').replace(/ı/g, 'i').replace(/İ/g, 'i');
  if (s.normalize) s = s.normalize('NFD');
  return s.replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fish';
}

function tsLoadImage(src) {
  if (window.FISHAO_SNAPSHOT_UTILS) return window.FISHAO_SNAPSHOT_UTILS.loadImage(src);
  return Promise.resolve(null);
}

function tsRoundRect(ctx, x, y, w, h, r) {
  if (window.FISHAO_SNAPSHOT_UTILS) return window.FISHAO_SNAPSHOT_UTILS.roundRect(ctx, x, y, w, h, r);
}

function tsFitText(ctx, text, maxW) {
  return window.FISHAO_SNAPSHOT_UTILS ? window.FISHAO_SNAPSHOT_UTILS.fitText(ctx, text, maxW) : String(text || '');
}

function tsDrawPill(ctx, x, y, text, bgColor, borderColor, textColor, padX, height, fontSpec, radius) {
  if (window.FISHAO_SNAPSHOT_UTILS) {
    return window.FISHAO_SNAPSHOT_UTILS.drawPill(ctx, x, y, text, bgColor, borderColor, textColor, padX, height, fontSpec, radius);
  }
  return 0;
}

/**
 * Updates visibility and stacking position of the floating camera button.
 */
function updateTableSnapshotFab() {
  if (typeof document === 'undefined') return;
  var btn = document.getElementById('tableSnapshotFab');
  if (!btn) return;

  var isTable = (typeof isTableViewActive === 'function')
    ? isTableViewActive()
    : (currentView === 'all' || currentView === 'market' || currentView === 'club');
  var isModalOpen = !!(document.body && document.body.classList.contains('modal-open'));
  var hasRows = !!(typeof _tableScrollState !== 'undefined' && Array.isArray(_tableScrollState.data) && _tableScrollState.data.length > 0);

  if (!isTable || isModalOpen || !hasRows) {
    btn.style.display = 'none';
    return;
  }

  var cookieBanner = document.getElementById('cookieConsentBanner');
  var cookieVisible = !!(cookieBanner && cookieBanner.style.display !== 'none');
  var importBtn = document.getElementById('marketFloatingImportBtn');
  var importVisible = !!(importBtn && importBtn.style.display !== 'none');

  btn.classList.toggle('above-cookie', cookieVisible);
  btn.classList.toggle('above-import-fab', importVisible);
  btn.style.display = 'inline-flex';
}

/**
 * Detects which rows in the fish table are currently visible in the viewport.
 */
function getVisibleTableSlice(list) {
  var total = list.length;
  if (total === 0) return { startIdx: 0, count: 0 };

  var fallbackCount = Math.min(total, 8);
  var tbody = document.getElementById('tableBody');
  if (!tbody) return { startIdx: 0, count: fallbackCount };

  var idToIdx = new Map();
  for (var i = 0; i < total; i++) {
    idToIdx.set(Number(list[i].id), i);
  }

  var viewH = window.innerHeight || 800;
  var rows = tbody.querySelectorAll('tr[data-fish-id]');
  var visibleIndices = [];
  for (var r = 0; r < rows.length; r++) {
    var rect = rows[r].getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom > 16 && rect.top < viewH - 16) {
      var fid = Number(rows[r].dataset.fishId);
      if (idToIdx.has(fid)) {
        visibleIndices.push(idToIdx.get(fid));
      }
    }
  }

  if (visibleIndices.length > 0) {
    var start = visibleIndices[0];
    var end = visibleIndices[visibleIndices.length - 1];
    var count = Math.max(1, Math.min(15, end - start + 1));
    if (start + count > total) {
      start = Math.max(0, total - count);
    }
    return { startIdx: start, count: count };
  }

  return { startIdx: 0, count: fallbackCount };
}

function captureActiveFilterMeta() {
  var searchEl = document.getElementById('search');
  var baitEl = document.getElementById('baitFilter');
  var areaEl = document.getElementById('areaFilter');
  var timeEl = document.getElementById('timeFilter');
  var minEl = document.getElementById('minSizeInput');
  var maxEl = document.getElementById('maxSizeInput');
  var hideLockedEl = document.getElementById('hideLockedCheckbox');

  return {
    q: searchEl ? searchEl.value.trim() : '',
    locations: (typeof locationFilterValues !== 'undefined' && Array.isArray(locationFilterValues)) ? locationFilterValues.slice() : [],
    area: areaEl ? areaEl.value : '',
    bait: baitEl ? baitEl.value : '',
    ratings: (typeof ratingFilterValues !== 'undefined' && Array.isArray(ratingFilterValues)) ? ratingFilterValues.slice() : [],
    timeVal: timeEl ? timeEl.value : '',
    minSize: minEl && minEl.value !== '' ? minEl.value : '',
    maxSize: maxEl && maxEl.value !== '' ? maxEl.value : '',
    todayHighPrice: typeof filterTodayHighPrice !== 'undefined' ? !!filterTodayHighPrice : false,
    hideLocked: !!(currentView === 'club' && hideLockedEl && hideLockedEl.checked),
    onlyBasket: typeof filterOnlyBasket !== 'undefined' ? !!filterOnlyBasket : false,
    onlyClubUnlocked: (typeof filterOnlyClubUnlocked !== 'undefined' && currentView === 'all') ? !!filterOnlyClubUnlocked : false,
    onlyFossilUnlocked: (typeof filterOnlyFossilUnlocked !== 'undefined' && currentView === 'all') ? !!filterOnlyFossilUnlocked : false,
    onlyFactoryUnlocked: (typeof filterOnlyFactoryUnlocked !== 'undefined' && currentView === 'all') ? !!filterOnlyFactoryUnlocked : false,
    playerBackyardName: (typeof activePlayerBackyardFilter !== 'undefined' && activePlayerBackyardFilter && activePlayerBackyardFilter.displayName)
      ? activePlayerBackyardFilter.displayName
      : ''
  };
}

function buildLocalizedFilterSummary(meta, view, lang) {
  if (!meta) return '';
  var parts = [];
  if (meta.onlyBasket) {
    parts.push('🪣 ' + tsTranslate(lang, 'filter_btn_basket'));
  }
  if (meta.playerBackyardName) {
    parts.push('🏡 ' + meta.playerBackyardName);
  }
  if (meta.onlyClubUnlocked && view === 'all') {
    parts.push('🏆 ' + tsTranslate(lang, 'filter_btn_only_club_unlocked'));
  }
  if (meta.onlyFossilUnlocked && view === 'all') {
    parts.push(tsTranslate(lang, 'filter_note_only_fossil_unlocked'));
  }
  if (meta.q) {
    parts.push('"' + meta.q + '"');
  }
  if (view !== 'club' && meta.locations && meta.locations.length) {
    var locNames = meta.locations.slice(0, 3).map(function (lk) {
      return window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(lk, lang) : lk;
    });
    if (meta.locations.length > 3) locNames.push('+' + (meta.locations.length - 3));
    parts.push(locNames.join(', '));
  }
  if (meta.area && meta.area !== (typeof AREA_FILTER_ANY !== 'undefined' ? AREA_FILTER_ANY : '__any__')) {
    var areaName = window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(meta.area, lang) : meta.area;
    parts.push('📍 ' + areaName);
  }
  if (meta.bait) {
    var bName = window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(meta.bait, lang) : meta.bait;
    parts.push(bName);
  }
  if (meta.ratings && meta.ratings.length) {
    parts.push(meta.ratings.map(function (r) { return r + '★'; }).join('/'));
  }
  if (meta.timeVal === 'now') {
    parts.push('⚡ ' + tsTranslate(lang, 'time_active_now_short'));
  } else if (meta.timeVal === 'night') {
    parts.push('🌙');
  } else if (meta.timeVal === 'day') {
    parts.push('☀️');
  } else if (meta.timeVal === 'seasonal') {
    parts.push('📅');
  }
  if (meta.minSize || meta.maxSize) {
    var sz = (meta.minSize ? meta.minSize : '0') + '–' + (meta.maxSize ? meta.maxSize : '∞') + ' cm';
    parts.push('📏 ' + sz);
  }
  if (meta.todayHighPrice) {
    parts.push('🔥');
  }
  return parts.join('  •  ');
}

function getTableSnapshotSlice(st) {
  var list = st.list || [];
  var total = list.length;
  if (total === 0) return { startIdx: 0, endIdx: 0, rows: [], isSelectedOnly: false };

  if (st.scopeMode === 'single' && Array.isArray(st.highlightedIds) && st.highlightedIds.length > 0) {
    var hlSet = new Set(st.highlightedIds.map(Number));
    var selRows = [];
    for (var si = 0; si < total; si++) {
      if (hlSet.has(Number(list[si].id))) {
        selRows.push({ fish: list[si], index: si });
      }
    }
    if (selRows.length > 0) {
      return {
        startIdx: selRows[0].index,
        endIdx: selRows[selRows.length - 1].index,
        rows: selRows,
        isSelectedOnly: true
      };
    }
  }

  var count = Math.max(1, Math.min(total, st.count || 6));
  var start = Math.max(0, Math.min(total - count, st.startIdx || 0));
  var rows = [];
  for (var i = start; i < start + count; i++) {
    rows.push({ fish: list[i], index: i });
  }
  return { startIdx: start, endIdx: start + count - 1, rows: rows, isSelectedOnly: false };
}

function tsFormatCatchTime(rawTimes, lang, tzMode, fish) {
  if (!rawTimes || rawTimes.length === 0) {
    if (fish && typeof isSibiriOnlyFish === 'function' && isSibiriOnlyFish(fish) && typeof getSibiriThawMinuteWindow === 'function') {
      var win = getSibiriThawMinuteWindow(tzMode);
      return {
        primary: tsTranslate(lang, 'time_sibiri_hourly', { window: win.label }),
        sub: win.differsFromUtc ? '(UTC: ' + win.utcLabel + ')' : ''
      };
    }
    return { primary: tsTranslate(lang, 'time_all_day'), sub: '' };
  }
  if (tzMode === 'utc') {
    return { primary: rawTimes.join(', ') + ' UTC', sub: '' };
  }
  var converted = rawTimes.map(function (part) {
    var clean = String(part || '').trim();
    if (clean.indexOf('-') === -1) return clean;
    var parts = clean.split('-');
    var sParts = parts[0].split(':').map(Number);
    var eParts = parts[1].split(':').map(Number);
    var sLocal = (typeof utcToLocalStr === 'function')
      ? utcToLocalStr(sParts[0], sParts[1] || 0)
      : parts[0];
    var eLocal = (typeof utcToLocalStr === 'function')
      ? utcToLocalStr(eParts[0], eParts[1] || 0)
      : parts[1];
    return sLocal + ' - ' + eLocal;
  });
  return {
    primary: converted.join(', '),
    sub: '(UTC: ' + rawTimes.join(', ') + ')'
  };
}

function tsFormatCatchDate(rawDates, lang) {
  if (!rawDates || rawDates.length === 0) {
    return { text: '', isSeasonal: false, inSeason: true };
  }
  var formatted = rawDates.map(function (dStr) {
    var clean = String(dStr || '').trim();
    if (clean.indexOf('-') === -1) return clean;
    var parts = clean.split('-');
    var s = parts[0].split('.').map(Number);
    var e = parts[1].split('.').map(Number);
    if (window.FISHAO_I18N && typeof window.FISHAO_I18N.formatDayMonth === 'function') {
      return window.FISHAO_I18N.formatDayMonth(s[0], s[1], lang) + ' – ' + window.FISHAO_I18N.formatDayMonth(e[0], e[1], lang);
    }
    return s[1] + '. ' + s[0] + '. – ' + e[1] + '. ' + e[0] + '.';
  });
  return {
    text: formatted.join(', '),
    isSeasonal: true,
    inSeason: (typeof isFishInSeasonNow === 'function') ? isFishInSeasonNow(rawDates) : true
  };
}

function tsGetUnlockStatusForLang(fish, userPoints, lang) {
  if (!fish) return { isUnlocked: true, costText: '', desc: '' };
  var f = fish;
  if (!f.unlock_type && typeof clubFishes !== 'undefined' && Array.isArray(clubFishes)) {
    var cf = clubFishes.find(function (x) { return x.id === fish.id; });
    if (cf) f = Object.assign({}, fish, cf);
  }
  if (f.unlock_type === 'points' && f.points !== undefined && f.points !== null) {
    var required = f.points;
    var diff = required - (userPoints || 0);
    var isUnlocked = diff <= 0;
    return {
      isUnlocked: isUnlocked,
      costText: required + ' ' + tsTranslate(lang, 'unit_pts'),
      desc: isUnlocked ? tsTranslate(lang, 'unlock_unlocked') : tsTranslate(lang, 'unlock_needs_pts', { diff: diff })
    };
  }
  if (f.unlock_type === 'fc') {
    var isFc = typeof currentClubUnlockedFcFishIds !== 'undefined' && currentClubUnlockedFcFishIds.has(f.id);
    return {
      isUnlocked: isFc,
      costText: (f.fc || 0) + ' FC',
      desc: isFc ? tsTranslate(lang, 'unlock_club_fc_unlocked') : tsTranslate(lang, 'unlock_requires_fc')
    };
  }
  if (f.unlock_type === 'monster') {
    var isMon = typeof currentClubUnlockedMonsterIds !== 'undefined' && currentClubUnlockedMonsterIds.has(f.id);
    return {
      isUnlocked: isMon,
      costText: tsTranslate(lang, 'unlock_monster'),
      desc: isMon ? tsTranslate(lang, 'unlock_club_monster_unlocked') : tsTranslate(lang, 'unlock_club_monster')
    };
  }
  return { isUnlocked: true, costText: '', desc: '' };
}

function tsComputeBaitItems(fish, baitFilterCtx, lang) {
  if (!fish || !Array.isArray(fish.baits) || fish.baits.length === 0) return [];
  var rec = (typeof computeFishBaitRecommendations === 'function')
    ? computeFishBaitRecommendations(fish, {
        timeMode: (baitFilterCtx && baitFilterCtx.timeMode) || 'overlap',
        filterLoc: (baitFilterCtx && baitFilterCtx.locFilter) || '',
        filterArea: (baitFilterCtx && baitFilterCtx.areaFilter) || '',
        onlyUnlockedClub: !!(baitFilterCtx && baitFilterCtx.hideLocked),
        backyardPool: (baitFilterCtx && 'backyardPool' in baitFilterCtx)
          ? baitFilterCtx.backyardPool
          : ((typeof getActiveBackyardPool === 'function') ? getActiveBackyardPool() : null),
        nowCtx: (baitFilterCtx && baitFilterCtx.nowCtx) || null
      })
    : null;

  if (!rec || !rec.spots || !rec.spots.length) {
    return fish.baits.map(function (b) {
      return {
        bait: b,
        label: window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(b, lang) : b,
        compText: '',
        chanceText: '',
        isBest: false
      };
    });
  }

  var summaries = fish.baits.map(function (baitCode) {
    var bestMatch = null;
    for (var si = 0; si < rec.spots.length; si++) {
      var spot = rec.spots[si];
      for (var bi = 0; bi < spot.baits.length; bi++) {
        var bItem = spot.baits[bi];
        if (bItem.bait !== baitCode) continue;
        if (!bestMatch || compareBaitScores(bItem, bestMatch) < 0) {
          bestMatch = {
            bait: baitCode,
            sameRatingCount: bItem.sameRatingCount,
            competitorCount: bItem.competitorCount,
            commonCount: bItem.commonCount,
            competitorWeight: bItem.competitorWeight,
            rawChance: bItem.rawChance,
            chancePct: bItem.chancePct
          };
        }
      }
    }
    return bestMatch;
  }).filter(Boolean);

  if (!summaries.length) {
    return fish.baits.map(function (b) {
      return {
        bait: b,
        label: window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(b, lang) : b,
        compText: '',
        chanceText: '',
        isBest: false
      };
    });
  }

  var hasMultiple = fish.baits.length > 1;
  if (hasMultiple) summaries.sort(compareBaitScores);
  var top = summaries[0];

  return summaries.map(function (item) {
    var isBest = hasMultiple ? isBaitScoreTied(item, top) : (item.competitorCount === 0);
    return {
      bait: item.bait,
      label: window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(item.bait, lang) : item.bait,
      compText: item.competitorCount === 0 ? '0' : ('+' + item.competitorCount),
      chanceText: (isBest || !hasMultiple) ? (item.chancePct === 100 ? '100%' : ('~' + item.chancePct + '%')) : '',
      isBest: isBest
    };
  });
}

function tsMeasureBaitLines(ctx, baitItems, maxW, fontFamily) {
  var lines = [];
  var curLine = [];
  var curW = 0;
  var gapX = 5;

  for (var i = 0; i < baitItems.length; i++) {
    var item = baitItems[i];
    ctx.font = (item.isBest ? '700' : '600') + ' 11px ' + fontFamily;
    var nameW = ctx.measureText(item.label).width;
    var w = 6 + 14 + 4 + nameW + 6; // padL + icon + gap + name + padR
    if (item.compText) {
      ctx.font = '800 9.5px ' + fontFamily;
      w += 4 + ctx.measureText(item.compText).width + 8;
    }
    if (item.chanceText) {
      ctx.font = '800 9.5px ' + fontFamily;
      w += 4 + ctx.measureText(item.chanceText).width + 8;
    }
    w = Math.min(w, maxW);
    var measured = Object.assign({}, item, { width: w });

    if (curLine.length > 0 && curW + gapX + w > maxW) {
      lines.push(curLine);
      curLine = [measured];
      curW = w;
    } else {
      curLine.push(measured);
      curW += (curLine.length > 1 ? gapX : 0) + w;
    }
  }
  if (curLine.length) lines.push(curLine);
  return lines;
}

function tsMeasureLocChips(ctx, locItems, maxW, fontFamily) {
  var lines = [];
  var curLine = [];
  var curW = 0;
  var gapX = 4;

  ctx.font = '600 11px ' + fontFamily;
  for (var i = 0; i < locItems.length; i++) {
    var item = locItems[i];
    var text = item.isArea ? ('📍 ' + item.label) : item.label;
    var fitted = tsFitText(ctx, text, maxW - 14);
    var w = Math.min(maxW, ctx.measureText(fitted).width + 14);
    var chip = { text: fitted, isArea: item.isArea, width: w };

    if (curLine.length > 0 && curW + gapX + w > maxW) {
      lines.push(curLine);
      curLine = [chip];
      curW = w;
    } else {
      curLine.push(chip);
      curW += (curLine.length > 1 ? gapX : 0) + w;
    }
  }
  if (curLine.length) lines.push(curLine);
  return lines;
}

function tsGetPriceInfo(fid, lang, todayISO, highPct, optPriceMode) {
  var list = (typeof getNormalizedFishPrices === 'function')
    ? getNormalizedFishPrices(fid)
    : (typeof normalizePriceEntries === 'function' ? normalizePriceEntries(getFishPrices(fid)) : []);
  var locale = tsGetLocale(lang);
  var priceMode = optPriceMode || ((typeof getPriceDisplayMode === 'function') ? getPriceDisplayMode() : 'known');
  var est = (typeof getEstimatedPrice === 'function') ? getEstimatedPrice(fid) : null;
  var estStr = est ? (est.min.toLocaleString(locale) + '–' + est.max.toLocaleString(locale) + ' FB') : '';

  if (priceMode === 'estimated' && est) {
    var todayEstEntries = (list && todayISO) ? list.filter(function (x) { return x.date === todayISO; }) : [];
    var estCountText = (list && list.length > 0) ? (list.length + 'x') : '';
    if (todayEstEntries.length > 0) {
      var tEstPrices = todayEstEntries.map(function (x) { return x.price; });
      var minTEst = Math.min.apply(null, tEstPrices);
      var maxTEst = Math.max.apply(null, tEstPrices);
      var tEstStr = (minTEst === maxTEst) ? minTEst.toLocaleString(locale) : (minTEst.toLocaleString(locale) + '–' + maxTEst.toLocaleString(locale));
      var isHighEst = (typeof isTodayPriceHigh === 'function')
        ? isTodayPriceHigh(maxTEst, list, fid, highPct || 90, 'estimated')
        : !!(est.max > 0 && maxTEst >= est.max * ((highPct || 90) / 100));
      return { primary: tEstStr, unit: 'FB', countText: estCountText, isToday: true, isHigh: isHighEst, isEstPrimary: false, estStr: estStr, isEstSub: true };
    }
    var estPrimary = est.min.toLocaleString(locale) + '–' + est.max.toLocaleString(locale);
    return { primary: estPrimary, unit: 'FB', countText: estCountText, isToday: false, isHigh: false, isEstPrimary: true, estStr: '', isEstSub: false };
  }

  if (!list || list.length === 0) {
    return { primary: '—', unit: '', countText: '', isToday: false, isHigh: false, isEstPrimary: false, estStr: estStr, isEstSub: true };
  }

  var pricesNum = list.map(function (x) { return x.price; });
  var minP = Math.min.apply(null, pricesNum);
  var maxP = Math.max.apply(null, pricesNum);
  var knownRangeStr = (minP === maxP)
    ? (minP.toLocaleString(locale) + ' FB')
    : (minP.toLocaleString(locale) + '–' + maxP.toLocaleString(locale) + ' FB');

  var todayEntries = todayISO ? list.filter(function (x) { return x.date === todayISO; }) : [];
  var countText = list.length + 'x';
  if (todayEntries.length > 0) {
    var tPrices = todayEntries.map(function (x) { return x.price; });
    var minT = Math.min.apply(null, tPrices);
    var maxT = Math.max.apply(null, tPrices);
    var tStr = (minT === maxT) ? minT.toLocaleString(locale) : (minT.toLocaleString(locale) + '–' + maxT.toLocaleString(locale));
    var isHigh = (typeof isTodayPriceHigh === 'function')
      ? isTodayPriceHigh(maxT, list, fid, highPct || 90, 'known')
      : !!(maxP > 0 && maxT >= maxP * ((highPct || 90) / 100));
    return { primary: tStr, unit: 'FB', countText: countText, isToday: true, isHigh: isHigh, isEstPrimary: false, estStr: knownRangeStr, isEstSub: false };
  }

  var rangeStr = (minP === maxP)
    ? minP.toLocaleString(locale)
    : (minP.toLocaleString(locale) + '–' + maxP.toLocaleString(locale));
  return { primary: rangeStr, unit: 'FB', countText: countText, isToday: false, isHigh: false, isEstPrimary: false, estStr: '', isEstSub: false };
}

/**
 * Renders the Fish Table Snapshot onto a high-DPI HTML5 Canvas.
 */
async function renderFishTableSnapshotCanvas(st) {
  var lang = tsNormalizeLang(st.lang || getLang());
  var locale = tsGetLocale(lang);
  var tr = function (key, params, fallback) { return tsTranslate(lang, key, params, fallback); };
  var view = st.view || 'all';
  var isClub = view === 'club';
  var showCaught = !!(st.showCaught && typeof currentUser !== 'undefined' && currentUser);
  var tzMode = st.tzMode === 'utc' ? 'utc' : 'local';

  var slice = getTableSnapshotSlice(st);
  var rows = slice.rows;
  var highlightSet = new Set((st.highlightedIds || []).map(Number));
  var hasHighlights = false;
  for (var hi = 0; hi < rows.length; hi++) {
    if (highlightSet.has(Number(rows[hi].fish.id))) {
      hasHighlights = true;
      break;
    }
  }

  // Preload all fish sprites and bait icons for the captured rows
  var imgUrls = new Set();
  rows.forEach(function (entry) {
    imgUrls.add('/images/fish_' + entry.fish.id + '.webp');
    (entry.fish.baits || []).forEach(function (b) {
      imgUrls.add('/images/bait_' + b + '.webp');
    });
  });
  var imgPromises = [];
  imgUrls.forEach(function (u) { imgPromises.push(tsLoadImage(u)); });
  await Promise.all(imgPromises);

  var W = isClub ? 1480 : 1380;
  var PAD = 28;
  var TABLE_W = W - PAD * 2;
  var Y_HDR = 24;
  var HDR_H = 68;
  var Y_TABLE = Y_HDR + HDR_H + 8;
  var TH_H = 44;
  var FOOT_H = 42;
  var fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var priceMode = (typeof getPriceDisplayMode === 'function') ? getPriceDisplayMode() : 'known';
  var isEstPriceMode = (priceMode === 'estimated');
  var isMarketSunday = (typeof isMarketClosedToday === 'function') ? isMarketClosedToday() : false;

  // Column definitions (verified exact sums against TABLE_W: 1324 non-club, 1424 club)
  var cols = [];
  var cx = PAD;
  function addCol(key, w, label, align) {
    cols.push({ key: key, x: cx, w: w, label: label, align: align || 'left' });
    cx += w;
  }

  var caughtW = showCaught ? 42 : 0;
  addCol('idx', isClub ? 50 : 52, '#', 'left');
  if (showCaught) addCol('caught', caughtW, '✓', 'center');
  addCol('img', isClub ? 98 : 100, tr('col_appearance'), 'left');

  if (isClub) {
    addCol('loc', showCaught ? 124 : 132, tr('col_area'), 'left');
    addCol('name', showCaught ? 180 : 192, tr('col_fish'), 'left');
    addCol('rating', 112, tr('col_rarity'), 'left');
    addCol('price', 130, tr('col_price'), 'left');
    addCol('baits', showCaught ? 214 : 230, tr('col_baits'), 'left');
    addCol('time', showCaught ? 170 : 176, tr('col_time'), 'left');
    addCol('size', 146, tr('col_size'), 'left');
    addCol('unlock', TABLE_W - (cx - PAD), tr('col_unlock'), 'left');
  } else {
    addCol('name', showCaught ? 184 : 196, tr('col_fish'), 'left');
    addCol('rating', 112, tr('col_rarity'), 'left');
    addCol('price', 134, tr('col_price'), 'left');
    addCol('loc', showCaught ? 154 : 164, tr('col_loc'), 'left');
    addCol('baits', showCaught ? 220 : 236, tr('col_baits'), 'left');
    addCol('time', showCaught ? 176 : 180, tr('col_time'), 'left');
    addCol('size', TABLE_W - (cx - PAD), tr('col_size'), 'left');
  }

  var colByKey = {};
  cols.forEach(function (c) { colByKey[c.key] = c; });

  // Measure row heights using an offscreen context
  var measureCanvas = document.createElement('canvas');
  var mCtx = measureCanvas.getContext('2d');
  var nowCtx = (typeof createTimeNowContext === 'function') ? createTimeNowContext() : null;
  var todayISO = (typeof getTodayISO === 'function') ? getTodayISO() : '';
  var highPct = (typeof getTodayHighPricePct === 'function') ? getTodayHighPricePct() : 90;

  var preparedRows = rows.map(function (entry) {
    var f = entry.fish;
    var fishName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, lang) : f.name;
    var isHl = highlightSet.has(Number(f.id));
    var activeSnapLoc = (st && st.baitFilterCtx) ? st.baitFilterCtx.locFilter : '';
    var isNow = (typeof isFishCatchableNow === 'function')
      ? isFishCatchableNow(f, nowCtx, activeSnapLoc)
      : ((typeof isFishActiveNow === 'function') ? isFishActiveNow(f.raw_times, f.raw_dates, nowCtx) : false);
    var timeInfo = tsFormatCatchTime(f.raw_times, lang, tzMode, f);
    var dateInfo = tsFormatCatchDate(f.raw_dates, lang);
    var priceInfo = tsGetPriceInfo(f.id, lang, todayISO, highPct, priceMode);
    var baitItems = tsComputeBaitItems(f, st.baitFilterCtx, lang);
    var baitLines = tsMeasureBaitLines(mCtx, baitItems, colByKey.baits.w - 16, fontFamily);

    var locItems = [];
    if (isClub) {
      (f.places || []).forEach(function (pk) {
        locItems.push({ label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(pk, lang) : pk, isArea: false });
      });
    } else {
      (f.locations || []).forEach(function (lk) {
        locItems.push({ label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(lk, lang) : lk, isArea: false });
      });
      (f.places || []).forEach(function (pk) {
        locItems.push({ label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(pk, lang) : pk, isArea: true });
      });
    }
    var locLines = tsMeasureLocChips(mCtx, locItems, colByKey.loc.w - 14, fontFamily);
    var unlockInfo = isClub ? tsGetUnlockStatusForLang(f, typeof currentClubPoints !== 'undefined' ? currentClubPoints : 0, lang) : null;

    var baitsH = baitLines.length * 24 + Math.max(0, baitLines.length - 1) * 4 + 18;
    var locsH = locLines.length * 22 + Math.max(0, locLines.length - 1) * 4 + 18;
    var timeLinesCount = 1 + (timeInfo.sub ? 1 : 0) + (dateInfo.isSeasonal ? 1 : 0);
    var timeH = timeLinesCount * 20 + 18;
    var rowH = Math.max(66, baitsH, locsH, timeH);

    return {
      fish: f,
      index: entry.index,
      fishName: fishName,
      isHighlighted: isHl,
      isNow: isNow,
      timeInfo: timeInfo,
      dateInfo: dateInfo,
      priceInfo: priceInfo,
      baitLines: baitLines,
      locLines: locLines,
      unlockInfo: unlockInfo,
      rowH: rowH
    };
  });

  var rowsTotalH = preparedRows.reduce(function (acc, r) { return acc + r.rowH; }, 0);
  var TABLE_H = TH_H + rowsTotalH;
  var H = Y_TABLE + TABLE_H + FOOT_H;

  var dpr = 2;
  var canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  var ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Background (flat AB1 maritime canvas)
  ctx.fillStyle = '#0f151f';
  ctx.fillRect(0, 0, W, H);

  // Top accent stripe
  var accentColor = view === 'market' ? '#46b881' : (isClub ? '#dfa84c' : (view === 'lucky_raft' ? '#38b2ac' : '#45a0f0'));
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, W, 3);

  // Header left: view title + highlighted fish pill / subtitle
  var titleStr;
  if (view === 'moray') {
    titleStr = '🏆 FISHAO ' + tr('nav_moray');
  } else if (view === 'lucky_raft') {
    titleStr = '🛶 FISHAO ' + tr('nav_lucky_raft');
  } else {
    var titleKey = view === 'market' ? 'table_snapshot_title_market' : (isClub ? 'table_snapshot_title_club' : 'table_snapshot_title_all');
    titleStr = tr(titleKey);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#eef1f5';
  ctx.font = '700 22px ' + fontFamily;
  ctx.fillText(titleStr, PAD, Y_HDR + 25);

  // Subtitle: row range + filter summary
  var totalFiltered = (st.list || []).length;
  var rangeStr = (slice.isSelectedOnly && rows.length > 1)
    ? tr('table_snapshot_subtitle_selected', { count: rows.length, total: totalFiltered })
    : ((rows.length === 1)
        ? tr('table_snapshot_subtitle_single', { num: rows[0].index + 1, total: totalFiltered })
        : tr('table_snapshot_subtitle_range', { from: slice.startIdx + 1, to: slice.endIdx + 1, total: totalFiltered }));
  var filterStr = buildLocalizedFilterSummary(st.filterSummary, view, lang);
  var subLine = filterStr ? (rangeStr + '  •  ' + filterStr) : rangeStr;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#828e9e';
  ctx.font = '600 12.5px ' + fontFamily;
  ctx.fillText(tsFitText(ctx, subLine, W - PAD * 2 - 270), PAD, Y_HDR + 49);

  // Header right: site branding + date + TZ
  ctx.textAlign = 'right';
  ctx.fillStyle = '#45a0f0';
  ctx.font = '700 13.5px ' + fontFamily;
  ctx.fillText('FISHAO Tracker • fishao-tracker.cz', W - PAD, Y_HDR + 23);
  ctx.fillStyle = '#828e9e';
  ctx.font = '600 11.5px ' + fontFamily;
  var dateLabel = '';
  try { dateLabel = new Date().toLocaleDateString(locale); } catch (e) { }
  var tzBadgeText = tzMode === 'utc'
    ? 'UTC'
    : ((typeof detectedCityRaw !== 'undefined' && detectedCityRaw)
        ? (window.FISHAO_I18N && typeof window.FISHAO_I18N.getCityName === 'function' ? window.FISHAO_I18N.getCityName(detectedCityRaw, lang) : detectedCityRaw)
        : tr('tz_local_city_default'));
  ctx.fillText(dateLabel + (tzBadgeText ? ('  •  ' + tzBadgeText) : ''), W - PAD, Y_HDR + 46);
  ctx.textAlign = 'left';

  // Table Container
  tsRoundRect(ctx, PAD, Y_TABLE, TABLE_W, TABLE_H, 10);
  ctx.fillStyle = '#151d2a';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  tsRoundRect(ctx, PAD, Y_TABLE, TABLE_W, TABLE_H, 10);
  ctx.clip();

  // Table Header Bar
  ctx.fillStyle = '#121925';
  ctx.fillRect(PAD, Y_TABLE, TABLE_W, TH_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, Y_TABLE + TH_H);
  ctx.lineTo(PAD + TABLE_W, Y_TABLE + TH_H);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#828e9e';
  ctx.font = '700 10.5px ' + fontFamily;
  for (var hci = 0; hci < cols.length; hci++) {
    var hc = cols[hci];
    if (hc.key === 'price') {
      var priceHeaderRaw = String(hc.label || '').toUpperCase() + (isMarketSunday ? ' 🔒' : '');
      ctx.font = '700 10px ' + fontFamily;
      ctx.fillStyle = '#828e9e';
      ctx.textAlign = 'left';
      ctx.fillText(tsFitText(ctx, priceHeaderRaw, hc.w - 14), hc.x + 10, Y_TABLE + 13);

      var modeBadgeText = tr(isEstPriceMode ? 'col_price_mode_est' : 'col_price_mode_known');
      tsDrawPill(
        ctx,
        hc.x + 10,
        Y_TABLE + 22,
        tsFitText(ctx, modeBadgeText, hc.w - 26),
        isEstPriceMode ? 'rgba(223, 168, 76, 0.14)' : 'rgba(69, 160, 240, 0.14)',
        isEstPriceMode ? 'rgba(223, 168, 76, 0.36)' : 'rgba(69, 160, 240, 0.38)',
        isEstPriceMode ? '#f0c97e' : '#80c2fa',
        6,
        16,
        '700 9.5px ' + fontFamily,
        4
      );
      ctx.fillStyle = '#828e9e';
      ctx.font = '700 10.5px ' + fontFamily;
      continue;
    }
    var hText = tsFitText(ctx, String(hc.label || '').toUpperCase(), hc.w - 14);
    if (hc.align === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(hText, hc.x + hc.w / 2, Y_TABLE + TH_H / 2 + 0.5);
      ctx.textAlign = 'left';
    } else {
      ctx.fillText(hText, hc.x + 12, Y_TABLE + TH_H / 2 + 0.5);
    }
  }

  // Rating tier styles
  var ratingStyles = {
    1: { bg: 'rgba(148, 163, 184, 0.12)', border: 'rgba(148, 163, 184, 0.28)', numBg: 'rgba(0,0,0,0.4)', num: '#cbd5e1', star: '#cbd5e1' },
    2: { bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.36)', numBg: 'rgba(0,0,0,0.4)', num: '#6ee7b7', star: '#34d399' },
    3: { bg: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.36)', numBg: 'rgba(0,0,0,0.4)', num: '#7dd3fc', star: '#38bdf8' },
    4: { bg: 'rgba(168, 85, 247, 0.16)', border: 'rgba(168, 85, 247, 0.45)', numBg: 'rgba(0,0,0,0.42)', num: '#e9d5ff', star: '#c084fc' },
    5: { bg: 'rgba(245, 158, 11, 0.2)', border: 'rgba(251, 191, 36, 0.58)', numBg: 'rgba(245, 158, 11, 0.35)', num: '#fef08a', star: '#fbbf24' }
  };

  // Draw Rows
  var curY = Y_TABLE + TH_H;
  for (var ri = 0; ri < preparedRows.length; ri++) {
    var r = preparedRows[ri];
    var f = r.fish;
    var ry = curY;
    var rh = r.rowH;
    var midY = ry + rh / 2;
    var isHl = r.isHighlighted;
    var isDimmed = hasHighlights && !isHl && preparedRows.length > 1;

    // Row background (flat AB1)
    if (isHl) {
      ctx.fillStyle = 'rgba(223, 168, 76, 0.14)';
      ctx.fillRect(PAD, ry, TABLE_W, rh);
    } else if (ri % 2 === 1) {
      ctx.fillStyle = '#182130';
      ctx.fillRect(PAD, ry, TABLE_W, rh);
    } else {
      ctx.fillStyle = '#151d2a';
      ctx.fillRect(PAD, ry, TABLE_W, rh);
    }

    // Row divider
    if (ri < preparedRows.length - 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, ry + rh);
      ctx.lineTo(PAD + TABLE_W, ry + rh);
      ctx.stroke();
    }

    ctx.save();
    if (isDimmed) {
      ctx.globalAlpha = 0.52;
    }

    // Col: Index (#)
    var cIdx = colByKey.idx;
    ctx.textBaseline = 'middle';
    if (isHl) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 13px ' + fontFamily;
      ctx.fillText('★ ' + (isClub ? (f.order || (r.index + 1)) : (r.index + 1)), cIdx.x + 10, midY);
    } else {
      ctx.fillStyle = '#8492a6';
      ctx.font = '600 12.5px ' + fontFamily;
      ctx.fillText(String(isClub ? (f.order || (r.index + 1)) : (r.index + 1)), cIdx.x + 14, midY);
    }

    // Col: Caught (optional)
    if (showCaught && colByKey.caught) {
      var cCaught = colByKey.caught;
      var catchState = (typeof getFishCatchState === 'function') ? getFishCatchState(f.id) : 'none';
      var ccx = cCaught.x + cCaught.w / 2;
      ctx.beginPath();
      ctx.arc(ccx, midY, 12, 0, Math.PI * 2);
      if (catchState === 'caught') {
        ctx.fillStyle = '#059669';
        ctx.fill();
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 13px ' + fontFamily;
        ctx.textAlign = 'center';
        ctx.fillText('✓', ccx, midY + 0.5);
        ctx.textAlign = 'left';
      } else if (catchState === 'shiny') {
        ctx.fillStyle = '#d97706';
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 11px ' + fontFamily;
        ctx.textAlign = 'center';
        ctx.fillText('✨', ccx, midY + 0.5);
        ctx.textAlign = 'left';
      } else {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = '#4b5563';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
      if (!isHl && (catchState === 'caught' || catchState === 'shiny')) {
        ctx.fillStyle = catchState === 'shiny' ? '#fbbf24' : '#10b981';
        ctx.fillRect(PAD, ry, 3, rh);
      }
    }

    // Col: Fish Sprite Image
    var cImg = colByKey.img;
    var fishImg = _tableSnapshotImgCache['/images/fish_' + f.id + '.webp'];
    if (isHl) {
      var glowGrad = ctx.createRadialGradient(cImg.x + cImg.w / 2, midY, 4, cImg.x + cImg.w / 2, midY, 44);
      glowGrad.addColorStop(0, 'rgba(251, 191, 36, 0.25)');
      glowGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(cImg.x + cImg.w / 2, midY, 44, 0, Math.PI * 2);
      ctx.fill();
    }
    if (fishImg && fishImg.naturalWidth > 0 && fishImg.naturalHeight > 0) {
      var boxW = 86;
      var boxH = 48;
      var scale = Math.min(boxW / fishImg.naturalWidth, boxH / fishImg.naturalHeight);
      var dw = fishImg.naturalWidth * scale;
      var dh = fishImg.naturalHeight * scale;
      var dx = cImg.x + (cImg.w - dw) / 2;
      var dy = midY - dh / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.drawImage(fishImg, dx, dy, dw, dh);
      ctx.restore();
    }

    // Col: Fish Name + small tags
    var cName = colByKey.name;
    var nameMaxW = cName.w - 18;
    var isLrUnlockable = (typeof requiresLuckyRaftUnlock === 'function') ? requiresLuckyRaftUnlock(f) : false;
    var hasExtraTags = (!isClub && f.is_club) || (Array.isArray(f.fruit_recipe) && f.fruit_recipe.length) || !!f.fossil_collection || (view !== 'lucky_raft' && isLrUnlockable);
    ctx.font = (isHl ? '800 14.5px ' : '700 14px ') + fontFamily;
    ctx.fillStyle = isHl ? '#fef3c7' : '#ffffff';
    ctx.textBaseline = 'middle';
    if (hasExtraTags) {
      ctx.fillText(tsFitText(ctx, r.fishName, nameMaxW), cName.x + 10, midY - 9);
      var tagX = cName.x + 10;
      if (!isClub && f.is_club) {
        tagX += tsDrawPill(ctx, tagX, midY + 4, tr('badge_club_fish'), 'rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0.38)', '#fbbf24', 5, 17, '700 9.5px ' + fontFamily, 4) + 4;
      }
      if (Array.isArray(f.fruit_recipe) && f.fruit_recipe.length) {
        tagX += tsDrawPill(ctx, tagX, midY + 4, '🍹', 'rgba(251, 146, 60, 0.15)', 'rgba(251, 146, 60, 0.42)', '#fed7aa', 5, 17, '700 10px ' + fontFamily, 4) + 4;
      }
      if (f.fossil_collection) {
        tagX += tsDrawPill(ctx, tagX, midY + 4, '🦴', 'rgba(168, 162, 158, 0.15)', 'rgba(168, 162, 158, 0.42)', '#e7e5e4', 5, 17, '700 10px ' + fontFamily, 4) + 4;
      }
      if (view !== 'lucky_raft' && isLrUnlockable) {
        tsDrawPill(ctx, tagX, midY + 4, '🎡', 'rgba(20, 184, 166, 0.15)', 'rgba(45, 212, 191, 0.42)', '#5eead4', 5, 17, '700 10px ' + fontFamily, 4);
      }
    } else {
      ctx.fillText(tsFitText(ctx, r.fishName, nameMaxW), cName.x + 10, midY);
    }

    // Col: Rating Badge
    var cRat = colByKey.rating;
    var rNum = Math.max(1, Math.min(5, parseInt(f.rating, 10) || 1));
    var rSt = ratingStyles[rNum] || ratingStyles[1];
    var rBoxX = cRat.x + 8;
    var rBoxY = midY - 12;
    var rBoxW = 94;
    var rBoxH = 24;
    tsRoundRect(ctx, rBoxX, rBoxY, rBoxW, rBoxH, 6);
    ctx.fillStyle = rSt.bg;
    ctx.fill();
    ctx.strokeStyle = rSt.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Inner num pill
    tsRoundRect(ctx, rBoxX + 4, rBoxY + 4, 24, 16, 4);
    ctx.fillStyle = rSt.numBg;
    ctx.fill();
    ctx.fillStyle = rSt.num;
    ctx.font = '800 10.5px ' + fontFamily;
    ctx.textAlign = 'center';
    ctx.fillText(rNum + '★', rBoxX + 16, midY + 0.5);
    ctx.textAlign = 'left';

    // 5 stars track
    var starX = rBoxX + 33;
    ctx.font = '700 11px ' + fontFamily;
    for (var stIdx = 0; stIdx < 5; stIdx++) {
      ctx.fillStyle = stIdx < rNum ? rSt.star : 'rgba(255, 255, 255, 0.16)';
      ctx.fillText('★', starX + stIdx * 11.2, midY + 0.5);
    }

    // Col: Price
    var cPrice = colByKey.price;
    var pi = r.priceInfo;
    var hasEst = !!pi.estStr;
    var pTopY = hasEst ? (midY - 8) : midY;
    var px = cPrice.x + 10;
    ctx.textBaseline = 'middle';
    ctx.font = '800 13.5px ' + fontFamily;
    ctx.fillStyle = pi.isToday
      ? (pi.isHigh ? '#6ee7b7' : '#34d399')
      : (pi.isEstPrimary ? 'rgba(251, 191, 36, 0.92)' : (pi.primary === '—' ? '#64748b' : '#e2e8f0'));
    ctx.fillText(pi.primary, px, pTopY);
    px += ctx.measureText(pi.primary).width + 3;
    if (pi.unit) {
      ctx.font = '700 10px ' + fontFamily;
      ctx.fillStyle = '#64748b';
      ctx.fillText(pi.unit, px, pTopY + 1);
      px += ctx.measureText(pi.unit).width + 4;
    }
    if (pi.countText) {
      tsDrawPill(ctx, px, pTopY - 8, pi.countText, 'rgba(255, 255, 255, 0.07)', null, '#94a3b8', 4, 15, '700 9px ' + fontFamily, 3);
    }
    if (hasEst) {
      ctx.font = '700 11px ' + fontFamily;
      ctx.fillStyle = pi.isEstSub ? 'rgba(251, 191, 36, 0.88)' : '#94a3b8';
      ctx.fillText(tsFitText(ctx, pi.estStr, cPrice.w - 16), cPrice.x + 10, midY + 10);
    }

    // Col: Locations / Areas
    var cLoc = colByKey.loc;
    if (r.locLines.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '600 11.5px ' + fontFamily;
      ctx.fillText(tr('loc_unspecified'), cLoc.x + 10, midY);
    } else {
      var locBlockH = r.locLines.length * 22 + Math.max(0, r.locLines.length - 1) * 4;
      var locStartY = midY - locBlockH / 2;
      for (var li = 0; li < r.locLines.length; li++) {
        var lx = cLoc.x + 8;
        var ly = locStartY + li * 26;
        for (var lj = 0; lj < r.locLines[li].length; lj++) {
          var lChip = r.locLines[li][lj];
          if (lChip.isArea) {
            tsDrawPill(ctx, lx, ly, lChip.text, 'rgba(69, 160, 240, 0.14)', 'rgba(69, 160, 240, 0.38)', '#80c2fa', 7, 21, '600 11px ' + fontFamily, 5);
          } else {
            tsDrawPill(ctx, lx, ly, lChip.text, '#0c111a', 'rgba(255, 255, 255, 0.11)', '#b6c0ce', 7, 21, '600 11px ' + fontFamily, 5);
          }
          lx += lChip.width + 4;
        }
      }
    }

    // Col: Baits (with icons + best highlight + competition + chance %)
    var cBait = colByKey.baits;
    var baitBlockH = r.baitLines.length * 24 + Math.max(0, r.baitLines.length - 1) * 4;
    var baitStartY = midY - baitBlockH / 2;
    for (var bli = 0; bli < r.baitLines.length; bli++) {
      var bx = cBait.x + 8;
      var by = baitStartY + bli * 28;
      for (var bji = 0; bji < r.baitLines[bli].length; bji++) {
        var bItem = r.baitLines[bli][bji];
        var bw = bItem.width;
        var bh = 23;
        tsRoundRect(ctx, bx, by, bw, bh, 5);
        if (bItem.isBest) {
          ctx.fillStyle = 'rgba(70, 184, 129, 0.18)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(70, 184, 129, 0.52)';
        } else {
          ctx.fillStyle = '#1d2738';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
        }
        ctx.lineWidth = 1;
        ctx.stroke();

        var bCurX = bx + 6;
        var bMidY = by + bh / 2;
        var bImg = _tableSnapshotImgCache['/images/bait_' + bItem.bait + '.webp'];
        if (bImg && bImg.naturalWidth > 0) {
          ctx.drawImage(bImg, bCurX, bMidY - 7, 14, 14);
        }
        bCurX += 18;

        ctx.font = (bItem.isBest ? '700' : '600') + ' 11px ' + fontFamily;
        ctx.fillStyle = bItem.isBest ? '#ecfdf5' : '#cbd5e1';
        ctx.textBaseline = 'middle';
        ctx.fillText(bItem.label, bCurX, bMidY + 0.5);
        bCurX += ctx.measureText(bItem.label).width + 4;

        if (bItem.compText) {
          var cw = tsDrawPill(
            ctx,
            bCurX,
            bMidY - 7.5,
            bItem.compText,
            bItem.isBest ? 'rgba(16, 185, 129, 0.28)' : 'rgba(255, 255, 255, 0.07)',
            null,
            bItem.isBest ? '#6ee7b7' : '#94a3b8',
            4,
            15,
            '800 9.5px ' + fontFamily,
            3
          );
          bCurX += cw + 3;
        }
        if (bItem.chanceText) {
          tsDrawPill(
            ctx,
            bCurX,
            bMidY - 7.5,
            bItem.chanceText,
            'rgba(56, 189, 248, 0.22)',
            'rgba(56, 189, 248, 0.38)',
            '#7dd3fc',
            4,
            15,
            '800 9.5px ' + fontFamily,
            3
          );
        }

        bx += bw + 5;
      }
    }

    // Col: Time + Biting Now + Seasonal
    var cTime = colByKey.time;
    var tLines = [];
    tLines.push({ kind: 'primary', text: (f.is_night ? '🌙 ' : '☀️ ') + r.timeInfo.primary, isNight: !!f.is_night, isNow: r.isNow });
    if (r.timeInfo.sub) {
      tLines.push({ kind: 'sub', text: r.timeInfo.sub });
    }
    if (r.dateInfo.isSeasonal) {
      tLines.push({ kind: 'date', text: '📅 ' + r.dateInfo.text, inSeason: r.dateInfo.inSeason });
    }
    var tBlockH = tLines.length * 19;
    var tStartY = midY - tBlockH / 2 + 9.5;
    for (var ti = 0; ti < tLines.length; ti++) {
      var tl = tLines[ti];
      var ty = tStartY + ti * 19;
      if (tl.kind === 'primary') {
        var nowLabel = tl.isNow ? tr('time_active_now_short') : '';
        var nowPillW = 0;
        if (nowLabel) {
          ctx.font = '900 8.5px ' + fontFamily;
          nowPillW = ctx.measureText(nowLabel).width + 14;
        }
        ctx.font = '600 11.5px ' + fontFamily;
        ctx.fillStyle = tl.isNight ? '#a5b4fc' : '#e2e8f0';
        var pTxt = tsFitText(ctx, tl.text, cTime.w - 18 - nowPillW);
        ctx.fillText(pTxt, cTime.x + 8, ty);
        if (nowLabel) {
          var pTw = ctx.measureText(pTxt).width;
          tsDrawPill(ctx, cTime.x + 8 + pTw + 5, ty - 7.5, nowLabel, '#34d399', null, '#022c22', 5, 15, '900 8.5px ' + fontFamily, 999);
        }
      } else if (tl.kind === 'sub') {
        ctx.font = '500 10.5px ' + fontFamily;
        ctx.fillStyle = '#8492a6';
        ctx.fillText(tsFitText(ctx, tl.text, cTime.w - 16), cTime.x + 8, ty);
      } else if (tl.kind === 'date') {
        tsDrawPill(
          ctx,
          cTime.x + 8,
          ty - 8,
          tsFitText(ctx, tl.text, cTime.w - 22),
          tl.inSeason ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.14)',
          tl.inSeason ? 'rgba(16, 185, 129, 0.38)' : 'rgba(239, 68, 68, 0.35)',
          tl.inSeason ? '#6ee7b7' : '#fca5a5',
          5,
          16,
          '700 10px ' + fontFamily,
          4
        );
      }
    }

    // Col: Size (min / avg cm / max cm)
    var cSize = colByKey.size;
    var sx = cSize.x + 10;
    var maxSizeW = cSize.w - 16;
    ctx.textBaseline = 'middle';
    var sMin = String(f.min_l) + ' / ';
    var sAvg = String(f.avg_l) + ' cm';
    var sMax = ' / ' + String(f.max_l) + ' cm';
    ctx.font = '500 11.5px ' + fontFamily;
    var wMin = ctx.measureText(sMin).width;
    var wMax = ctx.measureText(sMax).width;
    ctx.font = '800 12.5px ' + fontFamily;
    var wAvg = ctx.measureText(sAvg).width;
    var compactSize = (wMin + wAvg + wMax) > maxSizeW;
    var dimFont = (compactSize ? '500 10.5px ' : '500 11.5px ') + fontFamily;
    var avgFont = (compactSize ? '800 11.5px ' : '800 12.5px ') + fontFamily;

    ctx.font = dimFont;
    ctx.fillStyle = '#8492a6';
    ctx.fillText(sMin, sx, midY);
    sx += ctx.measureText(sMin).width;
    ctx.font = avgFont;
    ctx.fillStyle = isHl ? '#fef3c7' : '#f8fafc';
    ctx.fillText(sAvg, sx, midY);
    sx += ctx.measureText(sAvg).width;
    ctx.font = dimFont;
    ctx.fillStyle = '#8492a6';
    ctx.fillText(tsFitText(ctx, sMax, Math.max(0, (cSize.x + cSize.w - 8) - sx)), sx, midY);

    // Col: Club Unlock (club view only)
    if (isClub && colByKey.unlock && r.unlockInfo) {
      var cUnl = colByKey.unlock;
      ctx.font = '700 11.5px ' + fontFamily;
      ctx.fillStyle = r.unlockInfo.isUnlocked ? '#34d399' : '#f87171';
      ctx.fillText(tsFitText(ctx, r.unlockInfo.costText, cUnl.w - 14), cUnl.x + 8, midY - 8);
      ctx.font = '600 10.5px ' + fontFamily;
      ctx.fillStyle = r.unlockInfo.isUnlocked ? '#10b981' : '#ef4444';
      ctx.fillText(tsFitText(ctx, r.unlockInfo.desc, cUnl.w - 14), cUnl.x + 8, midY + 8);
    }

    ctx.restore(); // end dim alpha

    // Spotlight border + left golden bar on highlighted row (always full opacity!)
    if (isHl) {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(PAD, ry, 5, rh);

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PAD, ry + 0.75);
      ctx.lineTo(PAD + TABLE_W, ry + 0.75);
      ctx.moveTo(PAD, ry + rh - 0.75);
      ctx.lineTo(PAD + TABLE_W, ry + rh - 0.75);
      ctx.stroke();
    }

    curY += rh;
  }

  ctx.restore(); // end table clip

  // Footer
  var footY = Y_TABLE + TABLE_H + 22;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#828e9e';
  ctx.font = '600 11.5px ' + fontFamily;
  ctx.fillText(tsFitText(ctx, rangeStr, W - PAD * 2 - 260), PAD, footY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#45a0f0';
  ctx.font = '700 12.5px ' + fontFamily;
  ctx.fillText('https://fishao-tracker.cz/', W - PAD, footY);
  ctx.textAlign = 'left';

  return canvas;
}

function ensureTableSnapshotModalOverlay() {
  var overlay = document.getElementById('tableSnapshotModalOverlay');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'tableSnapshotModalOverlay';
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'tableSnapshotModalTitle');
  overlay.onclick = function (e) {
    if (e.target === overlay) closeTableSnapshotModal();
  };

  overlay.innerHTML =
    '<div class="modal-box table-snapshot-modal-box" id="tableSnapshotModalBox">' +
      '<div class="modal-header">' +
        '<span class="modal-title" id="tableSnapshotModalTitle"></span>' +
        '<button type="button" class="modal-close" aria-label="Close" onclick="window.fishaoApp.closeTableSnapshotModal()">&times;</button>' +
      '</div>' +
      '<div class="modal-body table-snapshot-body">' +
        '<div class="table-snapshot-controls">' +
          '<div class="ts-control-row ts-lang-row">' +
            '<label class="ts-control-label" id="tsLangLabel" for="tsLangSelect"></label>' +
            '<select id="tsLangSelect" class="lang-select ts-lang-select" onchange="window.fishaoApp.selectTableSnapshotLang(this.value)"></select>' +
          '</div>' +
          '<div class="ts-control-row ts-highlight-row">' +
            '<label class="ts-control-label" id="tsHighlightLabel" for="tsFishSearchInput"></label>' +
            '<div class="ts-highlight-controls">' +
              '<div class="ts-search-wrap">' +
                '<input type="text" id="tsFishSearchInput" class="filter-control ts-search-input" autocomplete="off" ' +
                  'oninput="window.fishaoApp.onTableSnapshotFishSearch(this.value)" ' +
                  'onfocus="window.fishaoApp.onTableSnapshotFishSearch(this.value)">' +
                '<div id="tsFishSuggestions" class="ts-suggestions-dropdown" style="display:none;"></div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="ts-row-chips-wrap" id="tsRowChipsWrap"></div>' +
          '<div class="ts-control-row ts-range-row">' +
            '<div class="ts-range-group">' +
              '<span class="ts-control-label" id="tsRangeLabel"></span>' +
              '<div class="ts-scope-pills" id="tsScopePills"></div>' +
              '<div class="ts-shift-group">' +
                '<button type="button" id="tsShiftUpBtn" class="pill-btn ts-shift-btn" onclick="window.fishaoApp.shiftTableSnapshotWindow(-1)">▲</button>' +
                '<span id="tsRangeCounter" class="ts-range-counter"></span>' +
                '<button type="button" id="tsShiftDownBtn" class="pill-btn ts-shift-btn" onclick="window.fishaoApp.shiftTableSnapshotWindow(1)">▼</button>' +
              '</div>' +
            '</div>' +
            '<div class="ts-options-group">' +
              '<button type="button" id="tsTzToggleBtn" class="pill-btn ts-opt-btn" onclick="window.fishaoApp.toggleTableSnapshotTz()"></button>' +
              '<button type="button" id="tsCaughtToggleBtn" class="pill-btn ts-opt-btn" style="display:none;" onclick="window.fishaoApp.toggleTableSnapshotCaught()"></button>' +
              '<button type="button" id="tsClearHighlightBtn" class="pill-btn ts-opt-btn ts-clear-hl-btn" style="display:none;" ' +
                'onclick="window.fishaoApp.clearTableSnapshotHighlight()"></button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="guide-snapshot-preview-wrap table-snapshot-preview-wrap">' +
          '<div id="tsSnapshotLoading" class="guide-snapshot-loading" style="display:none;"></div>' +
          '<img id="tsSnapshotPreviewImg" class="guide-snapshot-preview-img" alt="">' +
        '</div>' +
        '<div class="guide-snapshot-actions">' +
          '<button type="button" id="tsCopyBtn" class="pill-btn" onclick="window.fishaoApp.copyTableSnapshotToClipboard()"></button>' +
          '<button type="button" id="tsDownloadBtn" class="pill-btn active" onclick="window.fishaoApp.downloadTableSnapshotPng()"></button>' +
        '</div>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);

  // Close search suggestions on outside click inside modal
  overlay.addEventListener('click', function (ev) {
    var drop = document.getElementById('tsFishSuggestions');
    var inp = document.getElementById('tsFishSearchInput');
    if (drop && drop.style.display !== 'none' && !drop.contains(ev.target) && ev.target !== inp) {
      drop.style.display = 'none';
    }
  });

  return overlay;
}

function renderTableSnapshotModalControls() {
  var st = _tableSnapshotState;
  var lang = st.lang;
  var slice = getTableSnapshotSlice(st);
  var hlSet = new Set((st.highlightedIds || []).map(Number));

  var titleEl = document.getElementById('tableSnapshotModalTitle');
  if (titleEl) {
    titleEl.textContent = t('table_snapshot_modal_title');
  }
  var langLbl = document.getElementById('tsLangLabel');
  if (langLbl) langLbl.textContent = t('guide_snapshot_lang_label');
  var hlLbl = document.getElementById('tsHighlightLabel');
  if (hlLbl) hlLbl.textContent = t('table_snapshot_highlight_label');
  var rangeLbl = document.getElementById('tsRangeLabel');
  if (rangeLbl) rangeLbl.textContent = t('table_snapshot_rows_label');

  var searchInp = document.getElementById('tsFishSearchInput');
  if (searchInp) searchInp.placeholder = t('table_snapshot_search_ph');

  var clearHlBtn = document.getElementById('tsClearHighlightBtn');
  if (clearHlBtn) {
    clearHlBtn.textContent = t('table_snapshot_clear_hl');
    clearHlBtn.style.display = st.highlightedIds.length > 0 ? '' : 'none';
  }

  // Language dropdown menu
  var langSelectEl = document.getElementById('tsLangSelect');
  if (langSelectEl) {
    var langs = tsGetLanguages();
    langSelectEl.setAttribute('aria-label', t('guide_snapshot_lang_label'));
    langSelectEl.innerHTML = langs.map(function (item) {
      var lbl = (item.flag ? (item.flag + ' ') : '') + (item.label || item.code.toUpperCase()) + (item.short ? (' (' + item.short + ')') : '');
      return '<option value="' + escapeHtml(item.code) + '"' + (item.code === lang ? ' selected' : '') + '>' + escapeHtml(lbl) + '</option>';
    }).join('');
    langSelectEl.value = lang;
  }

  // Clickable fish chips for rows currently in frame (horizontally scrollable 1–2 rows)
  var chipsWrap = document.getElementById('tsRowChipsWrap');
  if (chipsWrap) {
    var prevChipsList = chipsWrap.querySelector('.ts-row-chips-list');
    var prevScrollLeft = prevChipsList ? prevChipsList.scrollLeft : 0;

    var renderChipBtn = function (entry) {
      var f = entry.fish;
      var fName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, lang) : f.name;
      var isHl = hlSet.has(Number(f.id));
      var num = st.view === 'club' ? (f.order || (entry.index + 1)) : (entry.index + 1);
      return '<button type="button" class="ts-row-chip' + (isHl ? ' is-highlighted' : '') + '" ' +
        'aria-pressed="' + (isHl ? 'true' : 'false') + '" ' +
        'onclick="window.fishaoApp.toggleTableSnapshotHighlight(' + f.id + ')">' +
        '<span class="ts-row-chip-num">' + (isHl ? '★' : ('#' + num)) + '</span>' +
        '<span class="ts-row-chip-name">' + escapeHtml(fName) + '</span>' +
      '</button>';
    };

    var tracksHtml = '';
    if (slice.rows.length > 3) {
      var mid = Math.ceil(slice.rows.length / 2);
      var row1 = slice.rows.slice(0, mid).map(renderChipBtn).join('');
      var row2 = slice.rows.slice(mid).map(renderChipBtn).join('');
      tracksHtml =
        '<div class="ts-row-chips-track">' + row1 + '</div>' +
        '<div class="ts-row-chips-track">' + row2 + '</div>';
    } else {
      tracksHtml = '<div class="ts-row-chips-track">' + slice.rows.map(renderChipBtn).join('') + '</div>';
    }

    chipsWrap.innerHTML =
      '<span class="ts-chips-hint">' + escapeHtml(t('table_snapshot_chips_hint')) + '</span>' +
      '<div class="ts-row-chips-list">' + tracksHtml + '</div>';

    var nextChipsList = chipsWrap.querySelector('.ts-row-chips-list');
    if (nextChipsList && prevScrollLeft > 0) {
      nextChipsList.scrollLeft = prevScrollLeft;
    }
  }

  // Scope / row count presets
  var scopeEl = document.getElementById('tsScopePills');
  if (scopeEl) {
    var total = st.list.length;
    var presets = [];
    presets.push({ id: 'viewport', label: t('table_snapshot_scope_visible', { count: st.viewportCount }), active: st.scopeMode === 'viewport' });
    if (st.highlightedIds.length > 0) {
      var selLabel = st.highlightedIds.length === 1
        ? t('table_snapshot_scope_single')
        : t('table_snapshot_scope_selected', { count: st.highlightedIds.length });
      presets.push({ id: 'single', label: selLabel, active: st.scopeMode === 'single' });
    }
    [5, 10, 15].forEach(function (n) {
      if (total > 1) {
        var capped = Math.min(total, n);
        var lbl = (capped === total && n >= total) ? t('table_snapshot_scope_all', { count: total }) : String(n);
        if (!presets.some(function (p) { return p.id === ('n_' + capped); })) {
          presets.push({ id: 'n_' + capped, count: capped, label: lbl, active: st.scopeMode === 'fixed' && st.count === capped });
        }
      }
    });
    scopeEl.innerHTML = presets.map(function (p) {
      return '<button type="button" class="pill-btn ts-scope-pill' + (p.active ? ' active' : '') + '" ' +
        'onclick="window.fishaoApp.setTableSnapshotScope(\'' + p.id + '\')">' + escapeHtml(p.label) + '</button>';
    }).join('');
  }

  // Window shift buttons + counter
  var upBtn = document.getElementById('tsShiftUpBtn');
  var downBtn = document.getElementById('tsShiftDownBtn');
  var counterEl = document.getElementById('tsRangeCounter');
  if (counterEl) {
    if (slice.isSelectedOnly && slice.rows.length > 1) {
      counterEl.textContent = '★ ' + slice.rows.length + ' / ' + st.list.length;
    } else if (slice.rows.length === 1) {
      counterEl.textContent = '#' + (slice.rows[0].index + 1) + ' / ' + st.list.length;
    } else {
      counterEl.textContent = '#' + (slice.startIdx + 1) + '–' + (slice.endIdx + 1) + ' / ' + st.list.length;
    }
  }
  if (upBtn) {
    upBtn.disabled = slice.isSelectedOnly || slice.startIdx <= 0;
    upBtn.title = t('table_snapshot_shift_up');
  }
  if (downBtn) {
    downBtn.disabled = slice.isSelectedOnly || (slice.endIdx + 1) >= st.list.length;
    downBtn.title = t('table_snapshot_shift_down');
  }

  // TZ & Caught toggles
  var tzBtn = document.getElementById('tsTzToggleBtn');
  if (tzBtn) {
    tzBtn.textContent = st.tzMode === 'utc' ? '🌐 UTC' : ('📍 ' + t('tz_local_short'));
    tzBtn.classList.toggle('active', st.tzMode === 'utc');
    tzBtn.title = t('table_snapshot_tz_title');
  }
  var caughtBtn = document.getElementById('tsCaughtToggleBtn');
  if (caughtBtn) {
    var loggedIn = !!(typeof currentUser !== 'undefined' && currentUser);
    caughtBtn.style.display = loggedIn ? '' : 'none';
    caughtBtn.textContent = (st.showCaught ? '✅ ' : '○ ') + t('table_snapshot_show_caught');
    caughtBtn.classList.toggle('active', st.showCaught);
  }

  // Action buttons
  var copyBtn = document.getElementById('tsCopyBtn');
  if (copyBtn) {
    copyBtn.textContent = t('guide_snapshot_copy_btn');
    copyBtn.style.display = (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === 'function') ? '' : 'none';
  }
  var dlBtn = document.getElementById('tsDownloadBtn');
  if (dlBtn) {
    dlBtn.textContent = t('guide_snapshot_download_btn');
  }
}

async function regenerateTableSnapshotPreview() {
  var overlay = document.getElementById('tableSnapshotModalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;

  var st = _tableSnapshotState;
  var lang = tsNormalizeLang(st.lang || getLang());
  st.lang = lang;
  var seq = ++_tableSnapshotRenderSeq;

  renderTableSnapshotModalControls();

  var imgEl = document.getElementById('tsSnapshotPreviewImg');
  var loadingEl = document.getElementById('tsSnapshotLoading');
  var copyBtn = document.getElementById('tsCopyBtn');
  var dlBtn = document.getElementById('tsDownloadBtn');

  var needsLoad = !!(window.FISHAO_I18N &&
    typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function' &&
    typeof window.FISHAO_I18N.isLangLoaded === 'function' &&
    !window.FISHAO_I18N.isLangLoaded(lang));

  if (needsLoad || !st.dataUrl) {
    if (loadingEl) {
      loadingEl.textContent = t('guide_snapshot_generating');
      loadingEl.style.display = '';
    }
    if (!st.dataUrl && imgEl) imgEl.style.display = 'none';
    if (copyBtn) copyBtn.disabled = true;
    if (dlBtn) dlBtn.disabled = true;
  }

  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function') {
    var loaded = true;
    try {
      loaded = await window.FISHAO_I18N.ensureLangChainLoaded(lang);
    } catch (err) {
      loaded = false;
    }
    if (seq !== _tableSnapshotRenderSeq || !overlay.classList.contains('active')) return;
    if (!loaded && needsLoad && typeof showToast === 'function') {
      showToast(t('guide_snapshot_lang_load_error'), 'error');
    }
  }

  // Re-render chips once language chain is loaded (in case fish names/labels updated)
  renderTableSnapshotModalControls();

  var canvas = await renderFishTableSnapshotCanvas(st);
  if (seq !== _tableSnapshotRenderSeq || !overlay.classList.contains('active')) return;

  var dataUrl = canvas.toDataURL('image/png');
  st.dataUrl = dataUrl;
  st.canvas = canvas;
  st.blob = null;
  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob(function (blob) {
      if (_tableSnapshotState.canvas === canvas) {
        _tableSnapshotState.blob = blob;
      }
    }, 'image/png');
  }

  if (loadingEl) loadingEl.style.display = 'none';
  if (imgEl) {
    imgEl.src = dataUrl;
    imgEl.alt = t('table_snapshot_modal_title') + ' (' + lang.toUpperCase() + ')';
    imgEl.style.display = '';
  }
  if (copyBtn) copyBtn.disabled = false;
  if (dlBtn) dlBtn.disabled = false;
}

function openTableSnapshotModal(optHighlightFishId) {
  if (typeof document === 'undefined') return;
  var list = (typeof _tableScrollState !== 'undefined' && Array.isArray(_tableScrollState.data))
    ? _tableScrollState.data.slice()
    : [];

  if (!list.length) {
    if (typeof showToast === 'function') {
      showToast(t('table_snapshot_empty_toast'), 'info');
    }
    return;
  }

  var vis = getVisibleTableSlice(list);
  var initialHighlights = [];
  var startIdx = vis.startIdx;
  var count = vis.count;
  var scopeMode = 'viewport';

  if (optHighlightFishId !== undefined && optHighlightFishId !== null) {
    var targetId = Number(optHighlightFishId);
    var foundIdx = list.findIndex(function (f) { return Number(f.id) === targetId; });
    if (foundIdx !== -1) {
      initialHighlights = [targetId];
      if (foundIdx < startIdx || foundIdx >= startIdx + count) {
        count = Math.min(list.length, 5);
        startIdx = Math.max(0, Math.min(list.length - count, foundIdx - Math.floor(count / 2)));
        scopeMode = 'fixed';
      }
    }
  }

  var baitCtx = (typeof _tableScrollState !== 'undefined' && _tableScrollState.ctx && _tableScrollState.ctx.baitFilterCtx)
    ? Object.assign({}, _tableScrollState.ctx.baitFilterCtx)
    : null;

  _tableSnapshotRenderSeq++;
  _tableSnapshotState = {
    view: currentView === 'market' ? 'market' : (currentView === 'club' ? 'club' : (currentView === 'moray' ? 'moray' : (currentView === 'lucky_raft' ? 'lucky_raft' : 'all'))),
    lang: getLang(),
    list: list,
    startIdx: startIdx,
    count: count,
    viewportStartIdx: vis.startIdx,
    viewportCount: vis.count,
    scopeMode: scopeMode,
    highlightedIds: initialHighlights,
    showCaught: false,
    tzMode: (typeof userTimezone !== 'undefined' && userTimezone === 'utc') ? 'utc' : 'local',
    baitFilterCtx: baitCtx,
    filterSummary: captureActiveFilterMeta(),
    dataUrl: '',
    blob: null,
    canvas: null
  };

  var overlay = ensureTableSnapshotModalOverlay();
  var searchInp = document.getElementById('tsFishSearchInput');
  if (searchInp) searchInp.value = '';
  var drop = document.getElementById('tsFishSuggestions');
  if (drop) drop.style.display = 'none';

  overlay.classList.add('active');
  if (typeof window.syncModalBodyLock === 'function') {
    window.syncModalBodyLock();
  } else {
    if (document.documentElement) document.documentElement.classList.add('modal-open');
    if (document.body) document.body.classList.add('modal-open');
  }
  updateTableSnapshotFab();
  if (typeof updateScrollTopButton === 'function') updateScrollTopButton();

  regenerateTableSnapshotPreview();
}

function closeTableSnapshotModal() {
  _tableSnapshotRenderSeq++;
  var overlay = document.getElementById('tableSnapshotModalOverlay');
  if (overlay) overlay.classList.remove('active');
  if (typeof window.syncModalBodyLock === 'function') {
    window.syncModalBodyLock();
  } else if (!document.querySelector('.modal-overlay.active')) {
    if (document.documentElement) document.documentElement.classList.remove('modal-open');
    if (document.body) document.body.classList.remove('modal-open');
  }
  updateTableSnapshotFab();
  if (typeof updateScrollTopButton === 'function') updateScrollTopButton();
}

function refreshOpenTableSnapshot() {
  if (typeof document === 'undefined') return;
  var overlay = document.getElementById('tableSnapshotModalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;
  regenerateTableSnapshotPreview();
}

function selectTableSnapshotLang(langCode) {
  var nextLang = tsNormalizeLang(langCode);
  if (_tableSnapshotState.lang === nextLang && _tableSnapshotState.dataUrl) return;
  _tableSnapshotState.lang = nextLang;
  regenerateTableSnapshotPreview();
}

function toggleTableSnapshotHighlight(fishId) {
  var fid = Number(fishId);
  var arr = _tableSnapshotState.highlightedIds.slice();
  var idx = arr.indexOf(fid);
  if (idx !== -1) {
    arr.splice(idx, 1);
  } else {
    arr.push(fid);
  }
  _tableSnapshotState.highlightedIds = arr;
  if (_tableSnapshotState.scopeMode === 'single' && arr.length === 0) {
    _tableSnapshotState.scopeMode = 'viewport';
    _tableSnapshotState.startIdx = _tableSnapshotState.viewportStartIdx;
    _tableSnapshotState.count = _tableSnapshotState.viewportCount;
  }
  regenerateTableSnapshotPreview();
}

function clearTableSnapshotHighlight() {
  _tableSnapshotState.highlightedIds = [];
  if (_tableSnapshotState.scopeMode === 'single') {
    _tableSnapshotState.scopeMode = 'viewport';
    _tableSnapshotState.startIdx = _tableSnapshotState.viewportStartIdx;
    _tableSnapshotState.count = _tableSnapshotState.viewportCount;
  }
  regenerateTableSnapshotPreview();
}

function selectTableSnapshotFishFromSearch(fishId) {
  var fid = Number(fishId);
  var st = _tableSnapshotState;
  var foundIdx = st.list.findIndex(function (f) { return Number(f.id) === fid; });
  if (foundIdx === -1) return;

  if (st.highlightedIds.indexOf(fid) === -1) {
    st.highlightedIds.push(fid);
  }

  // If the chosen fish is outside the current slice, center the slice around it
  var slice = getTableSnapshotSlice(st);
  if (st.scopeMode === 'single') {
    // Selected-only mode automatically includes all highlightedIds
  } else if (foundIdx < slice.startIdx || foundIdx > slice.endIdx) {
    var desiredCount = Math.min(st.list.length, Math.max(5, Math.min(st.count || 5, 7)));
    st.count = desiredCount;
    st.startIdx = Math.max(0, Math.min(st.list.length - desiredCount, foundIdx - Math.floor(desiredCount / 2)));
    st.scopeMode = 'fixed';
  }

  var searchInp = document.getElementById('tsFishSearchInput');
  if (searchInp) searchInp.value = '';
  var drop = document.getElementById('tsFishSuggestions');
  if (drop) drop.style.display = 'none';

  regenerateTableSnapshotPreview();
}

function onTableSnapshotFishSearch(rawQuery) {
  var drop = document.getElementById('tsFishSuggestions');
  if (!drop) return;
  var q = String(rawQuery || '').trim();
  if (!q) {
    drop.style.display = 'none';
    return;
  }

  var st = _tableSnapshotState;
  var lang = st.lang || getLang();
  var hlSet = new Set(st.highlightedIds);
  var matches = [];

  for (var i = 0; i < st.list.length; i++) {
    var f = st.list[i];
    var isMatch = (window.FISHAO_I18N && typeof window.FISHAO_I18N.matchesFishSearch === 'function')
      ? window.FISHAO_I18N.matchesFishSearch(f, q)
      : (normStr(f.name).indexOf(normStr(q)) !== -1);
    if (isMatch) {
      matches.push({ fish: f, index: i });
      if (matches.length >= 12) break;
    }
  }

  if (!matches.length) {
    drop.innerHTML = '<div class="ts-sugg-empty">' + escapeHtml(t('bulk_no_fish_found')) + '</div>';
    drop.style.display = 'block';
    return;
  }

  drop.innerHTML = matches.map(function (m) {
    var f = m.fish;
    var dispName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, lang) : f.name;
    var num = st.view === 'club' ? (f.order || (m.index + 1)) : (m.index + 1);
    var isHl = hlSet.has(Number(f.id));
    return '<button type="button" class="ts-sugg-item' + (isHl ? ' is-hl' : '') + '" ' +
      'onclick="window.fishaoApp.selectTableSnapshotFishFromSearch(' + f.id + ')">' +
      '<img src="/images/fish_' + f.id + '.webp" alt="" class="ts-sugg-img" loading="lazy">' +
      '<span class="ts-sugg-name">' + escapeHtml(dispName) + '</span>' +
      '<span class="ts-sugg-meta">#' + num + (isHl ? ' ★' : '') + '</span>' +
    '</button>';
  }).join('');
  drop.style.display = 'block';
}

function setTableSnapshotScope(scopeId) {
  var st = _tableSnapshotState;
  var total = st.list.length;
  if (!total) return;

  if (scopeId === 'viewport') {
    st.scopeMode = 'viewport';
    st.startIdx = st.viewportStartIdx;
    st.count = st.viewportCount;
  } else if (scopeId === 'single') {
    if (!st.highlightedIds.length) return;
    st.scopeMode = 'single';
  } else if (scopeId && scopeId.indexOf('n_') === 0) {
    var n = parseInt(scopeId.slice(2), 10);
    if (!isFinite(n) || n < 1) n = 5;
    n = Math.min(total, n);
    st.scopeMode = 'fixed';
    st.count = n;
    // Keep last highlighted fish centered if any is highlighted
    if (st.highlightedIds.length > 0) {
      var lastHlId = st.highlightedIds[st.highlightedIds.length - 1];
      var hlIdx = st.list.findIndex(function (f) { return Number(f.id) === Number(lastHlId); });
      if (hlIdx !== -1 && (hlIdx < st.startIdx || hlIdx >= st.startIdx + n)) {
        st.startIdx = Math.max(0, Math.min(total - n, hlIdx - Math.floor(n / 2)));
      }
    }
    if (st.startIdx + st.count > total) {
      st.startIdx = Math.max(0, total - st.count);
    }
  }
  regenerateTableSnapshotPreview();
}

function shiftTableSnapshotWindow(delta) {
  var st = _tableSnapshotState;
  var total = st.list.length;
  if (!total) return;
  var maxStart = Math.max(0, total - st.count);
  var nextStart = Math.max(0, Math.min(maxStart, st.startIdx + delta));
  if (nextStart === st.startIdx) return;
  st.startIdx = nextStart;
  if (st.scopeMode === 'viewport') st.scopeMode = 'fixed';
  regenerateTableSnapshotPreview();
}

function toggleTableSnapshotTz() {
  _tableSnapshotState.tzMode = (_tableSnapshotState.tzMode === 'utc') ? 'local' : 'utc';
  regenerateTableSnapshotPreview();
}

function toggleTableSnapshotCaught() {
  _tableSnapshotState.showCaught = !_tableSnapshotState.showCaught;
  regenerateTableSnapshotPreview();
}

function downloadTableSnapshotPng() {
  var st = _tableSnapshotState;
  if (!st.dataUrl || typeof document === 'undefined') return;
  var langSuffix = st.lang ? ('-' + st.lang) : '';
  var base = 'fishao-' + (st.view === 'market' ? 'market' : (st.view === 'club' ? 'club' : (st.view === 'moray' ? 'moray' : (st.view === 'lucky_raft' ? 'lucky-raft' : 'fishdex'))));
  if (st.highlightedIds.length === 1) {
    var f = getFishById(st.highlightedIds[0]);
    if (f) {
      var fn = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, st.lang) : f.name;
      base = 'fishao-' + tsSlugify(fn);
    }
  } else if (st.highlightedIds.length > 1 && st.scopeMode === 'single') {
    base = 'fishao-selected-' + st.highlightedIds.length;
  }
  if (window.FISHAO_SNAPSHOT_UTILS) {
    window.FISHAO_SNAPSHOT_UTILS.downloadDataUrl(st.dataUrl, base + langSuffix + '.png', 'guide_snapshot_downloaded_toast');
  }
}

async function copyTableSnapshotToClipboard() {
  if (window.FISHAO_SNAPSHOT_UTILS) {
    return window.FISHAO_SNAPSHOT_UTILS.copySnapshotToClipboard(_tableSnapshotState, downloadTableSnapshotPng);
  }
}

/* =========================================================================
   Fish Detail Card PNG Snapshot Studio
   ========================================================================= */

var _fishSnapshotState = {
  fishId: null,
  lang: 'cs',
  tzMode: 'local', // 'local' | 'utc'
  dataUrl: '',
  blob: null,
  canvas: null
};

var _fishSnapshotRenderSeq = 0;

function fsStripEmojiPrefix(str) {
  return String(str || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2300}-\u{27BF}\uFE0F\s]+/u, '').trim();
}

function fsGetRarityColor(tierKey) {
  if (tierKey === 'mythic') return { bg: 'rgba(244, 63, 94, 0.16)', border: 'rgba(244, 63, 94, 0.45)', text: '#fda4af' };
  if (tierKey === 'epic') return { bg: 'rgba(168, 85, 247, 0.16)', border: 'rgba(168, 85, 247, 0.45)', text: '#d8b4fe' };
  if (tierKey === 'rare') return { bg: 'rgba(59, 130, 246, 0.16)', border: 'rgba(59, 130, 246, 0.45)', text: '#93c5fd' };
  if (tierKey === 'uncommon') return { bg: 'rgba(16, 185, 129, 0.15)', border: 'rgba(16, 185, 129, 0.42)', text: '#6ee7b7' };
  return { bg: 'rgba(148, 163, 184, 0.13)', border: 'rgba(148, 163, 184, 0.34)', text: '#cbd5e1' };
}

function fsDrawBaitPill(ctx, x, y, item, baitImg, fontFamily) {
  var h = 23;
  var pw = item.width;
  tsRoundRect(ctx, x, y, pw, h, 5);
  if (item.isBest) {
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  }
  ctx.lineWidth = 1;
  ctx.stroke();

  var curX = x + 6;
  var midY = y + h / 2;
  if (baitImg && baitImg.naturalWidth > 0 && baitImg.naturalHeight > 0) {
    var bScale = Math.min(14 / baitImg.naturalWidth, 14 / baitImg.naturalHeight);
    var bw = baitImg.naturalWidth * bScale;
    var bh = baitImg.naturalHeight * bScale;
    ctx.drawImage(baitImg, curX + (14 - bw) / 2, midY - bh / 2, bw, bh);
  }
  curX += 18;

  ctx.textBaseline = 'middle';
  ctx.font = (item.isBest ? '700' : '600') + ' 11px ' + fontFamily;
  ctx.fillStyle = item.isBest ? '#a7f3d0' : '#dbe3ee';
  var reserveW = 6;
  if (item.compText) {
    ctx.font = '800 9.5px ' + fontFamily;
    reserveW += 4 + ctx.measureText(item.compText).width + 8;
  }
  if (item.chanceText) {
    ctx.font = '800 9.5px ' + fontFamily;
    reserveW += 4 + ctx.measureText(item.chanceText).width + 8;
  }
  ctx.font = (item.isBest ? '700' : '600') + ' 11px ' + fontFamily;
  var fittedLabel = tsFitText(ctx, item.label, Math.max(20, pw - (curX - x) - reserveW));
  ctx.fillText(fittedLabel, curX, midY + 0.5);
  curX += ctx.measureText(fittedLabel).width + 4;

  if (item.chanceText) {
    curX += tsDrawPill(
      ctx, curX, y + 4, item.chanceText,
      item.isBest ? 'rgba(16, 185, 129, 0.25)' : 'rgba(255, 255, 255, 0.08)',
      null,
      item.isBest ? '#6ee7b7' : '#cbd5e1',
      4, 15, '800 9.5px ' + fontFamily, 3
    ) + 3;
  }
  if (item.compText) {
    tsDrawPill(
      ctx, curX, y + 4, item.compText,
      'rgba(255, 255, 255, 0.07)',
      null,
      '#94a3b8',
      4, 15, '800 9.5px ' + fontFamily, 3
    );
  }
  return pw;
}

/**
 * Returns strictly objective (non-personal) club unlock requirement for shareable PNGs.
 */
function fsGetObjectiveClubRequirement(fish, lang) {
  if (!fish) return null;
  var f = fish;
  if (!f.unlock_type && typeof clubFishes !== 'undefined' && Array.isArray(clubFishes)) {
    var cf = clubFishes.find(function (x) { return x.id === fish.id; });
    if (cf) f = Object.assign({}, fish, cf);
  }
  if (f.unlock_type === 'points' && f.points !== undefined && f.points !== null) {
    return {
      pill: f.points + ' ' + tsTranslate(lang, 'unit_pts'),
      desc: ''
    };
  }
  if (f.unlock_type === 'fc') {
    return {
      pill: (f.fc || 0) + ' FC',
      desc: tsTranslate(lang, 'unlock_requires_fc')
    };
  }
  if (f.unlock_type === 'monster') {
    return {
      pill: tsTranslate(lang, 'unlock_monster_badge'),
      desc: tsTranslate(lang, 'unlock_club_monster')
    };
  }
  return null;
}

/**
 * Renders a localized Fish Detail Card PNG onto a high-DPI HTML5 Canvas,
 * closely matching the native Fish Detail Modal layout.
 */
async function renderFishDetailSnapshotCanvas(st) {
  var lang = tsNormalizeLang(st.lang || getLang());
  var locale = tsGetLocale(lang);
  var tr = function (key, params, fallback) { return tsTranslate(lang, key, params, fallback); };
  var tzMode = st.tzMode === 'utc' ? 'utc' : 'local';
  var fishObj = (typeof getFishById === 'function')
    ? getFishById(st.fishId)
    : (typeof allFishes !== 'undefined' ? allFishes.find(function (x) { return Number(x.id) === Number(st.fishId); }) : null);
  if (!fishObj) return null;

  var f = Object.assign({}, fishObj);

  // Preload fish sprite and bait icons into local map
  var imgMap = Object.create(null);
  var urls = ['/images/fish_' + f.id + '.webp'];
  (f.baits || []).forEach(function (b) {
    var u = '/images/bait_' + b + '.webp';
    if (urls.indexOf(u) === -1) urls.push(u);
  });
  await Promise.all(urls.map(function (u) {
    return tsLoadImage(u).then(function (img) {
      imgMap[u] = img;
      return img;
    });
  }));

  var fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var W = 760;
  var OUTER = 14;
  var BOX_W = W - OUTER * 2; // 732
  var BODY_PAD = 18;
  var INNER_W = BOX_W - BODY_PAD * 2; // 696
  var GRID_PAD = 14;
  var COL_GAP = 16;
  var COL_W = Math.floor((INNER_W - GRID_PAD * 2 - COL_GAP) / 2); // 326

  var measureCanvas = document.createElement('canvas');
  var mCtx = measureCanvas.getContext('2d');

  // Localized core strings
  var fishName = window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, lang) : f.name;
  var altName = (window.FISHAO_I18N && typeof window.FISHAO_I18N.getAltFishName === 'function')
    ? window.FISHAO_I18N.getAltFishName(f, lang)
    : '';
  if (altName === fishName) altName = '';

  var rNum = Math.max(1, Math.min(5, parseInt(f.rating, 10) || 1));
  var isClubFish = !!(f.is_club || f.points !== undefined || f.unlock_type);
  var isLrUnlockable = (typeof requiresLuckyRaftUnlock === 'function') ? requiresLuckyRaftUnlock(f) : false;

  var ratingStyles = {
    1: { bg: 'rgba(148, 163, 184, 0.14)', border: 'rgba(148, 163, 184, 0.34)', numBg: 'rgba(148, 163, 184, 0.2)', num: '#e2e8f0', star: '#cbd5e1' },
    2: { bg: 'rgba(34, 197, 94, 0.14)', border: 'rgba(34, 197, 94, 0.38)', numBg: 'rgba(34, 197, 94, 0.22)', num: '#86efac', star: '#4ade80' },
    3: { bg: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.42)', numBg: 'rgba(56, 189, 248, 0.22)', num: '#7dd3fc', star: '#38bdf8' },
    4: { bg: 'rgba(192, 132, 252, 0.15)', border: 'rgba(192, 132, 252, 0.45)', numBg: 'rgba(192, 132, 252, 0.24)', num: '#e9d5ff', star: '#c084fc' },
    5: { bg: 'rgba(251, 191, 36, 0.16)', border: 'rgba(251, 191, 36, 0.5)', numBg: 'rgba(251, 191, 36, 0.26)', num: '#fef08a', star: '#fbbf24' }
  };
  var rSt = ratingStyles[rNum] || ratingStyles[1];

  var rarityFactor = (typeof f.rarity_factor === 'number') ? f.rarity_factor : parseFloat(f.rarity_factor);
  var rarityLabel = '';
  var rarityColors = null;
  if (isFinite(rarityFactor) && rarityFactor > 0 && typeof getRarityTier === 'function') {
    var rTier = getRarityTier(rarityFactor);
    var rPct = (typeof formatRarityPercent === 'function') ? formatRarityPercent(rarityFactor) : (Math.round(rarityFactor * 100) + '%');
    rarityLabel = tr('rarity_' + rTier.key) + ' (' + rPct + ')';
    rarityColors = fsGetRarityColor(rTier.key);
  }

  // Locations & Specific areas
  var locItems = [];
  (f.locations || []).forEach(function (lk) {
    locItems.push({ label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(lk, lang) : lk, isArea: false });
  });
  if (!locItems.length && f.is_club) {
    var clubLoc = window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName('location_112', lang) : 'location_112';
    locItems.push({ label: clubLoc, isArea: false });
  }
  (f.places || []).forEach(function (pk) {
    locItems.push({ label: window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(pk, lang) : pk, isArea: true });
  });
  var locLines = tsMeasureLocChips(mCtx, locItems, COL_W, fontFamily);

  // Baits
  var baitItems = tsComputeBaitItems(f, { timeMode: 'overlap', backyardPool: null }, lang);
  var baitLines = tsMeasureBaitLines(mCtx, baitItems, COL_W, fontFamily);

  // Time & Season
  var timeInfo = tsFormatCatchTime(f.raw_times, lang, tzMode, f);
  var dateInfo = tsFormatCatchDate(f.raw_dates, lang);

  // Market prices (known + today + estimated fallback)
  var todayISO = (typeof getTodayISO === 'function') ? getTodayISO() : '';
  var highPct = (typeof getTodayHighPricePct === 'function') ? getTodayHighPricePct() : 90;
  var isMarketSunday = (typeof isMarketClosedToday === 'function') ? isMarketClosedToday() : false;
  var priceInfo = tsGetPriceInfo(f.id, lang, todayISO, highPct, 'known');
  var normPrices = (typeof getNormalizedFishPrices === 'function')
    ? getNormalizedFishPrices(f.id)
    : (typeof normalizePriceEntries === 'function' ? normalizePriceEntries(getFishPrices(f.id)) : []);
  var estPrice = (typeof getEstimatedPrice === 'function') ? getEstimatedPrice(f.id) : null;
  var knownMin = null, knownMax = null;
  if (normPrices && normPrices.length > 0) {
    var pNums = normPrices.map(function (x) { return x.price; });
    knownMin = Math.min.apply(null, pNums);
    knownMax = Math.max.apply(null, pNums);
  }
  var hasMarketStats = !!(knownMin !== null || estPrice);

  // Objective requirements only (no personal/club unlock state)
  var clubReq = isClubFish ? fsGetObjectiveClubRequirement(f, lang) : null;
  var fruitNames = (Array.isArray(f.fruit_recipe) && f.fruit_recipe.length)
    ? f.fruit_recipe.map(function (fruitId) {
        return window.FISHAO_I18N ? window.FISHAO_I18N.getFruitName(fruitId, lang) : String(fruitId);
      })
    : [];
  var hasFossilReq = !!f.fossil_collection;
  var decCol = (typeof getDecorationCollectionByRewardFishId === 'function')
    ? getDecorationCollectionByRewardFishId(f.id)
    : null;
  var decColName = decCol
    ? ((window.FISHAO_I18N && typeof window.FISHAO_I18N.getShopItemText === 'function' && window.FISHAO_I18N.getShopItemText('collection_title_' + decCol.id, lang)) || ('#' + decCol.id))
    : '';

  var fullReqRows = [];
  if (clubReq) fullReqRows.push({ type: 'club', label: fsStripEmojiPrefix(tr('modal_club_unlock')), data: clubReq });
  if (fruitNames.length) fullReqRows.push({ type: 'fruit', label: fsStripEmojiPrefix(tr('modal_fruit_recipe')), data: fruitNames });
  if (hasFossilReq) fullReqRows.push({ type: 'fossil', label: fsStripEmojiPrefix(tr('modal_fossil_requirement')) });
  if (decCol) fullReqRows.push({ type: 'dec', label: fsStripEmojiPrefix(tr('modal_dec_set_requirement')), data: decColName });

  // Smart Bait Advisor (top 3 spots)
  var advisorRec = (typeof computeFishBaitRecommendations === 'function' && Array.isArray(f.baits) && f.baits.length > 0)
    ? computeFishBaitRecommendations(f, {
        timeMode: 'overlap',
        backyardPool: null,
        luckyRaftPool: null,
        fossilPool: null,
        factoryPool: null
      })
    : null;
  var advisorSpots = (advisorRec && Array.isArray(advisorRec.spots) && advisorRec.spots.length > 0)
    ? advisorRec.spots
    : [];
  var visibleAdvisorSpots = advisorSpots.slice(0, 3);
  var extraAdvisorCount = Math.max(0, advisorSpots.length - visibleAdvisorSpots.length);

  // ==================== MEASURE LAYOUT HEIGHTS ====================
  var HDR_H = altName ? 66 : 54;
  var HERO_H = 88; // Clean fish artwork box on left + Fish Market stats on right

  // .modal-details-grid rows
  var locH = locLines.length > 0 ? (locLines.length * 22 + Math.max(0, locLines.length - 1) * 4) : 20;
  var baitH = baitLines.length > 0 ? (baitLines.length * 23 + Math.max(0, baitLines.length - 1) * 4) : 20;
  var gridRow1H = 20 + Math.max(locH, baitH);
  var gridRow2H = 20 + Math.max(timeInfo.sub ? 42 : 24, 24);
  var gridRow3H = 20 + 24;
  var reqRowH = 44;
  var GRID_H = GRID_PAD * 2 + gridRow1H + 14 + gridRow2H + 14 + gridRow3H + (fullReqRows.length > 0 ? (10 + fullReqRows.length * reqRowH) : 0);

  // Smart Bait Advisor box
  var ADVISOR_H = visibleAdvisorSpots.length > 0
    ? (36 + visibleAdvisorSpots.length * 34 + (extraAdvisorCount > 0 ? 18 : 0) + 10)
    : 0;

  var FOOT_H = 48;
  var BODY_H = 14 + GRID_H + (ADVISOR_H > 0 ? (12 + ADVISOR_H) : 0) + 14;
  var BOX_H = HDR_H + HERO_H + BODY_H + FOOT_H;
  var totalH = BOX_H + OUTER * 2;

  var dpr = 2;
  var canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = totalH * dpr;
  var ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Outer backdrop
  ctx.fillStyle = '#090e16';
  ctx.fillRect(0, 0, W, totalH);

  // Main Modal Box (matches .modal-box .fish-detail-modal-box)
  tsRoundRect(ctx, OUTER, OUTER, BOX_W, BOX_H, 14);
  ctx.fillStyle = '#151d2a';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  tsRoundRect(ctx, OUTER, OUTER, BOX_W, BOX_H, 14);
  ctx.clip();

  // ==================== 1. MODAL HEADER ====================
  var hdrY = OUTER;
  ctx.fillStyle = '#182232';
  ctx.fillRect(OUTER, hdrY, BOX_W, HDR_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(OUTER, hdrY + HDR_H);
  ctx.lineTo(OUTER + BOX_W, hdrY + HDR_H);
  ctx.stroke();

  var hx = OUTER + BODY_PAD;
  var titleMidY = hdrY + (altName ? 24 : HDR_H / 2);

  // #ID tag
  hx += tsDrawPill(
    ctx, hx, titleMidY - 10, '#' + f.id,
    'rgba(255, 255, 255, 0.07)', 'rgba(255, 255, 255, 0.12)', '#9aa7b8',
    7, 20, '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', 5
  ) + 8;

  // Star rating badge + Club/LR tags measured on right of title
  var rightTagsW = 96; // rating box
  if (isClubFish) {
    ctx.font = '700 10.5px ' + fontFamily;
    rightTagsW += 8 + ctx.measureText(tr('badge_club_fish')).width + 16;
  }
  if (isLrUnlockable) {
    ctx.font = '700 10.5px ' + fontFamily;
    rightTagsW += 8 + ctx.measureText('🎡 ' + tr('nav_lucky_raft')).width + 16;
  }

  // Fish Name
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eef1f5';
  ctx.font = '700 18px ' + fontFamily;
  var availNameW = Math.max(120, (OUTER + BOX_W - BODY_PAD) - hx - rightTagsW - 12);
  var fittedName = tsFitText(ctx, fishName, availNameW);
  ctx.fillText(fittedName, hx, titleMidY);

  // Rating badge + Club / LR pills right after name
  var tagX = hx + ctx.measureText(fittedName).width + 10;
  var rBoxW = 94;
  var rBoxH = 22;
  var rBoxY = titleMidY - rBoxH / 2;
  tsRoundRect(ctx, tagX, rBoxY, rBoxW, rBoxH, 5);
  ctx.fillStyle = rSt.bg;
  ctx.fill();
  ctx.strokeStyle = rSt.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  tsRoundRect(ctx, tagX + 4, rBoxY + 3, 24, 16, 4);
  ctx.fillStyle = rSt.numBg;
  ctx.fill();
  ctx.fillStyle = rSt.num;
  ctx.font = '800 10.5px ' + fontFamily;
  ctx.textAlign = 'center';
  ctx.fillText(rNum + '★', tagX + 16, titleMidY + 0.5);
  ctx.textAlign = 'left';

  ctx.font = '700 11px ' + fontFamily;
  for (var stIdx = 0; stIdx < 5; stIdx++) {
    ctx.fillStyle = stIdx < rNum ? rSt.star : 'rgba(255, 255, 255, 0.16)';
    ctx.fillText('★', tagX + 33 + stIdx * 11.2, titleMidY + 0.5);
  }
  tagX += rBoxW + 8;

  if (isClubFish) {
    tagX += tsDrawPill(
      ctx, tagX, titleMidY - 10, tr('badge_club_fish'),
      'rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0.40)', '#fbbf24',
      7, 20, '700 10.5px ' + fontFamily, 5
    ) + 6;
  }
  if (isLrUnlockable) {
    tsDrawPill(
      ctx, tagX, titleMidY - 10, '🎡 ' + tr('nav_lucky_raft'),
      'rgba(20, 184, 166, 0.15)', 'rgba(45, 212, 191, 0.40)', '#5eead4',
      7, 20, '700 10.5px ' + fontFamily, 5
    );
  }

  // Alt name on second subtle line if present
  if (altName) {
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#828e9e';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillText(tsFitText(ctx, '(' + altName + ')', BOX_W - BODY_PAD * 2), OUTER + BODY_PAD, hdrY + 53);
  }

  // ==================== 2. HERO ROW (CLEAN FISH IMAGE + MARKET SUMMARY) ====================
  var heroY = hdrY + HDR_H;
  ctx.fillStyle = '#111824';
  ctx.fillRect(OUTER, heroY, BOX_W, HERO_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(OUTER, heroY + HERO_H);
  ctx.lineTo(OUTER + BOX_W, heroY + HERO_H);
  ctx.stroke();

  // Clean neutral dark image box (matches .modal-fish-img-container, NO colored background!)
  var artX = OUTER + BODY_PAD;
  var artY = heroY + 11;
  var artW = 148;
  var artH = 66;
  tsRoundRect(ctx, artX, artY, artW, artH, 8);
  ctx.fillStyle = '#0b1019';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.stroke();

  var fishImg = imgMap['/images/fish_' + f.id + '.webp'];
  if (fishImg && fishImg.naturalWidth > 0 && fishImg.naturalHeight > 0) {
    var fScale = Math.min((artW - 14) / fishImg.naturalWidth, (artH - 10) / fishImg.naturalHeight);
    var fw = fishImg.naturalWidth * fScale;
    var fh = fishImg.naturalHeight * fScale;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(fishImg, artX + (artW - fw) / 2, artY + (artH - fh) / 2, fw, fh);
    ctx.restore();
  }

  // Right of fish image: Fish Market 3-stat mini cards (Min | Today | Max)
  if (hasMarketStats) {
    var mStartX = artX + artW + 16;
    var mTotalW = (OUTER + BOX_W - BODY_PAD) - mStartX;
    var mGap = 8;
    var mW = Math.floor((mTotalW - mGap * 2) / 3);
    var mW3 = mTotalW - mW * 2 - mGap * 2;
    var mY = heroY + 13;
    var mH = 62;

    function drawHeroPriceCard(cx, cw, label, val, valColor, isHighlight) {
      tsRoundRect(ctx, cx, mY, cw, mH, 8);
      ctx.fillStyle = isHighlight ? 'rgba(16, 185, 129, 0.09)' : '#0c121d';
      ctx.fill();
      ctx.strokeStyle = isHighlight ? 'rgba(52, 211, 153, 0.36)' : 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#828e9e';
      ctx.font = '600 10.5px ' + fontFamily;
      ctx.fillText(tsFitText(ctx, label, cw - 12), cx + cw / 2, mY + 22);

      ctx.fillStyle = valColor;
      ctx.font = '800 15px ' + fontFamily;
      ctx.fillText(tsFitText(ctx, val, cw - 12), cx + cw / 2, mY + 47);
      ctx.textAlign = 'left';
    }

    var todayLbl = tr('modal_today_price') + (isMarketSunday ? ' 🔒' : '');
    if (knownMin !== null) {
      drawHeroPriceCard(mStartX, mW, tr('modal_min_price'), knownMin.toLocaleString(locale) + ' FB', '#f87171', false);
      drawHeroPriceCard(
        mStartX + mW + mGap, mW,
        todayLbl,
        priceInfo.isToday ? (priceInfo.primary + ' FB') : '—',
        priceInfo.isToday ? '#34d399' : '#64748b',
        priceInfo.isToday
      );
      drawHeroPriceCard(mStartX + (mW + mGap) * 2, mW3, tr('modal_max_price'), knownMax.toLocaleString(locale) + ' FB', '#34d399', false);
    } else if (estPrice) {
      drawHeroPriceCard(mStartX, mW, 'Min (~)', '~' + estPrice.min.toLocaleString(locale) + ' FB', 'rgba(251, 191, 36, 0.88)', false);
      drawHeroPriceCard(mStartX + mW + mGap, mW, tr('modal_est_price_badge'), estPrice.min.toLocaleString(locale) + '–' + estPrice.max.toLocaleString(locale) + ' FB', '#fde68a', false);
      drawHeroPriceCard(mStartX + (mW + mGap) * 2, mW3, 'Max (~)', '~' + estPrice.max.toLocaleString(locale) + ' FB', 'rgba(251, 191, 36, 0.88)', false);
    }
  }

  // ==================== 3. DETAILS GRID (.modal-details-grid) ====================
  var gridX = OUTER + BODY_PAD;
  var gridY = heroY + HERO_H + 14;
  tsRoundRect(ctx, gridX, gridY, INNER_W, GRID_H, 10);
  ctx.fillStyle = '#0c121d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.stroke();

  var c1X = gridX + GRID_PAD;
  var c2X = c1X + COL_W + COL_GAP;
  var gy = gridY + GRID_PAD;

  function drawDetailLabel(x, y, text) {
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11.5px ' + fontFamily;
    ctx.fillText(text, x, y + 11);
  }

  // Row 1: Locations | Suitable Baits
  drawDetailLabel(c1X, gy, fsStripEmojiPrefix(tr('modal_water_loc')));
  if (locLines.length === 0) {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillText(tr('loc_unspecified'), c1X, gy + 30);
  } else {
    var ly = gy + 20;
    for (var li = 0; li < locLines.length; li++) {
      var lx = c1X;
      for (var lci = 0; lci < locLines[li].length; lci++) {
        var chip = locLines[li][lci];
        tsDrawPill(
          ctx, lx, ly, chip.text,
          chip.isArea ? 'rgba(69, 160, 240, 0.14)' : 'rgba(255, 255, 255, 0.06)',
          chip.isArea ? 'rgba(69, 160, 240, 0.36)' : 'rgba(255, 255, 255, 0.12)',
          chip.isArea ? '#7dd3fc' : '#e2e8f0',
          7, 21, '600 11px ' + fontFamily, 5
        );
        lx += chip.width + 4;
      }
      ly += 25;
    }
  }

  drawDetailLabel(c2X, gy, fsStripEmojiPrefix(tr('modal_baits')));
  if (baitLines.length === 0) {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillText('—', c2X, gy + 30);
  } else {
    var by = gy + 20;
    for (var bli = 0; bli < baitLines.length; bli++) {
      var bxx = c2X;
      for (var bci = 0; bci < baitLines[bli].length; bci++) {
        var bItem = baitLines[bli][bci];
        bxx += fsDrawBaitPill(ctx, bxx, by, bItem, imgMap['/images/bait_' + bItem.bait + '.webp'], fontFamily) + 5;
      }
      by += 27;
    }
  }

  // Row 2: Catch Time | Season
  gy += gridRow1H + 14;
  drawDetailLabel(c1X, gy, fsStripEmojiPrefix(tr('modal_time')));
  var isSibiriHourly = !!(f && (!f.raw_times || f.raw_times.length === 0) && typeof isSibiriOnlyFish === 'function' && isSibiriOnlyFish(f));
  var timeIcon = f.is_night ? '🌙 ' : (isSibiriHourly ? '❄️ ' : '☀️ ');
  var timeBg = f.is_night ? 'rgba(99, 102, 241, 0.16)' : (isSibiriHourly ? 'rgba(56, 189, 248, 0.15)' : 'rgba(251, 191, 36, 0.12)');
  var timeBorder = f.is_night ? 'rgba(129, 140, 248, 0.38)' : (isSibiriHourly ? 'rgba(56, 189, 248, 0.36)' : 'rgba(251, 191, 36, 0.32)');
  var timeColor = f.is_night ? '#c7d2fe' : (isSibiriHourly ? '#7dd3fc' : '#fde68a');
  ctx.font = '700 11.5px ' + fontFamily;
  tsDrawPill(
    ctx, c1X, gy + 20,
    tsFitText(ctx, timeIcon + timeInfo.primary, COL_W - 18),
    timeBg, timeBorder, timeColor, 8, 22, '700 11.5px ' + fontFamily, 5
  );
  if (timeInfo.sub) {
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#828e9e';
    ctx.font = '600 10.5px ' + fontFamily;
    ctx.fillText(tsFitText(ctx, timeInfo.sub, COL_W), c1X + 2, gy + 56);
  }

  drawDetailLabel(c2X, gy, fsStripEmojiPrefix(tr('modal_season')));
  if (dateInfo.isSeasonal) {
    ctx.font = '700 11.5px ' + fontFamily;
    tsDrawPill(
      ctx, c2X, gy + 20,
      '📅 ' + tsFitText(ctx, dateInfo.text, COL_W - 36),
      'rgba(251, 146, 60, 0.14)', 'rgba(251, 146, 60, 0.38)', '#fdba74',
      8, 22, '700 11.5px ' + fontFamily, 5
    );
  } else {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9aa7b8';
    ctx.font = '500 12.5px ' + fontFamily;
    ctx.fillText(tr('date_all_year'), c2X, gy + 31);
  }

  // Row 3: Dimensions | Rarity
  gy += gridRow2H + 14;
  drawDetailLabel(c1X, gy, fsStripEmojiPrefix(tr('modal_dimensions')));
  ctx.textBaseline = 'middle';
  var dimY = gy + 31;
  var dx = c1X;
  var minStr = tr('dim_min', { val: f.min_l });
  var avgStr = tr('dim_avg', { val: f.avg_l });
  var maxStr = tr('dim_max', { val: f.max_l });
  ctx.font = '500 12px ' + fontFamily;
  ctx.fillStyle = '#9aa7b8';
  ctx.fillText(minStr + ' • ', dx, dimY);
  dx += ctx.measureText(minStr + ' • ').width;
  ctx.font = '700 12.5px ' + fontFamily;
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(avgStr, dx, dimY);
  dx += ctx.measureText(avgStr).width;
  ctx.font = '500 12px ' + fontFamily;
  ctx.fillStyle = '#9aa7b8';
  ctx.fillText(' • ' + maxStr, dx, dimY);

  drawDetailLabel(c2X, gy, fsStripEmojiPrefix(tr('modal_rarity')));
  if (rarityLabel && rarityColors) {
    tsDrawPill(
      ctx, c2X, gy + 20, rarityLabel,
      rarityColors.bg, rarityColors.border, rarityColors.text,
      8, 22, '800 11px ' + fontFamily, 6
    );
  } else {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillText('--', c2X, gy + 31);
  }

  // Full-width objective requirement rows inside .modal-details-grid
  if (fullReqRows.length > 0) {
    gy += gridRow3H + 10;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(c1X, gy - 2);
    ctx.lineTo(gridX + INNER_W - GRID_PAD, gy - 2);
    ctx.stroke();

    for (var ri = 0; ri < fullReqRows.length; ri++) {
      var rr = fullReqRows[ri];
      var ryTop = gy + 4;
      drawDetailLabel(c1X, ryTop, rr.label);
      var rx = c1X;
      var rvY = ryTop + 18;
      if (rr.type === 'club') {
        rx += tsDrawPill(
          ctx, rx, rvY, rr.data.pill,
          'rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0.40)', '#fbbf24',
          8, 20, '800 11px ' + fontFamily, 5
        ) + 8;
        if (rr.data.desc) {
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '500 11.5px ' + fontFamily;
          ctx.fillText(tsFitText(ctx, rr.data.desc, gridX + INNER_W - GRID_PAD - rx), rx, rvY + 10);
        }
      } else if (rr.type === 'fruit') {
        for (var fi = 0; fi < rr.data.length; fi++) {
          if (fi > 0) {
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#7e8fa6';
            ctx.font = '700 11px ' + fontFamily;
            ctx.fillText('→', rx + 1, rvY + 10);
            rx += 15;
          }
          rx += tsDrawPill(
            ctx, rx, rvY, rr.data[fi],
            'rgba(251, 146, 60, 0.15)', 'rgba(251, 146, 60, 0.38)', '#fed7aa',
            7, 20, '700 10.5px ' + fontFamily, 5
          ) + 4;
        }
      } else if (rr.type === 'fossil') {
        ['A', 'B', 'C', 'D', 'E'].forEach(function (letter) {
          rx += tsDrawPill(
            ctx, rx, rvY, letter,
            'rgba(217, 119, 6, 0.16)', 'rgba(245, 158, 11, 0.40)', '#fde68a',
            8, 20, '800 11px ' + fontFamily, 5
          ) + 5;
        });
      } else if (rr.type === 'dec') {
        tsDrawPill(
          ctx, rx, rvY, '🛋️ ' + rr.data,
          'rgba(168, 85, 247, 0.15)', 'rgba(192, 132, 252, 0.38)', '#e9d5ff',
          8, 20, '700 11px ' + fontFamily, 5
        );
      }
      gy += reqRowH;
    }
  }

  // ==================== 4. SMART BAIT ADVISOR BOX ====================
  var afterGridY = gridY + GRID_H;
  if (ADVISOR_H > 0) {
    var advY = afterGridY + 12;
    tsRoundRect(ctx, gridX, advY, INNER_W, ADVISOR_H, 10);
    ctx.fillStyle = '#0c121d';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11.5px ' + fontFamily;
    ctx.fillText('🎯 ' + fsStripEmojiPrefix(tr('advisor_title')), gridX + 14, advY + 22);

    var ay = advY + 32;
    for (var si = 0; si < visibleAdvisorSpots.length; si++) {
      var spot = visibleAdvisorSpots[si];
      var isTopSpot = (si === 0);
      tsRoundRect(ctx, gridX + 12, ay, INNER_W - 24, 28, 6);
      ctx.fillStyle = isTopSpot ? 'rgba(16, 185, 129, 0.09)' : 'rgba(255, 255, 255, 0.025)';
      ctx.fill();
      ctx.strokeStyle = isTopSpot ? 'rgba(52, 211, 153, 0.32)' : 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();

      var spotLocName = window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(spot.locKey, lang) : spot.locKey;
      var spotAreaName = spot.placeKey
        ? (window.FISHAO_I18N ? window.FISHAO_I18N.getLocationName(spot.placeKey, lang) : spot.placeKey)
        : '';
      var spotLabel = spotAreaName ? (spotLocName + ' · 📍 ' + spotAreaName) : spotLocName;

      ctx.textBaseline = 'middle';
      ctx.fillStyle = isTopSpot ? '#eef1f5' : '#cbd5e1';
      ctx.font = (isTopSpot ? '700' : '600') + ' 11.5px ' + fontFamily;
      ctx.fillText(tsFitText(ctx, (isTopSpot ? '★ ' : '') + spotLabel, 255), gridX + 22, ay + 14.5);

      var spotBaits = (spot.baits || []).slice(0, 2);
      var sbx = gridX + 290;
      var maxSbX = gridX + INNER_W - 18;
      for (var sbi = 0; sbi < spotBaits.length; sbi++) {
        var sb = spotBaits[sbi];
        var sbLabel = window.FISHAO_I18N ? window.FISHAO_I18N.getBaitName(sb.bait, lang) : sb.bait;
        var sbChance = sb.chancePct === 100 ? '100%' : ('~' + sb.chancePct + '%');
        var sbComp = sb.competitorCount === 0 ? '0' : ('+' + sb.competitorCount);
        var isTopBait = (sbi === 0);
        ctx.font = (isTopBait ? '700' : '600') + ' 11px ' + fontFamily;
        var sbW = 6 + 14 + 4 + ctx.measureText(sbLabel).width + 6;
        ctx.font = '800 9.5px ' + fontFamily;
        sbW += 4 + ctx.measureText(sbChance).width + 8;
        sbW += 4 + ctx.measureText(sbComp).width + 8;
        if (sbx + sbW > maxSbX && sbi > 0) break;
        sbW = Math.min(sbW, maxSbX - sbx);
        var sbItem = {
          bait: sb.bait,
          label: sbLabel,
          chanceText: sbChance,
          compText: sbComp,
          isBest: isTopBait && isTopSpot,
          width: sbW
        };
        sbx += fsDrawBaitPill(ctx, sbx, ay + 2.5, sbItem, imgMap['/images/bait_' + sb.bait + '.webp'], fontFamily) + 6;
      }
      ay += 34;
    }

    if (extraAdvisorCount > 0) {
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#7e8fa6';
      ctx.font = '600 10.5px ' + fontFamily;
      ctx.fillText('+' + extraAdvisorCount + ' ' + fsStripEmojiPrefix(tr('col_loc')).toLowerCase(), gridX + 14, ay + 9);
    }
  }

  // ==================== 5. MODAL FOOTER (HIGHLIGHTED WEB LINK, NO CITY) ====================
  var footTopY = OUTER + BOX_H - FOOT_H;
  ctx.fillStyle = '#111824';
  ctx.fillRect(OUTER, footTopY, BOX_W, FOOT_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(OUTER, footTopY);
  ctx.lineTo(OUTER + BOX_W, footTopY);
  ctx.stroke();

  // Prominent highlighted website badge on left
  var sitePillW = tsDrawPill(
    ctx, OUTER + BODY_PAD, footTopY + 11, '🌐  fishao-tracker.cz',
    'rgba(56, 189, 248, 0.16)', 'rgba(56, 189, 248, 0.48)', '#7dd3fc',
    11, 26, '800 12.5px ' + fontFamily, 7
  );
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 11.5px ' + fontFamily;
  ctx.fillText('FISHAO Tracker', OUTER + BODY_PAD + sitePillW + 10, footTopY + FOOT_H / 2 + 0.5);

  // Right: date only (+ UTC only when UTC mode is explicitly selected, never city name)
  var dateStr = '';
  try { dateStr = new Date().toLocaleDateString(locale); } catch (e) { }
  var rightFootStr = tzMode === 'utc' ? (dateStr + '  •  UTC') : dateStr;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7e8fa6';
  ctx.font = '600 11.5px ' + fontFamily;
  ctx.fillText(rightFootStr, OUTER + BOX_W - BODY_PAD, footTopY + FOOT_H / 2 + 0.5);
  ctx.textAlign = 'left';

  ctx.restore();
  return canvas;
}

function ensureFishSnapshotModalOverlay() {
  var overlay = document.getElementById('fishSnapshotModalOverlay');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'fishSnapshotModalOverlay';
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'fishSnapshotModalTitle');
  overlay.onclick = function (e) {
    if (e.target === overlay) closeFishSnapshotModal();
  };

  overlay.innerHTML =
    '<div class="modal-box fish-snapshot-modal-box" id="fishSnapshotModalBox">' +
      '<div class="modal-header">' +
        '<span class="modal-title" id="fishSnapshotModalTitle"></span>' +
        '<button type="button" class="modal-close" aria-label="Close" onclick="window.fishaoApp.closeFishSnapshotModal()">&times;</button>' +
      '</div>' +
      '<div class="modal-body table-snapshot-body">' +
        '<div class="table-snapshot-controls fish-snapshot-controls">' +
          '<div class="ts-control-row fish-snapshot-top-row">' +
            '<div class="fish-snapshot-lang-group">' +
              '<label class="ts-control-label" id="fsLangLabel" for="fsLangSelect"></label>' +
              '<select id="fsLangSelect" class="lang-select ts-lang-select" onchange="window.fishaoApp.selectFishSnapshotLang(this.value)"></select>' +
            '</div>' +
            '<button type="button" id="fsTzToggleBtn" class="pill-btn ts-opt-btn" onclick="window.fishaoApp.toggleFishSnapshotTz()"></button>' +
          '</div>' +
        '</div>' +
        '<div class="guide-snapshot-preview-wrap table-snapshot-preview-wrap">' +
          '<div id="fsSnapshotLoading" class="guide-snapshot-loading" style="display:none;"></div>' +
          '<img id="fsSnapshotPreviewImg" class="guide-snapshot-preview-img" alt="">' +
        '</div>' +
        '<div class="guide-snapshot-actions">' +
          '<button type="button" id="fsCopyBtn" class="pill-btn active" onclick="window.fishaoApp.copyFishSnapshotToClipboard()"></button>' +
          '<button type="button" id="fsDownloadBtn" class="pill-btn" onclick="window.fishaoApp.downloadFishSnapshotPng()"></button>' +
        '</div>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);
  return overlay;
}

function renderFishSnapshotModalControls() {
  var st = _fishSnapshotState;
  var lang = st.lang;
  var fishObj = (typeof getFishById === 'function') ? getFishById(st.fishId) : null;
  var uiFishName = fishObj
    ? (window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(fishObj) : fishObj.name)
    : '';

  var titleEl = document.getElementById('fishSnapshotModalTitle');
  if (titleEl) {
    titleEl.textContent = t('fish_snapshot_modal_title') + (uiFishName ? (' – ' + uiFishName) : '');
  }
  var langLbl = document.getElementById('fsLangLabel');
  if (langLbl) langLbl.textContent = t('guide_snapshot_lang_label');

  var langSelectEl = document.getElementById('fsLangSelect');
  if (langSelectEl) {
    var langs = tsGetLanguages();
    langSelectEl.setAttribute('aria-label', t('guide_snapshot_lang_label'));
    langSelectEl.innerHTML = langs.map(function (item) {
      var lbl = (item.flag ? (item.flag + ' ') : '') + (item.label || item.code.toUpperCase()) + (item.short ? (' (' + item.short + ')') : '');
      return '<option value="' + escapeHtml(item.code) + '"' + (item.code === lang ? ' selected' : '') + '>' + escapeHtml(lbl) + '</option>';
    }).join('');
    langSelectEl.value = lang;
  }

  var tzBtn = document.getElementById('fsTzToggleBtn');
  if (tzBtn) {
    tzBtn.textContent = st.tzMode === 'utc' ? '🌐 UTC' : ('📍 ' + t('tz_local_short'));
    tzBtn.classList.toggle('active', st.tzMode === 'utc');
    tzBtn.title = t('table_snapshot_tz_title');
  }

  var canCopy = !!(typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === 'function');
  var copyBtn = document.getElementById('fsCopyBtn');
  var dlBtn = document.getElementById('fsDownloadBtn');
  if (copyBtn) {
    copyBtn.textContent = t('guide_snapshot_copy_btn');
    copyBtn.style.display = canCopy ? '' : 'none';
  }
  if (dlBtn) {
    dlBtn.textContent = t('guide_snapshot_download_btn');
    dlBtn.classList.toggle('active', !canCopy);
  }
}

async function regenerateFishSnapshotPreview() {
  var overlay = document.getElementById('fishSnapshotModalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;

  var st = _fishSnapshotState;
  var lang = tsNormalizeLang(st.lang || getLang());
  st.lang = lang;
  var seq = ++_fishSnapshotRenderSeq;

  renderFishSnapshotModalControls();

  var imgEl = document.getElementById('fsSnapshotPreviewImg');
  var loadingEl = document.getElementById('fsSnapshotLoading');
  var copyBtn = document.getElementById('fsCopyBtn');
  var dlBtn = document.getElementById('fsDownloadBtn');

  var needsLoad = !!(window.FISHAO_I18N &&
    typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function' &&
    typeof window.FISHAO_I18N.isLangLoaded === 'function' &&
    !window.FISHAO_I18N.isLangLoaded(lang));

  if (needsLoad || !st.dataUrl) {
    if (loadingEl) {
      loadingEl.textContent = t('guide_snapshot_generating');
      loadingEl.style.display = '';
    }
    if (!st.dataUrl && imgEl) imgEl.style.display = 'none';
    if (copyBtn) copyBtn.disabled = true;
    if (dlBtn) dlBtn.disabled = true;
  }

  if (window.FISHAO_I18N && typeof window.FISHAO_I18N.ensureLangChainLoaded === 'function') {
    var loaded = true;
    try {
      loaded = await window.FISHAO_I18N.ensureLangChainLoaded(lang);
    } catch (err) {
      loaded = false;
    }
    if (seq !== _fishSnapshotRenderSeq || !overlay.classList.contains('active')) return;
    if (!loaded && needsLoad && typeof showToast === 'function') {
      showToast(t('guide_snapshot_lang_load_error'), 'error');
    }
  }

  var canvas = await renderFishDetailSnapshotCanvas(st);
  if (!canvas || seq !== _fishSnapshotRenderSeq || !overlay.classList.contains('active')) return;

  var dataUrl = canvas.toDataURL('image/png');
  st.dataUrl = dataUrl;
  st.canvas = canvas;
  st.blob = null;
  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob(function (blob) {
      if (_fishSnapshotState.canvas === canvas) {
        _fishSnapshotState.blob = blob;
      }
    }, 'image/png');
  }

  if (loadingEl) loadingEl.style.display = 'none';
  if (imgEl) {
    imgEl.src = dataUrl;
    imgEl.alt = t('fish_snapshot_modal_title') + ' (' + lang.toUpperCase() + ')';
    imgEl.style.display = '';
  }
  if (copyBtn) copyBtn.disabled = false;
  if (dlBtn) dlBtn.disabled = false;
}

function openFishSnapshotModal(optFishId) {
  if (typeof document === 'undefined') return;
  var fid = (optFishId !== undefined && optFishId !== null)
    ? Number(optFishId)
    : (typeof selectedModalFishId !== 'undefined' && selectedModalFishId ? Number(selectedModalFishId) : null);
  if (!fid) return;

  var fishObj = (typeof getFishById === 'function') ? getFishById(fid) : null;
  if (!fishObj) return;

  _fishSnapshotState = {
    fishId: fid,
    lang: tsNormalizeLang(getLang()),
    tzMode: (typeof timezoneMode !== 'undefined' && timezoneMode === 'utc') ? 'utc' : 'local',
    dataUrl: '',
    blob: null,
    canvas: null
  };

  var overlay = ensureFishSnapshotModalOverlay();
  overlay.classList.add('active');
  if (typeof window.syncModalBodyLock === 'function') {
    window.syncModalBodyLock();
  }

  regenerateFishSnapshotPreview();
}

function closeFishSnapshotModal() {
  var overlay = document.getElementById('fishSnapshotModalOverlay');
  if (!overlay) return;
  _fishSnapshotRenderSeq++;
  overlay.classList.remove('active');
  if (typeof window.syncModalBodyLock === 'function') {
    window.syncModalBodyLock();
  }
}

function refreshOpenFishSnapshot() {
  var overlay = document.getElementById('fishSnapshotModalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;
  regenerateFishSnapshotPreview();
}

function selectFishSnapshotLang(langCode) {
  _fishSnapshotState.lang = tsNormalizeLang(langCode);
  regenerateFishSnapshotPreview();
}

function toggleFishSnapshotTz() {
  _fishSnapshotState.tzMode = (_fishSnapshotState.tzMode === 'utc') ? 'local' : 'utc';
  regenerateFishSnapshotPreview();
}

function downloadFishSnapshotPng() {
  var st = _fishSnapshotState;
  if (!st.dataUrl || typeof document === 'undefined') return;
  var langSuffix = st.lang ? ('-' + st.lang) : '';
  var f = (typeof getFishById === 'function') ? getFishById(st.fishId) : null;
  var fn = f ? (window.FISHAO_I18N ? window.FISHAO_I18N.getFishName(f, st.lang) : f.name) : ('fish-' + st.fishId);
  var base = 'fishao-' + tsSlugify(fn);
  if (window.FISHAO_SNAPSHOT_UTILS) {
    window.FISHAO_SNAPSHOT_UTILS.downloadDataUrl(st.dataUrl, base + langSuffix + '.png', 'fish_snapshot_downloaded_toast');
  }
}

async function copyFishSnapshotToClipboard() {
  if (window.FISHAO_SNAPSHOT_UTILS) {
    return window.FISHAO_SNAPSHOT_UTILS.copySnapshotToClipboard(_fishSnapshotState, downloadFishSnapshotPng, 'fish_snapshot_copied_toast');
  }
}
