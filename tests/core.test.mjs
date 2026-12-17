import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

function createAppSandbox(extraGlobals = {}) {
  const storage = new Map();
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    Error,
    Promise,
    Intl,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    navigator: { languages: ['cs-CZ'], onLine: true },
    location: { href: 'https://fishao-tracker.cz/', pathname: '/', search: '', hash: '', protocol: 'https:', hostname: 'fishao-tracker.cz' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    document: {
      documentElement: { lang: 'cs', classList: { add() {}, remove() {} }, clientWidth: 1200 },
      body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
      hidden: false,
      title: 'FISHAO Tracker',
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const load = (rel) => {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  };
  return { ctx, load };
}

test('i18n dictionaries have full 6-language parity, placeholders, and fallback chain', () => {
  const { ctx, load } = createAppSandbox();
  const langs = ['cs', 'en', 'pl', 'nl', 'ro', 'tr'];
  for (const l of langs) load(`data/i18n/ui_${l}.js`);
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');

  const i18n = ctx.FISHAO_I18N;
  const csKeys = Object.keys(ctx.FISHAO_I18N_UI_CS);
  assert.ok(csKeys.length >= 1100, 'Expected >= 1100 Czech UI keys');

  for (const l of langs) {
    const dict = ctx[`FISHAO_I18N_UI_${l.toUpperCase()}`];
    assert.ok(dict && typeof dict === 'object', `Dictionary missing for ${l}`);
    const allowMissingFewMany = (l === 'en' || l === 'nl' || l === 'tr');
    for (const k of csKeys) {
      if (allowMissingFewMany && (k.endsWith('_few') || k.endsWith('_many'))) continue;
      assert.equal(typeof dict[k], 'string', `Missing key ${k} in ${l}`);
      assert.ok(dict[k].trim().length > 0, `Empty value for ${k} in ${l}`);
      const csPh = (ctx.FISHAO_I18N_UI_CS[k].match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();
      const lPh = (dict[k].match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();
      assert.deepEqual(lPh, csPh, `Placeholder mismatch for ${k} in ${l}`);
    }
  }

  // Diacritics & Polish ł folding
  assert.equal(i18n.norm('Łosoś Żółty'), 'losos zolty');
  assert.equal(i18n.norm('Okoun říční'), 'okoun ricni');

  // Market fish name sorting: ASCII A-Z first, then non-ASCII by uppercase code point at every position (z -> ú -> č -> š -> ž; Chrochtal -> Chňapal)
  const sortedNames = ['Žralok', 'Štika', 'Úhoř', 'Zander', 'Čichavec', 'Albacore', 'Chňapal', 'Chrochtal'].sort(i18n.compareFishNames);
  assert.deepEqual(sortedNames, ['Albacore', 'Chrochtal', 'Chňapal', 'Zander', 'Úhoř', 'Čichavec', 'Štika', 'Žralok']);
  assert.equal(i18n.compareFishNames('', 'Úhoř') < 0, true);

  // Multi-token alternative fish name lookup (using first fish whose EN name differs from CS)
  load('data/fishes.js');
  i18n.setLang('cs');
  const sampleForAlt = ctx.FISHAO_DATA.allFishes.find((f) => {
    const fn = ctx.FISHAO_I18N_FISH_NAMES[String(f.id)];
    return fn && fn.en && fn.cs && fn.en.toLowerCase() !== fn.cs.toLowerCase() && fn.en.includes(' ');
  });
  assert.ok(sampleForAlt, 'Expected a fish with multi-word EN name differing from CS');
  const enWords = ctx.FISHAO_I18N_FISH_NAMES[String(sampleForAlt.id)].en.split(/\s+/);
  const alt = i18n.getMatchingFishAltName(sampleForAlt, `${enWords[enWords.length - 1]} ${enWords[0]}`);
  assert.ok(alt.startsWith('EN: '), `Expected EN match for reversed multi-token query, got "${alt}"`);
});

test('sharded market summary encode/decode, Sunday check, and display normalization', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');

  // Sunday detection (UTC)
  assert.equal(ctx.isDateSunday('2026-12-06'), true, '2026-12-06 is Sunday');
  assert.equal(ctx.isDateSunday('2026-12-07'), false, '2026-12-07 is Monday');
  assert.equal(ctx.isDateSunday('2026-12-05'), false, '2026-12-05 is Saturday');

  // Deterministic 4-shard distribution
  for (const fid of ['1', '14', '205', '1000', '1203']) {
    const idx = ctx.getMarketSummaryShardIndex(fid);
    assert.ok(idx >= 0 && idx < 4, `Shard index out of range for ${fid}: ${idx}`);
  }

  // Summary apply + expand + normalize
  const summary = {};
  ctx.applyPriceToSummaryMap(summary, '1', '2026-12-04', 120, '2026-12-05');
  ctx.applyPriceToSummaryMap(summary, '1', '2026-12-05', 150, '2026-12-05');
  ctx.applyPriceToSummaryMap(summary, '1', '2026-12-05', 120, '2026-12-05');

  const history = ctx.summaryMapToPriceHistory(summary);
  assert.ok(Array.isArray(history['1']), 'Expanded history should be an array');
  const normalized = ctx.normalizePriceEntries(history['1']);
  assert.equal(normalized.length, 2, 'Two distinct prices should remain');
  const p120 = normalized.find((x) => x.price === 120);
  const p150 = normalized.find((x) => x.price === 150);
  assert.equal(p120.count, 2, 'Repeated price on different date increments count');
  assert.equal(p120.date, '2026-12-05', 'Last-seen date updated to newest');
  assert.equal(p150.count, 1);
});

test('Bait Advisor catch-chance math and economy tie-breaking', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');

  const fishes = ctx.FISHAO_DATA.allFishes;
  assert.equal(fishes.length, 615, 'Expected 615 fish');

  // Verify bait recommendations produce finite probabilities in (0, 100]
  const sampleFish = fishes.find((f) => (f.baits || []).length > 0 && (f.locations || []).length > 0);
  assert.ok(sampleFish, 'Expected at least one fish with baits and locations');
  const rec = ctx.computeFishBaitRecommendations(sampleFish, { timeMode: 'all' });
  assert.ok(rec && rec.spots && rec.spots.length > 0, 'Fish #1 should have recommended spots');
  const best = rec.spots[0].bestBait;
  assert.ok(best.rawChance > 0 && best.rawChance <= 100, `Unexpected rawChance: ${best.rawChance}`);

  // Economy rank tie-breaking: free dough beats meat at identical rawChance
  const cmp = ctx.compareBaitScores(
    { rawChance: 10, bait: 'dough', competitorWeight: 5, competitorCount: 5, commonCount: 2 },
    { rawChance: 10, bait: 'meat', competitorWeight: 5, competitorCount: 5, commonCount: 2 }
  );
  assert.ok(cmp < 0, 'Cheaper dough should beat meat when rawChance is tied');
});

test('Chat plain-text validator blocks HTML, URLs, extended TLDs, and IPv4', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/chat.js');

  assert.equal(ctx.validateChatPlainTextClient('Ahoj, půjdeme na ryby?', 300).ok, true);
  assert.equal(ctx.validateChatPlainTextClient('<script>alert(1)</script>', 300).ok, false);
  assert.equal(ctx.validateChatPlainTextClient('https://evil.example', 300).ok, false);
  assert.equal(ctx.validateChatPlainTextClient('visit scam.nl now', 300).ok, false);
  assert.equal(ctx.validateChatPlainTextClient('join fish.ro', 300).ok, false);
  assert.equal(ctx.validateChatPlainTextClient('click free.tr', 300).ok, false);
  assert.equal(ctx.validateChatPlainTextClient('connect 192.168.1.10', 300).ok, false);
});

test('URL route parser handles #club vs #club-fishes, fish, shop, and decoration links', () => {
  const testRoute = (hash, search = '') => {
    const { ctx, load } = createAppSandbox({
      location: {
        href: `https://fishao-tracker.cz/${search}${hash}`,
        pathname: '/',
        search,
        hash,
        protocol: 'https:',
        hostname: 'fishao-tracker.cz',
      },
    });
    load('data/i18n/ui_cs.js');
    load('data/i18n/taxonomies.js');
    load('data/i18n/fish_names.js');
    load('data/i18n.js');
    load('data/fishes.js');
    load('js/state.js');
    // Extract only getHashOrQueryRoute to avoid booting full DOM app
    const mainSrc = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
    const match = mainSrc.match(/function getHashOrQueryRoute\(\) \{[\s\S]*?\n\}/);
    assert.ok(match, 'getHashOrQueryRoute must exist in js/main.js');
    vm.runInContext(match[0], ctx);
    return ctx.getHashOrQueryRoute();
  };

  assert.equal(testRoute('#club').tab, 'club_manage');
  assert.equal(testRoute('#club-fishes').tab, 'club');
  assert.equal(testRoute('#fish-42').fishId, 42);
  assert.deepEqual(JSON.parse(JSON.stringify(testRoute('#shop-bait-7').shopItem)), { kind: 'bait', id: 7 });
  assert.deepEqual(JSON.parse(JSON.stringify(testRoute('#shop-energy-5').shopItem)), { kind: 'energy', id: 5 });
  assert.deepEqual(JSON.parse(JSON.stringify(testRoute('#decoration-15').shopItem)), { kind: 'decoration', id: 15 });
  assert.equal(testRoute('', '?tab=moray').tab, 'moray');
  assert.equal(testRoute('#guide_fossils').tab, 'guide_fossils');
  assert.equal(testRoute('', '?tab=fossils').tab, 'guide_fossils');
  assert.equal(testRoute('', '?tab=fosilie').tab, 'guide_fossils');
});

test('Decorations and fossils tracker computes remaining costs and enforces signed-in guard', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/guide.js');

  // Sanitization
  assert.deepEqual(Array.from(ctx.sanitizeOwnedDecorationIds([1, '2', 999999, 1, 'bad'])), [1, 2]);
  assert.deepEqual(Array.from(ctx.sanitizeOwnedFossilPieces(['39:a', '39:A', '39:Z', 'bad', '35:E'])), ['39:A', '35:E']);

  // Remaining FB/FC cost calculation
  const sampleItems = [
    { id: 1, fb: 100, fc: -1 },
    { id: 2, fb: 250, fc: 5 },
    { id: 3, fb: 0, fc: 10 },
  ];
  const costNone = ctx.computeDecorationRemainingCosts(sampleItems, new Set());
  assert.equal(costNone.totalCount, 3);
  assert.equal(costNone.ownedCount, 0);
  assert.equal(costNone.missingCount, 3);
  assert.equal(costNone.remainingFb, 350);
  assert.equal(costNone.remainingFc, 15);

  const costSome = ctx.computeDecorationRemainingCosts(sampleItems, new Set([2]));
  assert.equal(costSome.ownedCount, 1);
  assert.equal(costSome.missingCount, 2);
  assert.equal(costSome.remainingFb, 100);
  assert.equal(costSome.remainingFc, 10);

  // Collection progress
  const col79Full = ctx.computeDecorationCollectionProgress(79, new Set());
  assert.ok(col79Full.totalCount > 0);
  assert.equal(col79Full.complete, false);
  const col79OwnedIds = ctx.GUIDE_DECORATIONS_DATA
    .filter((d) => ctx.getItemCollectionIds(d).includes(79))
    .map((d) => d.id);
  const col79Done = ctx.computeDecorationCollectionProgress(79, new Set(col79OwnedIds));
  assert.equal(col79Done.complete, true);
  assert.equal(col79Done.remainingFb, 0);

  // Fossil collection progress
  const fProgPartial = ctx.getFossilCollectionProgress(39, new Set(['39:A', '39:C']));
  assert.equal(fProgPartial.owned, 2);
  assert.equal(fProgPartial.total, 5);
  assert.equal(fProgPartial.complete, false);
  assert.equal(fProgPartial.letters.A, true);
  assert.equal(fProgPartial.letters.B, false);

  const fProgComplete = ctx.getFossilCollectionProgress(39, new Set(['39:A', '39:B', '39:C', '39:D', '39:E']));
  assert.equal(fProgComplete.owned, 5);
  assert.equal(fProgComplete.complete, true);

  // Signed-in only guard: guests cannot toggle decorations or fossils
  ctx.currentUser = null;
  ctx.ownedDecorationIds = new Set();
  ctx.ownedFossilPieces = new Set();
  ctx.toggleOwnedDecoration(1);
  ctx.toggleOwnedFossilPiece(39, 'A');
  assert.equal(ctx.ownedDecorationIds.size, 0);
  assert.equal(ctx.ownedFossilPieces.size, 0);

  // Bidirectional Furniture Factory fish <-> decoration set mapping
  assert.equal(ctx.getDecorationCollectionByRewardFishId(1100)?.id, 79);
  assert.equal(ctx.getDecorationCollectionByRewardFishId(1101)?.id, 80);
  assert.equal(ctx.getDecorationCollectionByRewardFishId(1102)?.id, 81);
  assert.equal(ctx.getDecorationCollectionByRewardFishId(1103)?.id, 82);
  assert.equal(ctx.getDecorationCollectionByRewardFishId(1104)?.id, 83);
  assert.equal(ctx.getDecorationCollectionByRewardFishId(14), null);

  const balloonDec = ctx.GUIDE_DECORATIONS_DATA.find((d) => ctx.getItemCollectionIds(d).includes(79));
  const simpleDec = ctx.GUIDE_DECORATIONS_DATA.find((d) => ctx.getItemCollectionIds(d).includes(17));
  assert.ok(balloonDec && simpleDec);
  const balloonRewardHtml = ctx.renderDecorationTableRewardFishHtml(balloonDec, false);
  assert.ok(balloonRewardHtml.includes('openPriceModal(1100)'));
  assert.ok(!balloonRewardHtml.includes('is-unlocked'));
  assert.equal(ctx.renderDecorationTableRewardFishHtml(simpleDec, false), '');

  ctx.ownedDecorationIds = new Set(col79OwnedIds);
  const balloonUnlockedHtml = ctx.renderDecorationTableRewardFishHtml(balloonDec, true);
  assert.ok(balloonUnlockedHtml.includes('is-unlocked'));
});

test('Guide shop bait per-cast price calculation and formatting', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/guide.js');

  assert.equal(ctx.getShopPricePerCast(150, 25), 6);
  assert.equal(ctx.getShopPricePerCast(79, 40), 1.975);
  assert.equal(ctx.getShopPricePerCast(2, 40), 0.05);
  assert.equal(ctx.getShopPricePerCast(1, -1), null);
  assert.equal(ctx.getShopPricePerCast(-1, 20), null);
  assert.equal(ctx.getShopPricePerCast(0, 75), null);
  assert.equal(ctx.getShopPricePerCast(150, undefined), null);

  const fbHtml = ctx.formatShopPriceFbHtml(150, 25);
  assert.ok(fbHtml.includes('150 FB'));
  assert.ok(fbHtml.includes('6 FB / hod'));

  const fcHtml = ctx.formatShopPriceFcHtml(1, 40);
  assert.ok(fcHtml.includes('1 FC'));
  assert.ok(fcHtml.includes('0,025 FC / hod') || fcHtml.includes('0.025 FC / hod'));

  const fbNoUsesHtml = ctx.formatShopPriceFbHtml(150);
  assert.ok(fbNoUsesHtml.includes('150 FB'));
  assert.ok(!fbNoUsesHtml.includes('guide-sub-meta'));

  // Energy shop packs (#34)
  assert.deepEqual(
    Array.from(ctx.GUIDE_SHOP_DATA.energy, (e) => [e.energy, e.fb]),
    [[5, 35], [15, 100], [30, 185], [60, 340], [100, 525]]
  );
  const energyFbHtml = ctx.formatShopPriceFbHtml(525, 100, 'guide_shop_fb_per_energy');
  assert.ok(energyFbHtml.includes('525 FB'));
  assert.ok(energyFbHtml.includes('5,25 FB / 1 energie') || energyFbHtml.includes('5.25 FB / 1 energie'));
  assert.equal(ctx.findShopEntryByKindAndId('energy', 5).item.fb, 525);
  assert.equal(ctx.getEnergyPackDiscount(ctx.GUIDE_SHOP_DATA.energy[0]).vsPrevPct, null);
  assert.ok(Math.abs(ctx.getEnergyPackDiscount(ctx.GUIDE_SHOP_DATA.energy[1]).vsPrevPct - 4.7619) < 0.01);
  assert.ok(Math.abs(ctx.getEnergyPackDiscount(ctx.GUIDE_SHOP_DATA.energy[4]).vsPrevPct - 7.3529) < 0.01);
  assert.ok(Math.abs(ctx.getEnergyPackDiscount(ctx.GUIDE_SHOP_DATA.energy[4]).vsFirstPct - 25) < 0.01);
  const energyDiscHtml = ctx.formatShopEnergyDiscountHtml(ctx.GUIDE_SHOP_DATA.energy[4]);
  assert.ok(energyDiscHtml.includes('-7,4 %') || energyDiscHtml.includes('-7.4 %'));
  assert.ok(energyDiscHtml.includes('celkem -25 %'));
});

