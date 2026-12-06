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
  assert.deepEqual(JSON.parse(JSON.stringify(testRoute('#decoration-15').shopItem)), { kind: 'decoration', id: 15 });
  assert.equal(testRoute('', '?tab=moray').tab, 'moray');
  assert.equal(testRoute('#guide_fossils').tab, 'guide_fossils');
  assert.equal(testRoute('', '?tab=fossils').tab, 'guide_fossils');
  assert.equal(testRoute('', '?tab=fosilie').tab, 'guide_fossils');
});

test('Decorations and fossils tracker computes remaining costs and enforces signed-in guard', () => {
  const { ctx, load } = createAppSandbox();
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
});

test('Guide shop bait per-cast price calculation and formatting', () => {
  const { ctx, load } = createAppSandbox();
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
});
