/**
 * FISHAO Tracker – Redesign Quick Poll & Community Feedback / Bug Tracker (js/feedback.js)
 * -----------------------------------------------------------------------------------------
 * 1. Non-blocking delayed corner poll ("How do you like the new design?") toggled by admin
 *    via /fishao_market/config.feedbackPromptEnabled and persisted in /redesign_feedback/{uid}.
 * 2. Full Feedback & Ideas Modal:
 *    - Public moderated Ideas & Roadmap board with atomic 1-vote-per-player upvoting
 *    - Private bug / fish-data / translation submission with auto-captured non-PII context
 *    - "My Reports" status tracker with admin replies
 *    - Admin moderation queue with 1-click publish, status/reply editor, redesign poll stats,
 *      and 1-click pre-filled GitHub Issue link generator.
 * Zero permanent onSnapshot listeners: all reads happen strictly on demand.
 */

var FEEDBACK_GITHUB_ISSUES_URL = 'https://github.com/grasski/fishao-fun/issues/new';
var REDESIGN_FEEDBACK_STORAGE_PREFIX = 'fishao_redesign_fb_v1_';
var FEEDBACK_SEEN_STORAGE_PREFIX = 'fishao_fb_seen_v1_';
var FEEDBACK_NOTIFY_CACHE_PREFIX = 'fishao_fb_notify_v1_';
var FEEDBACK_NOTIFY_COOLDOWN_MS = 15 * 60 * 1000;
var WHATS_NEW_STORAGE_KEY = 'fishao_whats_new_seen_v1';
var WHATS_NEW_POST_RELOAD_KEY = 'fishao_open_whats_new_after_reload';
var WHATS_NEW_RELEASES = [
  {
    id: '2026-12-16-breeder-rex',
    releasedAtUtc: '2026-12-16T00:00:00Z',
    autoShow: true,
    expiresAtUtc: '2026-12-21T23:59:59Z',
    introKey: 'wn_r6_intro',
    items: [
      { icon: 'icon-pond', color: 'is-green', titleKey: 'wn_r6_item1_title', descKey: 'wn_r6_item1_desc' },
      { icon: 'icon-calc', color: 'is-blue', titleKey: 'wn_r6_item2_title', descKey: 'wn_r6_item2_desc' },
      { icon: 'icon-home', color: 'is-purple', titleKey: 'wn_r6_item3_title', descKey: 'wn_r6_item3_desc' }
    ]
  },
  {
    id: '2026-12-14-factory-tools',
    releasedAtUtc: '2026-12-14T00:00:00Z',
    // Auto-popup disabled for this release (viewable on demand via footer "What's new")
    autoShow: false,
    expiresAtUtc: '2026-12-19T23:59:59Z',
    introKey: 'wn_r2_intro',
    items: [
      { icon: 'icon-sparkles', color: 'is-gold', titleKey: 'wn_r2_item5_title', descKey: 'wn_r2_item5_desc', inlineIcon: 'icon-lightbulb' },
      { icon: 'icon-home', color: 'is-blue', titleKey: 'wn_r2_item1_title', descKey: 'wn_r2_item1_desc' },
      { icon: 'icon-tree', color: 'is-green', titleKey: 'wn_r2_item2_title', descKey: 'wn_r2_item2_desc' },
      { icon: 'icon-calc', color: 'is-purple', titleKey: 'wn_r2_item3_title', descKey: 'wn_r2_item3_desc' },
      { icon: 'icon-coins', color: 'is-gold', titleKey: 'wn_r2_item4_title', descKey: 'wn_r2_item4_desc' }
    ]
  },
  {
    id: '2026-12-redesign-v2',
    releasedAtUtc: '2026-12-13T00:00:00Z',
    expiresAtUtc: '2026-12-18T23:59:59Z',
    introKey: 'wn_intro',
    items: [
      { icon: 'icon-sliders', color: 'is-blue', titleKey: 'wn_item1_title', descKey: 'wn_item1_desc' },
      { icon: 'icon-coins', color: 'is-gold', titleKey: 'wn_item2_title', descKey: 'wn_item2_desc' },
      { icon: 'icon-lightbulb', color: 'is-green', titleKey: 'wn_item3_title', descKey: 'wn_item3_desc' },
      { icon: 'icon-edit', color: 'is-purple', titleKey: 'wn_item4_title', descKey: 'wn_item4_desc' }
    ]
  },
  {
    id: '2026-12-11-sibiri-raft-fossils',
    releasedAtUtc: '2026-12-11T00:00:00Z',
    autoShow: false,
    expiresAtUtc: '2026-12-16T23:59:59Z',
    introKey: 'wn_r3_intro',
    items: [
      { icon: 'icon-snowflake', color: 'is-blue', titleKey: 'wn_r3_item1_title', descKey: 'wn_r3_item1_desc' },
      { icon: 'icon-raft', color: 'is-gold', titleKey: 'wn_r3_item2_title', descKey: 'wn_r3_item2_desc' },
      { icon: 'icon-fossil', color: 'is-green', titleKey: 'wn_r3_item3_title', descKey: 'wn_r3_item3_desc' },
      { icon: 'icon-cart', color: 'is-purple', titleKey: 'wn_r3_item4_title', descKey: 'wn_r3_item4_desc' }
    ]
  },
  {
    id: '2026-12-06-tools-guide',
    releasedAtUtc: '2026-12-06T00:00:00Z',
    autoShow: false,
    expiresAtUtc: '2026-12-11T23:59:59Z',
    introKey: 'wn_r4_intro',
    items: [
      { icon: 'icon-target', color: 'is-blue', titleKey: 'wn_r4_item1_title', descKey: 'wn_r4_item1_desc' },
      { icon: 'icon-calc', color: 'is-gold', titleKey: 'wn_r4_item2_title', descKey: 'wn_r4_item2_desc' },
      { icon: 'icon-book', color: 'is-green', titleKey: 'wn_r4_item3_title', descKey: 'wn_r4_item3_desc' },
      { icon: 'icon-users', color: 'is-purple', titleKey: 'wn_r4_item4_title', descKey: 'wn_r4_item4_desc' }
    ]
  },
  {
    id: '2026-12-01-herb-moray-plan',
    releasedAtUtc: '2026-12-01T00:00:00Z',
    autoShow: false,
    expiresAtUtc: '2026-12-06T23:59:59Z',
    introKey: 'wn_r5_intro',
    items: [
      { icon: 'icon-sparkles', color: 'is-green', titleKey: 'wn_r5_item1_title', descKey: 'wn_r5_item1_desc' },
      { icon: 'icon-trophy', color: 'is-gold', titleKey: 'wn_r5_item2_title', descKey: 'wn_r5_item2_desc' },
      { icon: 'icon-list', color: 'is-blue', titleKey: 'wn_r5_item3_title', descKey: 'wn_r5_item3_desc' },
      { icon: 'icon-pin', color: 'is-purple', titleKey: 'wn_r5_item4_title', descKey: 'wn_r5_item4_desc' }
    ]
  }
];
var WHATS_NEW_RELEASE = WHATS_NEW_RELEASES[0];
var FEEDBACK_PROMPT_DELAY_MS = 20 * 1000;
var FEEDBACK_CACHE_TTL_MS = 2 * 60 * 1000;

var FEEDBACK_TYPES = ['bug', 'fish_data', 'idea', 'translation', 'other'];
var FEEDBACK_STATUSES = ['new', 'approved', 'planned', 'in_progress', 'done', 'rejected'];
var PUBLIC_ROADMAP_STATUS_ORDER = { in_progress: 0, planned: 1, approved: 2, done: 3 };

var _feedbackActiveTab = 'roadmap';
var _feedbackRoadmapFilter = 'all';
var _feedbackSubmitType = 'bug';
var _feedbackSubmitFishId = null;
var _feedbackAdminStatusFilter = 'new';
var _feedbackAdminTypeFilter = 'all';
var _feedbackAdminPollFilter = 'all';

var _feedbackPublicItems = [];
var _feedbackPublicLoadedAt = 0;
var _feedbackMyItems = [];
var _feedbackMyLoadedAt = 0;
var _feedbackAdminItems = [];
var _feedbackAdminLoadedAt = 0;
var _feedbackPollEntries = [];
var _feedbackPollLoadedAt = 0;
var _feedbackUnreadMyCount = 0;
var _feedbackAdminNewCount = 0;
var _feedbackMinePrevSeenMs = 0;
var _feedbackNotifyCheckInFlight = false;

var _redesignPromptTimer = null;
var _redesignSelectedRating = '';
var _redesignHasCheckedRemote = false;
var _myRedesignFeedback = null;
var _modalPollEditing = false;
var _modalPollIsUpdatingExisting = false;
var _feedbackLastAuthUid = null;

async function getFeedbackFsModule() {
  if (!isFirebaseConfigured || !db || typeof getFirestoreModule !== 'function') return null;
  try {
    return await getFirestoreModule();
  } catch (e) {
    return null;
  }
}

/* ===================================================================
   PURE VALIDATION, SORTING & HELPER UTILITIES (UNIT-TESTABLE)
   =================================================================== */

function validateFeedbackPlainText(raw, minLen, maxLen) {
  var text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').trim();
  if (text.length < minLen) {
    return { ok: false, text: text, errorKey: 'fb_err_too_short' };
  }
  if (text.length > maxLen) {
    return { ok: false, text: text, errorKey: 'fb_err_too_long' };
  }
  if (/[<>]/.test(text) || /(?:javascript:|vbscript:|data:)/i.test(text)) {
    return { ok: false, text: text, errorKey: 'fb_err_invalid_chars' };
  }
  return { ok: true, text: text, errorKey: null };
}

function buildFeedbackSlotId(uid, dateISO, slot) {
  var s = parseInt(slot, 10);
  if (!uid || !dateISO || !(s >= 1 && s <= 3)) return '';
  return String(uid) + '_' + String(dateISO) + '_' + String(s);
}

function pickAvailableFeedbackSlot(uid, dateISO, existingIds) {
  var used = new Set(Array.isArray(existingIds) ? existingIds : []);
  for (var slot = 1; slot <= 3; slot++) {
    var candidate = buildFeedbackSlotId(uid, dateISO, slot);
    if (candidate && !used.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function getFeedbackTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  var parsed = Date.parse(String(val));
  return isNaN(parsed) ? 0 : parsed;
}

function isFeedbackItemUnread(item, seenTsMs) {
  if (!item || typeof item !== 'object') return false;
  var seen = (typeof seenTsMs === 'number' && isFinite(seenTsMs) && seenTsMs > 0) ? seenTsMs : 0;
  var hasReply = !!(item.adminReply && String(item.adminReply).trim().length > 0);
  var hasStatusChange = !!(item.status && item.status !== 'new');
  var isPublished = item.isPublic === true;
  if (!hasReply && !hasStatusChange && !isPublished) return false;
  var replyMs = getFeedbackTimestampMs(item.adminReplyAt);
  var updatedMs = getFeedbackTimestampMs(item.updatedAt);
  var createdMs = getFeedbackTimestampMs(item.createdAt);
  if (hasReply && replyMs > 0 && replyMs > seen) return true;
  var changeMs = Math.max(updatedMs, replyMs);
  if (changeMs <= 0) return false;
  if (!hasReply && createdMs > 0 && changeMs <= createdMs + 1000) return false;
  return changeMs > seen;
}

function countUnreadFeedbackItems(items, seenTsMs) {
  if (!Array.isArray(items) || !items.length) return 0;
  var cnt = 0;
  for (var i = 0; i < items.length; i++) {
    if (isFeedbackItemUnread(items[i], seenTsMs)) cnt++;
  }
  return cnt;
}

function getFeedbackMaxChangeMs(items) {
  var maxMs = 0;
  if (!Array.isArray(items)) return 0;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) continue;
    var m = Math.max(
      getFeedbackTimestampMs(it.updatedAt),
      getFeedbackTimestampMs(it.adminReplyAt),
      getFeedbackTimestampMs(it.createdAt)
    );
    if (m > maxMs) maxMs = m;
  }
  return maxMs;
}