test('Active player tools access gate, session planner (#25) and profit calculator (#26)', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/locations.js');
  load('js/calendar.js');
  load('js/guide.js');
  load('js/tools.js');

  // Guest -> locked
  const guest = ctx.evaluateToolsAccess({ signedIn: false });
  assert.equal(guest.hasAccess, false);
  assert.equal(guest.reason, 'guest');
  assert.equal(guest.totalCount, 4);

  // Admin -> always unlocked
  const admin = ctx.evaluateToolsAccess({ signedIn: true, role: 'admin' });
  assert.equal(admin.hasAccess, true);
  assert.equal(admin.reason, 'admin');

  // Manual grant -> unlocked regardless of thresholds
  const granted = ctx.evaluateToolsAccess({ signedIn: true, role: 'member', toolsAccess: true });
  assert.equal(granted.hasAccess, true);
  assert.equal(granted.reason, 'granted');

  // Persisted unlock -> stays unlocked regardless of profile changes
  const persisted = ctx.evaluateToolsAccess({
    signedIn: true,
    role: 'member',
    unlockedAt: '2026-12-01T10:00:00Z'
  });
  assert.equal(persisted.hasAccess, true);
  assert.equal(persisted.reason, 'unlocked');

  // Auto-unlock requires all 4 checks (custom nick, level, language, caught/backyard)
  const partial = ctx.evaluateToolsAccess({
    signedIn: true,
    role: 'member',
    displayName: 'Hráč #4321', // default nick -> fails
    playerLevel: 25,
    preferredLang: 'cs',
    caughtCount: 40,
    backyardCount: 0
  });
  assert.equal(partial.hasAccess, false);
  assert.equal(partial.checks.nickname, false);
  assert.equal(partial.checks.fish.ok, true);
  assert.equal(partial.metCount, 3);
  assert.equal(partial.totalCount, 4);

  // Meets all 4 criteria via backyard (>=2) without requiring activeDays
  const unlockedByBackyard = ctx.evaluateToolsAccess({
    signedIn: true,
    role: 'member',
    displayName: 'RybářJirka',
    playerLevel: 12,
    preferredLang: 'cs',
    caughtCount: 5,
    backyardCount: 2
  });
  assert.equal(unlockedByBackyard.hasAccess, true);
  assert.equal(unlockedByBackyard.reason, 'auto');
  assert.equal(unlockedByBackyard.metCount, 4);
  assert.equal(unlockedByBackyard.totalCount, 4);

  // Partial pending-write snapshot does not wipe hydrated toolsUnlockedAt
  ctx.currentUser = { uid: 'u-tools-1' };
  ctx.userProfile = { role: 'member' };
  ctx.syncToolsAccessFromProfile({ toolsUnlockedAt: '2026-12-08T10:00:00Z' }, true, false);
  assert.equal(ctx.getToolsAccessState().persistedUnlock, true);
  ctx.syncToolsAccessFromProfile({ lastLogin: '2026-12-12T10:00:00Z' }, false, true);
  assert.equal(ctx.getToolsAccessState().persistedUnlock, true);
  ctx.currentUser = null;
  ctx.userProfile = null;

  // Cheapest bait cost per cast
  const luresCost = ctx.getCheapestBaitCostPerCast('lures');
  assert.equal(luresCost.free, false);
  assert.equal(luresCost.fbPerCast, 6);
  const doughCost = ctx.getCheapestBaitCostPerCast('dough');
  assert.equal(doughCost.free, true);
  assert.equal(doughCost.fbPerCast, 0);

  // Session Planner (#25) returns up to TOP 3 distinct spots sorted by score
  ctx.caughtFishIds = new Set();
  ctx.shinyFishIds = new Set();
  const plan = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_1', 'location_2', 'location_3']),
    useHerb: false,
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.ok(plan.picks.length > 0 && plan.picks.length <= 3);
  const spotKeys = new Set(plan.picks.map((p) => p.option.spotKey));
  assert.equal(spotKeys.size, plan.picks.length);
  assert.ok(plan.picks[0].wantedP > 0 && plan.picks[0].wantedP <= 1);

  // Bait quick-chip filtering: disabling top pick's bait promotes another bait; reset restores all
  assert.equal(ctx.TOOLS_ALL_BAITS.length, 16);
  const topBait = plan.picks[0].option.bait;
  const planWithoutTopBait = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_1', 'location_2', 'location_3']),
    disabledBaits: new Set([topBait]),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.ok(planWithoutTopBait.picks.length > 0);
  assert.ok(planWithoutTopBait.picks.every((p) => p.option.bait !== topBait));

  const planAllDisabled = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_1', 'location_2', 'location_3']),
    disabledBaits: new Set(ctx.TOOLS_ALL_BAITS),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.equal(planAllDisabled.picks.length, 0);

  ctx.toggleToolsPlannerBait('shark');
  assert.equal(ctx.toolsPlannerDisabledBaits.has('shark'), true);
  ctx.toggleToolsPlannerBait('shark');
  assert.equal(ctx.toolsPlannerDisabledBaits.has('shark'), false);
  ctx.toggleToolsPlannerBait('shark');
  ctx.toggleToolsPlannerBait('meat');
  ctx.resetToolsPlannerBaits();
  assert.equal(ctx.toolsPlannerDisabledBaits.size, 0);

  // Profit Calculator (#26) uses today's price in 'today' mode and median in 'median'/Sunday mode
  const todayISO = new Date().toISOString().slice(0, 10);
  const olderISO = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  ctx.priceHistory = {};
  ctx.allFishes.forEach((f) => {
    if ((f.locations || []).includes('location_1')) {
      ctx.priceHistory[String(f.id)] = [
        { date: todayISO, price: 80, count: 1 },
        { date: olderISO, price: 20, count: 1 }
      ];
    }
  });
  ctx._priceDataVersion = (ctx._priceDataVersion || 0) + 1;
  const profitToday = ctx.computeProfitRanking({
    locSet: new Set(['location_1']),
    includeFcBaits: false,
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  const profitMedian = ctx.computeProfitRanking({
    locSet: new Set(['location_1']),
    includeFcBaits: false,
    priceMode: 'median',
    isSunday: false,
    todayISO
  });
  assert.ok(profitToday.rows.length > 0);
  assert.equal(profitToday.effectivePriceMode, 'today');
  assert.equal(profitMedian.effectivePriceMode, 'median');
  assert.ok(profitToday.rows[0].ev > profitMedian.rows[0].ev);
  assert.ok(profitToday.rows[0].net <= profitToday.rows[0].ev);

  // Profit Calculator energy purchase cost & bait filter (#31)
  const profitWithEnergy = ctx.computeProfitRanking({
    locSet: new Set(['location_1']),
    includeFcBaits: false,
    energyPackId: 5, // 100 energy / 525 FB => 5.25 FB/cast
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  assert.equal(profitWithEnergy.energyFbPerCast, 5.25);
  assert.ok(Math.abs((profitToday.rows[0].net - profitWithEnergy.rows[0].net) - 5.25) < 1e-6);

  // Profit Calculator FB rod cost
  assert.deepEqual(Array.from(ctx.getToolsFbRods(), (r) => r.id), [2, 3]);
  assert.equal(ctx.getToolsRodCostPerCast(0), 0);
  assert.equal(ctx.getToolsRodCostPerCast(2), 0.99);
  assert.equal(ctx.getToolsRodCostPerCast(3), 5);
  assert.equal(ctx.getToolsRodCostPerCast(10), 0);
  const profitWithEnergyAndRod = ctx.computeProfitRanking({
    locSet: new Set(['location_1']),
    includeFcBaits: false,
    energyPackId: 5, // 5.25 FB/cast
    rodId: 2, // 99 FB / 100 uses => 0.99 FB/cast
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  assert.equal(profitWithEnergyAndRod.rodFbPerCast, 0.99);
  assert.equal(profitWithEnergyAndRod.rows[0].rodFbCost, 0.99);
  assert.ok(Math.abs((profitToday.rows[0].net - profitWithEnergyAndRod.rows[0].net) - 6.24) < 1e-6);

  const chosenBait = profitToday.rows[0].option.bait;
  const profitByBait = ctx.computeProfitRanking({
    locSet: new Set(['location_1']),
    baitFilter: chosenBait,
    includeFcBaits: false,
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  assert.ok(profitByBait.rows.length > 0);
  assert.ok(profitByBait.rows.every((r) => r.option.bait === chosenBait));

  // Release announcement window (valid through Dec 11, 2026 UTC, expires after)
  assert.equal(ctx.shouldShowReleaseAnnouncement(Date.UTC(2026, 11, 6, 18, 0, 0)), true);
  assert.equal(ctx.shouldShowReleaseAnnouncement(Date.UTC(2026, 11, 12, 0, 0, 1)), false);
});

test('Lucky Raft unlock rules, #75 exception, Bait Advisor & Active-Player Tools integration', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/locations.js');
  load('js/calendar.js');
  load('js/guide.js');
  load('js/tools.js');

  const raftFishes = ctx.getLuckyRaftFishes();
  assert.equal(raftFishes.length, 21, 'Expected 21 Lucky Raft (location_12) fish');
  assert.equal(ctx.getValidLuckyRaftUnlockableIdSet().size, 20, 'Expected 20 wheel-unlockable Lucky Raft fish (excluding #75)');

  // Fish #75 (Barracuda) is on Lucky Raft & Boat tournament and never requires wheel unlock
  assert.equal(ctx.isLuckyRaftFish(75), true);
  assert.equal(ctx.requiresLuckyRaftUnlock(75), false);
  assert.equal(ctx.isLuckyRaftFishUnlocked(75, new Set()), true);

  // Fish #800 (Yellowfin Tuna) requires wheel unlock
  assert.equal(ctx.isLuckyRaftFish(800), true);
  assert.equal(ctx.requiresLuckyRaftUnlock(800), true);
  assert.equal(ctx.isLuckyRaftFishUnlocked(800, new Set()), false);
  assert.equal(ctx.isLuckyRaftFishUnlocked(800, new Set([800])), true);

  // Sanitization strips #75, invalid IDs, and duplicates
  assert.deepEqual(Array.from(ctx.sanitizeLuckyRaftFishIds([75, 800, '800', 806, 999999, 1, 'bad'])), [800, 806]);

  // Guest gets null pool (full competition); signed-in user gets {#75} union luckyRaftFishIds
  ctx.currentUser = null;
  ctx.luckyRaftFishIds = new Set();
  assert.equal(ctx.getActiveLuckyRaftPool(), null);

  ctx.currentUser = { uid: 'test-user' };
  const emptyPool = ctx.getActiveLuckyRaftPool();
  assert.ok(emptyPool instanceof Set);
  assert.equal(emptyPool.size, 1);
  assert.equal(emptyPool.has(75), true);

  // Bait Advisor on location_12 respects unlocked Lucky Raft pool (+ always #75)
  const f75 = ctx.getFishById(75);
  const f800 = ctx.getFishById(800);
  const rec75None = ctx.computeFishBaitRecommendations(f75, { filterLoc: 'location_12', timeMode: 'overlap' });
  const barracudaNone = rec75None.spots[0].baits.find((b) => b.bait === 'barracuda');
  assert.equal(barracudaNone.competitorCount, 0, 'With 0 wheel unlocks, #75 has 0 barracuda competitors on Lucky Raft');

  ctx.luckyRaftFishIds = new Set([806, 815, 800]);
  const rec75Some = ctx.computeFishBaitRecommendations(f75, { filterLoc: 'location_12', timeMode: 'overlap' });
  const barracudaSome = rec75Some.spots[0].baits.find((b) => b.bait === 'barracuda');
  assert.equal(barracudaSome.competitorCount, 2, 'With #806 & #815 unlocked, #75 has 2 barracuda competitors on Lucky Raft');

  const rec800 = ctx.computeFishBaitRecommendations(f800, { filterLoc: 'location_12', timeMode: 'overlap' });
  assert.equal(rec800.spots[0].baits[0].competitorCount, 0, 'Only #800 unlocked for tuna => 0 tuna competitors');

  // Active-Player Tools (Session Planner & Profit Calculator) exclude locked Lucky Raft fish, always allow #75
  ctx.caughtFishIds = new Set();
  ctx.shinyFishIds = new Set();
  ctx.luckyRaftFishIds = new Set();
  ctx.invalidateToolsOptionsCache();
  const planLocked = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_12']),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.equal(planLocked.wantedActiveCount, 1, 'Only #75 should be catchable on Lucky Raft with 0 wheel unlocks');
  assert.equal(planLocked.picks[0].wanted[0].fish.id, 75);

  ctx.luckyRaftFishIds = new Set([800, 806]);
  ctx.invalidateToolsOptionsCache();
  const planUnlocked = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_12']),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.equal(planUnlocked.wantedActiveCount, 3, '#75 + #800 + #806 should be active in Session Planner');

  // Profit Calculator on location_12 only counts unlocked fish (+ #75)
  const todayISO = new Date().toISOString().slice(0, 10);
  ctx.priceHistory = {
    '75': [{ date: todayISO, price: 100, count: 1 }],
    '800': [{ date: todayISO, price: 200, count: 1 }],
    '803': [{ date: todayISO, price: 9999, count: 1 }] // locked marlin
  };
  ctx._priceDataVersion = (ctx._priceDataVersion || 0) + 1;
  ctx.luckyRaftFishIds = new Set([800]);
  ctx.invalidateToolsOptionsCache();
  const profitLr = ctx.computeProfitRanking({
    locSet: new Set(['location_12']),
    includeFcBaits: true,
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  const baitsInProfit = new Set(profitLr.rows.map((r) => r.option.bait));
  assert.equal(baitsInProfit.has('tuna'), true, 'Unlocked tuna fish #800 should appear in Profit Calculator');
  assert.equal(baitsInProfit.has('marlin'), false, 'Locked marlin fish #803 must not appear in Profit Calculator');
  assert.equal(baitsInProfit.has('barracuda'), true, 'Free #75 barracuda should appear in Profit Calculator');

  // Locations Overview biting count on location_12 excludes locked Lucky Raft fish when signed in
  ctx.luckyRaftFishIds = new Set();
  const locDataLocked = ctx.computeLocationsData().find((l) => l.locKey === 'location_12');
  assert.equal(locDataLocked.total, 21);
  assert.equal(locDataLocked.luckyRaftUnlockableTotal, 20);
  assert.equal(locDataLocked.luckyRaftUnlockedCount, 0);
  assert.equal(locDataLocked.bitingFishes.length, 1, 'Only #75 should count as biting on Lucky Raft with 0 unlocks');
  assert.equal(locDataLocked.bitingFishes[0].id, 75);

  ctx.luckyRaftFishIds = new Set([800, 806]);
  const locDataTwo = ctx.computeLocationsData().find((l) => l.locKey === 'location_12');
  assert.equal(locDataTwo.luckyRaftUnlockedCount, 2);
  assert.equal(locDataTwo.bitingFishes.length, 3, '#75 + #800 + #806 should count as biting on Lucky Raft');
});

test('Lost Valley fossil unlocks filter Bait Advisor, Tools, Locations, and Basket consistently', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/locations.js');
  load('js/calendar.js');
  load('js/guide.js');
  load('js/basket.js');
  load('js/tools.js');

  const completePieces = (colId) => ['A', 'B', 'C', 'D', 'E'].map((l) => `${colId}:${l}`);

  // Non-fossil Lost Valley fish (#300) never requires fossil unlock
  assert.equal(ctx.requiresFossilUnlock(300), false);
  assert.equal(ctx.isFossilFishUnlocked(300, new Set()), true);

  // Fossil fish #309 (collection 39) requires all 5 pieces A-E
  assert.equal(ctx.requiresFossilUnlock(309), true);
  assert.equal(ctx.isFossilFishUnlocked(309, new Set(['39:A', '39:B', '39:C', '39:D'])), false);
  assert.equal(ctx.isFossilFishUnlocked(309, new Set(completePieces(39))), true);

  // Guest gets null pool (full competition); signed-in user gets 9 base fish + completed fossils
  ctx.currentUser = null;
  ctx.ownedFossilPieces = new Set();
  assert.equal(ctx.getActiveFossilPool(), null);

  ctx.currentUser = { uid: 'test-user' };
  const basePool = ctx.getActiveFossilPool();
  assert.ok(basePool instanceof Set);
  assert.equal(basePool.size, 9, 'Expected 9 non-fossil Lost Valley fish when 0 fossils are completed');
  assert.equal(basePool.has(300), true);
  assert.equal(basePool.has(309), false);

  // Unlock #309 (col 39) and #310 (col 35)
  ctx.ownedFossilPieces = new Set([...completePieces(39), ...completePieces(35)]);
  const twoPool = ctx.getActiveFossilPool();
  assert.equal(twoPool.size, 11);
  assert.equal(twoPool.has(309), true);
  assert.equal(twoPool.has(310), true);
  assert.equal(twoPool.has(311), false);

  // Basket helper returns only completed fossil fish IDs
  const unlockedIds = Array.from(ctx.getUnlockedFossilFishIds()).sort((a, b) => a - b);
  assert.deepEqual(unlockedIds, [309, 310]);

  // Bait Advisor on location_108 respects unlocked fossil pool
  const f309 = ctx.getFishById(309);
  ctx.ownedFossilPieces = new Set(completePieces(39));
  ctx.clearBaitRecCache();
  const recOne = ctx.computeFishBaitRecommendations(f309, { filterLoc: 'location_108', timeMode: 'overlap' });
  const preOne = recOne.spots[0].baits.find((b) => b.bait === 'prehistoric');
  assert.equal(preOne.competitorCount, 0, 'With only #309 unlocked, #309 has 0 prehistoric competitors in Pond 2');

  ctx.ownedFossilPieces = new Set([...completePieces(39), ...completePieces(35), ...completePieces(36)]);
  ctx.clearBaitRecCache();
  const recThree = ctx.computeFishBaitRecommendations(f309, { filterLoc: 'location_108', timeMode: 'overlap' });
  const preThree = recThree.spots[0].baits.find((b) => b.bait === 'prehistoric');
  assert.equal(preThree.competitorCount, 2, 'With #309, #310, #311 unlocked, #309 has 2 prehistoric competitors');

  // Active-Player Tools (Session Planner & Profit Calculator) exclude locked fossil fish, keep 9 base fish
  ctx.caughtFishIds = new Set();
  ctx.shinyFishIds = new Set();
  ctx.ownedFossilPieces = new Set();
  ctx.invalidateToolsOptionsCache();
  const planLocked = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_108']),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.equal(planLocked.wantedActiveCount, 9, 'Only 9 base Lost Valley fish should be active with 0 fossils completed');

  ctx.ownedFossilPieces = new Set([...completePieces(39), ...completePieces(35)]);
  ctx.invalidateToolsOptionsCache();
  const planUnlocked = ctx.computeSessionPlan({
    mode: 'missing',
    locSet: new Set(['location_108']),
    nowMs: Date.UTC(2026, 6, 15, 12, 0, 0)
  });
  assert.equal(planUnlocked.wantedActiveCount, 11, '9 base + 2 unlocked fossil fish should be active in Session Planner');

  // Profit Calculator on location_108 only counts base + unlocked fossil fish
  const todayISO = new Date().toISOString().slice(0, 10);
  ctx.priceHistory = {
    '300': [{ date: todayISO, price: 100, count: 1 }],
    '309': [{ date: todayISO, price: 250, count: 1 }],
    '310': [{ date: todayISO, price: 9999, count: 1 }] // locked when only col 39 unlocked
  };
  ctx._priceDataVersion = (ctx._priceDataVersion || 0) + 1;
  ctx.ownedFossilPieces = new Set();
  ctx.invalidateToolsOptionsCache();
  const profitNone = ctx.computeProfitRanking({
    locSet: new Set(['location_108']),
    includeFcBaits: true,
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  assert.equal(profitNone.rows.some((r) => r.option.bait === 'prehistoric'), false, 'Prehistoric bait must not appear with 0 fossils unlocked');

  ctx.ownedFossilPieces = new Set(completePieces(39));
  ctx.invalidateToolsOptionsCache();
  const profitOne = ctx.computeProfitRanking({
    locSet: new Set(['location_108']),
    includeFcBaits: true,
    priceMode: 'today',
    isSunday: false,
    todayISO
  });
  assert.equal(profitOne.rows.some((r) => r.option.bait === 'prehistoric'), true, 'Prehistoric bait should appear once #309 fossil is unlocked');

  // Locations Overview on location_108 tracks fossil progress and excludes locked fossils from biting count
  ctx.ownedFossilPieces = new Set();
  const locLocked = ctx.computeLocationsData().find((l) => l.locKey === 'location_108');
  assert.equal(locLocked.total, 54);
  assert.equal(locLocked.fossilUnlockableTotal, 45);
  assert.equal(locLocked.fossilUnlockedCount, 0);
  assert.equal(locLocked.bitingFishes.length, 9, 'Only 9 base fish should count as biting on Lost Valley with 0 fossils unlocked');

  ctx.ownedFossilPieces = new Set([...completePieces(39), ...completePieces(35)]);
  const locTwo = ctx.computeLocationsData().find((l) => l.locKey === 'location_108');
  assert.equal(locTwo.fossilUnlockedCount, 2);
  assert.equal(locTwo.bitingFishes.length, 11, '9 base + 2 unlocked fossil fish should count as biting on Lost Valley');

  // Unified special scope selector supports both single-scope shortcuts and multi-select toggles
  load('js/filters.js');
  ctx.currentView = 'all';
  ctx.currentUser = { uid: 'test-user' };
  ctx.currentClubId = 'club-1';
  ctx.applyFilters = () => {};

  ctx.setSpecialScopeFilter('backyard', { skipRender: true });
  assert.equal(ctx.getActiveSpecialScope(), 'backyard');
  assert.deepEqual(Array.from(ctx.getActiveSpecialScopes()), ['backyard']);
  assert.equal(ctx.filterOnlyBackyard, true);
  assert.equal(ctx.filterOnlyClubUnlocked, false);
  assert.equal(ctx.filterOnlyFossilUnlocked, false);

  // Explicit single-scope call replaces the active scope (e.g., "Open in Fishdex" shortcut)
  ctx.setSpecialScopeFilter('club', { skipRender: true });
  assert.equal(ctx.getActiveSpecialScope(), 'club');
  assert.equal(ctx.filterOnlyBackyard, false);
  assert.equal(ctx.filterOnlyClubUnlocked, true);
  assert.equal(ctx.filterOnlyFossilUnlocked, false);

  // Toggling another option combines them (multi-select)
  ctx.toggleSpecialScopeOption('fossils');
  assert.equal(ctx.getActiveSpecialScope(), 'multi');
  assert.deepEqual(Array.from(ctx.getActiveSpecialScopes()), ['club', 'fossils']);
  assert.equal(ctx.filterOnlyClubUnlocked, true);
  assert.equal(ctx.filterOnlyFossilUnlocked, true);

  // Toggling one active option off preserves the other
  ctx.toggleSpecialScopeOption('club');
  assert.equal(ctx.getActiveSpecialScope(), 'fossils');
  assert.equal(ctx.filterOnlyClubUnlocked, false);
  assert.equal(ctx.filterOnlyFossilUnlocked, true);

  // Clicking the last active option again clears it back to all fish
  ctx.toggleSpecialScopeOption('fossils');
  assert.equal(ctx.getActiveSpecialScope(), '');
  assert.equal(ctx.filterOnlyFossilUnlocked, false);

  // "My locations" (applyPlayerLevelFilter) auto-enables Backyard + Club + Fossils together
  // when all 3 locations are unlocked, and clears all 3 when turned off
  const fiftyBackyard = ctx.allFishes
    .filter((f) => Array.isArray(f.locations) && f.locations.includes('location_300'))
    .slice(0, 50)
    .map((f) => f.id);
  ctx.backyardFishIds = new Set(fiftyBackyard);
  ctx.userProfile = { playerLevel: 125, clubId: 'club-1', backyardFishIds: fiftyBackyard };
  ctx.getCurrentPlayerLevel = () => 125;
  ctx.updateAreaFilterOptions = () => {};

  ctx.applyPlayerLevelFilter(true);
  assert.equal(ctx.filterPlayerLevelActive, true);
  assert.equal(ctx.locationFilterValues.includes('location_300'), true);
  assert.equal(ctx.locationFilterValues.includes('location_112'), true);
  assert.equal(ctx.locationFilterValues.includes('location_108'), true);
  assert.equal(ctx.locationFilterValues.includes('location_111'), true);
  assert.equal(ctx.locationFilterValues.includes('location_113'), true);
  assert.deepEqual(Array.from(ctx.getActiveSpecialScopes()), ['backyard', 'club', 'fossils']);
  assert.equal(ctx.filterOnlyBackyard, true);
  assert.equal(ctx.filterOnlyClubUnlocked, true);
  assert.equal(ctx.filterOnlyFossilUnlocked, true);
  assert.equal(ctx.filterOnlyFactoryUnlocked, false);

  // Verify real applyFilters() output with all 3 scopes active under "My locations"
  const { ctx: fctx, load: fload } = createAppSandbox();
  fload('data/i18n/ui_cs.js');
  fload('data/i18n/taxonomies.js');
  fload('data/i18n/fish_names.js');
  fload('data/i18n.js');
  fload('data/fishes.js');
  fload('js/state.js');
  fload('js/market.js');
  fload('js/locations.js');
  fload('js/filters.js');

  const fakeEls = {
    search: { value: '' },
    baitFilter: { value: '' },
    areaFilter: { value: '' },
    timeFilter: { value: '' },
    sortBy: { value: 'name_asc' }
  };
  fctx.document.getElementById = (id) => fakeEls[id] || null;
  fctx.currentView = 'all';
  fctx.currentUser = { uid: 'test-user' };
  fctx.currentClubId = 'club-1';
  fctx.currentClubPoints = 100;
  fctx.updateClubStats = () => {};
  fctx.syncBaitSelectIcon = () => {};
  fctx.updateAreaFilterOptions = () => {};
  fctx.getCurrentPlayerLevel = () => 125;
  fctx.ownedFossilPieces = new Set(completePieces(39)); // unlocks #309 only
  fctx.backyardFishIds = new Set(fiftyBackyard);
  fctx.userProfile = { playerLevel: 125, clubId: 'club-1', backyardFishIds: fiftyBackyard };
  const unlockedClubId = fctx.allFishes.find((f) => f.is_club).id;
  const lockedClubId = fctx.allFishes.find((f) => f.is_club && f.id !== unlockedClubId).id;
  fctx.getUnlockStatus = (fish) => ({ isUnlocked: fish.id === unlockedClubId });
  let rendered = [];
  fctx.renderTableBody = (rows) => { rendered = rows; };

  fctx.applyPlayerLevelFilter(true);
  const renderedIds = new Set(rendered.map((f) => f.id));
  const excludedBackyardId = fctx.allFishes.find((f) => (f.locations || []).includes('location_300') && !fctx.backyardFishIds.has(f.id)).id;
  assert.equal(renderedIds.has(16), true, 'Regular unlocked location fish should be included');
  assert.equal(renderedIds.has(fiftyBackyard[0]), true, 'Bred backyard fish should be included');
  assert.equal(renderedIds.has(excludedBackyardId), false, 'Non-bred backyard fish should be excluded');
  assert.equal(renderedIds.has(unlockedClubId), true, 'Unlocked club fish should be included');
  assert.equal(renderedIds.has(lockedClubId), false, 'Locked club fish should be excluded');
  assert.equal(renderedIds.has(300), true, 'Non-fossil Lost Valley fish should be included');
  assert.equal(renderedIds.has(309), true, 'Unlocked fossil fish should be included');
  assert.equal(renderedIds.has(310), false, 'Locked fossil fish should be excluded');

  // Standalone multi-select (no location filter) unions active scopes instead of intersecting to 0
  fctx.applyPlayerLevelFilter(false);
  fctx.setSpecialScopeFilter(['backyard', 'club', 'fossils']);
  const unionIds = new Set(rendered.map((f) => f.id));
  assert.equal(unionIds.has(16), false, 'Regular fish excluded when only unlocked scopes are active');
  assert.equal(unionIds.has(fiftyBackyard[0]), true, 'Backyard fish included in standalone union');
  assert.equal(unionIds.has(unlockedClubId), true, 'Unlocked club fish included in standalone union');
  assert.equal(unionIds.has(309), true, 'Unlocked fossil fish included in standalone union');
  assert.equal(unionIds.has(300), false, 'Non-fossil Lost Valley fish excluded in standalone fossils scope');

  ctx.applyPlayerLevelFilter(false);
  assert.equal(ctx.filterPlayerLevelActive, false);
  assert.deepEqual(Array.from(ctx.getActiveSpecialScopes()), []);
  assert.equal(ctx.filterOnlyBackyard, false);
  assert.equal(ctx.filterOnlyClubUnlocked, false);
  assert.equal(ctx.filterOnlyFossilUnlocked, false);
});

test('Lost Valley requires level 125+ and Pirate Cave requires 50+ backyard fish', () => {
  const { ctx, load } = createAppSandbox();
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/locations.js');
  load('js/herb.js');

  const backyardPool = ctx.allFishes
    .filter((f) => Array.isArray(f.locations) && f.locations.includes('location_300'))
    .map((f) => f.id);
  const fortyNine = backyardPool.slice(0, 49);
  const fifty = backyardPool.slice(0, 50);

  ctx.currentUser = { uid: 'unlock-test-user' };

  // Level 124 with 50 backyard fish: Lost Valley locked, Pirate Cave unlocked
  ctx.getCurrentPlayerLevel = () => 124;
  ctx.backyardFishIds = new Set(fifty);
  let lvState = ctx.getLocationLockState('location_108');
  let pcState = ctx.getLocationLockState('location_111');
  assert.equal(lvState.isLocked, true);
  assert.equal(lvState.reasonType, 'level');
  assert.equal(lvState.needLevel, 125);
  assert.equal(pcState.isLocked, false);
  assert.equal(pcState.isUnlocked, true);
  assert.equal(pcState.reasonType, 'backyard');

  let locs = ctx.getLocationsForPlayerLevel(124, { playerLevel: 124, backyardFishIds: fifty });
  assert.equal(locs.includes('location_108'), false);
  assert.equal(locs.includes('location_111'), true);

  // Level 125 with 49 backyard fish: Lost Valley unlocked, Pirate Cave locked
  ctx.getCurrentPlayerLevel = () => 125;
  ctx.backyardFishIds = new Set(fortyNine);
  lvState = ctx.getLocationLockState('location_108');
  pcState = ctx.getLocationLockState('location_111');
  assert.equal(lvState.isLocked, false);
  assert.equal(lvState.isUnlocked, true);
  assert.equal(pcState.isLocked, true);
  assert.equal(pcState.needCount, 50);
  assert.equal(pcState.haveCount, 49);
  const pcBadge = ctx.getLocationUnlockBadgeData('location_111', pcState);
  assert.equal(pcBadge.clickableBackyard, true);
  assert.equal(pcBadge.cls.includes('is-clickable'), true);

  locs = ctx.getLocationsForPlayerLevel(125, { playerLevel: 125, backyardFishIds: fortyNine });
  assert.equal(locs.includes('location_108'), true);
  assert.equal(locs.includes('location_111'), false);

  // Herb alt spot eligibility respects Pirate Cave lock state and guest state
  const sampleFish = ctx.allFishes[0];
  assert.equal(ctx.isHerbAltSpotEligible({ locKey: 'location_111' }, sampleFish, 'location_1'), false);
  ctx.backyardFishIds = new Set(fifty);
  assert.equal(ctx.isHerbAltSpotEligible({ locKey: 'location_111' }, sampleFish, 'location_1'), true);
  ctx.currentUser = null;
  assert.equal(ctx.isHerbAltSpotEligible({ locKey: 'location_111' }, sampleFish, 'location_1'), false);
});

test('Sibiri hourly thaw timer, catchability, time display, and Tools integration', () => {
  const { ctx, load } = createAppSandbox({
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  load('data/i18n/ui_cs.js');
  load('data/i18n/ui_en.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/table.js');
  load('js/tools.js');

  const thawedStart = new Date('2026-04-10T10:00:00Z');
  const thawedEnd = new Date('2026-04-10T10:19:59Z');
  const frozenStart = new Date('2026-04-10T10:20:00Z');
  const frozenEnd = new Date('2026-04-10T10:59:59Z');

  assert.equal(ctx.isSibiriThawed(thawedStart), true);
  assert.equal(ctx.isSibiriThawed(thawedEnd), true);
  assert.equal(ctx.isSibiriThawed(frozenStart), false);
  assert.equal(ctx.isSibiriThawed(frozenEnd), false);

  const stThawed = ctx.getSibiriTimerState(new Date('2026-04-10T10:05:30Z'));
  assert.equal(stThawed.isThawed, true);
  assert.equal(stThawed.countdownText, '14:30');
  assert.equal(ctx.formatSibiriWindowRange(stThawed, 'utc'), '10:00–10:20 UTC');

  const stFrozen = ctx.getSibiriTimerState(new Date('2026-04-10T10:25:15Z'));
  assert.equal(stFrozen.isThawed, false);
  assert.equal(stFrozen.countdownText, '34:45');
  assert.equal(ctx.formatSibiriWindowRange(stFrozen, 'utc'), '11:00–11:20 UTC');

  const opah = ctx.getFishById(118);        // Sibiri-only, all day
  const goblin = ctx.getFishById(254);      // Sibiri-only, 09:00-14:00
  const angler = ctx.getFishById(176);      // Sibiri-only, 20:00-05:00, 10.28-11.03
  const basking = ctx.getFishById(255);     // Multi-location: loc_8, loc_201, loc_6

  const ctx1010 = ctx.createTimeNowContext(new Date('2026-04-10T10:10:00Z'));
  const ctx1030 = ctx.createTimeNowContext(new Date('2026-04-10T10:30:00Z'));
  const ctx1510 = ctx.createTimeNowContext(new Date('2026-04-10T15:10:00Z'));
  const ctxOct2110 = ctx.createTimeNowContext(new Date('2026-10-30T21:10:00Z'));
  const ctxOct2130 = ctx.createTimeNowContext(new Date('2026-10-30T21:30:00Z'));

  // All-day Sibiri-only fish only active during :00-:20
  assert.equal(ctx.isFishCatchableNow(opah, ctx1010), true);
  assert.equal(ctx.isFishCatchableNow(opah, ctx1030), false);
  assert.equal(ctx.matchesFishTimeFilter(opah, 'now', ctx1010), true);
  assert.equal(ctx.matchesFishTimeFilter(opah, 'now', ctx1030), false);

  // Timed Sibiri-only fish requires BOTH its raw_times and Sibiri thaw
  assert.equal(ctx.isFishCatchableNow(goblin, ctx1010), true);
  assert.equal(ctx.isFishCatchableNow(goblin, ctx1030), false);
  assert.equal(ctx.isFishCatchableNow(goblin, ctx1510), false);

  // Seasonal + timed Sibiri-only fish
  assert.equal(ctx.isFishCatchableNow(angler, ctxOct2110), true);
  assert.equal(ctx.isFishCatchableNow(angler, ctxOct2130), false);

  // Multi-location fish: globally active while Sibiri frozen, inactive only when scoped to location_6
  assert.equal(ctx.isFishCatchableNow(basking, ctx1030), true);
  assert.equal(ctx.isFishCatchableNow(basking, ctx1030, 'location_6'), false);
  assert.equal(ctx.isFishCatchableNow(basking, ctx1010, 'location_6'), true);
  assert.equal(ctx.matchesFishTimeFilter(basking, 'now', ctx1030, ['location_6']), false);
  assert.equal(ctx.matchesFishTimeFilter(basking, 'now', ctx1030, ['location_6', 'location_8']), true);

  // formatCatchTime embeds hourly thaw window for Sibiri-only all-day fish
  ctx.userTimezone = 'utc';
  ctx.FISHAO_I18N.setLang('cs');
  const opahTime = ctx.formatCatchTime(opah.raw_times, opah);
  assert.equal(opahTime.isSibiriHourly, true);
  assert.ok(opahTime.primary.includes(':00–:20'), `Expected :00–:20 in "${opahTime.primary}"`);
  const baskingTime = ctx.formatCatchTime(basking.raw_times, basking);
  assert.equal(baskingTime.isSibiriHourly, false);
  assert.equal(baskingTime.primary, ctx.t('time_all_day'));

  // Tools: Sibiri spot pool is empty when frozen and populated when thawed; minutesLeft respects thaw
  const sibiriPool = ctx._spotFishesIndex.get('location_6|') || [];
  assert.ok(sibiriPool.length > 0, 'Expected fishes in location_6 spot pool');
  assert.equal(ctx.getActiveSpotPool(sibiriPool, 'location_6', ctx1030).length, 0, 'Frozen Sibiri pool should be empty');
  assert.ok(ctx.getActiveSpotPool(sibiriPool, 'location_6', ctx1010).length > 0, 'Thawed Sibiri pool should be active');
  assert.equal(ctx.getFishMinutesLeftInWindow(opah, ctx1010, 'location_6'), 10);
  assert.equal(ctx.getFishMinutesLeftInWindow(goblin, ctx1010, 'location_6'), 10);
  const avail = ctx.getFishNextHourAvailability(opah, Date.parse('2026-04-10T10:00:00Z'), 'location_6');
  assert.ok(Math.abs(avail - (2 / 6)) < 1e-9, `Expected 2/6 next-hour availability for Sibiri fish, got ${avail}`);
});

test('Daily Ben FC coin tracker sanitization, UTC rollover, once-per-day player lock, and admin override', async () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('js/state.js');
  load('js/ben.js');

  const today = ctx.getBenTodayISO();

  // Sanitization rejects invalid payloads and strips newlines/oversized strings
  assert.equal(ctx.sanitizeBenData(null), null);
  assert.equal(ctx.sanitizeBenData({ date: 'bad', givesCoin: true }), null);
  assert.equal(ctx.sanitizeBenData({ date: today, givesCoin: 'yes' }), null);

  const clean = ctx.sanitizeBenData({
    date: today,
    givesCoin: true,
    reportedByUid: 'uid-1',
    reportedByName: 'Should Be Stripped',
    updatedAt: '2026-12-12T10:15:00.000Z',
  });
  assert.deepEqual({ ...clean }, {
    date: today,
    givesCoin: true,
    reportedByUid: 'uid-1',
    updatedAt: '2026-12-12T10:15:00.000Z',
  });
  assert.equal('reportedByName' in clean, false);

  assert.equal(ctx.isBenDataFreshToday(clean, today), true);
  assert.equal(ctx.isBenDataFreshToday(clean, '2020-01-01'), false);

  // Midnight UTC countdown math & timezone-aware formatting
  const refNow = new Date('2026-12-12T23:58:30Z');
  const msLeft = ctx.getBenTimeUntilUtcMidnightMs(refNow);
  assert.equal(msLeft, 90 * 1000);
  assert.equal(ctx.formatBenCountdown(msLeft), '00:01:30');

  ctx.userTimezone = 'utc';
  assert.equal(ctx.formatBenResetTime(refNow), '00:00 UTC');
  assert.equal(ctx.formatBenReportTime('2026-12-12T10:15:00.000Z'), '10:15 UTC');

  ctx.userTimezone = 'local';
  const expectedLocalReset = new Date(Date.UTC(2026, 11, 13, 0, 0, 0, 0));
  const pad2 = (n) => String(n).padStart(2, '0');
  assert.equal(ctx.formatBenResetTime(refNow), `${pad2(expectedLocalReset.getHours())}:${pad2(expectedLocalReset.getMinutes())}`);
  const expectedLocalReport = new Date('2026-12-12T10:15:00.000Z');
  assert.equal(ctx.formatBenReportTime('2026-12-12T10:15:00.000Z'), `${pad2(expectedLocalReport.getHours())}:${pad2(expectedLocalReport.getMinutes())}`);

  // Cache persistence & stale-date eviction
  ctx.applyBenData(clean);
  assert.equal(ctx.currentBenDaily.givesCoin, true);
  assert.equal(ctx.readBenFromLocalCache().reportedByUid, 'uid-1');

  ctx.applyBenData({ date: '2020-01-01', givesCoin: false, reportedByUid: 'old', updatedAt: '' });
  assert.equal(ctx.currentBenDaily, null);
  assert.equal(ctx.readBenFromLocalCache(), null);

  // Mock Firestore transaction to test once-per-day player lock & admin override
  let storedDoc = null;
  let toastLog = [];
  ctx.showToast = (msg, type) => toastLog.push({ msg, type });
  ctx.showConfirmModal = async () => true;
  ctx.db = {};
  ctx.FISHAO_FS_TX = {
    readModifyWrite: async (_db, _ref, modifier) => {
      const outcome = await modifier(storedDoc ? { ...storedDoc } : null);
      if (outcome && outcome.write) storedDoc = { ...outcome.data };
      return outcome ? outcome.result : null;
    },
  };
  const fakeFsMod = {
    getDoc: async () => ({ exists: () => !!storedDoc, data: () => storedDoc }),
    deleteDoc: async () => { storedDoc = null; },
  };
  const fakeRef = { id: 'ben_daily' };
  await ctx.syncBenDailyFromFirestore(fakeFsMod, fakeRef, true);

  // 1) First signed-in regular player sets Ben = true (must never store Google displayName!)
  ctx.currentUser = { uid: 'player-1', displayName: 'Real Google Name' };
  ctx.isAdmin = false;
  await ctx.submitBenStatus(true);
  assert.equal(storedDoc.givesCoin, true);
  assert.equal(storedDoc.date, today);
  assert.equal(storedDoc.reportedByUid, 'player-1');
  assert.equal('reportedByName' in storedDoc, false, 'Must never write personal name to ben_daily');

  // 2) Second regular player cannot overwrite on the same UTC day (even if local cache were stale)
  ctx.currentBenDaily = null;
  ctx.currentUser = { uid: 'player-2', displayName: 'Bob Google' };
  ctx.isAdmin = false;
  await ctx.submitBenStatus(false);
  assert.equal(storedDoc.givesCoin, true, 'Regular player must not overwrite existing report for today');
  assert.equal(storedDoc.reportedByUid, 'player-1');
  assert.equal(ctx.currentBenDaily.givesCoin, true);

  // 3) Admin CAN overwrite today's status
  ctx.currentUser = { uid: 'admin-1', displayName: 'Admin Google' };
  ctx.isAdmin = true;
  await ctx.submitBenStatus(false);
  assert.equal(storedDoc.givesCoin, false, 'Admin must be able to overwrite today status');
  assert.equal(storedDoc.reportedByUid, 'admin-1');
  assert.equal('reportedByName' in storedDoc, false);
  assert.equal(ctx.currentBenDaily.givesCoin, false);

  // 4) Admin CAN clear today's status back to unknown
  await ctx.clearBenStatusAdmin();
  assert.equal(storedDoc, null);
  assert.equal(ctx.currentBenDaily, null);

  // 5) Ben modal displays localized date (Issue #38)
  assert.equal(ctx.formatBenDate('2026-12-13', 'cs'), '13. 12. 2026');
  assert.equal(ctx.formatBenDate('2026-12-13', 'en'), '2026-12-13');
  const benDateBadge = { textContent: '' };
  ctx.document.getElementById = (id) => (id === 'benModalDateBadge' ? benDateBadge : null);
  ctx.FISHAO_I18N.currentLang = 'cs';
  ctx.userTimezone = 'local';
  ctx.renderBenModal();
  assert.equal(benDateBadge.textContent, ctx.FISHAO_I18N.formatDate(today, 'cs'));
  assert.equal(benDateBadge.textContent.includes('-'), false, 'Czech Ben date must be localized, not raw ISO YYYY-MM-DD');
});

test('Firestore echo diffing, in-place backyard/raft updates, and keyed table row reconciliation', () => {
  // Minimal DOM mock supporting tbody/tr/td/img reconciliation
  class MockClassList {
    constructor(owner) { this.owner = owner; }
    _parts() { return (this.owner.className || '').trim().split(/\s+/).filter(Boolean); }
    contains(c) { return this._parts().includes(c); }
    add(c) {
      const p = this._parts();
      if (!p.includes(c)) p.push(c);
      this.owner.className = p.join(' ');
    }
    remove(c) { this.owner.className = this._parts().filter((x) => x !== c).join(' '); }
    toggle(c, force) {
      const has = this.contains(c);
      const want = force === undefined ? !has : Boolean(force);
      if (want) this.add(c); else this.remove(c);
      return want;
    }
  }

  class MockEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.style = {};
      this.attrs = {};
      this.className = '';
      this.classList = new MockClassList(this);
      this._innerHTML = '';
      this.innerText = '';
      this.textContent = '';
      this.alt = '';
      this.value = '';
    }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener() {}
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      if (!ref) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(ref);
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    querySelector(sel) {
      if (sel === 'img') {
        for (const c of this.children) {
          if (c.tagName === 'IMG') return c;
          const found = c.querySelector(sel);
          if (found) return found;
        }
        return null;
      }
      if (sel === 'td.baits-cell') {
        return this.children.find((c) => c.tagName === 'TD' && c.classList.contains('baits-cell')) || null;
      }
      const trMatch = sel.match(/^tr\[data-fish-id="(\d+)"\]$/);
      if (trMatch) {
        return this.children.find((c) => c.tagName === 'TR' && String(c.dataset.fishId) === trMatch[1]) || null;
      }
      return null;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      if (this.tagName === 'TBODY') {
        this.children = [];
        const trRe = /<tr([^>]*)>([\s\S]*?)<\/tr>/g;
        let m;
        while ((m = trRe.exec(this._innerHTML))) {
          const tr = new MockEl('tr');
          const attrStr = m[1];
          const clsM = attrStr.match(/class="([^"]*)"/);
          if (clsM) tr.className = clsM[1];
          const idM = attrStr.match(/data-fish-id="(\d+)"/);
          if (idM) tr.dataset.fishId = idM[1];
          const titleM = attrStr.match(/title="([^"]*)"/);
          if (titleM) tr.setAttribute('title', titleM[1]);

          const tdRe = /<td([^>]*)>([\s\S]*?)<\/td>/g;
          let tdM;
          while ((tdM = tdRe.exec(m[2]))) {
            const td = new MockEl('td');
            const tdClsM = tdM[1].match(/class="([^"]*)"/);
            if (tdClsM) td.className = tdClsM[1];
            td._innerHTML = tdM[2];
            if (td.classList.contains('fish-img-cell')) {
              const img = new MockEl('img');
              const altM = tdM[2].match(/alt="([^"]*)"/);
              if (altM) img.alt = altM[1];
              td.appendChild(img);
            }
            tr.appendChild(td);
          }
          this.appendChild(tr);
        }
      }
    }
  }

  const tbody = new MockEl('tbody');
  const counterEl = new MockEl('span');
  const sentinelEl = new MockEl('div');
  sentinelEl.isConnected = true;
  sentinelEl.getBoundingClientRect = () => ({ top: 2000 });
  const sortByEl = new MockEl('select');
  sortByEl.value = 'default';

  const elementsById = {
    tableBody: tbody,
    counter: counterEl,
    tableScrollSentinel: sentinelEl,
    sortBy: sortByEl,
  };

  const { ctx, load } = createAppSandbox({
    scrollY: 0,
    innerHeight: 900,
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    document: {
      documentElement: { lang: 'cs', classList: { add() {}, remove() {} }, clientWidth: 1200 },
      body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
      hidden: false,
      title: 'FISHAO Tracker',
      getElementById: (id) => elementsById[id] || null,
      createElement: (tag) => new MockEl(tag),
      createDocumentFragment: () => new MockEl('fragment'),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });

  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/clubs.js');
  load('js/table.js');
  load('js/auth.js');
  load('js/players.js');
  // Extract refreshAfterLuckyRaftChange from js/main.js without booting full DOM app
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  const lrRefreshMatch = mainSrc.match(/function refreshAfterLuckyRaftChange\(changedFishId\) \{[\s\S]*?\n\}/);
  assert.ok(lrRefreshMatch, 'refreshAfterLuckyRaftChange must exist in js/main.js');
  vm.runInContext(lrRefreshMatch[0], ctx);
  ctx.updateLuckyRaftStats = () => {};
  ctx.isTableViewActive = () => (
    ctx.currentView === 'all' || ctx.currentView === 'market' ||
    ctx.currentView === 'club' || ctx.currentView === 'moray' ||
    ctx.currentView === 'lucky_raft'
  );

  // 1) haveSameFishIdSet order-independent matching
  assert.equal(ctx.haveSameFishIdSet(new Set([1, 2, 3]), [3, 1, 2]), true);
  assert.equal(ctx.haveSameFishIdSet(new Set([1, 2]), [1, 2, 3]), false);
  assert.equal(ctx.haveSameFishIdSet(new Set(), []), true);
  assert.equal(ctx.haveSameFishIdSet(new Set([1]), null), false);

  // 2) Keyed row reconciliation preserves <tr> and <img> DOM nodes across filter removals & reorders
  ctx.currentView = 'all';
  ctx.currentUser = { uid: 'u1' };
  const sampleFishes = ctx.allFishes.slice(0, 4);
  ctx.renderTableBody(sampleFishes);

  assert.equal(tbody.dataset.tableViewMode, 'std');
  assert.equal(tbody.children.length, 4);
  const tr0Before = tbody.children[0];
  const tr2Before = tbody.children[2];
  const tr3Before = tbody.children[3];
  const img2Before = tr2Before.querySelector('img');
  assert.ok(img2Before, 'Expected fish <img> node in fish-img-cell');

  // Simulate removing fish #2 (e.g. checked off under "Uncaught" filter)
  ctx.renderTableBody([sampleFishes[0], sampleFishes[2], sampleFishes[3]]);
  assert.equal(tbody.children.length, 3);
  assert.equal(tbody.children[0], tr0Before, 'Unchanged leading row must be reused');
  assert.equal(tbody.children[1], tr2Before, 'Surviving row after removal must be reused');
  assert.equal(tbody.children[2], tr3Before, 'Trailing row after removal must be reused');
  assert.equal(tbody.children[1].querySelector('img'), img2Before, '<img> DOM node must never be recreated');
  assert.equal(tbody.children[1].children[0].innerHTML, '2', 'Row index cell must update after removal');
  assert.equal(tbody.children[2].children[0].innerHTML, '3', 'Row index cell must update after removal');

  // Simulate reordering rows (e.g. sort by chance)
  ctx.renderTableBody([sampleFishes[3], sampleFishes[0], sampleFishes[2]]);
  assert.equal(tbody.children[0], tr3Before);
  assert.equal(tbody.children[1], tr0Before);
  assert.equal(tbody.children[2], tr2Before);
  assert.equal(tbody.children[2].querySelector('img'), img2Before);

  // Switching to club view (11 cols) resets tableViewMode cleanly
  ctx.currentView = 'club';
  ctx.renderTableBody(ctx.clubFishes.slice(0, 2));
  assert.equal(tbody.dataset.tableViewMode, 'club');
  assert.equal(tbody.children.length, 2);

  // 3) Backyard & Lucky Raft toggles update in place without calling applyFilters() when no dependent filter/sort is active
  ctx.currentView = 'all';
  const backyardFish = ctx.allFishes.find((f) => ctx.isBackyardBreedable(f.id));
  const raftFish = ctx.allFishes.find((f) => ctx.requiresLuckyRaftUnlock(f.id));
  assert.ok(backyardFish && raftFish);
  ctx.renderTableBody([backyardFish, raftFish]);

  let applyCount = 0;
  let inPlaceIds = [];
  ctx.applyFilters = () => { applyCount++; };
  ctx.updateCaughtRowInPlace = (id) => { inPlaceIds.push(id); };
  ctx.filterOnlyBackyard = false;
  ctx.activePlayerBackyardFilter = null;
  ctx.filterPlayerLevelActive = false;
  ctx.luckyRaftFilterMode = 'all';
  sortByEl.value = 'default';

  ctx.refreshTableAfterBackyardChange(backyardFish.id);
  assert.equal(applyCount, 0, 'Backyard toggle without backyard/chance filter must not call applyFilters');
  assert.deepEqual(inPlaceIds, [backyardFish.id]);

  ctx.refreshAfterLuckyRaftChange(raftFish.id);
  assert.equal(applyCount, 0, 'Lucky Raft toggle without locked/unlocked/chance filter must not call applyFilters');
  assert.deepEqual(inPlaceIds, [backyardFish.id, raftFish.id]);

  // With dependent filter or chance sort active, applyFilters() IS called
  ctx.filterOnlyBackyard = true;
  ctx.refreshTableAfterBackyardChange(backyardFish.id);
  assert.equal(applyCount, 1);

  ctx.filterOnlyBackyard = false;
  sortByEl.value = 'chance_desc';
  ctx.refreshAfterLuckyRaftChange(raftFish.id);
  assert.equal(applyCount, 2);
});

test('applyFilters time filter ("Právě bere") and modal "Show in table" (openSpotBaitInFishdex)', () => {
  const makeEl = (initial = {}) => {
    const classes = new Set();
    return Object.assign({
      value: '',
      checked: false,
      disabled: false,
      innerHTML: '',
      innerText: '',
      textContent: '',
      style: {},
      dataset: {},
      options: [],
      selectedIndex: 0,
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const want = force === undefined ? !classes.has(c) : Boolean(force);
          if (want) classes.add(c); else classes.delete(c);
          return want;
        },
      },
      setAttribute() {},
      removeAttribute() {},
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      scrollIntoView() {},
    }, initial);
  };

  const els = {
    search: makeEl(),
    baitFilter: makeEl(),
    areaFilter: makeEl(),
    timeFilter: makeEl(),
    sortBy: makeEl({ value: 'name_asc' }),
    btnNow: makeEl(),
    btnBestChance: makeEl(),
    minSizeInput: makeEl(),
    maxSizeInput: makeEl(),
    activeFilterDesc: makeEl(),
    priceModalOverlay: makeEl(),
    sectionFishTable: makeEl(),
  };

  const { ctx, load } = createAppSandbox({
    document: {
      documentElement: { lang: 'cs', classList: { add() {}, remove() {} } },
      body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
      title: 'FISHAO Tracker',
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });

  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/filters.js');
  load('js/locations.js');

  let rendered = null;
  ctx.renderTableBody = (rows) => { rendered = rows; };
  ctx.renderTableHead = () => {};
  ctx.updateClubStats = () => {};
  ctx.updateCaughtStats = () => {};
  ctx.syncBaitSelectIcon = () => {};
  ctx.switchView = (view, _skipSync, skipRender) => {
    ctx.currentView = view;
    ctx.resetFilters(skipRender);
  };

  // Pin createTimeNowContext to 10:30 UTC (Sibiri frozen) for deterministic verification
  const frozenNow = new Date('2026-04-10T10:30:00Z');
  const origCreateNow = ctx.createTimeNowContext;
  ctx.createTimeNowContext = (d) => origCreateNow(d || frozenNow);

  // 1) Clicking "Právě bere" (toggleNowActive) filters cleanly without throwing
  ctx.currentView = 'all';
  ctx.locationFilterValues = [];
  ctx.toggleNowActive();
  assert.equal(ctx.filterNowActive, true);
  assert.equal(els.timeFilter.value, 'now');
  assert.equal(els.btnNow.classList.contains('active'), true);
  assert.ok(Array.isArray(rendered) && rendered.length > 0, 'Expected active fish rendered under Právě bere');
  assert.equal(rendered.some((f) => f.id === 118), false, 'Sibiri-only Opah (#118) must be excluded while Sibiri is frozen');
  assert.equal(rendered.some((f) => f.id === 255), true, 'Multi-location Basking Shark (#255) stays catchable globally while Sibiri is frozen');

  // 2) Scoping "Právě bere" to Sibiri alone excludes all Sibiri fish while frozen; multi-loc includes #255 via location_8
  ctx.locationFilterValues = ['location_6'];
  ctx.applyFilters();
  assert.equal(rendered.length, 0, 'All Sibiri fish must be excluded when filtering location_6 while frozen');

  ctx.locationFilterValues = ['location_6', 'location_8'];
  ctx.applyFilters();
  assert.equal(rendered.some((f) => f.id === 118), false);
  assert.equal(rendered.some((f) => f.id === 255), true);

  // 3) Other time filters (night, seasonal) also run cleanly
  ctx.locationFilterValues = [];
  els.timeFilter.value = 'night';
  ctx.applyFilters();
  assert.ok(rendered.length > 0 && rendered.every((f) => !!f.is_night));

  // 4) Modal "Zobrazit v tabulce" (openSpotBaitInFishdex) with default timeMode === 'now'
  els.priceModalOverlay.classList.add('active');
  ctx.modalBaitAdvisorTimeMode = 'now';
  ctx.openSpotBaitInFishdex('location_3', 'EFPT_PANHEIRA_BEACH_JETTY', 'fish');
  assert.equal(els.priceModalOverlay.classList.contains('active'), false, 'Modal must close');
  assert.equal(ctx.currentView, 'all');
  assert.deepEqual(Array.from(ctx.locationFilterValues), ['location_3']);
  assert.equal(els.areaFilter.value, 'EFPT_PANHEIRA_BEACH_JETTY');
  assert.equal(els.baitFilter.value, 'fish');
  assert.equal(els.timeFilter.value, 'now');
  assert.equal(ctx.filterNowActive, true);
  assert.ok(Array.isArray(rendered) && rendered.length > 0, 'Filtered table rows must render for Jetty + fish bait + now');
  assert.ok(
    rendered.every((f) => f.locations.includes('location_3') && (f.places || []).includes('EFPT_PANHEIRA_BEACH_JETTY') && f.baits.includes('fish')),
    'Every rendered row must match location, area, and bait'
  );

  // 5) Modal "Zobrazit v tabulce" with timeMode === 'overlap' and shore spot (maps to AREA_FILTER_ANY)
  els.priceModalOverlay.classList.add('active');
  ctx.modalBaitAdvisorTimeMode = 'overlap';
  ctx.openSpotBaitInFishdex('location_3', '', 'dough');
  assert.equal(els.priceModalOverlay.classList.contains('active'), false);
  assert.equal(els.areaFilter.value, ctx.AREA_FILTER_ANY);
  assert.equal(els.baitFilter.value, 'dough');
  assert.equal(els.timeFilter.value, '');
  assert.equal(ctx.filterNowActive, false);
  assert.ok(Array.isArray(rendered) && rendered.length > 0);
});

test('Stage 2: Issue #12 instant profile auto-save, contextual modal tabs, and 6-language i18n parity', async () => {
  const makeEl = (initial = {}) => {
    const classes = new Set(initial.classes || []);
    const attrs = { ...(initial.attrs || {}) };
    return {
      value: initial.value ?? '',
      textContent: initial.textContent ?? '',
      innerHTML: initial.innerHTML ?? '',
      style: { display: initial.display ?? '' },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, force) {
          const on = force !== undefined ? !!force : !classes.has(c);
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      scrollIntoView() {},
    };
  };

  const els = {
    profileAutoSaveStatus: makeEl({ display: 'none' }),
    profileCountryMenu: makeEl({ display: 'none' }),
    profileCountryTrigger: makeEl(),
    profileCountryTriggerValue: makeEl(),
    profileCountrySearch: makeEl(),
    profileCountryList: makeEl(),
    inputProfileNickname: makeEl({ value: 'OldNick' }),
    inputProfileAvatarUrl: makeEl({ value: '' }),
    inputProfileLevel: makeEl({ value: '42' }),
    profilePreviewImg: makeEl({ display: 'none' }),
    profilePreviewBadge: makeEl({ display: 'flex' }),
    profileNickError: makeEl({ display: 'none' }),
    profileAvatarUrlError: makeEl({ display: 'none' }),
    profileLevelError: makeEl({ display: 'none' }),
    profileTabBtnGeneral: makeEl({ classes: ['active'] }),
    profileTabBtnBackyard: makeEl(),
    profileTabBtnAccount: makeEl(),
    profileTabGeneral: makeEl({ classes: ['is-active'] }),
    profileTabBackyard: makeEl(),
    profileTabAccount: makeEl(),
    fishModalTabBtnOverview: makeEl({ classes: ['active'] }),
    fishModalTabBtnMarket: makeEl(),
    fishModalTabBtnBackyard: makeEl({ display: 'none' }),
    fishModalTabOverview: makeEl({ classes: ['is-active'] }),
    fishModalTabMarket: makeEl(),
    fishModalTabBackyard: makeEl(),
  };

  const { ctx, load } = createAppSandbox({
    document: {
      documentElement: { lang: 'cs', classList: { add() {}, remove() {} } },
      body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
      title: 'FISHAO Tracker',
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });

  for (const lang of ['cs', 'en', 'pl', 'nl', 'ro', 'tr']) {
    load(`data/i18n/ui_${lang}.js`);
  }
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/auth.js');

  // 1) 6-language parity for Stage 2 keys + clean profile modal header title
  const stage2Keys = [
    'profile_tab_general',
    'profile_tab_backyard',
    'profile_tab_account',
    'profile_tab_account_admin',
    'profile_autosave_hint',
    'profile_autosave_saving',
    'profile_autosave_saved',
    'profile_autosave_error',
    'profile_danger_zone_title',
    'profile_danger_zone_desc',
    'modal_fish_tab_overview',
    'modal_fish_tab_market',
    'modal_fish_tab_backyard',
  ];
  for (const lang of ['cs', 'en', 'pl', 'nl', 'ro', 'tr']) {
    const dict = ctx[`FISHAO_I18N_UI_${lang.toUpperCase()}`];
    assert.ok(dict, `Missing UI dictionary for ${lang}`);
    for (const key of stage2Keys) {
      assert.ok(typeof dict[key] === 'string' && dict[key].trim().length > 0, `Missing Stage 2 key "${key}" in ui_${lang}.js`);
    }
    assert.equal(dict.modal_profile_title.startsWith('👤'), false, `ui_${lang}.js modal_profile_title must not include duplicate 👤 emoji`);
  }

  // 2) Issue #12 instant profile auto-save with mocked Firestore
  const DELETE_SENTINEL = { __deleted: true };
  const writes = [];
  ctx.db = { __mockDb: true };
  ctx.currentUser = { uid: 'uid-test-12' };
  ctx.currentClubId = 'club-alpha';
  ctx.userProfile = { displayName: 'OldNick', avatarUrl: '🎣', preferredLang: 'CZ', playerLevel: 42 };
  ctx.updateAuthUI = () => {};
  ctx.showToast = () => {};
  ctx.getFirestoreModule = async () => ({
    doc: (_db, col, id) => ({ col, id }),
    deleteField: () => DELETE_SENTINEL,
    updateDoc: async (ref, data) => { writes.push({ ref, data }); },
  });

  // Selecting country flag persists immediately to /users and /clubs
  ctx.selectPreferredLang('SK');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctx.userProfile.preferredLang, 'SK');
  assert.equal(writes.length, 2, 'Expected /users and /clubs member write on flag change');
  assert.deepEqual({ ref: { ...writes[0].ref }, data: { ...writes[0].data } }, { ref: { col: 'users', id: 'uid-test-12' }, data: { preferredLang: 'SK' } });
  assert.deepEqual({ ref: { ...writes[1].ref }, data: { ...writes[1].data } }, { ref: { col: 'clubs', id: 'club-alpha' }, data: { 'members.uid-test-12.preferredLang': 'SK' } });
  assert.equal(els.profileAutoSaveStatus.classList.contains('is-saved'), true);

  // Clearing country flag emits deleteField() sentinel (strictly compliant with firestore.rules)
  writes.length = 0;
  ctx.selectPreferredLang('');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal('preferredLang' in ctx.userProfile, false);
  assert.equal(writes[0].data.preferredLang, DELETE_SENTINEL);
  assert.equal(writes[1].data['members.uid-test-12.preferredLang'], DELETE_SENTINEL);

  // Selecting preset avatar persists immediately without a Save button
  writes.length = 0;
  ctx.selectPresetAvatar('🦈');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctx.userProfile.avatarUrl, '🦈');
  assert.deepEqual({ ...writes[0].data }, { avatarUrl: '🦈' });
  assert.deepEqual({ ...writes[1].data }, { 'members.uid-test-12.avatarUrl': '🦈' });

  // Updating playerLevel writes ONLY to /users (never leaks playerLevel to /clubs member doc)
  writes.length = 0;
  els.inputProfileLevel.value = '88';
  const lvlSaved = await ctx.flushProfileFieldSave('playerLevel');
  assert.equal(lvlSaved, true);
  assert.equal(ctx.userProfile.playerLevel, 88);
  assert.equal(writes.length, 1, 'playerLevel must only write to /users, not /clubs');
  assert.deepEqual({ ref: { ...writes[0].ref }, data: { ...writes[0].data } }, { ref: { col: 'users', id: 'uid-test-12' }, data: { playerLevel: 88 } });

  // Invalid short nickname is rejected with inline error and performs zero Firestore writes
  writes.length = 0;
  els.inputProfileNickname.value = 'X';
  const nickSaved = await ctx.flushProfileFieldSave('displayName');
  assert.equal(nickSaved, false);
  assert.equal(writes.length, 0);
  assert.equal(els.profileNickError.style.display, 'block');

  // 3) Profile tabs & Fish Detail contextual tabs
  ctx.switchProfileTab('backyard');
  assert.equal(els.profileTabBtnBackyard.classList.contains('active'), true);
  assert.equal(els.profileTabBackyard.classList.contains('is-active'), true);
  assert.equal(els.profileTabGeneral.classList.contains('is-active'), false);

  // Fish Detail: backyard tab falls back to overview when hidden for non-location_300 fish
  els.fishModalTabBtnBackyard.style.display = 'none';
  ctx.switchFishModalTab('backyard');
  assert.equal(els.fishModalTabBtnOverview.classList.contains('active'), true);
  assert.equal(els.fishModalTabOverview.classList.contains('is-active'), true);

  // Fish Detail: market tab activates cleanly
  ctx.switchFishModalTab('market');
  assert.equal(els.fishModalTabBtnMarket.classList.contains('active'), true);
  assert.equal(els.fishModalTabMarket.classList.contains('is-active'), true);

  // Fish Detail: backyard tab activates when visible
  els.fishModalTabBtnBackyard.style.display = '';
  ctx.switchFishModalTab('backyard');
  assert.equal(els.fishModalTabBtnBackyard.classList.contains('active'), true);
  assert.equal(els.fishModalTabBackyard.classList.contains('is-active'), true);
});

test('Stage 3: Clean URL path routing & backward compatibility with #hash and ?tab=', () => {
  const pushCalls = [];
  const replaceCalls = [];
  const loc = {
    origin: 'https://fishao-tracker.cz',
    href: 'https://fishao-tracker.cz/',
    pathname: '/',
    search: '',
    hash: '',
  };
  const { ctx, load } = createAppSandbox({
    location: loc,
    history: {
      pushState: (st, _t, url) => {
        pushCalls.push({ st, url });
        const u = new URL(url, loc.origin);
        loc.pathname = u.pathname;
        loc.search = u.search;
        loc.hash = u.hash;
        loc.href = u.href;
      },
      replaceState: (st, _t, url) => {
        replaceCalls.push({ st, url });
        const u = new URL(url, loc.origin);
        loc.pathname = u.pathname;
        loc.search = u.search;
        loc.hash = u.hash;
        loc.href = u.href;
      },
    },
    addEventListener: () => {},
  });

  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  const routeBlockMatch = mainSrc.match(/var isHandlingRoute = false;[\s\S]*?function syncUrlRoute\([\s\S]*?\n\}/);
  assert.ok(routeBlockMatch, 'Routing block must exist in js/main.js');
  vm.runInContext(routeBlockMatch[0], ctx);

  const parse = (pathname, search = '', hash = '') => {
    loc.pathname = pathname;
    loc.search = search;
    loc.hash = hash;
    loc.href = loc.origin + pathname + search + hash;
    return ctx.getHashOrQueryRoute();
  };

  // Clean URL parsing across Czech root and localized prefixes
  assert.equal(parse('/market/').tab, 'market');
  assert.equal(parse('/en/locations/').tab, 'locations');
  assert.equal(parse('/pl/club-fishes/').tab, 'club');
  assert.equal(parse('/nl/lucky-raft/').tab, 'lucky_raft');
  assert.equal(parse('/ro/fossils/').tab, 'guide_fossils');
  assert.equal(parse('/tr/decorations/').tab, 'guide_decorations');
  assert.equal(parse('/pl/breeding/').tab, 'guide_breeding');
  assert.equal(parse('/en/profit/').tab, 'tools_profit');
  assert.equal(parse('/market/', '', '#fish-187').tab, 'market');
  assert.equal(parse('/market/', '', '#fish-187').fishId, 187);

  // Nested static wiki fish paths must NOT be misparsed as app tabs
  assert.equal(parse('/ryba/187-sisora-yarrellova/').tab, null);
  assert.equal(parse('/en/fish/187-bagarius/').tab, null);

  // Clean URL generation on built site (window.FISHAO_APP_VERSION set)
  ctx.FISHAO_APP_VERSION = 'abc123-def456';
  ctx.FISHAO_I18N.setLang('cs');
  parse('/');
  ctx.syncUrlRoute('market', null, false);
  assert.equal(loc.pathname, '/market/');
  assert.equal(loc.hash, '');

  ctx.FISHAO_I18N.setLang('en');
  ctx.syncUrlRoute('locations', null, false);
  assert.equal(loc.pathname, '/en/locations/');
  assert.equal(loc.hash, '');

  ctx.syncUrlRoute('all', null, false);
  assert.equal(loc.pathname, '/en/');
  assert.equal(loc.hash, '');

  // Local dev server (!FISHAO_APP_VERSION) continues using safe #hash routing
  delete ctx.FISHAO_APP_VERSION;
  parse('/');
  ctx.syncUrlRoute('market', null, true);
  assert.equal(loc.pathname, '/');
  assert.equal(loc.hash, '#market');
});

test('Herb Smart Bait advisor prefers cheaper/better unlocked location and falls back to Herb location when locked', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/locations.js');
  load('js/herb.js');

  const herbQuest = { date: '2026-12-13', loc: 1, fish: 531, bait: 5, amount: 3 };

  // Guest / unlocked player: #531 in Cool Mountain (lures ~29%) beats Laketown (fish ~29%) on bait economy
  ctx.currentUser = null;
  const recGuest = ctx.getHerbRecommendedBaits(herbQuest);
  assert.equal(recGuest.locKey, 'location_4');
  assert.equal(recGuest.items[0].bait, 'lures');
  assert.equal(recGuest.isOtherLocation, true);
  assert.ok(recGuest.herbSpotFallback, 'Should retain Herb standing location as secondary fallback');
  assert.equal(recGuest.herbSpotFallback.locKey, 'location_1');
  assert.equal(recGuest.herbSpotFallback.items[0].bait, 'fish');

  // Signed-in beginner at Level 5 (Cool Mountain requires Level 10): stays in Laketown with fish bait
  ctx.currentUser = { uid: 'lvl5-user' };
  ctx.userProfile = { playerLevel: 5 };
  ctx.getCurrentPlayerLevel = () => 5;
  const recBeginner = ctx.getHerbRecommendedBaits(herbQuest);
  assert.equal(recBeginner.locKey, 'location_1');
  assert.equal(recBeginner.items[0].bait, 'fish');
  assert.equal(recBeginner.isOtherLocation, false);
  assert.equal(recBeginner.herbSpotFallback, null);
});

test('Feedback system validation, daily 3-slot cap, roadmap sorting, atomic vote toggle, poll eligibility, and GitHub URL', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/feedback.js');

  // 1. Plain-text validator blocks HTML tags, unsafe schemes, and length bounds
  assert.equal(ctx.validateFeedbackPlainText('Chyba návnady u #531', 3, 80).ok, true);
  assert.equal(ctx.validateFeedbackPlainText('ab', 3, 80).errorKey, 'fb_err_too_short');
  assert.equal(ctx.validateFeedbackPlainText('x'.repeat(81), 3, 80).errorKey, 'fb_err_too_long');
  assert.equal(ctx.validateFeedbackPlainText('<script>alert(1)</script>', 3, 80).errorKey, 'fb_err_invalid_chars');
  assert.equal(ctx.validateFeedbackPlainText('Click javascript:alert(1)', 3, 80).errorKey, 'fb_err_invalid_chars');

  // 2. Deterministic daily 3-slot ID cap
  assert.equal(ctx.buildFeedbackSlotId('u1', '2026-12-13', 2), 'u1_2026-12-13_2');
  assert.equal(ctx.pickAvailableFeedbackSlot('u1', '2026-12-13', []), 'u1_2026-12-13_1');
  assert.equal(ctx.pickAvailableFeedbackSlot('u1', '2026-12-13', ['u1_2026-12-13_1', 'u1_2026-12-13_2']), 'u1_2026-12-13_3');
  assert.equal(
    ctx.pickAvailableFeedbackSlot('u1', '2026-12-13', ['u1_2026-12-13_1', 'u1_2026-12-13_2', 'u1_2026-12-13_3']),
    null
  );

  // 3. Public roadmap sorting: in_progress -> planned -> approved -> done, ties by voteCount desc
  const sorted = ctx.sortPublicFeedbackItems([
    { id: 'done1', status: 'done', voteCount: 99, createdAt: 100 },
    { id: 'appLo', status: 'approved', voteCount: 4, createdAt: 200 },
    { id: 'appHi', status: 'approved', voteCount: 12, createdAt: 150 },
    { id: 'plan1', status: 'planned', voteCount: 5, createdAt: 100 },
    { id: 'prog1', status: 'in_progress', voteCount: 2, createdAt: 100 },
  ]);
  assert.deepEqual(sorted.map((x) => x.id), ['prog1', 'plan1', 'appHi', 'appLo', 'done1']);

  // 4. Atomic vote toggle adds/removes strictly own uid and deduplicates
  const v1 = ctx.computeFeedbackVoteToggle(['uA', 'uA', 'uB'], 'uC');
  assert.equal(v1.voted, true);
  assert.equal(v1.voteCount, 3);
  assert.deepEqual([...v1.voterUids], ['uA', 'uB', 'uC']);

  const v2 = ctx.computeFeedbackVoteToggle(v1.voterUids, 'uC');
  assert.equal(v2.voted, false);
  assert.equal(v2.voteCount, 2);
  assert.deepEqual([...v2.voterUids], ['uA', 'uB']);

  // 5. Redesign corner prompt eligibility guard
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: true, promptEnabled: true, alreadyDone: false, hasOpenModal: false, hasCookieBanner: false }), true);
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: false, promptEnabled: true, alreadyDone: false, hasOpenModal: false, hasCookieBanner: false }), false);
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: true, promptEnabled: false, alreadyDone: false, hasOpenModal: false, hasCookieBanner: false }), false);
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: true, promptEnabled: true, alreadyDone: true, hasOpenModal: false, hasCookieBanner: false }), false);
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: true, promptEnabled: true, alreadyDone: false, hasOpenModal: true, hasCookieBanner: false }), false);
  assert.equal(ctx.shouldShowRedesignPrompt({ isSignedIn: true, promptEnabled: true, alreadyDone: false, hasOpenModal: false, hasCookieBanner: true }), false);

  // 6. GitHub Issue prefill URL includes type/fish/context and never leaks email/UID
  const ghUrl = ctx.buildGitHubIssuePrefillUrl({
    type: 'fish_data',
    title: 'Špatný čas lovu',
    description: 'Ryba bere až od 19:00 UTC.',
    fishId: 531,
    authorUid: 'secret-uid-123',
    authorName: 'RybářJirka',
    context: { view: 'all', lang: 'cs', viewport: 'desktop', screen: '1440x900', appVersion: 'abc123' },
  });
  assert.ok(ghUrl.startsWith('https://github.com/grasski/fishao-fun/issues/new?'));
  const parsedGh = new URL(ghUrl);
  assert.equal(parsedGh.searchParams.get('labels'), 'bug');
  assert.ok(parsedGh.searchParams.get('title').includes('[Fish Data]'));
  assert.ok(parsedGh.searchParams.get('body').includes('#531'));
  assert.ok(!ghUrl.includes('secret-uid-123'));

  // 7. Guard against bare firestoreModule ReferenceError (must always load via getFirestoreModule())
  const fbSrc = fs.readFileSync(path.join(ROOT, 'js', 'feedback.js'), 'utf8');
  assert.equal(/\bfirestoreModule\b/.test(fbSrc), false, 'js/feedback.js must use getFirestoreModule(), not bare firestoreModule');

  // 7b. Unread feedback notifications & header badge routing (user replies/status updates + admin new queue)
  const t0 = 1700000000000;
  const freshNewItem = { status: 'new', isPublic: false, adminReply: '', createdAt: t0, updatedAt: t0 };
  const repliedItem = { status: 'rejected', isPublic: false, adminReply: 'Thanks!', adminReplyAt: t0 + 5000, createdAt: t0, updatedAt: t0 + 5000 };
  const statusOnlyItem = { status: 'planned', isPublic: true, adminReply: '', adminReplyAt: null, createdAt: t0, updatedAt: t0 + 8000 };
  const adminSelfCreated = { status: 'approved', isPublic: true, adminReply: '', adminReplyAt: null, createdAt: t0, updatedAt: t0 };

  assert.equal(ctx.isFeedbackItemUnread(freshNewItem, 0), false);
  assert.equal(ctx.isFeedbackItemUnread(repliedItem, 0), true);
  assert.equal(ctx.isFeedbackItemUnread(repliedItem, t0 + 5000), false);
  assert.equal(ctx.isFeedbackItemUnread(statusOnlyItem, t0 + 4000), true);
  assert.equal(ctx.isFeedbackItemUnread(statusOnlyItem, t0 + 8000), false);
  assert.equal(ctx.isFeedbackItemUnread(adminSelfCreated, 0), false);
  assert.equal(ctx.countUnreadFeedbackItems([freshNewItem, repliedItem, statusOnlyItem, adminSelfCreated], t0 + 4000), 2);

  const userUnreadBadge = ctx.getFeedbackHeaderBadgeState({ unreadMyCount: 2, adminNewCount: 5, isAdmin: false });
  assert.equal(userUnreadBadge.total, 2);
  assert.equal(userUnreadBadge.defaultTab, 'mine');

  const adminQueueBadge = ctx.getFeedbackHeaderBadgeState({ unreadMyCount: 0, adminNewCount: 3, isAdmin: true });
  assert.equal(adminQueueBadge.total, 3);
  assert.equal(adminQueueBadge.defaultTab, 'admin');

  const adminBothBadge = ctx.getFeedbackHeaderBadgeState({ unreadMyCount: 1, adminNewCount: 3, isAdmin: true });
  assert.equal(adminBothBadge.total, 4);
  assert.equal(adminBothBadge.defaultTab, 'mine');

  const idleBadge = ctx.getFeedbackHeaderBadgeState({ unreadMyCount: 0, adminNewCount: 0, isAdmin: true });
  assert.equal(idleBadge.total, 0);
  assert.equal(idleBadge.defaultTab, 'roadmap');

  // 8. One-time What's New modal auto-show obeys 5-day expiry, seen guard, direct route, active modal guard, and pager bounds
  const releasedMs = Date.parse(ctx.WHATS_NEW_RELEASE.releasedAtUtc);
  const expiresMs = Date.parse(ctx.WHATS_NEW_RELEASE.expiresAtUtc);
  const within5Days = releasedMs + 24 * 3600 * 1000;
  const after5Days = expiresMs + 1000;
  assert.ok(Array.isArray(ctx.WHATS_NEW_RELEASES) && ctx.WHATS_NEW_RELEASES.length >= 2);
  assert.equal(ctx.WHATS_NEW_RELEASE.id, ctx.WHATS_NEW_RELEASES[0].id);
  assert.equal(ctx.clampWhatsNewPageIdx(-3), 0);
  assert.equal(ctx.clampWhatsNewPageIdx(1), 1);
  assert.equal(ctx.clampWhatsNewPageIdx(99), ctx.WHATS_NEW_RELEASES.length - 1);
  // Latest release has autoShow: true (5-day one-time auto-popup), and obeys autoShow: false override
  assert.equal(ctx.shouldAutoShowWhatsNew({ nowMs: within5Days, seenId: null, hasDirectEntityRoute: false, hasOpenModal: false }), true);
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: false, nowMs: within5Days, seenId: null, hasDirectEntityRoute: false, hasOpenModal: false }), false);
  // Obey 5-day expiry, seen guard, direct route, and active modal guard
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: true, nowMs: within5Days, seenId: null, hasDirectEntityRoute: false, hasOpenModal: false }), true);
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: true, nowMs: after5Days, seenId: null, hasDirectEntityRoute: false, hasOpenModal: false }), false);
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: true, nowMs: within5Days, seenId: ctx.WHATS_NEW_RELEASE.id, hasDirectEntityRoute: false, hasOpenModal: false }), false);
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: true, nowMs: within5Days, seenId: null, hasDirectEntityRoute: true, hasOpenModal: false }), false);
  assert.equal(ctx.shouldAutoShowWhatsNew({ autoShow: true, nowMs: within5Days, seenId: null, hasDirectEntityRoute: false, hasOpenModal: true }), false);
});

