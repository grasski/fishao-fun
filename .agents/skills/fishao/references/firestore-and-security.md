# FISHAO Firestore Collections, Security Rules & Automation Reference

> **Rule:** `firestore.rules` enforces strict key masking (`.hasOnly([...])` / `.affectedKeys().hasOnly([...])`). Never write any undocumented field to Firestore without updating `firestore.rules` first.

---

## 1. Fish Market Pricing Model & Rules

Market prices are stored across 4 sharded compact summary documents `/fishao_market/prices_summary_0..3` for fast initial load, paired with monthly archives `/fishao_market_daily/{YYYY-MM}` loaded lazily in the fish detail modal. Estimated market price ranges live in `data/estimated_prices.js`.

```javascript
// /fishao_market/prices_summary_0..3 -> data.prices (compact string format)
{
  "1": {
    "p": "142:261107:3|138:261106",
    "td": "261107",
    "t": [142]
  }
}

// /fishao_market_daily/2026-11 -> data.days
{
  "2026-11-07": { "1": 142, "12": [45, 50] },
  "2026-11-06": { "1": 138 }
}
```

In memory (`js/state.js` / `js/market.js`), `summaryMapToPriceHistory(priceSummary)` expands `prices_summary_0..3` into `{ [fid]: [{ date, price, count }] }` (sorted newest-first) for UI tables, sorting, and charts.

### Business Rules
1. **Sunday Closed (`getUTCDay() === 0`):** No prices can be submitted or imported for Sunday dates (enforced in modal, bulk import, `scripts/sync-market-prices.mjs`, and `firestore.rules` `request.time.dayOfWeek() != 7`). On Sundays, forms keep today's Sunday date pre-filled (`getTodayISO()`) so the closed warning banner and disabled submit button appear immediately.
2. **Daily Shared Prices & Per-Day Dedupe:** Each `(fishId, date, price)` triple is stored at most once. Repeating the same price on a new date increments its occurrence `count` and updates `lastDate` in `prices_summary_0..3`. Dual-document writes (`prices_summary_0..3` + `fishao_market_daily/{YYYY-MM}`) execute atomically via `window.FISHAO_FS_TX.runTx`.
3. **Display Normalization:** Always use `normalizePriceEntries(list)` from `js/market.js` for tables, min/max cards, occurrence badges, and `#modalPriceScale` chart inspector.
4. **Manual Import Feature Flag (`/fishao_market/config`):** Defaults to `manualImportEnabled: false`. When `false`, manual price entry and bulk import UI stay hidden (`syncManualImportVisibility()`) and market shards load via `getDoc` + `localStorage` TTL / `/fishao_market/sync_status`. When `true`, `js/auth.js` attaches real-time `onSnapshot` listeners on `prices_summary_0..3` and signed-in non-admins can perform additive-only writes locked to today's UTC date (non-Sunday). Admins can toggle this flag in the Profile modal (`toggleManualImportFlag()`).
5. **Admin Deletion:** Admins (`isAdmin === true`) can delete the currently selected entry from the chart inspector bar (`deletePriceEntry`), removing it from `fishao_market_daily/{YYYY-MM}` and decrementing/removing the bucket in `prices_summary_0..3`.

---

## 2. Cloud Firestore Collections & Key Contracts (`firestore.rules`)

### `/fishao_market/{docId}` (public read, delete admin-only)
* `prices_summary_0..3`: `{ prices: Map, lastUpdated: string }`. Writable by admin or signed-in users when `isManualImportEnabled()` and non-Sunday UTC (additive-only for non-admins).
* `config`: `{ manualImportEnabled: bool, lastUpdated: string }`. Admin-only writes.
* `sync_status`: `{ lastSuccessDate, lastSuccessAt, summaryMode, shardCount, pricesFetched, addedCount, duplicateCount, summaryBytes, maxShardBytes, summaryLimitPct, summaryUniquePrices }`. Admin/CI writes. Used for daily sync idempotency, shard size monitoring (warns at >= 700 KiB), and cheap client staleness checks.
* `herb_daily`: `{ date, loc, fish, bait, amount, leaves, syncedAt }`. Admin/CI writes.

