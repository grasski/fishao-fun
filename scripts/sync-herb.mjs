/**
 * FISHAO - Daily Herb Location & Quest Sync (scripts/sync-herb.mjs)
 * ----------------------------------------------------------------------
 * Fetches daily Herb info (location, quest fish, amount, bait, leaves)
 * from https://www.fishao.net/wiki/__data.json and stores it in Firestore
 * document `fishao_market/herb_daily` (runs every day including Sunday).
 *
 * Usage:
 *   node scripts/sync-herb.mjs [--dry-run]
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT  JSON string of a Firebase service account key
 *                             (required unless --dry-run is passed).
 *   SCRAPE_API_TOKEN          Optional Scrape.do API token to route the fetch
 *                             through api.scrape.do (&super=true).
 *   FORCE_SYNC=1              Force re-syncing even if already synced today.
 */

import fs from 'node:fs';

const WIKI_HOME_URL = 'https://www.fishao.net/wiki/__data.json';
const REQUEST_TIMEOUT_MS = 45000;
const MAX_RETRIES = 2;

function parseArgs(argv) {
  const args = { dryRun: false };
  for (const arg of argv) {
    if (arg === '--dry-run') args.dryRun = true;
  }
  return args;
}

/**
 * Extracts daily Herb quest/location info from a SvelteKit `devalue` node
 * returned by `/wiki/__data.json`.
 */
function extractHerbFromNode(node) {
  if (!node || node.type !== 'data' || !Array.isArray(node.data)) return null;
  const data = node.data;
  const root = data[0];
  if (!root || typeof root !== 'object' || typeof root.herb !== 'number') return null;
  if (root.herb < 0 || root.herb >= data.length) return null;

  const herbObj = data[root.herb];
  if (!herbObj || typeof herbObj !== 'object' || Array.isArray(herbObj)) return null;

  const readField = (key) => {
    const idx = herbObj[key];
    if (typeof idx !== 'number' || idx < 0 || idx >= data.length) return null;
    return data[idx];
  };

  const loc = Number(readField('loc'));
  const fish = Number(readField('fish'));
  const bait = Number(readField('bait'));
  const amount = Number(readField('amount'));
  const leaves = Number(readField('leaves'));

  if (!Number.isInteger(loc) || loc <= 0) return null;
  if (!Number.isInteger(fish) || fish <= 0) return null;
  if (!Number.isInteger(bait) || bait <= 0) return null;
  if (!Number.isInteger(amount) || amount <= 0) return null;

  return {
    loc,
    fish,
    bait,
    amount,
    leaves: (Number.isFinite(leaves) && leaves > 0) ? Math.trunc(leaves) : 0
  };
}

function extractHerbData(payload) {
  const nodes = Array.isArray(payload?.nodes) ? payload.nodes : [];
  if (nodes[2]) {
    const h = extractHerbFromNode(nodes[2]);
    if (h !== null) return h;
  }
  for (let i = 0; i < nodes.length; i++) {
    if (i === 2) continue;
    const h = extractHerbFromNode(nodes[i]);
    if (h !== null) return h;
  }
  return null;
}

async function fetchHerbDaily() {
  const proxyToken = process.env.SCRAPE_API_TOKEN;
  const targetUrl = proxyToken
    ? `https://api.scrape.do/?token=${encodeURIComponent(proxyToken)}&url=${encodeURIComponent(WIKI_HOME_URL)}&super=true`
    : WIKI_HOME_URL;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(targetUrl, {
        signal: controller.signal,
        headers: proxyToken
          ? { 'Accept': 'application/json' }
          : {
            'Accept': 'application/json',
            'Referer': 'https://www.fishao.net/wiki',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
          }
      });

      if (res.status === 403 || res.status === 429) {
        const cfRay = res.headers.get('cf-ray') || '';
        return {
          status: 'blocked',
          httpStatus: res.status,
          cfRay,
          herb: null,
          error: `HTTP ${res.status}${cfRay ? ` (cf-ray: ${cfRay})` : ''}`
        };
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const payload = await res.json();
      const herb = extractHerbData(payload);
      if (!herb) {
        return {
          status: 'error',
          herb: null,
          error: 'Unexpected payload structure (missing herb node)'
        };
      }
      return { status: 'ok', herb };
    } catch (err) {
      if (attempt === MAX_RETRIES) {
        const safeMsg = String(err && err.message ? err.message : err).replace(/token=[^&\s]+/gi, 'token=[REDACTED]');
        return { status: 'error', herb: null, error: safeMsg };
      }
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function initFirestore() {
  const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawCreds) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT environment variable.');
  }

  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const serviceAccount = JSON.parse(rawCreds);
  initializeApp({ credential: cert(serviceAccount) });

  return getFirestore();
}