test('openProfileModal selects requested tab (backyard, account/admin, default general) and backyard triggers pass backyard tab', () => {
  const makeEl = () => {
    const classes = new Set();
    const attrs = {};
    return {
      style: {},
      value: '',
      textContent: '',
      scrollTop: 42,
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const want = force === undefined ? !classes.has(c) : Boolean(force);
          if (want) classes.add(c); else classes.delete(c);
          return want;
        },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return k in attrs ? attrs[k] : null; },
      querySelector() { return null; },
    };
  };

  const elements = {
    profileModalOverlay: makeEl(),
    profileTabBtnGeneral: makeEl(),
    profileTabBtnBackyard: makeEl(),
    profileTabBtnAccount: makeEl(),
    profileTabGeneral: makeEl(),
    profileTabBackyard: makeEl(),
    profileTabAccount: makeEl(),
    profileAdminSection: makeEl(),
    profileTabAccountLabel: makeEl(),
  };
  const modalBody = { scrollTop: 99 };
  elements.profileModalOverlay.querySelector = (sel) => (sel === '.profile-modal-body' ? modalBody : null);

  const { ctx, load } = createAppSandbox();
  ctx.document.getElementById = (id) => elements[id] || null;
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('js/state.js');
  load('js/auth.js');

  ctx.currentUser = { uid: 'u1' };
  ctx.userProfile = { displayName: 'Jirka', avatarUrl: '🎣', role: 'user' };

  // 1) Object option { tab: 'backyard' } activates backyard tab and resets modal scrollTop
  ctx.openProfileModal({ tab: 'backyard' });
  assert.equal(elements.profileModalOverlay.classList.contains('active'), true);
  assert.equal(modalBody.scrollTop, 0);
  assert.equal(elements.profileTabBtnBackyard.classList.contains('active'), true);
  assert.equal(elements.profileTabBtnBackyard.getAttribute('aria-selected'), 'true');
  assert.equal(elements.profileTabBackyard.classList.contains('is-active'), true);
  assert.equal(elements.profileTabGeneral.classList.contains('is-active'), false);
  assert.equal(elements.profileTabAccount.classList.contains('is-active'), false);

  // 2) String shorthand 'backyard' also works
  ctx.openProfileModal();
  assert.equal(elements.profileTabGeneral.classList.contains('is-active'), true);
  ctx.openProfileModal('backyard');
  assert.equal(elements.profileTabBackyard.classList.contains('is-active'), true);

  // 3) Boolean true opens account tab for admins, stays general for regular users
  ctx.openProfileModal(true);
  assert.equal(elements.profileTabGeneral.classList.contains('is-active'), true);
  ctx.userProfile.role = 'admin';
  ctx.openProfileModal(true);
  assert.equal(elements.profileTabAccount.classList.contains('is-active'), true);

  // 4) Regression guard: backyard manage buttons in HTML and Player modal pass tab: 'backyard'
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(
    indexHtml,
    /openProfileModal\(\{\s*tab:\s*'backyard'\s*\}\)[\s\S]{0,200}players_manage_my_backyard/,
    'Hráči & Dvorek "Moje ryby za domem" button must open Profile modal on backyard tab'
  );
  const playersSrc = fs.readFileSync(path.join(ROOT, 'js', 'players.js'), 'utf8');
  assert.match(
    playersSrc,
    /act === "edit-backyard"[\s\S]{0,160}openProfileModal\(\{\s*tab:\s*'backyard'\s*\}\)/,
    'Player modal edit-backyard action must open Profile modal on backyard tab'
  );
});