function getFeedbackHeaderBadgeState(opts) {
  var o = opts || {};
  var my = Math.max(0, parseInt(o.unreadMyCount, 10) || 0);
  var adm = o.isAdmin ? Math.max(0, parseInt(o.adminNewCount, 10) || 0) : 0;
  var total = my + adm;
  var defaultTab = my > 0 ? 'mine' : (adm > 0 ? 'admin' : 'roadmap');
  return {
    total: total,
    unreadMyCount: my,
    adminNewCount: adm,
    defaultTab: defaultTab
  };
}

function sortPublicFeedbackItems(items) {
  return (Array.isArray(items) ? items.slice() : []).sort(function (a, b) {
    var oa = (a && a.status in PUBLIC_ROADMAP_STATUS_ORDER) ? PUBLIC_ROADMAP_STATUS_ORDER[a.status] : 9;
    var ob = (b && b.status in PUBLIC_ROADMAP_STATUS_ORDER) ? PUBLIC_ROADMAP_STATUS_ORDER[b.status] : 9;
    if (oa !== ob) return oa - ob;
    var va = (a && typeof a.voteCount === 'number') ? a.voteCount : 0;
    var vb = (b && typeof b.voteCount === 'number') ? b.voteCount : 0;
    if (vb !== va) return vb - va;
    return getFeedbackTimestampMs(b && b.createdAt) - getFeedbackTimestampMs(a && a.createdAt);
  });
}

function computeFeedbackVoteToggle(voterUids, uid) {
  var cleanUid = String(uid || '').trim();
  var list = Array.isArray(voterUids) ? voterUids.slice() : [];
  var unique = [];
  var seen = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var v = String(list[i] || '').trim();
    if (v && !seen[v]) {
      seen[v] = true;
      unique.push(v);
    }
  }
  if (!cleanUid) {
    return { voterUids: unique, voteCount: unique.length, voted: false };
  }
  var idx = unique.indexOf(cleanUid);
  var voted;
  if (idx !== -1) {
    unique.splice(idx, 1);
    voted = false;
  } else {
    if (unique.length >= 500) {
      return { voterUids: unique, voteCount: unique.length, voted: false, limitReached: true };
    }
    unique.push(cleanUid);
    voted = true;
  }
  return { voterUids: unique, voteCount: unique.length, voted: voted };
}

function getFeedbackViewportKind(widthPx) {
  var w = (typeof widthPx === 'number' && widthPx > 0)
    ? widthPx
    : (typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280);
  if (w <= 640) return 'mobile';
  if (w <= 1024) return 'tablet';
  return 'desktop';
}

function buildFeedbackContextSnapshot() {
  var lang = (typeof getLang === 'function') ? getLang() : 'cs';
  if (['cs', 'en', 'pl', 'nl', 'ro', 'tr'].indexOf(lang) === -1) lang = 'cs';
  var view = (typeof currentView !== 'undefined' && currentView) ? String(currentView).slice(0, 40) : 'all';
  var w = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 0;
  var h = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 0;
  var screenStr = (w && h) ? (w + 'x' + h) : 'unknown';
  var appVer = (typeof window !== 'undefined' && window.FISHAO_APP_VERSION)
    ? String(window.FISHAO_APP_VERSION).slice(0, 32)
    : 'dev';
  return {
    view: view,
    lang: lang,
    viewport: getFeedbackViewportKind(w),
    screen: screenStr,
    appVersion: appVer
  };
}

function shouldShowRedesignPrompt(opts) {
  var o = opts || {};
  if (!o.isSignedIn) return false;
  if (o.promptEnabled === false) return false;
  if (o.alreadyDone) return false;
  if (o.hasOpenModal) return false;
  if (o.hasCookieBanner) return false;
  return true;
}

function findFeedbackFishById(fishId) {
  var num = Number(fishId);
  if (!isFinite(num) || num <= 0) return null;
  if (typeof fishById !== 'undefined' && fishById) {
    if (typeof fishById.get === 'function') {
      var fromMap = fishById.get(num) || fishById.get(String(num));
      if (fromMap) return fromMap;
    } else if (fishById[num] || fishById[String(num)]) {
      return fishById[num] || fishById[String(num)];
    }
  }
  if (typeof allFishes !== 'undefined' && Array.isArray(allFishes)) {
    for (var i = 0; i < allFishes.length; i++) {
      if (Number(allFishes[i].id) === num) return allFishes[i];
    }
  }
  return null;
}

function getFeedbackFishDisplayName(fishId) {
  var f = findFeedbackFishById(fishId);
  if (!f) return '';
  if (typeof window !== 'undefined' && window.FISHAO_I18N && typeof window.FISHAO_I18N.getFishName === 'function') {
    return window.FISHAO_I18N.getFishName(f) || f.name || '';
  }
  if (typeof getLocalizedFishName === 'function') {
    return getLocalizedFishName(f) || f.name || '';
  }
  return f.name || '';
}

function buildGitHubIssuePrefillUrl(item) {
  if (!item) return FEEDBACK_GITHUB_ISSUES_URL;
  var typeLabelMap = {
    bug: 'bug',
    fish_data: 'bug',
    idea: 'enhancement',
    translation: 'documentation',
    other: 'question'
  };
  var prefixMap = {
    bug: '[Bug] ',
    fish_data: '[Fish Data] ',
    idea: '[Idea] ',
    translation: '[i18n] ',
    other: '[Feedback] '
  };
  var title = (prefixMap[item.type] || '') + String(item.title || '').trim();
  var lines = [];
  lines.push('### Popis / Description');
  lines.push(String(item.description || '').trim());
  lines.push('');
  lines.push('### Metadata');
  lines.push('- **Type:** `' + String(item.type || 'other') + '`');
  if (item.fishId) {
    var fishNameStr = getFeedbackFishDisplayName(item.fishId);
    var fishLabel = fishNameStr ? ('#' + item.fishId + ' ' + fishNameStr) : ('#' + item.fishId);
    lines.push('- **Fish:** ' + fishLabel);
  }
  lines.push('- **Reported by:** ' + String(item.authorName || 'Player'));
  if (item.context) {
    var c = item.context;
    lines.push('- **Context:** view=`' + (c.view || '') + '`, lang=`' + (c.lang || '') + '`, viewport=`' + (c.viewport || '') + '` (`' + (c.screen || '') + '`), version=`' + (c.appVersion || '') + '`');
  }
  if (item.type === 'idea' && typeof item.voteCount === 'number') {
    lines.push('- **Community votes:** ' + item.voteCount);
  }
  var params = new URLSearchParams();
  params.set('title', title);
  params.set('body', lines.join('\n'));
  var ghLabel = typeLabelMap[item.type] || '';
  if (ghLabel) params.set('labels', ghLabel);
  return FEEDBACK_GITHUB_ISSUES_URL + '?' + params.toString();
}

function getFeedbackAuthorDisplayName() {
  if (typeof userProfile !== 'undefined' && userProfile && userProfile.displayName) {
    var dn = String(userProfile.displayName).replace(/[<>]/g, '').trim().slice(0, 40);
    if (dn) return dn;
  }
  return 'Fishao Player';
}

function getFeedbackUtcDateISO() {
  if (typeof getTodayISO === 'function') return getTodayISO();
  return new Date().toISOString().slice(0, 10);
}