### `/fishao_market_daily/{YYYY-MM}` (public read, delete admin-only)
* `{ days: { [YYYY-MM-DD]: { [fishId]: number | number[] } }, lastUpdated: string }`.
* Non-admin writes (when `manualImportEnabled == true`) strictly restricted to today's UTC month/date, non-Sunday, and additive-only.

### `/clubs/{clubId}` (public read)
* Keys: `name` (2–40 chars), `name_lower`, `points` (`0..100000000`), `unlockedFcFishIds` (<= 50), `unlockedMonsterIds` (<= 20), `memberCount` (`0..1000`), `members` (`Map<UID, { displayName, avatarUrl, preferredLang?, isCreator, joinedAt, caughtCount, caughtClubCount }>`), `createdBy`, `createdAt`, `updatedAt`, `lastUpdatedBy`.
* Role-aware updates: non-members can only add themselves (`isCreator == false`); regular members can leave or update points/unlocks/own member stats; creators/admins can rename, kick, or promote.

### `/users/{userId}` (public community profile, readable by signed-in users)
* GDPR-free: never store email or personal Google account data.
* Allowed keys:
  * `displayName` (string <= 40)
  * `avatarUrl` (strictly `https://` URL <= 500 chars or emoji preset <= 32 chars; blocks HTML metacharacters, newlines, unsafe schemes)
  * `preferredLang` (optional; `cs`/`en`/`pl`/`nl`/`ro`/`tr` or ISO alpha-2 `^[A-Z]{2}$`)
  * `playerLevel` (optional int `1..999`)
  * `role` (`'member' | 'admin'`, immutable from client SDKs)
  * `badges` (admin-only list <= 20)
  * `toolsAccess` (admin-only boolean — manual grant for Active-Player Tools)
  * `clubId`, `clubName`
  * `caughtFishIds` (list <= 1000)
  * `shinyFishIds` (list <= `caughtFishIds.size()`, always a subset of `caughtFishIds`)
  * `backyardFishIds` (list <= 300; strictly the 83 `location_300` species)
  * `decorationCount` (int 0..400) + `decorationCountAt` (ISO string): public COUNT only of owned decorations (IDs stay private in `/private/settings`); `decorationCountAt` is when the count last changed and breaks Top Collector ties (earlier wins). Written by `syncPublicDecorationCount()` in `js/guide.js`.
  * `createdAt` (immutable)

### `/users/{userId}/private/settings` (owner & admin only)
* Allowed keys:
  * `friendUids` (list <= 300)
  * `reminders` (list <= 100)
  * `basketFishIds` (list <= 200)
  * `treeLevel` (int `1..20`)
  * `lineLevel` (int `1..20`)
  * `ownedDecorationIds` (list <= 400)
  * `ownedFossilPieces` (list <= 300)
  * `luckyRaftFishIds` (list <= 50; the 20 wheel-unlockable `location_12` fish IDs, excluding `#75`)
  * `activeDays` (legacy field kept in allowlist for backward compatibility with existing docs; new clients no longer write it)
  * `toolsUnlockedAt` (ISO string <= 40; writable only when `meetsToolsAutoCriteria()` passes or by admin)
  * `lastLogin`, `updatedAt`

### `/players_directory/shard_0..3` (signed-in read; 4 reads total instead of full `/users` scan)
* `{ players: Map<UID, { displayName, avatarUrl, preferredLang, playerLevel, role, badges, clubId, clubName, caughtCount, caughtClubCount, shinyCount, backyardFishIds, decorationCount, decorationCountAt, createdAt }>, updatedAt }`.
* Clients self-sync their own entry, cross-checked against `/users/{uid}` in `firestore.rules` (`matchesOwnPrivilegedFields`).
* **Backyard reverse lookup rule:** `renderModalBackyardOwners` (`js/players.js`) uses a targeted `where("backyardFishIds", "array-contains", fishId)` query with a 15-minute cache (`_backyardOwnersCache`) when the directory is not loaded in memory. Never call `loadAllPlayers(false)` from the fish modal.

