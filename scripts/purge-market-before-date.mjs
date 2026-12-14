/**
 * FISHAO - Purge Fish Market History Before Date (scripts/purge-market-before-date.mjs)
 * -------------------------------------------------------------------------------------
 * Removes all recorded Fish Market prices strictly BEFORE a given UTC cutoff date
 * (`--keep-from=YYYY-MM-DD`, default: today UTC) across BOTH stores atomically:
 *   - `fishao_market_daily/{YYYY-MM}` -> deletes all day buckets with `date < keepFromDate`,
 *     and deletes the entire month document if no days remain.
 *   - `fishao_market/prices_summary_0..3` -> rebuilds all 4 sharded compact summaries
 *     strictly from the kept daily archive days (`date >= keepFromDate`), setting `td`/`t`
 *     to each fish's latest kept date and consistent `lastUpdated` across all shards.
 *   - `fishao_market/sync_status` -> bumps `lastSuccessAt` to the exact same `lastUpdated`
 *     timestamp and refreshes summary size metrics so clients with cached `localStorage`
 *     invalidate within their TTL window (unless `--keep-sync-status` is passed).
 *
 * Quota cost: ~2 reads per month doc + 4 shard reads + 1 sync_status read, and at most
 * 4 shard writes + 1 write/delete per affected month doc + 1 sync_status write (~7 writes
 * total for 2 monthly archives — regardless of how many thousands of price entries exist).
 *
 * Usage:
 *   node scripts/purge-market-before-date.mjs [--keep-from=YYYY-MM-DD] [--dry-run]
 *                                             [--yes] [--keep-sync-status]
 *                                             [--backup-out=FILE]
 *
 *   --keep-from=YYYY-MM-DD  First date (UTC) to KEEP. Defaults to today (UTC).
 *   --dry-run               Preview only, never writes to Firestore.
 *   --yes, -y               Required to commit writes to Firestore.
 *   --keep-sync-status      Do not update `/fishao_market/sync_status`.
 *   --backup-out=FILE       Write a JSON snapshot of current daily archives, summary
 *                           shards, and sync_status before any writes.
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT  JSON string of a Firebase service account key.
 */

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const SUMMARY_SHARD_COUNT = 4;
const FIRESTORE_DOC_LIMIT_BYTES = 1024 * 1024;
const SUMMARY_WARN_THRESHOLD_BYTES = 700 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ *
 * Summary encoding helpers (byte-compatible with js/state.js and
 * scripts/sync-market-prices.mjs)
 * ------------------------------------------------------------------ */

export function getShardIndex(fidKey) {
  const n = Number.parseInt(fidKey, 10);
  return (Number.isFinite(n) && n >= 0) ? (n % SUMMARY_SHARD_COUNT) : 0;
}

export function getShardDocId(shardIdx) {
  return `prices_summary_${shardIdx}`;
}

export function packSummaryDate(isoDate) {
  if (typeof isoDate !== 'string') return '';
  const s = isoDate.trim();
  if (/^20\d{2}-\d{2}-\d{2}$/.test(s)) {
    return s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s.slice(0, 4) + s.slice(5, 7) + s.slice(8, 10);
  }
  return s;
}

export function toDayEntryList(rawVal) {
  if (Array.isArray(rawVal)) {
    return rawVal.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  }
  const single = Number(rawVal);
  return Number.isFinite(single) && single > 0 ? [single] : [];
}

export function encodeFishSummaryEntry(dec) {
  if (!dec || typeof dec !== 'object') return null;
  const keys = Object.keys(dec.byPrice || {}).sort((a, b) => Number(a) - Number(b));
  const tokens = [];
  for (const pKey of keys) {
    const info = dec.byPrice[pKey];
    if (!info || !info.l) continue;
    const cNum = Math.max(1, Number.parseInt(info.c, 10) || 1);
    tokens.push(`${pKey}:${packSummaryDate(info.l)}${cNum > 1 ? `:${cNum}` : ''}`);
  }
  if (tokens.length === 0) return null;
  const out = { p: tokens.join('|') };
  if (dec.td && Array.isArray(dec.t) && dec.t.length > 0) {
    out.td = dec.td;
    out.t = [...dec.t];
  }
  return out;
}