test('Redesign poll modal banner displays saved rating summary and lets signed-in user edit rating & comment without data loss', async () => {
  const makeEl = (attrsInit = {}) => {
    const classes = new Set();
    const attrs = { ...attrsInit };
    return {
      style: { display: '' },
      value: '',
      textContent: '',
      title: '',
      className: '',
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const want = force === undefined ? !classes.has(c) : Boolean(force);
          if (want) classes.add(c); else classes.delete(c);
          return want;
        },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return k in attrs ? attrs[k] : null; },
      removeAttribute(k) { delete attrs[k]; },
      querySelectorAll() { return []; },
      focus() {},
    };
  };

  const choiceBtns = ['love', 'ok', 'old'].map((r) => makeEl({ 'data-rating': r }));
  const elements = {
    feedbackModalPollBanner: makeEl(),
    feedbackModalPollSummary: makeEl(),
    feedbackModalPollEditor: makeEl(),
    feedbackModalPollCurrentBadge: makeEl(),
    feedbackModalPollCurrentComment: makeEl(),
    feedbackModalPollChoices: makeEl(),
    feedbackModalPollFollowup: makeEl(),
    feedbackModalPollPromptMsg: makeEl(),
    feedbackModalPollCommentInput: makeEl(),
  };
  elements.feedbackModalPollChoices.querySelectorAll = () => choiceBtns;

  const stored = { rating: 'old', comment: 'Staré barvy byly živější' };
  const writes = [];
  const toasts = [];
  const fakeFsMod = {
    doc: (_db, col, id) => ({ col, id }),
    getDoc: async () => ({ exists: () => true, data: () => ({ ...stored }) }),
    setDoc: async (_ref, payload) => {
      writes.push(payload);
      stored.rating = payload.rating;
      stored.comment = payload.comment;
    },
    serverTimestamp: () => 'SERVER_TS',
  };

  const { ctx, load } = createAppSandbox();
  ctx.document.getElementById = (id) => elements[id] || null;
  ctx.showToast = (msg, kind) => toasts.push({ msg, kind });
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('js/state.js');
  load('js/feedback.js');

  ctx.isFirebaseConfigured = true;
  ctx.db = {};
  ctx.feedbackPromptEnabled = true;
  ctx.currentUser = { uid: 'u42' };
  ctx.userProfile = { displayName: 'RybářPetr' };
  ctx.getFirestoreModule = async () => fakeFsMod;

  // 1) Sync loads existing vote and displays compact summary (with "Change rating" action)
  await ctx.syncModalRedesignPollBanner();
  assert.equal(elements.feedbackModalPollBanner.style.display, 'flex');
  assert.equal(elements.feedbackModalPollBanner.classList.contains('is-compact'), true);
  assert.equal(elements.feedbackModalPollSummary.style.display, 'flex');
  assert.equal(elements.feedbackModalPollEditor.style.display, 'none');
  assert.ok(elements.feedbackModalPollCurrentBadge.textContent.includes('👎'));
  assert.ok(elements.feedbackModalPollCurrentComment.textContent.includes('Staré barvy byly živější'));

  // 2) Clicking "Change rating" opens editor pre-populated with current vote & comment
  ctx.startEditModalRedesignRating();
  assert.equal(elements.feedbackModalPollSummary.style.display, 'none');
  assert.equal(elements.feedbackModalPollEditor.style.display, 'flex');
  assert.equal(elements.feedbackModalPollFollowup.style.display, 'flex');
  assert.equal(elements.feedbackModalPollCommentInput.value, 'Staré barvy byly živější');
  assert.equal(choiceBtns[2].classList.contains('is-selected'), true);

  // 3) Switching vote to "love" preserves existing comment instead of wiping it
  await ctx.submitModalRedesignRating('love');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].rating, 'love');
  assert.equal(writes[0].comment, 'Staré barvy byly živější');
  assert.equal(choiceBtns[0].classList.contains('is-selected'), true);

  // 4) Updating comment saves and collapses back into updated summary
  elements.feedbackModalPollCommentInput.value = 'Teď už jsou barvy i font super!';
  await ctx.submitModalRedesignComment();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].rating, 'love');
  assert.equal(writes[1].comment, 'Teď už jsou barvy i font super!');
  assert.equal(elements.feedbackModalPollSummary.style.display, 'flex');
  assert.equal(elements.feedbackModalPollEditor.style.display, 'none');
  assert.ok(elements.feedbackModalPollCurrentBadge.textContent.includes('👍'));
  assert.ok(elements.feedbackModalPollCurrentComment.textContent.includes('Teď už jsou barvy i font super!'));

  // 5) Public Roadmap list never renders adminReply (visible only in author's "My Reports" tab)
  const roadmapListEl = { innerHTML: '' };
  const mineListEl = { innerHTML: '' };
  ctx.document.getElementById = (id) => {
    if (id === 'feedbackRoadmapList') return roadmapListEl;
    if (id === 'feedbackMineList') return mineListEl;
    return elements[id] || null;
  };
  const sampleItem = {
    id: 'u42_2026-12-13_1',
    type: 'idea',
    status: 'approved',
    isPublic: true,
    title: 'Nový filtr',
    description: 'Popis nápadu',
    authorUid: 'u42',
    authorName: 'RybářPetr',
    voteCount: 3,
    voterUids: ['u1', 'u2', 'u42'],
    adminReply: 'Soukromá odpověď autorovi',
  };
  ctx._feedbackPublicItems = [sampleItem];
  ctx._feedbackMyItems = [sampleItem];
  ctx.renderPublicFeedbackList();
  ctx.renderMyFeedbackList();
  assert.equal(roadmapListEl.innerHTML.includes('Soukromá odpověď autorovi'), false, 'Public roadmap must not show adminReply');
  assert.equal(mineListEl.innerHTML.includes('Soukromá odpověď autorovi'), true, 'Author My Reports tab must still show adminReply');
});

