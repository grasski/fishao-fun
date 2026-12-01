/**
 * FISHAO - Purge Fish Market Prices of Rare Fish (scripts/purge-rare-fish-prices.mjs)
 * ----------------------------------------------------------------------
 * Removes every recorded Fish Market price for all fish whose
 * `rarity_factor !== 1` (read from data/fishes.js), EXCEPT the prices
 * recorded on the keep date (default: today UTC).
 *
 *   - `fishao_market_daily/{YYYY-MM}` -> `days[date][fid]` deleted for every
 *     date other than the keep date (empty day buckets are dropped)
 *   - `fishao_market/prices_summary_0..3` -> the entry of each affected fish is
 *     rebuilt from the keep-date prices only (count 1, l = keep date), or
 *     removed when the fish has no price on the keep date.
 *
 * Usage:
 *   node scripts/purge-rare-fish-prices.mjs [--keep-date=YYYY-MM-DD] [--yes]
 *                                           [--backup-out=FILE]
 *
 *   Without --yes the script only previews (no writes).
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT  JSON string of a Firebase service account key.
 */

import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHARDS = 4;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ---- summary encoding (same format as delete-market-day.mjs) ---- */

const shardIdx = (fid) => {
  const n = Number.parseInt(fid, 10);
  return Number.isFinite(n) && n >= 0 ? n % SHARDS : 0;
};
const packDate = (iso) => (/^20\d{2}-\d{2}-\d{2}$/.test(iso) ? iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10) : iso);
const toList = (v) => {
  const arr = Array.isArray(v) ? v : [v];
  return arr.map(Number).filter((n) => Number.isFinite(n) && n > 0);
};

function buildEntry(prices, keepDate) {
  const uniq = [...new Set(prices)].sort((a, b) => a - b);
  if (uniq.length === 0) return null;
  return {
    p: uniq.map((p) => `${p}:${packDate(keepDate)}`).join('|'),
    td: keepDate,
    t: uniq
  };
}

/* ---- rare fish ids from data/fishes.js ---- */

function loadRareFishIds() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'data', 'fishes.js'), 'utf8'), sandbox);
  const all = sandbox.window.FISHAO_DATA?.allFishes || [];
  return new Set(
    all.filter((f) => f.rarity_factor !== undefined && Number(f.rarity_factor) !== 1).map((f) => String(f.id))
  );
}

/* ---- main ---- */

async function main() {
  const argv = process.argv.slice(2);
  let keepDate = new Date().toISOString().slice(0, 10);
  let yes = false;
  let backupOut = '';
  for (const a of argv) {
    if (a === '--yes' || a === '-y') yes = true;
    else if (a.startsWith('--keep-date=')) keepDate = a.slice(12).trim();
    else if (a.startsWith('--backup-out=')) backupOut = a.slice(13).trim();
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!DATE_RE.test(keepDate)) throw new Error(`Invalid --keep-date "${keepDate}"`);

  const rare = loadRareFishIds();
  console.log(`Rare fish (rarity_factor != 1): ${rare.size}. Keeping prices from ${keepDate}.`);

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT environment variable.');
  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ credential: cert(JSON.parse(raw)) });
  const db = getFirestore();

  const monthSnap = await db.collection('fishao_market_daily').get();
  const shardRefs = Array.from({ length: SHARDS }, (_, i) => db.collection('fishao_market').doc(`prices_summary_${i}`));
  const shardSnaps = await db.getAll(...shardRefs);

  const backup = { daily: {}, summary: {} };
  const monthWrites = [];
  let removedEntries = 0;
  let keptPrices = {};

  monthSnap.forEach((doc) => {
    const days = { ...((doc.data() || {}).days || {}) };
    let changed = false;
    for (const [date, bucket] of Object.entries(days)) {
      if (!bucket || typeof bucket !== 'object') continue;
      const nb = { ...bucket };
      for (const fid of Object.keys(bucket)) {
        if (!rare.has(fid)) continue;
        if (date === keepDate) {
          keptPrices[fid] = toList(bucket[fid]);
          continue;
        }
        (backup.daily[doc.id] ||= {})[date] ||= {};
        backup.daily[doc.id][date][fid] = bucket[fid];
        delete nb[fid];
        removedEntries += toList(bucket[fid]).length;
        changed = true;
      }
      if (Object.keys(nb).length === 0) delete days[date];
      else days[date] = nb;
    }
    if (changed) monthWrites.push({ ref: doc.ref, days });
  });

  const shardWrites = [];
  shardSnaps.forEach((snap, i) => {
    const prices = { ...((snap.exists && snap.data()?.prices) || {}) };
    let changed = false;
    for (const fid of Object.keys(prices)) {
      if (!rare.has(fid)) continue;
      backup.summary[fid] = prices[fid];
      const entry = buildEntry(keptPrices[fid] || [], keepDate);
      if (entry) prices[fid] = entry;
      else delete prices[fid];
      changed = true;
    }
    // Fish that only have keep-date archive prices but no summary entry yet
    for (const fid of Object.keys(keptPrices)) {
      if (shardIdx(fid) === i && !(fid in prices)) {
        const entry = buildEntry(keptPrices[fid], keepDate);
        if (entry) { prices[fid] = entry; changed = true; }
      }
    }
    if (changed) shardWrites.push({ ref: shardRefs[i], prices });
  });

  console.log(`Archive: ${removedEntries} price entr(ies) to remove across ${monthWrites.length} month doc(s).`);
  console.log(`Summary: ${Object.keys(backup.summary).length} fish entr(ies) rebuilt/removed in ${shardWrites.length} shard(s).`);
  console.log(`Kept ${Object.keys(keptPrices).length} rare fish with prices on ${keepDate}.`);

  if (backupOut) {
    fs.writeFileSync(backupOut, JSON.stringify({ generatedAt: new Date().toISOString(), keepDate, ...backup }, null, 2));
    console.log(`Backup written to ${backupOut}`);
  }

  if (!yes) {
    console.log('Preview only. Re-run with --yes to apply.');
    return;
  }

  const now = new Date().toISOString();
  await db.runTransaction(async (tx) => {
    // Re-read inside the transaction to make sure nothing changed in between.
    await Promise.all([...shardWrites, ...monthWrites].map((w) => tx.get(w.ref)));
    for (const w of shardWrites) tx.set(w.ref, { prices: w.prices, lastUpdated: now });
    for (const w of monthWrites) tx.set(w.ref, { days: w.days, lastUpdated: now });
  });
  console.log('Done.');
}

main().catch((err) => {
  console.error('Purge failed:', err);
  process.exit(1);
});