function estimateFirestoreValueBytes(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return 1;
  if (typeof val === 'number') return 8;
  if (typeof val === 'string') return Buffer.byteLength(val, 'utf8') + 1;
  if (Array.isArray(val)) {
    let sum = 0;
    for (let i = 0; i < val.length; i++) sum += estimateFirestoreValueBytes(val[i]);
    return sum;
  }
  if (typeof val === 'object') {
    let sum = 32;
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      sum += Buffer.byteLength(k, 'utf8') + 1 + estimateFirestoreValueBytes(v);
    }
    return sum;
  }
  return 0;
}

function estimateFirestoreDocBytes(collectionId, docId, data) {
  const nameBytes =
    Buffer.byteLength(collectionId, 'utf8') + 1 +
    Buffer.byteLength(docId, 'utf8') + 1 +
    16;
  return nameBytes + estimateFirestoreValueBytes(data || {});
}

export function measureShardedSummaries(shardMaps, lastUpdated) {
  let fishCount = 0;
  let uniquePrices = 0;
  let totalJsonBytes = 0;
  let totalFirestoreBytes = 0;
  let maxShardBytes = 0;
  const shardBytes = [];

  for (let i = 0; i < SUMMARY_SHARD_COUNT; i++) {
    const safePrices = (shardMaps[i] && typeof shardMaps[i] === 'object') ? shardMaps[i] : {};
    for (const fishSum of Object.values(safePrices)) {
      if (!fishSum || typeof fishSum !== 'object') continue;
      fishCount++;
      if (typeof fishSum.p === 'string' && fishSum.p) {
        uniquePrices += fishSum.p.split('|').length;
      }
    }
    const payload = { prices: safePrices, lastUpdated: lastUpdated || '' };
    totalJsonBytes += Buffer.byteLength(JSON.stringify(payload), 'utf8');
    const fsBytes = estimateFirestoreDocBytes('fishao_market', getShardDocId(i), payload);
    shardBytes.push(fsBytes);
    totalFirestoreBytes += fsBytes;
    if (fsBytes > maxShardBytes) maxShardBytes = fsBytes;
  }

  const maxShardLimitPct = Number(((maxShardBytes / FIRESTORE_DOC_LIMIT_BYTES) * 100).toFixed(1));
  return {
    fishCount,
    uniquePrices,
    jsonBytes: totalJsonBytes,
    firestoreBytes: totalFirestoreBytes,
    maxShardBytes,
    shardBytes,
    limitPct: maxShardLimitPct,
    isNearLimit: maxShardBytes >= SUMMARY_WARN_THRESHOLD_BYTES
  };
}

/* ------------------------------------------------------------------ *
 * Pure planner (unit-tested independently of Firestore)
 * ------------------------------------------------------------------ */

/**
 * Computes the exact daily-archive mutations and rebuilt 4-shard summary maps
 * for purging all prices strictly before `keepFromDate` (YYYY-MM-DD).
 *
 * @param {Record<string, { days?: Record<string, Record<string, number|number[]>> }>} dailyDocsByMonth
 * @param {string} keepFromDate
 */