test('isTodayPriceHigh enforces 3-observation guard in known mode and uses updated estimated max immediately', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('data/estimated_prices.js');
  load('js/state.js');

  // Updated estimated range for fish #15 (5★ base 360 -> 80%-130% = 288..468)
  const est15 = ctx.getEstimatedPrice(15);
  assert.deepEqual(JSON.parse(JSON.stringify(est15)), { min: 288, max: 468 });

  // Known mode: 1 or 2 observations must NOT light up as high
  assert.equal(ctx.isTodayPriceHigh(400, [{ date: '2026-12-14', price: 400, count: 1 }], 15, 90, 'known'), false);
  assert.equal(
    ctx.isTodayPriceHigh(400, [
      { date: '2026-12-14', price: 400, count: 1 },
      { date: '2026-12-15', price: 320, count: 1 }
    ], 15, 90, 'known'),
    false
  );
  // Known mode: 3 observations of only 1 unique price (min === max) must NOT light up as high
  assert.equal(ctx.isTodayPriceHigh(400, [{ date: '2026-12-16', price: 400, count: 3 }], 15, 90, 'known'), false);
  // Known mode: 3+ observations across 2+ distinct prices highlights properly (including narrow 1★ fish)
  assert.equal(
    ctx.isTodayPriceHigh(6, [
      { date: '2026-12-16', price: 6, count: 2 },
      { date: '2026-12-15', price: 4, count: 1 }
    ], 18, 90, 'known'),
    true
  );
  assert.equal(
    ctx.isTodayPriceHigh(300, [
      { date: '2026-12-16', price: 300, count: 1 },
      { date: '2026-12-15', price: 420, count: 1 },
      { date: '2026-12-14', price: 450, count: 1 }
    ], 15, 90, 'known'),
    false
  );

  // Estimated mode works immediately on Day 1 against est.max (468 * 0.9 = 421.2)
  assert.equal(ctx.isTodayPriceHigh(422, [{ date: '2026-12-14', price: 422, count: 1 }], 15, 90, 'estimated'), true);
  assert.equal(ctx.isTodayPriceHigh(421, [{ date: '2026-12-14', price: 421, count: 1 }], 15, 90, 'estimated'), false);
});

