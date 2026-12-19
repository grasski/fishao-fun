/**
 * FISHAO - Purge Fish Market Prices by Fish ID (scripts/purge-fish-prices-by-id.mjs)
 * ----------------------------------------------------------------------
 * Removes recorded Fish Market prices for the given fish IDs, e.g. after a
 * price multiplier change made old observations obsolete.
 *
 *   - `fishao_market_daily/{YYYY-MM}` -> `days[date][fid]` deleted
 *     (empty day buckets are dropped)
 *   - `fishao_market/prices_summary_0..3` -> the fish entry is removed
 *
 * Optional --before=YYYY-MM-DD removes only prices recorded BEFORE that date
 * (summary entries are rebuilt from the remaining archive prices; the "known"
 * history is then repacked as price:YYMMDD).
 *
 * Usage:
 *   node scripts/purge-fish-prices-by-id.mjs --fish-ids=184,200,201
 *        [--before=YYYY-MM-DD] [--yes] [--backup-out=FILE]
 *
 *   Without --yes the script only previews (no writes).
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT  JSON string of a Firebase service account key.
 */

import fs from 'node:fs';

const SHARDS = 4;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const shardIdx = (fid) => {
  const n = Number.parseInt(fid, 10);
  return Number.isFinite(n) && n >= 0 ? n % SHARDS : 0;
};
const packDate = (iso) => (/^20\d{2}-\d{2}-\d{2}$/.test(iso) ? iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10) : iso);
const toList = (v) => {
  const arr = Array.isArray(v) ? v : [v];
  return arr.map(Number).filter((n) => Number.isFinite(n) && n > 0);
};

/** Rebuild a summary entry from remaining {date: [prices]} (same format as delete-market-day.mjs). */
function buildEntry(byDate) {
  const dates = Object.keys(byDate).sort();
  if (dates.length === 0) return null;
  const parts = [];
  for (const d of dates) {
    for (const p of [...new Set(byDate[d])].sort((a, b) => a - b)) parts.push(`${p}:${packDate(d)}`);
  }
  const last = dates[dates.length - 1];
  return { p: parts.join('|'), td: last, t: [...new Set(byDate[last])].sort((a, b) => a - b) };
}

async function main() {
  let ids = null;
  let before = '';
  let yes = false;
  let backupOut = '';
  for (const a of process.argv.slice(2)) {
    if (a === '--yes' || a === '-y') yes = true;
    else if (a.startsWith('--fish-ids=')) ids = a.slice(11).split(/[\s,]+/).filter(Boolean);
    else if (a.startsWith('--before=')) before = a.slice(9).trim();
    else if (a.startsWith('--backup-out=')) backupOut = a.slice(13).trim();
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!ids || ids.length === 0) throw new Error('Missing --fish-ids=ID1,ID2,...');
  for (const id of ids) if (!/^\d+$/.test(id)) throw new Error(`Invalid fish id "${id}"`);
  if (before && !DATE_RE.test(before)) throw new Error(`Invalid --before "${before}"`);
  const targets = new Set(ids.map(String));
  console.log(`Fish IDs: ${[...targets].join(', ')}. ${before ? `Removing prices before ${before}.` : 'Removing ALL prices.'}`);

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
  const remaining = {}; // fid -> { date: [prices] } kept in archive
  let removedEntries = 0;

  monthSnap.forEach((doc) => {
    const days = { ...((doc.data() || {}).days || {}) };
    let changed = false;
    for (const [date, bucket] of Object.entries(days)) {
      if (!bucket || typeof bucket !== 'object') continue;
      const nb = { ...bucket };
      for (const fid of Object.keys(bucket)) {
        if (!targets.has(fid)) continue;
        if (before && date >= before) {
          (remaining[fid] ||= {})[date] = toList(bucket[fid]);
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
    for (const fid of targets) {
      if (shardIdx(fid) !== i || !(fid in prices)) continue;
      backup.summary[fid] = prices[fid];
      const entry = before ? buildEntry(remaining[fid] || {}) : null;
      if (entry) prices[fid] = entry;
      else delete prices[fid];
      changed = true;
    }
    if (changed) shardWrites.push({ ref: shardRefs[i], prices });
  });

  console.log(`Archive: ${removedEntries} price entr(ies) to remove across ${monthWrites.length} month doc(s).`);
  console.log(`Summary: ${Object.keys(backup.summary).length} fish entr(ies) rebuilt/removed in ${shardWrites.length} shard(s).`);

  if (backupOut) {
    fs.writeFileSync(backupOut, JSON.stringify({ generatedAt: new Date().toISOString(), fishIds: [...targets], before, ...backup }, null, 2));
    console.log(`Backup written to ${backupOut}`);
  }

  if (!yes) {
    console.log('Preview only. Re-run with --yes to apply.');
    return;
  }

  const now = new Date().toISOString();
  await db.runTransaction(async (tx) => {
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