export function buildPurgeBeforeDatePlan(dailyDocsByMonth, keepFromDate) {
  if (!isValidISODate(keepFromDate)) {
    throw new Error(`Invalid keepFromDate "${keepFromDate}". Expected YYYY-MM-DD.`);
  }

  const monthPlans = [];
  const keptDayRecords = []; // [{ date, bucket }]
  let removedDaysCount = 0;
  let keptDaysCount = 0;
  let removedEntriesCount = 0;
  let keptEntriesCount = 0;
  const removedDates = [];
  const keptDates = [];

  const monthIds = Object.keys(dailyDocsByMonth || {}).sort();
  for (const monthId of monthIds) {
    const rawDoc = dailyDocsByMonth[monthId];
    const days = (rawDoc && typeof rawDoc.days === 'object' && rawDoc.days !== null)
      ? rawDoc.days
      : {};
    const keptDays = {};
    let monthRemovedDays = 0;
    let monthKeptDays = 0;
    let monthRemovedEntries = 0;

    for (const dateISO of Object.keys(days).sort()) {
      const bucket = days[dateISO];
      if (!bucket || typeof bucket !== 'object') {
        monthRemovedDays++;
        continue;
      }

      let bucketPriceCount = 0;
      for (const rawVal of Object.values(bucket)) {
        bucketPriceCount += toDayEntryList(rawVal).length;
      }

      if (dateISO < keepFromDate) {
        monthRemovedDays++;
        monthRemovedEntries += bucketPriceCount;
        removedDaysCount++;
        removedEntriesCount += bucketPriceCount;
        removedDates.push(dateISO);
      } else {
        if (bucketPriceCount > 0) {
          keptDays[dateISO] = bucket;
          keptDayRecords.push({ date: dateISO, bucket });
          monthKeptDays++;
          keptDaysCount++;
          keptEntriesCount += bucketPriceCount;
          keptDates.push(dateISO);
        } else {
          monthRemovedDays++;
        }
      }
    }

    let action = 'unchanged';
    if (monthRemovedDays > 0 || (Object.keys(days).length === 0 && monthKeptDays === 0)) {
      action = monthKeptDays === 0 ? 'delete' : 'update';
    }

    monthPlans.push({
      monthId,
      action,
      keptDays,
      removedDays: monthRemovedDays,
      keptDaysCount: monthKeptDays,
      removedEntries: monthRemovedEntries
    });
  }

  // Rebuild summary shards cleanly from kept days in chronological order.
  keptDayRecords.sort((a, b) => a.date.localeCompare(b.date));
  const fishAcc = Object.create(null); // { [fid]: { byPrice: { [p]: { l, c } }, td, t } }

  for (const { date, bucket } of keptDayRecords) {
    for (const [fidKey, rawVal] of Object.entries(bucket)) {
      const prices = [...new Set(toDayEntryList(rawVal))].sort((a, b) => a - b);
      if (prices.length === 0) continue;

      let acc = fishAcc[fidKey];
      if (!acc) {
        acc = { byPrice: Object.create(null), td: '', t: [] };
        fishAcc[fidKey] = acc;
      }

      for (const priceNum of prices) {
        const pKey = String(priceNum);
        const cur = acc.byPrice[pKey];
        if (cur) {
          cur.c += 1;
          if (date > cur.l) cur.l = date;
        } else {
          acc.byPrice[pKey] = { l: date, c: 1 };
        }
      }

      if (!acc.td || date >= acc.td) {
        if (date === acc.td) {
          const merged = new Set([...acc.t, ...prices]);
          acc.t = [...merged].sort((a, b) => a - b);
        } else {
          acc.td = date;
          acc.t = prices;
        }
      }
    }
  }

  const rebuiltShards = Array.from({ length: SUMMARY_SHARD_COUNT }, () => ({}));
  for (const fidKey of Object.keys(fishAcc).sort((a, b) => Number(a) - Number(b))) {
    const encoded = encodeFishSummaryEntry(fishAcc[fidKey]);
    if (!encoded) continue;
    rebuiltShards[getShardIndex(fidKey)][fidKey] = encoded;
  }

  const latestKeptDate = keptDates.length > 0 ? keptDates[keptDates.length - 1] : '';

  return {
    keepFromDate,
    monthPlans,
    rebuiltShards,
    removedDaysCount,
    keptDaysCount,
    removedEntriesCount,
    keptEntriesCount,
    removedDates,
    keptDates,
    latestKeptDate
  };
}