test('purge-market-before-date planner deletes cleared months, trims partial months, and rebuilds compact summary shards', async () => {
  const mod = await import('../scripts/purge-market-before-date.mjs');
  const dailyDocs = {
    '2026-11': {
      days: {
        '2026-11-28': { '15': 520, '18': 3 },
        '2026-11-30': { '15': 220 }
      }
    },
    '2026-12': {
      days: {
        '2026-12-12': { '15': 535, '18': 7 },
        '2026-12-14': { '15': 400, '18': 5 },
        '2026-12-15': { '15': 400, '18': [4, 6] }
      }
    }
  };

  const plan = mod.buildPurgeBeforeDatePlan(dailyDocs, '2026-12-14');
  assert.equal(plan.removedDaysCount, 3);
  assert.equal(plan.keptDaysCount, 2);
  assert.equal(plan.removedEntriesCount, 5);
  assert.equal(plan.keptEntriesCount, 5);
  assert.equal(plan.latestKeptDate, '2026-12-15');

  const mNov = plan.monthPlans.find((m) => m.monthId === '2026-11');
  const mDec = plan.monthPlans.find((m) => m.monthId === '2026-12');
  assert.equal(mNov.action, 'delete');
  assert.equal(mDec.action, 'update');
  assert.deepEqual(Object.keys(mDec.keptDays).sort(), ['2026-12-14', '2026-12-15']);

  // Fish #15 -> shard 3 (15 % 4 = 3), price 400 seen twice (latest 2026-12-15)
  assert.deepEqual(plan.rebuiltShards[3]['15'], {
    p: '400:261215:2',
    td: '2026-12-15',
    t: [400]
  });
  // Fish #18 -> shard 2 (18 % 4 = 2), prices 4, 5, 6 sorted ascending, latest day 2026-12-15 had [4, 6]
  assert.deepEqual(plan.rebuiltShards[2]['18'], {
    p: '4:261215|5:261214|6:261215',
    td: '2026-12-15',
    t: [4, 6]
  });
});