function formatFeedbackDate(tsVal) {
  var ms = getFeedbackTimestampMs(tsVal);
  if (!ms) return '';
  try {
    var loc = (typeof getLocale === 'function') ? getLocale() : 'cs-CZ';
    return new Date(ms).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/* ===================================================================
   ADMIN CONFIG TOGGLE FOR REDESIGN CORNER POLL
   =================================================================== */

function isFeedbackPromptEnabled() {
  return (typeof feedbackPromptEnabled === 'undefined') ? true : (feedbackPromptEnabled !== false);
}

function syncFeedbackPromptVisibility() {
  var enabled = isFeedbackPromptEnabled();
  var btns = [
    { btn: document.getElementById('btnAdminToggleFeedbackPrompt'), txt: document.getElementById('btnAdminToggleFeedbackPromptText') },
    { btn: document.getElementById('btnFbModalTogglePoll'), txt: document.getElementById('btnFbModalTogglePollText') }
  ];
  for (var i = 0; i < btns.length; i++) {
    if (btns[i].btn) {
      btns[i].btn.classList.toggle('active', enabled);
      btns[i].btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    }
    if (btns[i].txt) {
      btns[i].txt.innerText = enabled ? t('admin_manual_import_on') : t('admin_manual_import_off');
    }
  }
  if (!enabled) {
    hideRedesignFeedbackCard(false);
    hideModalRedesignPollBanner();
  } else {
    scheduleRedesignFeedbackPrompt();
    syncModalRedesignPollBanner();
  }
}

async function toggleFeedbackPromptFlag() {
  if (!isAdmin || !currentUser || !userProfile || userProfile.role !== 'admin') return;
  if (!isFirebaseConfigured || !db || !marketConfigDocRef || !window.FISHAO_FS_TX) {
    showToast(t('fb_err_firestore'), 'error');
    return;
  }
  var nextVal = !isFeedbackPromptEnabled();
  var btn1 = document.getElementById('btnAdminToggleFeedbackPrompt');
  var btn2 = document.getElementById('btnFbModalTogglePoll');
  if (btn1) btn1.disabled = true;
  if (btn2) btn2.disabled = true;
  try {
    await window.FISHAO_FS_TX.setDocument(db, marketConfigDocRef, {
      manualImportEnabled: (typeof isManualImportEnabled === 'function') ? isManualImportEnabled() : !!manualImportEnabled,
      feedbackPromptEnabled: nextVal,
      lastUpdated: new Date().toISOString()
    });
    if (typeof window._applyFeedbackPromptFlagChange === 'function') {
      window._applyFeedbackPromptFlagChange(nextVal);
    } else {
      feedbackPromptEnabled = nextVal;
      syncFeedbackPromptVisibility();
    }
    showToast(nextVal ? t('fb_admin_poll_enabled_toast') : t('fb_admin_poll_disabled_toast'), 'success');
  } catch (err) {
    console.error('Failed to toggle feedbackPromptEnabled:', err);
    showToast(t('fb_err_save'), 'error');
  } finally {
    if (btn1) btn1.disabled = false;
    if (btn2) btn2.disabled = false;
  }
}

/* ===================================================================
   CORNER REDESIGN FEEDBACK CARD (DELAYED, NON-BLOCKING)
   =================================================================== */

function getRedesignLocalFlagKey(uid) {
  return REDESIGN_FEEDBACK_STORAGE_PREFIX + String(uid || '');
}

function isRedesignPromptDoneLocally(uid) {
  if (!uid || typeof safeStorageGet !== 'function') return false;
  return !!safeStorageGet(getRedesignLocalFlagKey(uid));
}

function hasRedesignVotedLocally(uid) {
  if (!uid || typeof safeStorageGet !== 'function') return false;
  return safeStorageGet(getRedesignLocalFlagKey(uid)) === 'voted';
}

function markRedesignPromptDoneLocally(uid, status) {
  if (!uid || typeof safeStorageSet !== 'function') return;
  safeStorageSet(getRedesignLocalFlagKey(uid), String(status || 'done'));
}

function hideModalRedesignPollBanner() {
  _modalPollEditing = false;
  _modalPollIsUpdatingExisting = false;
  var banner = document.getElementById('feedbackModalPollBanner');
  if (banner) banner.style.display = 'none';
}

function getRedesignRatingMeta(rating) {
  if (rating === 'love') return { emoji: '👍', label: t('fb_poll_love'), cls: 'is-love' };
  if (rating === 'ok') return { emoji: '😐', label: t('fb_poll_ok'), cls: 'is-ok' };
  if (rating === 'old') return { emoji: '👎', label: t('fb_poll_old'), cls: 'is-old' };
  return null;
}

function renderModalRedesignPollBanner() {
  var banner = document.getElementById('feedbackModalPollBanner');
  if (!banner) return;
  if (!currentUser || !currentUser.uid || !isFeedbackPromptEnabled() || _feedbackActiveTab !== 'roadmap') {
    banner.style.display = 'none';
    return;
  }

  var summary = document.getElementById('feedbackModalPollSummary');
  var editor = document.getElementById('feedbackModalPollEditor');
  var badge = document.getElementById('feedbackModalPollCurrentBadge');
  var commentPreview = document.getElementById('feedbackModalPollCurrentComment');
  var choices = document.getElementById('feedbackModalPollChoices');
  var followup = document.getElementById('feedbackModalPollFollowup');
  var promptMsg = document.getElementById('feedbackModalPollPromptMsg');
  var hasVote = !!(_myRedesignFeedback && _myRedesignFeedback.rating);

  if (hasVote && !_modalPollEditing) {
    banner.classList.add('is-compact');
    if (summary) summary.style.display = 'flex';
    if (editor) editor.style.display = 'none';
    var meta = getRedesignRatingMeta(_myRedesignFeedback.rating);
    if (badge) {
      badge.className = 'feedback-modal-poll-badge' + (meta ? ' ' + meta.cls : '');
      badge.textContent = meta ? (meta.emoji + ' ' + meta.label) : '';
    }
    if (commentPreview) {
      var savedComment = (_myRedesignFeedback.comment || '').trim();
      if (savedComment) {
        commentPreview.textContent = '„' + savedComment + '“';
        commentPreview.title = savedComment;
        commentPreview.style.display = 'inline';
      } else {
        commentPreview.textContent = '';
        commentPreview.removeAttribute('title');
        commentPreview.style.display = 'none';
      }
    }
    banner.style.display = 'flex';
    return;
  }

  banner.classList.remove('is-compact');
  if (summary) summary.style.display = 'none';
  if (editor) editor.style.display = 'flex';

  var activeRating = _modalPollEditing
    ? (_redesignSelectedRating || (_myRedesignFeedback && _myRedesignFeedback.rating) || '')
    : '';
  if (choices) {
    var btns = choices.querySelectorAll('.redesign-fb-choice-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-selected', !!activeRating && btns[i].getAttribute('data-rating') === activeRating);
    }
  }
  if (followup) {
    followup.style.display = _modalPollEditing ? 'flex' : 'none';
  }
  if (promptMsg) {
    var promptKey = _modalPollIsUpdatingExisting ? 'fb_poll_edit_prompt' : 'fb_poll_saved_prompt';
    promptMsg.setAttribute('data-i18n', promptKey);
    promptMsg.textContent = t(promptKey);
  }
  banner.style.display = 'flex';
}

async function fetchMyRedesignFeedbackOnce(uid) {
  if (!uid || _redesignHasCheckedRemote || !isFirebaseConfigured || !db) return _myRedesignFeedback;
  _redesignHasCheckedRemote = true;
  try {
    var fsModule = await getFeedbackFsModule();
    if (fsModule) {
      var snap = await fsModule.getDoc(fsModule.doc(db, 'redesign_feedback', uid));
      if (snap.exists()) {
        var data = snap.data() || {};
        if (['love', 'ok', 'old'].indexOf(data.rating) !== -1) {
          _myRedesignFeedback = {
            rating: data.rating,
            comment: typeof data.comment === 'string' ? data.comment : ''
          };
          markRedesignPromptDoneLocally(uid, 'voted');
        }
      } else {
        _myRedesignFeedback = null;
      }
    }
  } catch (e) { }
  return _myRedesignFeedback;
}

async function syncModalRedesignPollBanner() {
  var banner = document.getElementById('feedbackModalPollBanner');
  if (!banner) return;
  if (!currentUser || !currentUser.uid || !isFeedbackPromptEnabled() || _feedbackActiveTab === 'admin') {
    banner.style.display = 'none';
    return;
  }
  var uid = currentUser.uid;
  if (!_redesignHasCheckedRemote) {
    await fetchMyRedesignFeedbackOnce(uid);
  }
  if (!currentUser || currentUser.uid !== uid || !isFeedbackPromptEnabled() || _feedbackActiveTab === 'admin') {
    banner.style.display = 'none';
    return;
  }
  renderModalRedesignPollBanner();
}

function startEditModalRedesignRating() {
  if (!currentUser || !currentUser.uid) {
    showAuthNotice();
    return;
  }
  _modalPollEditing = true;
  _modalPollIsUpdatingExisting = !!(_myRedesignFeedback && _myRedesignFeedback.rating);
  _redesignSelectedRating = (_myRedesignFeedback && _myRedesignFeedback.rating) || '';
  var input = document.getElementById('feedbackModalPollCommentInput');
  if (input) {
    input.value = (_myRedesignFeedback && _myRedesignFeedback.comment) ? _myRedesignFeedback.comment : '';
  }
  renderModalRedesignPollBanner();
  if (input && typeof input.focus === 'function') input.focus();
}

function cancelEditModalRedesignRating() {
  _modalPollEditing = false;
  _modalPollIsUpdatingExisting = false;
  if (_myRedesignFeedback && _myRedesignFeedback.rating) {
    renderModalRedesignPollBanner();
  } else {
    hideModalRedesignPollBanner();
  }
}

async function submitModalRedesignRating(rating) {
  if (!currentUser || !currentUser.uid) {
    showAuthNotice();
    return;
  }
  if (['love', 'ok', 'old'].indexOf(rating) === -1) return;
  var hadExistingVote = !!(_myRedesignFeedback && _myRedesignFeedback.rating);
  _redesignSelectedRating = rating;

  var input = document.getElementById('feedbackModalPollCommentInput');
  var commentToKeep = '';
  if (_modalPollEditing && input) {
    var rawCheck = validateFeedbackPlainText(input.value || '', 0, 300);
    if (!rawCheck.ok) {
      showToast(t(rawCheck.errorKey), 'error');
      return;
    }
    commentToKeep = rawCheck.text;
  } else if (_myRedesignFeedback && typeof _myRedesignFeedback.comment === 'string') {
    commentToKeep = _myRedesignFeedback.comment;
  }

  var choices = document.getElementById('feedbackModalPollChoices');
  if (choices) {
    var btns = choices.querySelectorAll('.redesign-fb-choice-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-selected', btns[i].getAttribute('data-rating') === rating);
    }
  }

  var ok = await persistRedesignFeedback(rating, commentToKeep);
  if (!ok) return;

  markRedesignPromptDoneLocally(currentUser.uid, 'voted');
  hideRedesignFeedbackCard(false);
  _modalPollEditing = true;
  _modalPollIsUpdatingExisting = hadExistingVote;
  if (input) input.value = commentToKeep;
  renderModalRedesignPollBanner();
  if (hadExistingVote) {
    showToast(t('fb_poll_updated_toast'), 'success');
  }
  if (input && typeof input.focus === 'function') input.focus();
}

async function submitModalRedesignComment() {
  var targetRating = _redesignSelectedRating || (_myRedesignFeedback && _myRedesignFeedback.rating) || '';
  if (!currentUser || !currentUser.uid || !targetRating) {
    cancelEditModalRedesignRating();
    return;
  }
  var input = document.getElementById('feedbackModalPollCommentInput');
  var raw = input ? input.value : '';
  var check = validateFeedbackPlainText(raw, 0, 300);
  if (!check.ok) {
    showToast(t(check.errorKey), 'error');
    return;
  }
  var prevComment = (_myRedesignFeedback && typeof _myRedesignFeedback.comment === 'string') ? _myRedesignFeedback.comment : '';
  var wasUpdating = _modalPollIsUpdatingExisting;
  if (!check.text && !prevComment) {
    cancelEditModalRedesignRating();
    return;
  }
  var ok = await persistRedesignFeedback(targetRating, check.text);
  if (ok) {
    showToast(t(wasUpdating ? 'fb_poll_updated_toast' : 'fb_poll_thanks_toast'), 'success');
    _modalPollEditing = false;
    _modalPollIsUpdatingExisting = false;
    renderModalRedesignPollBanner();
  }
}

function hideRedesignFeedbackCard(markDismissed) {
  if (_redesignPromptTimer) {
    clearTimeout(_redesignPromptTimer);
    _redesignPromptTimer = null;
  }
  var card = document.getElementById('redesignFeedbackCard');
  if (card) card.style.display = 'none';
  if (markDismissed && currentUser && currentUser.uid) {
    markRedesignPromptDoneLocally(currentUser.uid, 'dismissed');
  }
}

function scheduleRedesignFeedbackPrompt() {
  if (!currentUser || !currentUser.uid) {
    hideRedesignFeedbackCard(false);
    return;
  }
  if (!isFeedbackPromptEnabled() || isRedesignPromptDoneLocally(currentUser.uid)) {
    return;
  }
  var card = document.getElementById('redesignFeedbackCard');
  if (card && card.style.display !== 'none') {
    return;
  }
  if (_redesignPromptTimer) {
    return;
  }
  _redesignPromptTimer = setTimeout(function () {
    _redesignPromptTimer = null;
    maybeShowRedesignFeedbackCard();
  }, FEEDBACK_PROMPT_DELAY_MS);
}

function showRedesignFeedbackCardNow() {
  var card = document.getElementById('redesignFeedbackCard');
  if (!card) return;
  var choices = document.getElementById('redesignFbChoices');
  var followup = document.getElementById('redesignFbFollowup');
  var commentInput = document.getElementById('redesignFbCommentInput');
  _redesignSelectedRating = '';
  if (choices) {
    choices.style.display = 'grid';
    var btns = choices.querySelectorAll('.redesign-fb-choice-btn');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('is-selected');
  }
  if (followup) followup.style.display = 'none';
  if (commentInput) commentInput.value = '';

  var basketFab = document.getElementById('basketFab');
  var hasFab = !!(basketFab && basketFab.style.display !== 'none');
  card.classList.toggle('shift-up', hasFab);
  card.style.display = 'flex';
}

function previewRedesignFeedbackCard() {
  closeFeedbackModal();
  showRedesignFeedbackCardNow();
}

async function maybeShowRedesignFeedbackCard() {
  if (!currentUser || !currentUser.uid) return;
  var uid = currentUser.uid;
  var hasOpenModal = !!(typeof document !== 'undefined' && document.querySelector('.modal-overlay.active'));
  var cookieEl = typeof document !== 'undefined' ? document.getElementById('cookieConsentBanner') : null;
  var hasCookieBanner = !!(cookieEl && cookieEl.style.display !== 'none');

  if (!shouldShowRedesignPrompt({
    isSignedIn: true,
    promptEnabled: isFeedbackPromptEnabled(),
    alreadyDone: isRedesignPromptDoneLocally(uid),
    hasOpenModal: hasOpenModal,
    hasCookieBanner: hasCookieBanner
  })) {
    // If temporarily blocked by an open modal or cookie banner, retry in 15s
    if ((hasOpenModal || hasCookieBanner) && isFeedbackPromptEnabled() && !isRedesignPromptDoneLocally(uid)) {
      _redesignPromptTimer = setTimeout(function () {
        _redesignPromptTimer = null;
        maybeShowRedesignFeedbackCard();
      }, 15 * 1000);
    }
    return;
  }

  // Verify once against Firestore so users who already voted on another device aren't prompted again
  if (!_redesignHasCheckedRemote && isFirebaseConfigured && db) {
    await fetchMyRedesignFeedbackOnce(uid);
    if (_myRedesignFeedback && _myRedesignFeedback.rating) {
      return;
    }
  }

  if (!currentUser || currentUser.uid !== uid || !isFeedbackPromptEnabled() || isRedesignPromptDoneLocally(uid)) {
    return;
  }
  if (document.querySelector('.modal-overlay.active')) {
    _redesignPromptTimer = setTimeout(function () {
      _redesignPromptTimer = null;
      maybeShowRedesignFeedbackCard();
    }, 15 * 1000);
    return;
  }

  showRedesignFeedbackCardNow();
}