/* ------------------------------------------------------------------ *
 * CLI parsing & helpers
 * ------------------------------------------------------------------ */

export function isValidISODate(str) {
  if (typeof str !== 'string' || !DATE_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function getTodayISO() {
  return new Date().toISOString().slice(0, 10);
}

function parseArgs(argv) {
  const args = {
    keepFrom: '',
    dryRun: false,
    yes: false,
    keepSyncStatus: false,
    backupOut: '',
    help: false
  };
  for (const arg of argv) {
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--yes' || arg === '-y') args.yes = true;
    else if (arg === '--keep-sync-status') args.keepSyncStatus = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg.startsWith('--keep-from=')) args.keepFrom = arg.slice('--keep-from='.length).trim();
    else if (arg.startsWith('--backup-out=')) args.backupOut = arg.slice('--backup-out='.length).trim();
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function printUsage() {
  console.log([
    'Usage: node scripts/purge-market-before-date.mjs [options]',
    '',
    'Options:',
    '  --keep-from=YYYY-MM-DD  First UTC date to keep (default: today UTC)',
    '  --dry-run               Preview only, do not write to Firestore',
    '  --yes, -y               Commit changes to Firestore (required to write)',
    '  --keep-sync-status      Do not update /fishao_market/sync_status',
    '  --backup-out=FILE       Save pre-purge JSON backup of daily archives, shards, and sync_status',
    '  --help, -h              Show this message'
  ].join('\n'));
}

async function initFirestore() {
  const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawCreds) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT environment variable.');
  }
  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  initializeApp({ credential: cert(JSON.parse(rawCreds)) });
  return { db: getFirestore(), FieldValue };
}

function writeStepSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, lines.join('\n') + '\n', 'utf8');
  } catch (err) {
    console.warn('Failed to write GITHUB_STEP_SUMMARY:', err.message);
  }
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  const keepFromDate = args.keepFrom || getTodayISO();
  if (!isValidISODate(keepFromDate)) {
    throw new Error(`Invalid --keep-from value "${keepFromDate}". Expected YYYY-MM-DD.`);
  }

  const willWrite = args.yes && !args.dryRun;
  const { db, FieldValue } = await initFirestore();

  const shardRefs = Array.from({ length: SUMMARY_SHARD_COUNT }, (_, i) =>
    db.collection('fishao_market').doc(getShardDocId(i))
  );
  const syncStatusRef = db.collection('fishao_market').doc('sync_status');

  // Initial read (1 collection scan of monthly docs + 4 shards + 1 sync_status)
  const [monthColSnap, shardAndStatusSnaps] = await Promise.all([
    db.collection('fishao_market_daily').get(),
    db.getAll(...shardRefs, syncStatusRef)
  ]);

  const initialShardSnaps = shardAndStatusSnaps.slice(0, SUMMARY_SHARD_COUNT);
  const initialSyncSnap = shardAndStatusSnaps[SUMMARY_SHARD_COUNT];

  const initialDailyByMonth = {};
  const monthRefsById = new Map();
  monthColSnap.forEach((doc) => {
    initialDailyByMonth[doc.id] = doc.data() || {};
    monthRefsById.set(doc.id, doc.ref);
  });

  const initialShardMaps = initialShardSnaps.map((s) => (s.exists && s.data()?.prices) ? s.data().prices : {});
  const initialLastUpdated = initialShardSnaps.reduce((latest, s) => {
    const lu = s.exists && typeof s.data()?.lastUpdated === 'string' ? s.data().lastUpdated : '';
    return lu > latest ? lu : latest;
  }, '');
  const beforeMetrics = measureShardedSummaries(initialShardMaps, initialLastUpdated);

  if (args.backupOut) {
    const backupPayload = {
      generatedAt: new Date().toISOString(),
      keepFromDate,
      sync_status: initialSyncSnap.exists ? initialSyncSnap.data() : null,
      summary: Object.fromEntries(
        initialShardSnaps.map((s, i) => [getShardDocId(i), s.exists ? s.data() : null])
      ),
      daily: initialDailyByMonth
    };
    fs.writeFileSync(args.backupOut, JSON.stringify(backupPayload, null, 2), 'utf8');
    console.log(`Backup written to ${args.backupOut}`);
  }

  let plan = buildPurgeBeforeDatePlan(initialDailyByMonth, keepFromDate);
  let afterMetrics = measureShardedSummaries(plan.rebuiltShards, initialLastUpdated);
  let syncStatusNote = args.keepSyncStatus ? 'untouched (--keep-sync-status)' : 'will bump lastSuccessAt & metrics';

  const monthsToDelete = plan.monthPlans.filter((m) => m.action === 'delete');
  const monthsToUpdate = plan.monthPlans.filter((m) => m.action === 'update');
  const hasSummaryChanges = JSON.stringify(initialShardMaps) !== JSON.stringify(plan.rebuiltShards);
  const hasAnyChanges = monthsToDelete.length > 0 || monthsToUpdate.length > 0 || hasSummaryChanges;

  console.log(`[keep-from=${keepFromDate}] Mode: ${willWrite ? 'COMMIT (--yes)' : 'DRY RUN (preview only)'}`);
  console.log(
    `Daily archives: ${plan.removedDaysCount} day(s) / ${plan.removedEntriesCount} price entr(ies) to remove; ` +
    `${plan.keptDaysCount} day(s) / ${plan.keptEntriesCount} price entr(ies) kept.`
  );
  console.log(
    `Months: delete ${monthsToDelete.length} (${monthsToDelete.map((m) => m.monthId).join(', ') || 'none'}), ` +
    `update ${monthsToUpdate.length} (${monthsToUpdate.map((m) => m.monthId).join(', ') || 'none'}).`
  );
  console.log(
    `Summary before: ${beforeMetrics.uniquePrices} unique prices across ${beforeMetrics.fishCount} fish ` +
    `(max shard ${(beforeMetrics.maxShardBytes / 1024).toFixed(1)} KB, ${beforeMetrics.limitPct}%).`
  );
  console.log(
    `Summary after:  ${afterMetrics.uniquePrices} unique prices across ${afterMetrics.fishCount} fish ` +
    `(max shard ${(afterMetrics.maxShardBytes / 1024).toFixed(1)} KB, ${afterMetrics.limitPct}%).`
  );

  if (!hasAnyChanges) {
    console.log('Nothing to change. Exiting.');
    writeStepSummary([
      `## Purge Fish Market Before ${keepFromDate}`,
      '',
      '✅ **No changes needed** — no recorded prices exist before this date and summary shards already match.'
    ]);
    return;
  }

  if (willWrite) {
    const monthIds = [...monthRefsById.keys()].sort();
    const monthRefs = monthIds.map((id) => monthRefsById.get(id));

    const txResult = await db.runTransaction(async (tx) => {
      const [txMonthSnaps, txShardSnaps, txSyncSnap] = await Promise.all([
        Promise.all(monthRefs.map((ref) => tx.get(ref))),
        Promise.all(shardRefs.map((ref) => tx.get(ref))),
        tx.get(syncStatusRef)
      ]);

      const freshDailyByMonth = {};
      txMonthSnaps.forEach((snap, idx) => {
        if (snap.exists) freshDailyByMonth[monthIds[idx]] = snap.data() || {};
      });

      const txPlan = buildPurgeBeforeDatePlan(freshDailyByMonth, keepFromDate);
      const nowIso = new Date().toISOString();
      const txMetrics = measureShardedSummaries(txPlan.rebuiltShards, nowIso);

      // Rewrite all 4 shards with identical `nowIso` so client meta.lastUpdated matches sync_status.lastSuccessAt.
      for (let i = 0; i < SUMMARY_SHARD_COUNT; i++) {
        tx.set(shardRefs[i], {
          prices: txPlan.rebuiltShards[i],
          lastUpdated: nowIso
        });
      }

      for (const mp of txPlan.monthPlans) {
        const ref = monthRefsById.get(mp.monthId);
        if (!ref) continue;
        if (mp.action === 'delete') {
          tx.delete(ref);
        } else if (mp.action === 'update') {
          tx.set(ref, {
            days: mp.keptDays,
            lastUpdated: nowIso
          });
        }
      }

      let txSyncNote = 'untouched (--keep-sync-status)';
      if (!args.keepSyncStatus) {
        const prevSync = txSyncSnap.exists ? (txSyncSnap.data() || {}) : {};
        const syncPatch = {
          lastSuccessAt: nowIso,
          summaryMode: 'sharded_compact_v2',
          shardCount: SUMMARY_SHARD_COUNT,
          summaryBytes: txMetrics.firestoreBytes,
          maxShardBytes: txMetrics.maxShardBytes,
          summaryLimitPct: txMetrics.limitPct,
          summaryUniquePrices: txMetrics.uniquePrices
        };
        if (prevSync.lastSuccessDate && prevSync.lastSuccessDate < keepFromDate) {
          syncPatch.lastSuccessDate = txPlan.latestKeptDate || FieldValue.delete();
          txSyncNote = `updated lastSuccessAt=${nowIso}, lastSuccessDate=${txPlan.latestKeptDate || '(cleared)'}`;
        } else {
          txSyncNote = `updated lastSuccessAt=${nowIso} (kept lastSuccessDate=${prevSync.lastSuccessDate || '(none)'})`;
        }
        tx.set(syncStatusRef, syncPatch, { merge: true });
      }

      // Suppress unused warning on txShardSnaps (read ensures transactional isolation on shards)
      void txShardSnaps;

      return { txPlan, txMetrics, nowIso, txSyncNote };
    });

    plan = txResult.txPlan;
    afterMetrics = txResult.txMetrics;
    syncStatusNote = txResult.txSyncNote;
    console.log(`Committed atomically at ${txResult.nowIso}. sync_status: ${syncStatusNote}`);
  } else {
    console.log('Dry-run complete: Firestore was NOT modified. Re-run with --yes to commit.');
  }

  const delList = plan.monthPlans.filter((m) => m.action === 'delete').map((m) => `\`${m.monthId}\``).join(', ') || 'none';
  const updList = plan.monthPlans.filter((m) => m.action === 'update').map((m) => `\`${m.monthId}\``).join(', ') || 'none';

  writeStepSummary([
    `## Purge Fish Market Before ${keepFromDate}${willWrite ? '' : ' — Dry Run'}`,
    '',
    '| Metric | Value |',
    '| :--- | :--- |',
    `| Mode | ${willWrite ? '**COMMITTED (--yes)**' : 'Dry Run (no writes)'} |`,
    `| Keep from (UTC) | \`${keepFromDate}\` |`,
    `| Days removed / kept | **${plan.removedDaysCount}** removed / **${plan.keptDaysCount}** kept |`,
    `| Price entries removed / kept | **${plan.removedEntriesCount}** removed / **${plan.keptEntriesCount}** kept |`,
    `| Months deleted | ${delList} |`,
    `| Months trimmed | ${updList} |`,
    `| Summary before | ${beforeMetrics.uniquePrices} unique prices (${beforeMetrics.fishCount} fish, max shard ${(beforeMetrics.maxShardBytes / 1024).toFixed(1)} KB / ${beforeMetrics.limitPct}%) |`,
    `| Summary after | **${afterMetrics.uniquePrices}** unique prices (${afterMetrics.fishCount} fish, max shard ${(afterMetrics.maxShardBytes / 1024).toFixed(1)} KB / ${afterMetrics.limitPct}%) |`,
    `| \`sync_status\` | ${syncStatusNote} |`
  ]);
}

const isEntrypoint = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  main().catch((err) => {
    console.error('Purge failed:', err);
    process.exit(1);
  });
}