async function getTodayHerbStatus(db, todayISO) {
  const snap = await db.collection('fishao_market').doc('herb_daily').get();
  if (!snap.exists) return null;
  const data = snap.data();
  return data?.date === todayISO ? data : null;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const todayISO = new Date().toISOString().slice(0, 10);

  let db = null;
  if (!args.dryRun) {
    db = await initFirestore();
    if (!process.env.FORCE_SYNC) {
      const existing = await getTodayHerbStatus(db, todayISO);
      if (existing) {
        console.log(
          `[${todayISO}] Herb already synced today (location_${existing.loc}, ` +
          `${existing.amount}x fish_${existing.fish}, bait_${existing.bait}). Skipping fetch.`
        );
        writeStepSummary([
          `## Herb Daily Sync (${todayISO})`,
          '',
          `⏭️ **Skipped:** Herb was already synced today (\`location_${existing.loc}\`, \`${existing.amount}× fish_${existing.fish}\`, \`bait_${existing.bait}\`).`
        ]);
        return;
      }
    }
  }

  console.log(`[${todayISO}] Fetching daily Herb location from ${WIKI_HOME_URL}...`);
  const fetchResult = await fetchHerbDaily();

  if (fetchResult.status === 'blocked') {
    const msg = `Blocked by remote host (${fetchResult.error}). Aborting immediately without retrying.`;
    console.error(msg);
    writeStepSummary([
      `## Herb Daily Sync (${todayISO}) — Blocked`,
      '',
      `🚫 **Aborted immediately:** remote server returned \`${fetchResult.error}\`.`
    ]);
    throw new Error(msg);
  }

  if (fetchResult.status !== 'ok' || !fetchResult.herb) {
    const errMsg = fetchResult.error || 'Unknown Herb fetch error';
    writeStepSummary([
      `## Herb Daily Sync (${todayISO}) — Failed`,
      '',
      `❌ Failed to fetch Herb: \`${errMsg}\`. Firestore write aborted.`
    ]);
    throw new Error(`Failed to fetch Herb: ${errMsg}`);
  }

  const herb = fetchResult.herb;
  const leavesIso = herb.leaves ? new Date(herb.leaves).toISOString() : '';

  // Guard against midnight cache lag where remote host still serves yesterday's Herb
  if (herb.leaves && herb.leaves <= Date.now() && !process.env.FORCE_SYNC && !args.dryRun) {
    const msg = `Remote Herb data appears stale (leaves=${leavesIso} <= now). Skipping write so a later run can retry.`;
    console.warn(`::warning::${msg}`);
    writeStepSummary([
      `## Herb Daily Sync (${todayISO}) — Stale`,
      '',
      `⏳ ${msg}`
    ]);
    return;
  }

  const doc = {
    date: todayISO,
    loc: herb.loc,
    fish: herb.fish,
    bait: herb.bait,
    amount: herb.amount,
    leaves: herb.leaves,
    syncedAt: new Date().toISOString()
  };

  console.log(
    `[${todayISO}] Herb fetched: location_${doc.loc}, ${doc.amount}x fish_${doc.fish}, ` +
    `bait_${doc.bait}${leavesIso ? `, leaves ${leavesIso}` : ''}`
  );

  if (args.dryRun) {
    console.log('Dry-run mode enabled; skipping Firestore write.');
    writeStepSummary([
      `## Herb Daily Sync (${todayISO}) — Dry Run`,
      '',
      `- **Location:** \`location_${doc.loc}\``,
      `- **Quest fish:** \`${doc.amount}× fish_${doc.fish}\``,
      `- **Bait:** \`bait_${doc.bait}\``,
      leavesIso ? `- **Leaves:** \`${leavesIso}\`` : '',
      '',
      '_Dry-run mode: Firestore was not modified._'
    ].filter(Boolean));
    return;
  }

  await db.collection('fishao_market').doc('herb_daily').set(doc);
  console.log(`[${todayISO}] Firestore fishao_market/herb_daily updated.`);

  // Mirror syncedAt into the tiny sync_status doc so clients can cheaply revalidate their cache
  try {
    await db.collection('fishao_market').doc('sync_status').set({ herbSyncedAt: doc.syncedAt }, { merge: true });
    console.log(`[${todayISO}] Firestore fishao_market/sync_status.herbSyncedAt updated.`);
  } catch (err) {
    console.warn('Failed to mirror herbSyncedAt into sync_status:', err.message);
  }
  writeStepSummary([
    `## Herb Daily Sync (${todayISO})`,
    '',
    `- **Location:** \`location_${doc.loc}\``,
    `- **Quest fish:** \`${doc.amount}× fish_${doc.fish}\``,
    `- **Bait:** \`bait_${doc.bait}\``,
    leavesIso ? `- **Leaves:** \`${leavesIso}\`` : ''
  ].filter(Boolean));
}

main().catch((err) => {
  console.error('Herb sync failed:', err);
  process.exit(1);
});