test('Issue #39: Profile modal Money Tree & Fishing Line level selectors sync with Guide and Firestore private settings', async () => {
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (x, force) => (force === undefined ? (set.has(x) ? set.delete(x) : set.add(x)) : (force ? set.add(x) : set.delete(x))),
      contains: (x) => set.has(x),
    };
  };
  const makeEl = (overrides = {}) => ({
    value: '',
    innerHTML: '',
    textContent: '',
    style: { display: overrides.display || '' },
    classList: makeClassList(overrides.classes || []),
    setAttribute() {},
    ...overrides,
  });

  const els = {
    selectProfileTreeLevel: makeEl(),
    selectProfileLineLevel: makeEl(),
    profileAutoSaveStatus: makeEl({ display: 'none' }),
  };

  const { ctx, load } = createAppSandbox({
    document: {
      documentElement: { lang: 'cs', classList: { add() {}, remove() {} } },
      body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
      title: 'FISHAO Tracker',
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });

  for (const lang of ['cs', 'en', 'pl', 'nl', 'ro', 'tr']) {
    load(`data/i18n/ui_${lang}.js`);
  }
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('js/state.js');
  load('js/guide.js');
  load('js/auth.js');

  // 1) 6-language parity for new Profile Tree/Line keys
  const requiredKeys = [
    'profile_tree_level_label',
    'profile_line_level_label',
    'profile_guide_levels_hint',
    'profile_guide_level_unset',
  ];
  for (const lang of ['cs', 'en', 'pl', 'nl', 'ro', 'tr']) {
    const dict = ctx[`FISHAO_I18N_UI_${lang.toUpperCase()}`];
    assert.ok(dict, `Missing UI dictionary for ${lang}`);
    for (const key of requiredKeys) {
      assert.ok(typeof dict[key] === 'string' && dict[key].trim().length > 0, `Missing key "${key}" in ui_${lang}.js`);
    }
  }

  // 2) Mock Firestore & user session
  const DELETE_SENTINEL = { __deleted: true };
  const writes = [];
  let renderedGuideTypes = [];
  ctx.db = { __mockDb: true };
  ctx.currentUser = { uid: 'uid-test-39' };
  ctx.userProfile = { displayName: 'Fisher39', avatarUrl: '🎣' };
  ctx.showToast = () => {};
  ctx.currentView = 'guide_tree';
  ctx.renderGuideView = (type) => { renderedGuideTypes.push(type); };
  ctx.getFirestoreModule = async () => ({
    doc: (_db, ...parts) => ({ path: parts.join('/') }),
    deleteField: () => DELETE_SENTINEL,
    setDoc: async (ref, data, opts) => { writes.push({ ref, data, opts }); },
  });

  // Initial sync: unset when fishao_guide_*_saved is absent
  ctx.syncProfileGuideLevelPickers();
  assert.equal(els.selectProfileTreeLevel.value, '');
  assert.equal(els.selectProfileLineLevel.value, '');
  assert.ok(els.selectProfileTreeLevel.innerHTML.includes('value="20"'));
  assert.ok(els.selectProfileLineLevel.innerHTML.includes('cm)'));

  // Setting Money Tree level to 12 persists to /users/{uid}/private/settings and updates guide state + view
  const okTree = await ctx.onProfileGuideLevelChange('tree', '12');
  assert.equal(okTree, true);
  assert.equal(ctx.guideTreeFromLevel, 12);
  assert.equal(ctx.localStorage.getItem('fishao_guide_tree_saved'), '1');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].ref.path, 'users/uid-test-39/private/settings');
  assert.equal(writes[0].data.treeLevel, 12);
  assert.deepEqual(renderedGuideTypes, ['tree']);
  assert.equal(els.profileAutoSaveStatus.classList.contains('is-saved'), true);

  // Setting Fishing Line level to 18 persists lineLevel
  writes.length = 0;
  ctx.currentView = 'guide_line';
  const okLine = await ctx.onProfileGuideLevelChange('line', '18');
  assert.equal(okLine, true);
  assert.equal(ctx.guideLineFromLevel, 18);
  assert.equal(ctx.localStorage.getItem('fishao_guide_line_saved'), '1');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.lineLevel, 18);
  assert.deepEqual(renderedGuideTypes, ['tree', 'line']);

  // Clearing Money Tree level resets local flag and emits deleteField() sentinel (valid in firestore.rules)
  writes.length = 0;
  const okClear = await ctx.onProfileGuideLevelChange('tree', '');
  assert.equal(okClear, true);
  assert.equal(ctx.guideTreeFromLevel, 1);
  assert.equal(ctx.localStorage.getItem('fishao_guide_tree_saved'), null);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.treeLevel, DELETE_SENTINEL);

  // Invalid levels are rejected with zero Firestore writes
  writes.length = 0;
  assert.equal(await ctx.onProfileGuideLevelChange('tree', '0'), false);
  assert.equal(await ctx.onProfileGuideLevelChange('tree', '21'), false);
  assert.equal(await ctx.onProfileGuideLevelChange('line', 'abc'), false);
  assert.equal(writes.length, 0);
});