async function submitRedesignRating(rating) {
  if (!currentUser || !currentUser.uid) {
    showAuthNotice();
    return;
  }
  if (['love', 'ok', 'old'].indexOf(rating) === -1) return;
  _redesignSelectedRating = rating;

  var choices = document.getElementById('redesignFbChoices');
  if (choices) {
    var btns = choices.querySelectorAll('.redesign-fb-choice-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-selected', btns[i].getAttribute('data-rating') === rating);
    }
  }

  var ok = await persistRedesignFeedback(rating, '');
  if (!ok) return;

  markRedesignPromptDoneLocally(currentUser.uid, 'voted');
  var followup = document.getElementById('redesignFbFollowup');
  if (followup) followup.style.display = 'flex';
  var input = document.getElementById('redesignFbCommentInput');
  if (input && typeof input.focus === 'function') input.focus();
}

async function submitRedesignComment() {
  if (!currentUser || !currentUser.uid || !_redesignSelectedRating) {
    hideRedesignFeedbackCard(true);
    return;
  }
  var input = document.getElementById('redesignFbCommentInput');
  var raw = input ? input.value : '';
  var check = validateFeedbackPlainText(raw, 0, 300);
  if (!check.ok) {
    showToast(t(check.errorKey), 'error');
    return;
  }
  if (!check.text) {
    hideRedesignFeedbackCard(true);
    return;
  }
  var ok = await persistRedesignFeedback(_redesignSelectedRating, check.text);
  if (ok) {
    showToast(t('fb_poll_thanks_toast'), 'success');
    hideRedesignFeedbackCard(true);
  }
}

async function persistRedesignFeedback(rating, comment) {
  var fsModule = await getFeedbackFsModule();
  if (!fsModule || !currentUser) {
    showToast(t('fb_err_firestore'), 'error');
    return false;
  }
  try {
    var ctx = buildFeedbackContextSnapshot();
    var ref = fsModule.doc(db, 'redesign_feedback', currentUser.uid);
    await fsModule.setDoc(ref, {
      uid: currentUser.uid,
      displayName: getFeedbackAuthorDisplayName(),
      rating: rating,
      comment: comment || '',
      lang: ctx.lang,
      viewport: ctx.viewport,
      appVersion: ctx.appVersion,
      updatedAt: fsModule.serverTimestamp()
    });
    _myRedesignFeedback = { rating: rating, comment: comment || '' };
    _redesignHasCheckedRemote = true;
    _feedbackPollLoadedAt = 0;
    return true;
  } catch (err) {
    console.error('Failed to save redesign feedback:', err);
    showToast(t('fb_err_save'), 'error');
    return false;
  }
}

function getFeedbackMineSeenMs(uid) {
  if (!uid || typeof safeStorageGet !== 'function') return 0;
  var raw = safeStorageGet(FEEDBACK_SEEN_STORAGE_PREFIX + String(uid));
  var parsed = parseInt(raw, 10);
  return (isFinite(parsed) && parsed > 0) ? parsed : 0;
}

function setFeedbackMineSeenMs(uid, tsMs) {
  if (!uid || typeof safeStorageSet !== 'function') return;
  var val = Math.max(0, Math.floor(Number(tsMs) || 0));
  if (val > 0) {
    safeStorageSet(FEEDBACK_SEEN_STORAGE_PREFIX + String(uid), String(val));
  }
}

function readFeedbackNotifyCache(uid) {
  if (!uid || typeof safeStorageGet !== 'function') return null;
  try {
    var raw = safeStorageGet(FEEDBACK_NOTIFY_CACHE_PREFIX + String(uid));
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) {
    return null;
  }
}

function writeFeedbackNotifyCache(uid, data) {
  if (!uid || typeof safeStorageSet !== 'function') return;
  try {
    safeStorageSet(FEEDBACK_NOTIFY_CACHE_PREFIX + String(uid), JSON.stringify(data || {}));
  } catch (e) { }
}

function updateFeedbackHeaderBadge() {
  if (typeof document === 'undefined') return;
  var btn = document.getElementById('feedbackHeaderBtn');
  var badge = document.getElementById('feedbackHeaderBadge');
  var state = getFeedbackHeaderBadgeState({
    unreadMyCount: currentUser ? _feedbackUnreadMyCount : 0,
    adminNewCount: currentUser ? _feedbackAdminNewCount : 0,
    isAdmin: !!(currentUser && isAdmin)
  });
  if (btn) {
    btn.classList.toggle('has-unread', state.total > 0);
  }
  if (badge) {
    if (state.total > 0) {
      badge.textContent = state.total > 99 ? '99+' : String(state.total);
      badge.style.display = 'inline-flex';
    } else {
      badge.textContent = '0';
      badge.style.display = 'none';
    }
  }
  var adminBadge = document.getElementById('feedbackAdminBadge');
  if (adminBadge && currentUser && isAdmin) {
    adminBadge.innerText = String(state.adminNewCount);
    adminBadge.style.display = state.adminNewCount > 0 ? 'inline-flex' : 'none';
  }
}

function markFeedbackMineSeen() {
  if (!currentUser || !currentUser.uid) return;
  var uid = currentUser.uid;
  var maxChangeMs = getFeedbackMaxChangeMs(_feedbackMyItems);
  var nextSeen = Math.max(Date.now(), maxChangeMs);
  setFeedbackMineSeenMs(uid, nextSeen);
  _feedbackUnreadMyCount = 0;
  var cached = readFeedbackNotifyCache(uid) || {};
  writeFeedbackNotifyCache(uid, {
    ts: cached.ts || Date.now(),
    isAdmin: !!(currentUser && isAdmin),
    unreadMyCount: 0,
    adminNewCount: isAdmin ? _feedbackAdminNewCount : 0,
    maxChangeMs: maxChangeMs
  });
  updateFeedbackHeaderBadge();
}

async function checkFeedbackNotifications(force) {
  if (!currentUser || !currentUser.uid || !isFirebaseConfigured || !db) {
    _feedbackUnreadMyCount = 0;
    _feedbackAdminNewCount = 0;
    updateFeedbackHeaderBadge();
    return;
  }
  var uid = currentUser.uid;
  var adminNow = !!isAdmin;
  var cached = readFeedbackNotifyCache(uid);
  if (!force && cached && cached.ts && (Date.now() - cached.ts < FEEDBACK_NOTIFY_COOLDOWN_MS) && !!cached.isAdmin === adminNow) {
    var seenMs = getFeedbackMineSeenMs(uid);
    var cachedMaxChange = Number(cached.maxChangeMs) || 0;
    _feedbackUnreadMyCount = (cachedMaxChange > seenMs) ? (parseInt(cached.unreadMyCount, 10) || 0) : 0;
    _feedbackAdminNewCount = adminNow ? (parseInt(cached.adminNewCount, 10) || 0) : 0;
    updateFeedbackHeaderBadge();
    return;
  }
  if (_feedbackNotifyCheckInFlight) return;
  _feedbackNotifyCheckInFlight = true;
  try {
    var fsModule = await getFeedbackFsModule();
    if (!fsModule || !currentUser || currentUser.uid !== uid) return;
    var colRef = fsModule.collection(db, 'feedback_items');
    var myQ = fsModule.query(colRef, fsModule.where('authorUid', '==', uid), fsModule.limit(50));
    var tasks = [fsModule.getDocs(myQ)];
    if (adminNow) {
      var adminNewQ = fsModule.query(colRef, fsModule.where('status', '==', 'new'), fsModule.limit(50));
      tasks.push(fsModule.getDocs(adminNewQ));
    }
    var snaps = await Promise.all(tasks);
    if (!currentUser || currentUser.uid !== uid) return;

    var myItems = [];
    snaps[0].forEach(function (docSnap) {
      var d = docSnap.data() || {};
      d.id = docSnap.id;
      myItems.push(d);
    });
    myItems.sort(function (a, b) {
      return getFeedbackTimestampMs(b.createdAt) - getFeedbackTimestampMs(a.createdAt);
    });
    _feedbackMyItems = myItems;
    _feedbackMyLoadedAt = Date.now();

    var seenMsNow = getFeedbackMineSeenMs(uid);
    _feedbackUnreadMyCount = countUnreadFeedbackItems(myItems, seenMsNow);
    _feedbackAdminNewCount = (adminNow && snaps[1]) ? snaps[1].size : 0;

    writeFeedbackNotifyCache(uid, {
      ts: Date.now(),
      isAdmin: adminNow,
      unreadMyCount: _feedbackUnreadMyCount,
      adminNewCount: _feedbackAdminNewCount,
      maxChangeMs: getFeedbackMaxChangeMs(myItems)
    });
    updateFeedbackHeaderBadge();
  } catch (err) {
    console.warn('Failed to check feedback notifications:', err);
  } finally {
    _feedbackNotifyCheckInFlight = false;
  }
}

function onFeedbackAuthChanged() {
  var nextUid = (currentUser && currentUser.uid) ? String(currentUser.uid) : '';
  var uidChanged = (nextUid !== _feedbackLastAuthUid);
  if (uidChanged) {
    _feedbackLastAuthUid = nextUid;
    _feedbackMyLoadedAt = 0;
    _feedbackAdminLoadedAt = 0;
    _feedbackPollLoadedAt = 0;
    _feedbackUnreadMyCount = 0;
    _feedbackAdminNewCount = 0;
    _feedbackMinePrevSeenMs = 0;
    _redesignHasCheckedRemote = false;
    _myRedesignFeedback = null;
    _modalPollEditing = false;
    _modalPollIsUpdatingExisting = false;
  }

  var adminTabBtn = document.getElementById('feedbackTabBtnAdmin');
  if (adminTabBtn) {
    adminTabBtn.style.display = (currentUser && isAdmin) ? 'inline-flex' : 'none';
  }
  if (!currentUser) {
    hideRedesignFeedbackCard(false);
    if (_feedbackActiveTab === 'admin') _feedbackActiveTab = 'roadmap';
    updateFeedbackHeaderBadge();
  } else {
    scheduleRedesignFeedbackPrompt();
    checkFeedbackNotifications(false);
  }
  var overlay = document.getElementById('feedbackModalOverlay');
  if (uidChanged && overlay && overlay.classList.contains('active')) {
    renderFeedbackActiveTab(false);
  }
}

/* ===================================================================
   FEEDBACK & IDEAS MODAL NAVIGATION
   =================================================================== */

function openFeedbackModal(initialTab, opts) {
  var overlay = document.getElementById('feedbackModalOverlay');
  if (!overlay) return;

  hideRedesignFeedbackCard(false);

  var options = opts || {};
  var targetTab = initialTab;
  if (!targetTab) {
    targetTab = getFeedbackHeaderBadgeState({
      unreadMyCount: currentUser ? _feedbackUnreadMyCount : 0,
      adminNewCount: currentUser ? _feedbackAdminNewCount : 0,
      isAdmin: !!(currentUser && isAdmin)
    }).defaultTab;
  }
  if (targetTab === 'admin' && !(currentUser && isAdmin)) {
    targetTab = 'roadmap';
  }

  var adminTabBtn = document.getElementById('feedbackTabBtnAdmin');
  if (adminTabBtn) {
    adminTabBtn.style.display = (currentUser && isAdmin) ? 'inline-flex' : 'none';
  }

  if (options.type && FEEDBACK_TYPES.indexOf(options.type) !== -1) {
    _feedbackSubmitType = options.type;
  }
  if (options.fishId) {
    var fid = parseInt(options.fishId, 10);
    _feedbackSubmitFishId = (isFinite(fid) && fid > 0) ? fid : null;
    if (_feedbackSubmitFishId && !options.type) {
      _feedbackSubmitType = 'fish_data';
    }
  } else if (options.resetFish) {
    _feedbackSubmitFishId = null;
  }

  overlay.classList.add('active');
  switchFeedbackTab(targetTab, false);
}