### `/chats/{pairId}` & `/chats/{pairId}/messages/{msgId}` (strictly private to the 2 participants)
* Deterministic ID `minUid_maxUid` (`participants[0] < participants[1]`). Not even admins can read regular chats.
* Thread fields: `participants`, `participantInfo` (`{ [uid]: { displayName, avatarUrl, deleted?, lang? } }`), `status` (`'pending' | 'accepted' | 'rejected' | 'blocked'`), `requestedBy`, `blockedBy`, `preBlockStatus`, `reason` (`'meetup' | 'backyard' | 'club' | 'trading' | 'discord' | 'general'`), `lastMessagePreview` (<= 80 chars plain text), `lastSenderUid`, `lastMessageId`, `lastMessageAt`, `lastReadAt`, `hiddenBy`, `createdAt`, `updatedAt`, `expiresAt`.
* Messages (`/messages/{msgId}`): immutable (`allow update, delete: if false`), `{ senderUid, text (1..300 chars), createdAt, expiresAt (+14d) }`. Blocks `<`/`>`, URLs/schemes, link shorteners, bare domains, and IPs. Enforces 2-second per-sender cooldown and atomic parent update via `writeBatch` + `getAfter()`.
* Unblocking restores `preBlockStatus == 'accepted'` (or `lastMessageAt != null`) back to `'accepted'` without orphaning `/messages`; client `deleteDoc` is forbidden once accepted/messaged.

### `/chat_reports/{reporterUid}_{reportedUid}` & `/chat_bans/{userId}` (Notice & Action moderation)
* Reports: `{ chatId, reporterUid, reportedUid, category ('illegal_content' | 'harassment' | 'phishing_scam' | 'spam' | 'other'), note (<= 300), evidenceMessages (<= 6, each server-verified against `/chats/{chatId}/messages/{ev.id}`), status ('open' | 'resolved' | 'dismissed'), createdAt, expiresAt (+90d) }`. Max 1 `open` report per pair until resolved/dismissed.
* Bans: `{ reason (<= 120), bannedAt, bannedUntil (Timestamp | null), bannedBy }`. Readable by affected user or admin, writable strictly by admin.

---

## 3. GitHub Actions Workflows & Maintenance Scripts

| Workflow | Script | Schedule / Trigger | Purpose |
| :--- | :--- | :--- | :--- |
| `deploy-pages.yml` | `scripts/build_dist.py` | Push to `main` / manual | Syntax checks, `node --test`, esbuild bundle, 6-lang pre-render, wiki + sitemap, GitHub Pages deploy |
| `sync-market-prices.yml` | `scripts/sync-market-prices.mjs` | cron-job.org `00:02 UTC` + backup `00:05 UTC` / manual | Daily Fish Market sync into `prices_summary_0..3` + `fishao_market_daily` (idempotent via `sync_status`, skips Sundays) |
| `sync-herb.yml` | `scripts/sync-herb.mjs` | cron-job.org `00:12 UTC` + backup `00:15 UTC` / manual | Daily Herb quest sync into `/fishao_market/herb_daily` (runs 7 days a week) |
| `cleanup-chat.yml` | `scripts/cleanup-chat.mjs` | Daily `03:15 UTC` / manual | Deletes messages > 14d, expired pending requests > 14d, orphaned chats of deleted users (`listDocuments()`), expired bans, closed reports > 90d |
| `delete-market-day.yml` | `scripts/delete-market-day.mjs` | Manual only (`--dry-run` default) | Clears one day's prices from monthly archive + summary shards with JSON backup artifact |
| `purge-rare-fish-prices.yml` | `scripts/purge-rare-fish-prices.mjs` | Manual only (`--dry-run` default) | Purges historical prices of fish with `rarity_factor != 1` (with optional `--keep-date` and backup artifact) |
| *(local CLI)* | `scripts/analyze-activity.mjs` | Local Admin SDK CLI | Analyzes user activity and tools eligibility metrics from Firestore |