test('Furniture Factory decoration-set unlocks filter Tools, Bait Advisor, and Locations consistently', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/guide.js');
  load('js/tools.js');
  load('js/locations.js');
  load('js/filters.js');

  const factoryFishes = ctx.allFishes.filter((f) => Array.isArray(f.locations) && f.locations.includes('location_113'));
  assert.equal(factoryFishes.length, 5);
  const f1100 = ctx.getFishById(1100);
  const f1101 = ctx.getFishById(1101);
  assert.ok(f1100 && f1101);

  // Guest (signed out): getActiveFactoryPool returns null (no competitor filtering)
  ctx.currentUser = null;
  ctx.ownedDecorationIds = new Set();
  assert.equal(ctx.getActiveFactoryPool(), null);
  assert.equal(ctx.requiresFactoryUnlock(f1100), true);
  assert.equal(ctx.requiresFactoryUnlock(14), false);

  // Signed-in with 0 owned decorations: all 5 factory fish are locked
  ctx.currentUser = { uid: 'u-factory-test' };
  ctx.ownedDecorationIds = new Set();
  assert.equal(ctx.isFactoryFishUnlocked(f1100), false);
  assert.equal(ctx.getActiveFactoryPool().size, 0);
  const nowCtx = { utcMonth: 6, utcDay: 15, utcMinutes: 12 * 60 };
  assert.equal(ctx.getActiveSpotPool(factoryFishes, 'location_113', nowCtx).length, 0);

  // Locations overview excludes locked factory fish from biting count for signed-in user
  const locStatsLocked = ctx.computeLocationsData().find((l) => l.locKey === 'location_113');
  assert.ok(locStatsLocked);
  assert.equal(locStatsLocked.factoryUnlockableTotal, 5);
  assert.equal(locStatsLocked.factoryUnlockedCount, 0);
  assert.equal(locStatsLocked.bitingFishes.length, 0);

  // Complete Balloon set (79 -> fish #1100): only #1100 is unlocked
  const set79Ids = ctx.GUIDE_DECORATIONS_DATA
    .filter((d) => ctx.getItemCollectionIds(d).includes(79))
    .map((d) => d.id);
  ctx.ownedDecorationIds = new Set(set79Ids);
  ctx.clearBaitRecCache();
  assert.equal(ctx.isFactoryFishUnlocked(f1100), true);
  assert.equal(ctx.isFactoryFishUnlocked(f1101), false);
  assert.deepEqual(Array.from(ctx.getActiveFactoryPool()), [1100]);

  // Tools getActiveSpotPool returns only #1100
  const activePoolOne = ctx.getActiveSpotPool(factoryFishes, 'location_113', nowCtx);
  assert.deepEqual(Array.from(activePoolOne, (f) => f.id), [1100]);

  // Bait Advisor for #1100 has 0 competitors on location_113 when only #1100 is unlocked,
  // vs >=1 competitor (e.g. #1101 shares dough/insects/vegetal) when Candy set (80) is also completed
  const recOne = ctx.computeFishBaitRecommendations(f1100, { timeMode: 'overlap' });
  assert.equal(recOne.spots.length, 1);
  assert.equal(recOne.spots[0].bestBait.competitorCount, 0);

  const set80Ids = ctx.GUIDE_DECORATIONS_DATA
    .filter((d) => ctx.getItemCollectionIds(d).includes(80))
    .map((d) => d.id);
  ctx.ownedDecorationIds = new Set([...set79Ids, ...set80Ids]);
  ctx.clearBaitRecCache();
  const recTwo = ctx.computeFishBaitRecommendations(f1100, { timeMode: 'overlap' });
  assert.equal(recTwo.spots[0].bestBait.competitorCount, 1);

  const locStatsTwo = ctx.computeLocationsData().find((l) => l.locKey === 'location_113');
  assert.equal(locStatsTwo.factoryUnlockedCount, 2);
  assert.equal(locStatsTwo.bitingFishes.length, 2);

  // Special scope ("Moje odemčené") supports 'factory' option
  ctx.currentView = 'all';
  assert.equal(ctx.setSpecialScopeFilter('factory', { skipRender: true }), true);
  assert.equal(ctx.filterOnlyFactoryUnlocked, true);
  assert.deepEqual(Array.from(ctx.getActiveSpecialScopes()), ['factory']);
  assert.equal(ctx.toggleSpecialScopeOption('factory', { skipRender: true }), true);
  assert.equal(ctx.filterOnlyFactoryUnlocked, false);
});

test('What to fish now (tools_planner) automatically refreshes when marking a fish as caught', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/locations.js');
  load('js/calendar.js');
  load('js/guide.js');
  load('js/table.js');
  load('js/tools.js');

  const toolsRootEl = { innerHTML: '' };
  ctx.document.getElementById = (id) => (id === 'toolsRoot' ? toolsRootEl : null);
  ctx.document.querySelectorAll = () => [];

  ctx.currentUser = { uid: 'u-planner-refresh' };
  ctx.userProfile = {
    role: 'admin',
    displayName: 'PlannerTester',
    playerLevel: 50,
    preferredLang: 'cs'
  };
  ctx.caughtFishIds = new Set();
  ctx.shinyFishIds = new Set();
  ctx.currentView = 'tools_planner';
  ctx.toolsPlannerMode = 'missing';

  ctx.renderToolsView('planner');
  const match = toolsRootEl.innerHTML.match(/openPriceModal\((\d+)\)/);
  assert.ok(match, 'Expected at least one fish chip in tools_planner');
  const targetFishId = Number(match[1]);

  ctx.selectedModalFishId = targetFishId;
  ctx.toggleCaughtFromModal();

  assert.equal(ctx.caughtFishIds.has(targetFishId), true);
  assert.equal(
    toolsRootEl.innerHTML.includes(`openPriceModal(${targetFishId})`),
    false,
    'Caught fish must be removed from tools_planner immediately after marking it caught'
  );

  // Unmarking it as caught must immediately restore it
  ctx.toggleCaughtFromModal();
  assert.equal(ctx.caughtFishIds.has(targetFishId), false);
  assert.equal(
    toolsRootEl.innerHTML.includes(`openPriceModal(${targetFishId})`),
    true,
    'Unmarked fish must reappear in tools_planner immediately'
  );
});

test('What to fish now (tools_planner) automatically refreshes when club snapshot arrives or unbinds', async () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('js/state.js');
  load('js/market.js');
  load('js/locations.js');
  load('js/calendar.js');
  load('js/guide.js');
  load('js/table.js');
  load('js/clubs.js');
  load('js/tools.js');

  const toolsRootEl = { innerHTML: '' };
  ctx.document.getElementById = (id) => (id === 'toolsRoot' ? toolsRootEl : null);
  ctx.document.querySelectorAll = () => [];
  ctx.isTableViewActive = () => false;
  ctx.updateAuthUI = () => {};
  ctx.db = {};

  let clubSnapCb = null;
  ctx.getFirestoreModule = async () => ({
    doc: (_db, col, id) => ({ col, id }),
    onSnapshot: (_ref, onNext) => {
      clubSnapCb = onNext;
      return () => {};
    },
    updateDoc: async () => {}
  });

  // Restrict accessible locations by setting level 1 (only Pinheira Beach + Club area when clubId is set)
  ctx.currentUser = { uid: 'u-club-planner' };
  ctx.userProfile = {
    role: 'admin',
    displayName: 'ClubPlannerTester',
    playerLevel: 1,
    preferredLang: 'cs',
    clubId: 'club-123'
  };
  ctx.caughtFishIds = new Set();
  ctx.shinyFishIds = new Set();
  ctx.currentView = 'tools_planner';
  ctx.toolsPlannerMode = 'missing';

  const clubAreaName = ctx.FISHAO_I18N.getLocationName('location_112');

  // 1) Initial render before club snapshot arrives (currentClubPoints === 0): Club area has 0 unlocked fish
  ctx.renderToolsView('planner');
  assert.equal(
    toolsRootEl.innerHTML.includes(clubAreaName),
    false,
    'Before club snapshot arrives, Club area must have no unlocked fish'
  );

  // 2) Bind club listener and deliver club snapshot with high points -> tools_planner must re-render immediately
  await ctx.bindClubListener('club-123');
  assert.ok(clubSnapCb, 'Expected onSnapshot callback to be registered');
  clubSnapCb({
    exists: () => true,
    data: () => ({
      name: 'Test Club',
      points: 9999999,
      unlockedFcFishIds: [708],
      unlockedMonsterIds: [],
      members: { 'u-club-planner': { caughtCount: 0, caughtClubCount: 0, displayName: 'ClubPlannerTester' } },
      createdBy: 'u-club-planner'
    })
  });

  assert.equal(
    toolsRootEl.innerHTML.includes(clubAreaName),
    true,
    'Club area must appear in tools_planner immediately when club snapshot arrives'
  );

  // 3) Unbinding club listener must immediately remove Club area from tools_planner
  ctx.userProfile.clubId = '';
  ctx.unbindClubListener();
  assert.equal(
    toolsRootEl.innerHTML.includes(clubAreaName),
    false,
    'Club area must disappear from tools_planner immediately after unbinding club'
  );

  // 4) _toolsOptionsCache self-invalidates when club FC/Monster unlocks change at 0 pts or backyard IDs swap at equal size
  const locSet = new Set(['location_112', 'location_300']);
  const backyardCandidates = ctx.allFishes.filter(
    (f) => Array.isArray(f.locations) && f.locations.includes('location_300') && (!f.raw_times || f.raw_times.length === 0) && (!f.raw_dates || f.raw_dates.length === 0)
  );
  assert.ok(backyardCandidates.length >= 2, 'Expected at least 2 always-active backyard fishes');
  const byFishA = backyardCandidates[0].id;
  const byFishB = backyardCandidates[1].id;

  ctx.currentClubPoints = 0;
  ctx.currentClubUnlockedFcFishIds = new Set();
  ctx.currentClubUnlockedMonsterIds = new Set();
  ctx.backyardFishIds = new Set([byFishA]);

  const optsBeforeFc = ctx.enumerateToolsSpotOptions(locSet);
  assert.equal(
    optsBeforeFc.some((o) => o.locKey === 'location_112'),
    false,
    'No club options when club points=0 and no FC/Monster unlocks'
  );
  assert.equal(
    optsBeforeFc.some((o) => o.locKey === 'location_300' && o.dist.some((d) => d.fish.id === byFishA)),
    true,
    'Initial backyard fish A should appear in cached options'
  );

  // Unlock an always-active club FC fish without calling invalidateToolsOptionsCache() or changing currentClubPoints
  const fcClubFish = ctx.clubFishes.find(
    (f) => f.unlock_type === 'fc' && (!f.raw_times || f.raw_times.length === 0) && (!f.raw_dates || f.raw_dates.length === 0)
  );
  assert.ok(fcClubFish, 'Expected at least 1 always-active FC club fish');
  ctx.currentClubUnlockedFcFishIds = new Set([fcClubFish.id]);
  const optsAfterFc = ctx.enumerateToolsSpotOptions(locSet);
  assert.equal(
    optsAfterFc.some((o) => o.locKey === 'location_112' && o.dist.some((d) => d.fish.id === fcClubFish.id)),
    true,
    'Cache key must miss when currentClubUnlockedFcFishIds changes even if currentClubPoints remains 0'
  );

  // Swap backyard fish A -> B (keeping backyardFishIds.size === 1) without calling invalidateToolsOptionsCache()
  ctx.backyardFishIds = new Set([byFishB]);
  const optsAfterSwap = ctx.enumerateToolsSpotOptions(locSet);
  assert.equal(
    optsAfterSwap.some((o) => o.locKey === 'location_300' && o.dist.some((d) => d.fish.id === byFishB)),
    true,
    'Cache key must miss when backyard fish IDs swap at identical Set size'
  );
  assert.equal(
    optsAfterSwap.some((o) => o.locKey === 'location_300' && o.dist.some((d) => d.fish.id === byFishA)),
    false,
    'Swapped-out backyard fish A must not remain in cached options'
  );
});

test('Breeder Rex backyard breeding data, +1% learning math, Guide catalog filters, and routing', () => {
  const { ctx, load } = createAppSandbox();
  ctx.window.addEventListener = () => {};
  load('data/i18n/ui_cs.js');
  load('data/i18n/taxonomies.js');
  load('data/i18n/fish_names.js');
  load('data/i18n.js');
  load('data/fishes.js');
  load('data/estimated_prices.js');
  load('js/state.js');
  load('js/players.js');
  load('js/guide.js');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  const routeBlockMatch = mainSrc.match(/var isHandlingRoute = false;[\s\S]*?function syncUrlRoute\([\s\S]*?\n\}/);
  assert.ok(routeBlockMatch, 'Routing block must exist in js/main.js');
  vm.runInContext(routeBlockMatch[0], ctx);

  // 1) Exact 83 location_300 fishes carry valid breed_cost, breed_duration, breed_rate
  const breedables = ctx.getBreedableFishesList();
  assert.equal(breedables.length, 83, 'Expected all 83 location_300 fishes to have breeding data');
  const nonBackyardWithBreed = ctx.allFishes.filter(
    (f) => (!Array.isArray(f.locations) || !f.locations.includes('location_300')) && (f.breed_cost || f.breed_duration || f.breed_rate)
  );
  assert.equal(nonBackyardWithBreed.length, 0, 'Non-backyard fish must not carry breed_* fields');

  // 2) Math verification: 1/p vs +1% per failure up to 30%
  // 29% base chance: try 1 = 0.29, try 2+ = 0.30 -> E[N] = 1 + 0.71 / 0.30 = 3.366666...
  assert.ok(Math.abs(ctx.computeExpectedBreedAttempts(0.29, true) - (1 + 0.71 / 0.30)) < 1e-9);
  assert.ok(Math.abs(ctx.computeExpectedBreedAttempts(0.29, false) - (1 / 0.29)) < 1e-9);
  // >= 30% base chance is unaffected by learning toggle
  assert.ok(Math.abs(ctx.computeExpectedBreedAttempts(0.30, true) - (1 / 0.30)) < 1e-9);
  assert.ok(Math.abs(ctx.computeExpectedBreedAttempts(0.88, true) - (1 / 0.88)) < 1e-9);

  // Fish #454 (Halančíkovec ďábelský: 9000 FB, 220 h, 1% chance)
  const stWithLearning = ctx.computeFishBreedingStats(454, true);
  const stWithoutLearning = ctx.computeFishBreedingStats(454, false);
  assert.equal(stWithLearning.cost, 9000);
  assert.equal(stWithLearning.durationHours, 220);
  assert.equal(stWithLearning.chancePct, 1);
  assert.equal(stWithLearning.learnsFromMistakes, true);
  assert.equal(stWithLearning.learningApplied, true);
  assert.ok(stWithLearning.expectedAttempts > 12.2 && stWithLearning.expectedAttempts < 12.22);
  assert.equal(Math.round(stWithoutLearning.expectedAttempts), 100);
  assert.equal(Math.round(stWithoutLearning.expectedCost), 900000);

  // 3) Dynamic totals & filtering when signed in and toggling Rex learning
  ctx.currentUser = { uid: 'u-breed-test' };
  ctx.backyardFishIds = new Set([454, 191]);
  ctx.caughtFishIds = new Set([191]);
  ctx.shinyFishIds = new Set([]);

  ctx.toggleRexLearning(true);
  const totOn = ctx.computeBreedingRemainingTotals();
  assert.equal(totOn.totalCount, 83);
  assert.equal(totOn.bredCount, 2);
  assert.equal(totOn.unbredCount, 81);
  assert.equal(totOn.totalBaseFb, 249340);
  assert.equal(totOn.remainingBaseFb, 249340 - 9000 - 150);

  ctx.toggleRexLearning(false);
  const totOff = ctx.computeBreedingRemainingTotals();
  assert.ok(totOff.totalExpFb > totOn.totalExpFb + 2000000, 'Disabling Rex learning must increase total expected FB');

  // Filter by status & rating & search
  ctx.setGuideBreedStatusFilter('bred');
  assert.equal(ctx.getFilteredBreedableFishes().length, 2);
  ctx.setGuideBreedStatusFilter('unbred');
  assert.equal(ctx.getFilteredBreedableFishes().length, 81);
  ctx.setGuideBreedStatusFilter('uncaught');
  assert.equal(ctx.getFilteredBreedableFishes().length, 82);
  ctx.setGuideBreedStatusFilter('');
  ctx.onGuideBreedRatingChange('5');
  const fiveStar = ctx.getFilteredBreedableFishes();
  assert.ok(fiveStar.length > 0 && fiveStar.every((f) => f.rating === 5));
  ctx.onGuideBreedRatingChange('');
  ctx.guideBreedSearchQuery = '#454';
  assert.deepEqual(Array.from(ctx.getFilteredBreedableFishes(), (f) => f.id), [454]);
  ctx.guideBreedSearchQuery = '';

  // 4) Clean URL & hash/query routing for guide_breeding
  assert.equal(ctx.mapRouteSlugToView('breeding'), 'guide_breeding');
  assert.equal(ctx.mapRouteSlugToView('chov'), 'guide_breeding');
  assert.equal(ctx.mapRouteSlugToView('rex'), 'guide_breeding');
  ctx.location.pathname = '/en/breeding/';
  ctx.location.search = '';
  ctx.location.hash = '';
  assert.equal(ctx.getHashOrQueryRoute().tab, 'guide_breeding');
});