function openFishDataReportModal(fishId) {
  var targetId = fishId || (typeof selectedModalFishId !== 'undefined' ? selectedModalFishId : null);
  if (typeof closePriceModal === 'function') closePriceModal();
  openFeedbackModal('submit', { type: 'fish_data', fishId: targetId });
}

function closeFeedbackModal() {
  _modalPollEditing = false;
  _modalPollIsUpdatingExisting = false;
  var overlay = document.getElementById('feedbackModalOverlay');
  if (overlay) overlay.classList.remove('active');
  var drop = document.getElementById('feedbackFishSuggestions');
  if (drop) drop.style.display = 'none';
  scheduleRedesignFeedbackPrompt();
}

function switchFeedbackTab(tabName, forceRefresh) {
  var validTabs = ['roadmap', 'submit', 'mine', 'admin'];
  if (validTabs.indexOf(tabName) === -1) tabName = 'roadmap';
  if (tabName === 'admin' && !(currentUser && isAdmin)) tabName = 'roadmap';
  _feedbackActiveTab = tabName;

  var tabMap = {
    roadmap: { btn: 'feedbackTabBtnRoadmap', panel: 'feedbackPanelRoadmap' },
    submit: { btn: 'feedbackTabBtnSubmit', panel: 'feedbackPanelSubmit' },
    mine: { btn: 'feedbackTabBtnMine', panel: 'feedbackPanelMine' },
    admin: { btn: 'feedbackTabBtnAdmin', panel: 'feedbackPanelAdmin' }
  };

  Object.keys(tabMap).forEach(function (key) {
    var btn = document.getElementById(tabMap[key].btn);
    var panel = document.getElementById(tabMap[key].panel);
    var isActive = (key === tabName);
    if (btn) {
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    if (panel) {
      panel.classList.toggle('is-active', isActive);
    }
  });

  renderFeedbackActiveTab(!!forceRefresh);
}

function renderFeedbackActiveTab(forceRefresh) {
  syncModalRedesignPollBanner();
  if (_feedbackActiveTab === 'roadmap') {
    loadPublicFeedbackItems(forceRefresh);
  } else if (_feedbackActiveTab === 'submit') {
    renderFeedbackSubmitPanel();
  } else if (_feedbackActiveTab === 'mine') {
    loadMyFeedbackItems(forceRefresh);
  } else if (_feedbackActiveTab === 'admin') {
    loadAdminFeedbackData(forceRefresh);
  }
}

/* ===================================================================
   TAB 1: PUBLIC IDEAS & ROADMAP BOARD
   =================================================================== */

function setFeedbackRoadmapFilter(statusFilter) {
  _feedbackRoadmapFilter = statusFilter || 'all';
  var pills = document.querySelectorAll('#feedbackRoadmapFilters .feedback-filter-pill');
  for (var i = 0; i < pills.length; i++) {
    pills[i].classList.toggle('active', pills[i].getAttribute('data-fb-filter') === _feedbackRoadmapFilter);
  }
  renderPublicFeedbackList();
}

async function loadPublicFeedbackItems(force) {
  var listEl = document.getElementById('feedbackRoadmapList');
  var fsModule = await getFeedbackFsModule();
  if (!fsModule) {
    if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_err_firestore')) + '</div>';
    return;
  }
  var isFresh = _feedbackPublicLoadedAt && (Date.now() - _feedbackPublicLoadedAt < FEEDBACK_CACHE_TTL_MS);
  if (!force && isFresh) {
    renderPublicFeedbackList();
    return;
  }
  if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_loading')) + '</div>';
  try {
    var colRef = fsModule.collection(db, 'feedback_items');
    var q = fsModule.query(
      colRef,
      fsModule.where('isPublic', '==', true),
      fsModule.limit(100)
    );
    var snap = await fsModule.getDocs(q);
    var items = [];
    snap.forEach(function (docSnap) {
      var d = docSnap.data() || {};
      d.id = docSnap.id;
      items.push(d);
    });
    _feedbackPublicItems = sortPublicFeedbackItems(items);
    _feedbackPublicLoadedAt = Date.now();
    renderPublicFeedbackList();
  } catch (err) {
    console.warn('Failed to load public feedback roadmap:', err);
    if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_err_load')) + '</div>';
  }
}

function getFeedbackStatusLabel(status) {
  var key = 'fb_status_' + String(status || 'new');
  return t(key);
}

function getFeedbackTypeLabel(type) {
  var key = 'fb_type_' + String(type || 'other');
  return t(key);
}

function renderFeedbackFishChipHtml(fishId) {
  if (!fishId) return '';
  var name = getFeedbackFishDisplayName(fishId);
  var labelText = name ? ('#' + Number(fishId) + ' ' + name) : ('#' + Number(fishId));
  return '<button type="button" class="feedback-fish-chip" onclick="window.fishaoApp.closeFeedbackModal(); window.fishaoApp.openPriceModal(' + Number(fishId) + ');">' +
    '🐟 ' + escapeHtml(labelText) + '</button>';
}

function renderPublicFeedbackList() {
  var listEl = document.getElementById('feedbackRoadmapList');
  var badgeEl = document.getElementById('feedbackRoadmapBadge');
  if (badgeEl) {
    badgeEl.innerText = String(_feedbackPublicItems.length);
    badgeEl.style.display = _feedbackPublicItems.length > 0 ? 'inline-flex' : 'none';
  }
  if (!listEl) return;

  var filtered = _feedbackPublicItems.filter(function (item) {
    if (_feedbackRoadmapFilter === 'all') return true;
    return item.status === _feedbackRoadmapFilter;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<div class="feedback-empty">' +
      '<div>' + escapeHtml(t('fb_roadmap_empty')) + '</div>' +
      '<button type="button" class="pill-btn active" onclick="window.fishaoApp.switchFeedbackTab(\'submit\')">' + escapeHtml(t('fb_cta_submit_idea')) + '</button>' +
      '</div>';
    return;
  }

  var myUid = (currentUser && currentUser.uid) ? currentUser.uid : '';
  listEl.innerHTML = filtered.map(function (item) {
    var voters = Array.isArray(item.voterUids) ? item.voterUids : [];
    var hasVoted = !!(myUid && voters.indexOf(myUid) !== -1);
    var canVote = ['approved', 'planned', 'in_progress'].indexOf(item.status) !== -1;
    var count = (typeof item.voteCount === 'number') ? item.voteCount : voters.length;
    var safeId = escapeHtml(item.id);

    return '<article class="feedback-card' + (item.status === 'done' ? ' is-done' : '') + '">' +
      '<div class="feedback-vote-col">' +
        '<button type="button" class="feedback-vote-btn' + (hasVoted ? ' is-voted' : '') + '"' +
          (canVote ? '' : ' disabled') +
          ' onclick="window.fishaoApp.toggleFeedbackUpvote(\'' + safeId + '\')"' +
          ' aria-pressed="' + (hasVoted ? 'true' : 'false') + '"' +
          ' title="' + escapeHtml(hasVoted ? t('fb_vote_remove_title') : t('fb_vote_add_title')) + '">' +
          '<span class="feedback-vote-arrow" aria-hidden="true">▲</span>' +
          '<span class="feedback-vote-count">' + count + '</span>' +
        '</button>' +
      '</div>' +
      '<div class="feedback-card-main">' +
        '<div class="feedback-card-top">' +
          '<span class="feedback-status-pill status-' + escapeHtml(item.status || 'approved') + '">' + escapeHtml(getFeedbackStatusLabel(item.status)) + '</span>' +
          '<span class="feedback-card-title">' + escapeHtml(item.title || '') + '</span>' +
        '</div>' +
        '<div class="feedback-card-desc">' + escapeHtml(item.description || '') + '</div>' +
        '<div class="feedback-card-meta">' +
          '<span>' + escapeHtml(item.authorName || 'Player') + '</span>' +
          (item.createdAt ? ('<span>• ' + escapeHtml(formatFeedbackDate(item.createdAt)) + '</span>') : '') +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
}

async function toggleFeedbackUpvote(itemId) {
  if (!currentUser || !currentUser.uid) {
    showToast(t('fb_login_to_vote'), 'info');
    return;
  }
  var fsModule = await getFeedbackFsModule();
  if (!fsModule || !window.FISHAO_FS_TX) return;

  var uid = currentUser.uid;
  var docRef = fsModule.doc(db, 'feedback_items', itemId);
  try {
    var result = await window.FISHAO_FS_TX.readModifyWrite(db, docRef, function (data) {
      if (!data || data.isPublic !== true) return null;
      var next = computeFeedbackVoteToggle(data.voterUids, uid);
      if (next.limitReached) return null;
      return {
        voterUids: next.voterUids,
        voteCount: next.voteCount
      };
    });
    if (result && result.written && result.data) {
      for (var i = 0; i < _feedbackPublicItems.length; i++) {
        if (_feedbackPublicItems[i].id === itemId) {
          _feedbackPublicItems[i].voterUids = result.data.voterUids;
          _feedbackPublicItems[i].voteCount = result.data.voteCount;
          break;
        }
      }
      _feedbackPublicItems = sortPublicFeedbackItems(_feedbackPublicItems);
      renderPublicFeedbackList();
    }
  } catch (err) {
    console.error('Failed to toggle feedback vote:', err);
    showToast(t('fb_err_vote'), 'error');
  }
}

/* ===================================================================
   TAB 2: SUBMIT BUG / FISH DATA ISSUE / IDEA
   =================================================================== */

function renderFeedbackSubmitPanel() {
  var guestGate = document.getElementById('feedbackSubmitGuestGate');
  var formWrap = document.getElementById('feedbackSubmitFormWrap');
  if (!currentUser) {
    if (guestGate) guestGate.style.display = 'flex';
    if (formWrap) formWrap.style.display = 'none';
    return;
  }
  if (guestGate) guestGate.style.display = 'none';
  if (formWrap) formWrap.style.display = 'flex';

  selectFeedbackSubmitType(_feedbackSubmitType);
  renderFeedbackSubmitFishState();
  renderFeedbackContextPreview();
  updateFeedbackCharCounters();
}

function selectFeedbackSubmitType(type) {
  if (FEEDBACK_TYPES.indexOf(type) === -1) type = 'bug';
  _feedbackSubmitType = type;

  var btns = document.querySelectorAll('#feedbackTypeGrid .feedback-type-choice');
  for (var i = 0; i < btns.length; i++) {
    var active = btns[i].getAttribute('data-fb-type') === type;
    btns[i].classList.toggle('active', active);
    btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  var fishRow = document.getElementById('feedbackFishFieldWrap');
  if (fishRow) {
    fishRow.style.display = (type === 'fish_data') ? 'flex' : 'none';
  }
  var noteEl = document.getElementById('feedbackSubmitPrivacyNote');
  if (noteEl) {
    noteEl.innerText = (type === 'idea') ? t('fb_submit_note_idea') : t('fb_submit_note_private');
  }
}

function renderFeedbackSubmitFishState() {
  var chipWrap = document.getElementById('feedbackSelectedFishWrap');
  var input = document.getElementById('feedbackFishSearchInput');
  if (!chipWrap) return;
  if (_feedbackSubmitFishId) {
    var name = getFeedbackFishDisplayName(_feedbackSubmitFishId);
    var labelText = name ? ('#' + _feedbackSubmitFishId + ' ' + name) : ('#' + _feedbackSubmitFishId);
    chipWrap.innerHTML = '<span class="feedback-fish-chip">🐟 ' + escapeHtml(labelText) +
      ' <button type="button" class="redesign-fb-close" style="width:18px;height:18px;font-size:14px;" onclick="window.fishaoApp.clearFeedbackFish()" aria-label="' + escapeHtml(t('action_close')) + '">&times;</button></span>';
    chipWrap.style.display = 'flex';
    if (input) input.value = '';
  } else {
    chipWrap.innerHTML = '';
    chipWrap.style.display = 'none';
  }
}

function clearFeedbackFish() {
  _feedbackSubmitFishId = null;
  renderFeedbackSubmitFishState();
}

function onFeedbackFishSearchInput(query) {
  var drop = document.getElementById('feedbackFishSuggestions');
  if (!drop) return;
  var q = String(query || '').trim().toLowerCase();
  if (!q || typeof allFishes === 'undefined' || !Array.isArray(allFishes)) {
    drop.style.display = 'none';
    drop.innerHTML = '';
    return;
  }
  var matches = [];
  for (var i = 0; i < allFishes.length; i++) {
    var f = allFishes[i];
    var locName = getFeedbackFishDisplayName(f.id) || f.name || '';
    if (String(f.id) === q || locName.toLowerCase().indexOf(q) !== -1 || (f.name || '').toLowerCase().indexOf(q) !== -1) {
      matches.push({ id: f.id, name: locName });
      if (matches.length >= 8) break;
    }
  }
  if (!matches.length) {
    drop.style.display = 'none';
    drop.innerHTML = '';
    return;
  }
  drop.innerHTML = matches.map(function (m) {
    return '<button type="button" class="feedback-fish-suggestion-item" onclick="window.fishaoApp.selectFeedbackFish(' + m.id + ')">' +
      '<img src="/images/fish_' + m.id + '.webp" width="28" height="18" style="object-fit:contain;" alt="" loading="lazy">' +
      '<span>#' + m.id + ' ' + escapeHtml(m.name) + '</span>' +
    '</button>';
  }).join('');
  drop.style.display = 'block';
}

function selectFeedbackFish(fishId) {
  var fid = parseInt(fishId, 10);
  _feedbackSubmitFishId = (isFinite(fid) && fid > 0) ? fid : null;
  var drop = document.getElementById('feedbackFishSuggestions');
  if (drop) drop.style.display = 'none';
  renderFeedbackSubmitFishState();
}

function renderFeedbackContextPreview() {
  var box = document.getElementById('feedbackContextChips');
  if (!box) return;
  var ctx = buildFeedbackContextSnapshot();
  box.innerHTML =
    '<span class="feedback-context-chip">view: ' + escapeHtml(ctx.view) + '</span>' +
    '<span class="feedback-context-chip">lang: ' + escapeHtml(ctx.lang) + '</span>' +
    '<span class="feedback-context-chip">' + escapeHtml(ctx.viewport) + ' (' + escapeHtml(ctx.screen) + ')</span>' +
    '<span class="feedback-context-chip">v: ' + escapeHtml(ctx.appVersion) + '</span>';
}

function updateFeedbackCharCounters() {
  var titleEl = document.getElementById('feedbackTitleInput');
  var descEl = document.getElementById('feedbackDescInput');
  var titleCnt = document.getElementById('feedbackTitleCount');
  var descCnt = document.getElementById('feedbackDescCount');
  if (titleCnt && titleEl) titleCnt.innerText = titleEl.value.length + ' / 80';
  if (descCnt && descEl) descCnt.innerText = descEl.value.length + ' / 600';
}

async function findFreeUserFeedbackSlotId(fsModule, uid, dateISO) {
  for (var slot = 1; slot <= 3; slot++) {
    var candidate = buildFeedbackSlotId(uid, dateISO, slot);
    var ref = fsModule.doc(db, 'feedback_items', candidate);
    var snap = await fsModule.getDoc(ref);
    if (!snap.exists()) return candidate;
  }
  return null;
}

async function submitFeedbackItem() {
  if (!currentUser || !currentUser.uid) {
    showAuthNotice();
    return;
  }
  var fsModule = await getFeedbackFsModule();
  if (!fsModule) {
    showToast(t('fb_err_firestore'), 'error');
    return;
  }

  var titleEl = document.getElementById('feedbackTitleInput');
  var descEl = document.getElementById('feedbackDescInput');
  var submitBtn = document.getElementById('btnFeedbackSubmit');

  var titleRes = validateFeedbackPlainText(titleEl ? titleEl.value : '', 3, 80);
  if (!titleRes.ok) {
    showToast(t(titleRes.errorKey), 'error');
    if (titleEl) titleEl.focus();
    return;
  }
  var descRes = validateFeedbackPlainText(descEl ? descEl.value : '', 10, 600);
  if (!descRes.ok) {
    showToast(t(descRes.errorKey), 'error');
    if (descEl) descEl.focus();
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    var uid = currentUser.uid;
    var dateISO = getFeedbackUtcDateISO();
    var itemId = isAdmin
      ? ('admin_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6))
      : await findFreeUserFeedbackSlotId(fsModule, uid, dateISO);

    if (!itemId) {
      showToast(t('fb_err_daily_limit'), 'error');
      return;
    }

    var isIdea = (_feedbackSubmitType === 'idea');
    var fishIdVal = (_feedbackSubmitType === 'fish_data' && _feedbackSubmitFishId)
      ? Number(_feedbackSubmitFishId)
      : null;

    var payload = {
      type: _feedbackSubmitType,
      title: titleRes.text,
      description: descRes.text,
      fishId: fishIdVal,
      authorUid: uid,
      authorName: getFeedbackAuthorDisplayName(),
      status: 'new',
      isPublic: false,
      voterUids: isIdea ? [uid] : [],
      voteCount: isIdea ? 1 : 0,
      adminReply: '',
      adminReplyAt: null,
      context: buildFeedbackContextSnapshot(),
      createdAt: fsModule.serverTimestamp(),
      updatedAt: fsModule.serverTimestamp()
    };

    var docRef = fsModule.doc(db, 'feedback_items', itemId);
    await fsModule.setDoc(docRef, payload);

    if (titleEl) titleEl.value = '';
    if (descEl) descEl.value = '';
    _feedbackSubmitFishId = null;
    renderFeedbackSubmitFishState();
    updateFeedbackCharCounters();

    _feedbackMyLoadedAt = 0;
    _feedbackAdminLoadedAt = 0;

    showToast(isIdea ? t('fb_submit_success_idea') : t('fb_submit_success_bug'), 'success');
    switchFeedbackTab('mine', true);
  } catch (err) {
    console.error('Failed to submit feedback item:', err);
    showToast(t('fb_err_save'), 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

/* ===================================================================
   TAB 3: MY REPORTS & IDEAS
   =================================================================== */

async function loadMyFeedbackItems(force) {
  var listEl = document.getElementById('feedbackMineList');
  if (!currentUser || !currentUser.uid) {
    if (listEl) {
      listEl.innerHTML = '<div class="feedback-guest-gate">' +
        '<div>' + escapeHtml(t('fb_mine_login_required')) + '</div>' +
        '<button type="button" class="pill-btn active" onclick="window.fishaoApp.signIn()">' + escapeHtml(t('sign_in')) + '</button>' +
        '</div>';
    }
    return;
  }
  var fsModule = await getFeedbackFsModule();
  if (!fsModule) return;

  var isFresh = _feedbackMyLoadedAt && (Date.now() - _feedbackMyLoadedAt < FEEDBACK_CACHE_TTL_MS);
  if (!force && isFresh) {
    _feedbackMinePrevSeenMs = getFeedbackMineSeenMs(currentUser.uid);
    renderMyFeedbackList();
    markFeedbackMineSeen();
    return;
  }
  if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_loading')) + '</div>';
  try {
    var colRef = fsModule.collection(db, 'feedback_items');
    var q = fsModule.query(
      colRef,
      fsModule.where('authorUid', '==', currentUser.uid),
      fsModule.limit(50)
    );
    var snap = await fsModule.getDocs(q);
    var items = [];
    snap.forEach(function (docSnap) {
      var d = docSnap.data() || {};
      d.id = docSnap.id;
      items.push(d);
    });
    items.sort(function (a, b) {
      return getFeedbackTimestampMs(b.createdAt) - getFeedbackTimestampMs(a.createdAt);
    });
    _feedbackMyItems = items;
    _feedbackMyLoadedAt = Date.now();
    _feedbackMinePrevSeenMs = getFeedbackMineSeenMs(currentUser.uid);
    renderMyFeedbackList();
    markFeedbackMineSeen();
  } catch (err) {
    console.warn('Failed to load my feedback items:', err);
    if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_err_load')) + '</div>';
  }
}

function renderMyFeedbackList() {
  var listEl = document.getElementById('feedbackMineList');
  var badgeEl = document.getElementById('feedbackMineBadge');
  if (badgeEl) {
    badgeEl.innerText = String(_feedbackMyItems.length);
    badgeEl.style.display = _feedbackMyItems.length > 0 ? 'inline-flex' : 'none';
  }
  if (!listEl) return;

  if (!_feedbackMyItems.length) {
    listEl.innerHTML = '<div class="feedback-empty">' +
      '<div>' + escapeHtml(t('fb_mine_empty')) + '</div>' +
      '<button type="button" class="pill-btn active" onclick="window.fishaoApp.switchFeedbackTab(\'submit\')">' + escapeHtml(t('fb_tab_submit')) + '</button>' +
      '</div>';
    return;
  }

  listEl.innerHTML = _feedbackMyItems.map(function (item) {
    var canDelete = (item.status === 'new' && !item.isPublic);
    var safeId = escapeHtml(item.id);
    var isUnread = isFeedbackItemUnread(item, _feedbackMinePrevSeenMs);
    var replyHtml = item.adminReply
      ? '<div class="feedback-admin-reply"><span class="feedback-admin-reply-label">' + escapeHtml(t('fb_admin_reply_label')) + '</span>' + escapeHtml(item.adminReply) + '</div>'
      : '';
    return '<article class="feedback-card' + (isUnread ? ' is-unread' : '') + '">' +
      '<div class="feedback-card-main">' +
        '<div class="feedback-card-top">' +
          (isUnread ? '<span class="feedback-unread-pill">' + escapeHtml(t('fb_badge_updated')) + '</span>' : '') +
          '<span class="feedback-type-pill">' + escapeHtml(getFeedbackTypeLabel(item.type)) + '</span>' +
          '<span class="feedback-status-pill status-' + escapeHtml(item.status || 'new') + '">' + escapeHtml(getFeedbackStatusLabel(item.status)) + '</span>' +
          (item.isPublic ? '<span class="feedback-status-pill status-approved">▲ ' + (item.voteCount || 0) + '</span>' : '') +
          '<span class="feedback-card-title">' + escapeHtml(item.title || '') + '</span>' +
        '</div>' +
        renderFeedbackFishChipHtml(item.fishId) +
        '<div class="feedback-card-desc">' + escapeHtml(item.description || '') + '</div>' +
        replyHtml +
        '<div class="feedback-card-meta">' +
          (item.createdAt ? ('<span>' + escapeHtml(formatFeedbackDate(item.createdAt)) + '</span>') : '') +
          (canDelete
            ? ('<button type="button" class="btn-subtle-link" style="color:var(--state-danger-text);margin-left:auto;" onclick="window.fishaoApp.deleteOwnFeedbackItem(\'' + safeId + '\')">' + escapeHtml(t('fb_btn_cancel_item')) + '</button>')
            : '') +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
}

async function deleteOwnFeedbackItem(itemId) {
  var fsModule = await getFeedbackFsModule();
  if (!currentUser || !fsModule) return;
  var confirmed = await showConfirmModal(t('fb_delete_confirm_title'), t('fb_delete_confirm_msg'), t('confirm_btn'), true);
  if (!confirmed) return;
  try {
    await fsModule.deleteDoc(fsModule.doc(db, 'feedback_items', itemId));
    _feedbackMyItems = _feedbackMyItems.filter(function (x) { return x.id !== itemId; });
    renderMyFeedbackList();
    showToast(t('fb_deleted_toast'), 'success');
  } catch (err) {
    console.error('Failed to delete feedback item:', err);
    showToast(t('fb_err_save'), 'error');
  }
}

/* ===================================================================
   TAB 4 (ADMIN ONLY): MODERATION QUEUE & REDESIGN POLL SUMMARY
   =================================================================== */

function setFeedbackAdminStatusFilter(statusFilter) {
  _feedbackAdminStatusFilter = statusFilter || 'new';
  var pills = document.querySelectorAll('#feedbackAdminStatusFilters .feedback-filter-pill');
  for (var i = 0; i < pills.length; i++) {
    pills[i].classList.toggle('active', pills[i].getAttribute('data-fb-admin-status') === _feedbackAdminStatusFilter);
  }
  renderAdminFeedbackList();
}

function setFeedbackAdminTypeFilter(typeFilter) {
  _feedbackAdminTypeFilter = typeFilter || 'all';
  var pills = document.querySelectorAll('#feedbackAdminTypeFilters .feedback-filter-pill');
  for (var i = 0; i < pills.length; i++) {
    pills[i].classList.toggle('active', pills[i].getAttribute('data-fb-admin-type') === _feedbackAdminTypeFilter);
  }
  renderAdminFeedbackList();
}

async function loadAdminFeedbackData(force) {
  var fsModule = await getFeedbackFsModule();
  if (!currentUser || !isAdmin || !fsModule) return;
  syncFeedbackPromptVisibility();

  var listEl = document.getElementById('feedbackAdminList');
  var isFresh = _feedbackAdminLoadedAt && (Date.now() - _feedbackAdminLoadedAt < FEEDBACK_CACHE_TTL_MS);
  if (!force && isFresh) {
    renderAdminPollSummary();
    renderAdminFeedbackList();
    return;
  }

  if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_loading')) + '</div>';
  try {
    var itemsQ = fsModule.query(
      fsModule.collection(db, 'feedback_items'),
      fsModule.orderBy('createdAt', 'desc'),
      fsModule.limit(150)
    );
    var pollQ = fsModule.query(
      fsModule.collection(db, 'redesign_feedback'),
      fsModule.limit(300)
    );
    var results = await Promise.all([
      fsModule.getDocs(itemsQ),
      fsModule.getDocs(pollQ)
    ]);

    var items = [];
    results[0].forEach(function (docSnap) {
      var d = docSnap.data() || {};
      d.id = docSnap.id;
      items.push(d);
    });
    _feedbackAdminItems = items;
    _feedbackAdminLoadedAt = Date.now();

    var polls = [];
    results[1].forEach(function (docSnap) {
      var d = docSnap.data() || {};
      d.id = docSnap.id;
      polls.push(d);
    });
    polls.sort(function (a, b) {
      return getFeedbackTimestampMs(b.updatedAt) - getFeedbackTimestampMs(a.updatedAt);
    });
    _feedbackPollEntries = polls;
    _feedbackPollLoadedAt = Date.now();

    renderAdminPollSummary();
    renderAdminFeedbackList();
  } catch (err) {
    console.warn('Failed to load admin feedback data:', err);
    if (listEl) listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_err_load')) + '</div>';
  }
}

function setFeedbackAdminPollFilter(rating) {
  var next = String(rating || 'all');
  _feedbackAdminPollFilter = (_feedbackAdminPollFilter === next) ? 'all' : next;
  renderAdminPollSummary();
}

function renderAdminPollSummary() {
  var statsEl = document.getElementById('feedbackAdminPollStats');
  var commentsEl = document.getElementById('feedbackAdminPollComments');
  if (!statsEl) return;

  var love = 0, ok = 0, old = 0;
  for (var i = 0; i < _feedbackPollEntries.length; i++) {
    var p = _feedbackPollEntries[i];
    if (p.rating === 'love') love++;
    else if (p.rating === 'ok') ok++;
    else if (p.rating === 'old') old++;
  }
  var total = love + ok + old;
  var pct = function (n) { return total > 0 ? Math.round((n / total) * 100) + '%' : '0%'; };

  statsEl.innerHTML =
    '<button type="button" class="feedback-poll-stat' + (_feedbackAdminPollFilter === 'love' ? ' active' : '') + '" onclick="window.fishaoApp.setFeedbackAdminPollFilter(\'love\')" aria-pressed="' + (_feedbackAdminPollFilter === 'love' ? 'true' : 'false') + '"><span>👍 ' + escapeHtml(t('fb_poll_love')) + '</span><strong>' + love + ' (' + pct(love) + ')</strong></button>' +
    '<button type="button" class="feedback-poll-stat' + (_feedbackAdminPollFilter === 'ok' ? ' active' : '') + '" onclick="window.fishaoApp.setFeedbackAdminPollFilter(\'ok\')" aria-pressed="' + (_feedbackAdminPollFilter === 'ok' ? 'true' : 'false') + '"><span>😐 ' + escapeHtml(t('fb_poll_ok')) + '</span><strong>' + ok + ' (' + pct(ok) + ')</strong></button>' +
    '<button type="button" class="feedback-poll-stat' + (_feedbackAdminPollFilter === 'old' ? ' active' : '') + '" onclick="window.fishaoApp.setFeedbackAdminPollFilter(\'old\')" aria-pressed="' + (_feedbackAdminPollFilter === 'old' ? 'true' : 'false') + '"><span>👎 ' + escapeHtml(t('fb_poll_old')) + '</span><strong>' + old + ' (' + pct(old) + ')</strong></button>';

  if (commentsEl) {
    var visibleVoters = _feedbackPollEntries.filter(function (entry) {
      if (_feedbackAdminPollFilter === 'all') return true;
      return entry.rating === _feedbackAdminPollFilter;
    });
    if (!visibleVoters.length) {
      commentsEl.style.display = 'none';
      commentsEl.innerHTML = '';
    } else {
      commentsEl.style.display = 'flex';
      var iconMap = { love: '👍', ok: '😐', old: '👎' };
      var labelMap = { love: t('fb_poll_love'), ok: t('fb_poll_ok'), old: t('fb_poll_old') };
      commentsEl.innerHTML = visibleVoters.slice(0, 100).map(function (c) {
        var rKey = (c.rating === 'love' || c.rating === 'ok' || c.rating === 'old') ? c.rating : 'ok';
        var dateStr = c.updatedAt ? formatFeedbackDate(c.updatedAt) : '';
        var metaParts = [c.lang || '', c.viewport || '', dateStr].filter(Boolean).join(' • ');
        var commentHtml = c.comment
          ? '<div class="feedback-poll-comment-text">' + escapeHtml(c.comment) + '</div>'
          : '';
        return '<div class="feedback-poll-comment-row">' +
          '<div class="feedback-poll-voter-head">' +
            '<span class="feedback-poll-vote-tag is-' + rKey + '">' + (iconMap[rKey] || '') + ' ' + escapeHtml(labelMap[rKey] || rKey) + '</span>' +
            '<strong>' + escapeHtml(c.displayName || 'Player') + '</strong>' +
            (metaParts ? ('<span class="feedback-poll-voter-meta">' + escapeHtml(metaParts) + '</span>') : '') +
          '</div>' +
          commentHtml +
        '</div>';
      }).join('');
    }
  }
}

function renderAdminFeedbackList() {
  var listEl = document.getElementById('feedbackAdminList');
  var badgeEl = document.getElementById('feedbackAdminBadge');
  var newCount = _feedbackAdminItems.filter(function (x) { return x.status === 'new'; }).length;
  _feedbackAdminNewCount = newCount;
  if (currentUser && currentUser.uid && isAdmin) {
    var cached = readFeedbackNotifyCache(currentUser.uid) || {};
    writeFeedbackNotifyCache(currentUser.uid, {
      ts: cached.ts || Date.now(),
      isAdmin: true,
      unreadMyCount: _feedbackUnreadMyCount,
      adminNewCount: newCount,
      maxChangeMs: cached.maxChangeMs || getFeedbackMaxChangeMs(_feedbackMyItems)
    });
  }
  updateFeedbackHeaderBadge();
  if (badgeEl) {
    badgeEl.innerText = String(newCount);
    badgeEl.style.display = newCount > 0 ? 'inline-flex' : 'none';
  }
  if (!listEl) return;

  var filtered = _feedbackAdminItems.filter(function (item) {
    if (_feedbackAdminStatusFilter === 'new' && item.status !== 'new') return false;
    if (_feedbackAdminStatusFilter === 'public' && !item.isPublic) return false;
    if (_feedbackAdminStatusFilter === 'done' && item.status !== 'done' && item.status !== 'rejected') return false;
    if (_feedbackAdminTypeFilter !== 'all' && item.type !== _feedbackAdminTypeFilter) return false;
    return true;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<div class="feedback-empty">' + escapeHtml(t('fb_admin_empty')) + '</div>';
    return;
  }

  listEl.innerHTML = filtered.map(function (item) {
    var safeId = escapeHtml(item.id);
    var domKey = safeId.replace(/[^A-Za-z0-9_-]/g, '_');
    var ctx = item.context || {};
    var ghUrl = buildGitHubIssuePrefillUrl(item);
    var statusOpts = FEEDBACK_STATUSES.map(function (st) {
      return '<option value="' + st + '"' + (item.status === st ? ' selected' : '') + '>' + escapeHtml(getFeedbackStatusLabel(st)) + '</option>';
    }).join('');
    var canBePublic = (item.type === 'idea');

    return '<article class="feedback-card">' +
      '<div class="feedback-card-main">' +
        '<div class="feedback-card-top">' +
          '<span class="feedback-type-pill">' + escapeHtml(getFeedbackTypeLabel(item.type)) + '</span>' +
          '<span class="feedback-status-pill status-' + escapeHtml(item.status || 'new') + '">' + escapeHtml(getFeedbackStatusLabel(item.status)) + '</span>' +
          (item.isPublic ? '<span class="feedback-status-pill status-approved">🌐 ▲ ' + (item.voteCount || 0) + '</span>' : '') +
          '<span class="feedback-card-title">' + escapeHtml(item.title || '') + '</span>' +
        '</div>' +
        renderFeedbackFishChipHtml(item.fishId) +
        '<div class="feedback-card-desc">' + escapeHtml(item.description || '') + '</div>' +
        '<div class="feedback-card-meta">' +
          '<span>👤 ' + escapeHtml(item.authorName || 'Player') + '</span>' +
          (item.createdAt ? ('<span>• ' + escapeHtml(formatFeedbackDate(item.createdAt)) + '</span>') : '') +
          '<span>• ' + escapeHtml(ctx.view || '') + ' / ' + escapeHtml(ctx.lang || '') + ' / ' + escapeHtml(ctx.viewport || '') + ' (' + escapeHtml(ctx.screen || '') + ') / ' + escapeHtml(ctx.appVersion || '') + '</span>' +
        '</div>' +
        '<div class="feedback-admin-controls">' +
          '<div class="feedback-admin-controls-row">' +
            '<select id="fbAdminSt_' + domKey + '" class="feedback-admin-select" aria-label="Status">' + statusOpts + '</select>' +
            (canBePublic
              ? ('<label class="feedback-admin-public-chk"><input type="checkbox" id="fbAdminPub_' + domKey + '"' + (item.isPublic ? ' checked' : '') + '> <span>' + escapeHtml(t('fb_admin_publish_chk')) + '</span></label>')
              : '') +
            '<a href="' + escapeHtml(ghUrl) + '" target="_blank" rel="noopener noreferrer" class="pill-btn" style="margin-left:auto;text-decoration:none;">GitHub Issue ↗</a>' +
          '</div>' +
          '<textarea id="fbAdminRep_' + domKey + '" class="feedback-admin-reply-input" maxlength="400" placeholder="' + escapeHtml(t('fb_admin_reply_ph')) + '">' + escapeHtml(item.adminReply || '') + '</textarea>' +
          '<div class="feedback-admin-controls-row">' +
            '<button type="button" class="pill-btn active" onclick="window.fishaoApp.saveAdminFeedbackUpdate(\'' + safeId + '\', \'' + domKey + '\')">' + escapeHtml(t('fb_admin_save_btn')) + '</button>' +
            '<button type="button" class="pill-btn danger" onclick="window.fishaoApp.deleteAdminFeedbackItem(\'' + safeId + '\')">' + escapeHtml(t('fb_admin_delete_btn')) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
}

async function saveAdminFeedbackUpdate(itemId, domKey) {
  var fsModule = await getFeedbackFsModule();
  if (!currentUser || !isAdmin || !fsModule) return;
  var existing = _feedbackAdminItems.find(function (x) { return x.id === itemId; });
  if (!existing) return;

  var stEl = document.getElementById('fbAdminSt_' + domKey);
  var pubEl = document.getElementById('fbAdminPub_' + domKey);
  var repEl = document.getElementById('fbAdminRep_' + domKey);

  var nextStatus = stEl ? stEl.value : existing.status;
  var nextPublic = (existing.type === 'idea' && pubEl) ? !!pubEl.checked : false;
  // Auto-upgrade 'new' -> 'approved' if admin checks "Publish to roadmap"
  if (nextPublic && nextStatus === 'new') nextStatus = 'approved';

  var repRes = validateFeedbackPlainText(repEl ? repEl.value : '', 0, 400);
  if (!repRes.ok) {
    showToast(t(repRes.errorKey), 'error');
    return;
  }

  try {
    var docRef = fsModule.doc(db, 'feedback_items', itemId);
    await fsModule.updateDoc(docRef, {
      status: nextStatus,
      isPublic: nextPublic,
      adminReply: repRes.text,
      adminReplyAt: repRes.text ? fsModule.serverTimestamp() : null,
      updatedAt: fsModule.serverTimestamp()
    });
    existing.status = nextStatus;
    existing.isPublic = nextPublic;
    existing.adminReply = repRes.text;
    _feedbackPublicLoadedAt = 0;
    _feedbackMyLoadedAt = 0;
    renderAdminFeedbackList();
    showToast(t('fb_admin_saved_toast'), 'success');
  } catch (err) {
    console.error('Failed to update feedback item as admin:', err);
    showToast(t('fb_err_save'), 'error');
  }
}

async function deleteAdminFeedbackItem(itemId) {
  var fsModule = await getFeedbackFsModule();
  if (!currentUser || !isAdmin || !fsModule) return;
  var confirmed = await showConfirmModal(t('fb_delete_confirm_title'), t('fb_delete_confirm_msg'), t('confirm_btn'), true);
  if (!confirmed) return;
  try {
    await fsModule.deleteDoc(fsModule.doc(db, 'feedback_items', itemId));
    _feedbackAdminItems = _feedbackAdminItems.filter(function (x) { return x.id !== itemId; });
    _feedbackPublicLoadedAt = 0;
    _feedbackMyLoadedAt = 0;
    renderAdminFeedbackList();
    showToast(t('fb_deleted_toast'), 'success');
  } catch (err) {
    console.error('Failed to delete feedback item as admin:', err);
    showToast(t('fb_err_save'), 'error');
  }
}

/* ===================================================================
   ONE-TIME WHAT'S NEW RELEASE MODAL (MAX 5 DAYS AUTO-POPUP)
   =================================================================== */

var _whatsNewTimer = null;
var _whatsNewPageIdx = 0;

function clampWhatsNewPageIdx(idx) {
  var len = Array.isArray(WHATS_NEW_RELEASES) ? WHATS_NEW_RELEASES.length : 0;
  if (len <= 0) return 0;
  var n = parseInt(idx, 10);
  if (isNaN(n) || n < 0) return 0;
  if (n >= len) return len - 1;
  return n;
}

function shouldAutoShowWhatsNew(opts) {
  var o = opts || {};
  var autoShow = (typeof o.autoShow === 'boolean') ? o.autoShow : (WHATS_NEW_RELEASE.autoShow !== false);
  if (!autoShow) return false;
  var nowMs = (typeof o.nowMs === 'number') ? o.nowMs : Date.now();
  var expiresMs = Date.parse(o.expiresAtUtc || WHATS_NEW_RELEASE.expiresAtUtc);
  if (!isFinite(expiresMs) || nowMs > expiresMs) return false;
  var releaseId = o.releaseId || WHATS_NEW_RELEASE.id;
  if (o.seenId === releaseId) return false;
  if (o.hasDirectEntityRoute) return false;
  if (o.hasOpenModal) return false;
  return true;
}

function formatWhatsNewDate(isoUtc) {
  if (!isoUtc) return '';
  try {
    var loc = (typeof getLocale === 'function') ? getLocale() : 'cs-CZ';
    return new Date(isoUtc).toLocaleDateString(loc, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    });
  } catch (e) {
    return String(isoUtc).slice(0, 10);
  }
}

function renderWhatsNewModal() {
  if (typeof document === 'undefined') return;
  if (!Array.isArray(WHATS_NEW_RELEASES) || !WHATS_NEW_RELEASES.length) return;
  _whatsNewPageIdx = clampWhatsNewPageIdx(_whatsNewPageIdx);
  var rel = WHATS_NEW_RELEASES[_whatsNewPageIdx];
  var isLatest = _whatsNewPageIdx === 0;
  var total = WHATS_NEW_RELEASES.length;

  var badgeEl = document.getElementById('whatsNewBadge');
  if (badgeEl) {
    badgeEl.innerText = isLatest ? t('wn_badge') : t('wn_badge_archive');
    badgeEl.classList.toggle('is-archive', !isLatest);
  }

  var dateEl = document.getElementById('whatsNewReleaseDate');
  if (dateEl) {
    dateEl.innerText = formatWhatsNewDate(rel.releasedAtUtc);
  }

  var introEl = document.getElementById('whatsNewIntro');
  if (introEl) {
    introEl.innerText = t(rel.introKey);
  }

  var gridEl = document.getElementById('whatsNewGrid');
  if (gridEl) {
    var items = Array.isArray(rel.items) ? rel.items : [];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var colorCls = item.color ? ' ' + escapeHtml(item.color) : '';
      html += '<div class="whats-new-item">';
      html += '<span class="whats-new-item-icon' + colorCls + '" aria-hidden="true">'
        + '<svg class="ui-icon"><use href="#' + escapeHtml(item.icon || 'icon-sparkles') + '"/></svg>'
        + '</span>';
      html += '<div class="whats-new-item-text">';
      html += '<strong>' + escapeHtml(t(item.titleKey)) + '</strong>';
      var descHtml = escapeHtml(t(item.descKey));
      if (item.inlineIcon) {
        var inlineIconHtml = '<svg class="ui-icon whats-new-inline-icon" aria-hidden="true"><use href="#' + escapeHtml(item.inlineIcon) + '"/></svg>';
        descHtml = descHtml.replace(/\{icon\}/g, inlineIconHtml);
      }
      html += '<p>' + descHtml + '</p>';
      html += '</div>';
      html += '</div>';
    }
    gridEl.innerHTML = html;
  }

  var pagerEl = document.getElementById('whatsNewPager');
  if (pagerEl) {
    pagerEl.hidden = total <= 1;
    if (total > 1) {
      var prevBtn = document.getElementById('whatsNewPrevBtn');
      var nextBtn = document.getElementById('whatsNewNextBtn');
      if (prevBtn) prevBtn.disabled = _whatsNewPageIdx <= 0;
      if (nextBtn) nextBtn.disabled = _whatsNewPageIdx >= total - 1;

      var counterEl = document.getElementById('whatsNewPagerCounter');
      if (counterEl) counterEl.innerText = (_whatsNewPageIdx + 1) + ' / ' + total;

      var dotsEl = document.getElementById('whatsNewPagerDots');
      if (dotsEl) {
        var dotsHtml = '';
        for (var d = 0; d < total; d++) {
          var isCur = d === _whatsNewPageIdx;
          var dotDate = formatWhatsNewDate(WHATS_NEW_RELEASES[d].releasedAtUtc);
          dotsHtml += '<button type="button" class="whats-new-pager-dot' + (isCur ? ' active' : '') + '"'
            + ' role="tab" aria-selected="' + (isCur ? 'true' : 'false') + '"'
            + ' title="' + escapeHtml(dotDate) + '"'
            + ' aria-label="' + escapeHtml((d + 1) + ' / ' + total + ' – ' + dotDate) + '"'
            + ' onclick="window.fishaoApp.setWhatsNewPage(' + d + ')"></button>';
        }
        dotsEl.innerHTML = dotsHtml;
      }
    }
  }
}

function renderWhatsNewReleaseDate() {
  renderWhatsNewModal();
}

function setWhatsNewPage(idx) {
  var next = clampWhatsNewPageIdx(idx);
  if (next === _whatsNewPageIdx) return;
  _whatsNewPageIdx = next;
  renderWhatsNewModal();
}

function stepWhatsNewPage(delta) {
  setWhatsNewPage(_whatsNewPageIdx + (parseInt(delta, 10) || 0));
}

function openWhatsNewModal(pageIdx) {
  var overlay = document.getElementById('whatsNewModalOverlay');
  if (!overlay) return;
  _whatsNewPageIdx = (typeof pageIdx === 'number') ? clampWhatsNewPageIdx(pageIdx) : 0;
  renderWhatsNewModal();
  overlay.classList.add('active');
  if (typeof safeStorageSet === 'function') {
    safeStorageSet(WHATS_NEW_STORAGE_KEY, WHATS_NEW_RELEASE.id);
  }
}

function closeWhatsNewModal() {
  var overlay = document.getElementById('whatsNewModalOverlay');
  if (overlay) overlay.classList.remove('active');
  if (typeof safeStorageSet === 'function') {
    safeStorageSet(WHATS_NEW_STORAGE_KEY, WHATS_NEW_RELEASE.id);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var overlay = document.getElementById('whatsNewModalOverlay');
    if (!overlay || !overlay.classList.contains('active')) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/i.test(e.target.tagName)) return;
    if (WHATS_NEW_RELEASES.length <= 1) return;
    e.preventDefault();
    stepWhatsNewPage(e.key === 'ArrowLeft' ? -1 : 1);
  });
}

function scheduleWhatsNewOnStartup() {
  if (typeof document === 'undefined' || _whatsNewTimer) return;
  var openAfterReload = false;
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(WHATS_NEW_POST_RELOAD_KEY) === '1') {
      sessionStorage.removeItem(WHATS_NEW_POST_RELOAD_KEY);
      openAfterReload = true;
    }
  } catch (e) {}
  if (openAfterReload) {
    _whatsNewTimer = setTimeout(function () {
      _whatsNewTimer = null;
      openWhatsNewModal(0);
    }, 350);
    return;
  }
  var seenId = (typeof safeStorageGet === 'function') ? safeStorageGet(WHATS_NEW_STORAGE_KEY) : null;
  var hash = (typeof window !== 'undefined' && window.location && window.location.hash) ? window.location.hash.toLowerCase() : '';
  var search = (typeof window !== 'undefined' && window.location && window.location.search) ? window.location.search.toLowerCase() : '';
  var hasDirectEntityRoute = /^#(fish-|ryba-|shop-|decoration-)/.test(hash) || /[?&](fish|ryba)=/.test(search);

  if (!shouldAutoShowWhatsNew({
    seenId: seenId,
    hasDirectEntityRoute: hasDirectEntityRoute,
    hasOpenModal: false
  })) {
    return;
  }

  var attemptOpen = function (retriesLeft) {
    _whatsNewTimer = null;
    var curSeen = (typeof safeStorageGet === 'function') ? safeStorageGet(WHATS_NEW_STORAGE_KEY) : null;
    var hasOpenModal = !!document.querySelector('.modal-overlay.active');
    if (shouldAutoShowWhatsNew({
      seenId: curSeen,
      hasDirectEntityRoute: hasDirectEntityRoute,
      hasOpenModal: hasOpenModal
    })) {
      openWhatsNewModal();
    } else if (hasOpenModal && curSeen !== WHATS_NEW_RELEASE.id && retriesLeft > 0) {
      _whatsNewTimer = setTimeout(function () { attemptOpen(retriesLeft - 1); }, 8000);
    }
  };

  // Gentle 1.5s delay so initial table render & any urgent alerts settle cleanly first
  _whatsNewTimer = setTimeout(function () { attemptOpen(3); }, 1500);
}
