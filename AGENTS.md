# FISHAO Development Guidelines for Agents

Welcome! This is the official developer and agent guide for the **FISHAO (fishao-fun)** application.

## Key Architecture & Data Rules
1. **Never read raw 400KB data files in full:**
   * Do NOT read `data/raw/lang_cz.json`, `data/raw/lang_en.json`, `data/raw/lang_pl.json`, `data/raw/lang_nl.json`, `data/raw/lang_ro.json`, `data/raw/lang_tr.json`, `data/fishes.js`, or `data/raw/fish.json` from beginning to end.
   * Full data schemas, Firestore contracts, and module architecture are documented in [.agents/skills/fishao/SKILL.md](.agents/skills/fishao/SKILL.md) and its `references/` files (`data-schemas.md`, `firestore-and-security.md`, `architecture-and-modules.md`).
2. **Vanilla JavaScript & GitHub Pages Build:**
   * Files load natively by the browser in local dev without a required local bundler, while `.github/workflows/deploy-pages.yml` builds `_site/` via `scripts/build_dist.py` (CSS/JS concatenation, optional `esbuild` minification, and hashed `dist/app.*.min.css`, `dist/app.*.min.js`, and one `dist/ui_<lang>.*.min.js` bundle per supported language: `en`, `pl`, `nl`, `ro`, `tr`).
   * Always verify modified or created JavaScript files with `node --check "<filepath>"` and run `node --test tests/*.test.mjs` (both enforced in CI).
3. **Firebase & Firestore Security Rules (`firestore.rules`):**
   * Firestore rules enforce strict key masking (`hasOnly` / `affectedKeys().hasOnly`). Never write undocumented fields to Firestore.
   * `/users/{userId}` is public community profile data (readable by signed-in users, writable only by owner or admin). Allowed public keys: `displayName`, `role`, `badges` (admin-only, max 20), `toolsAccess` (admin-only boolean), `clubId`, `clubName`, `caughtFishIds`, `shinyFishIds`, `backyardFishIds`, `playerLevel` (`1..999`), `createdAt`, `avatarUrl` (strictly `https://` URLs or emoji presets; `http:`, `javascript:`, `data:`, newlines and HTML metacharacters are rejected), `decorationCount` (int `0..400`) and `decorationCountAt` (ISO string; count-only mirror of private `ownedDecorationIds` that powers the Top 3 Collector badge, ties resolved by earlier `decorationCountAt`), `preferredLang` (optional; one of `cs`, `en`, `pl`, `nl`, `ro`, `tr` or any ISO alpha-2 country code `^[A-Z]{2}$`; opt-in, rendered as a country flag next to the nickname).
   * `shinyFishIds` tracks shiny ("zářivá") variants of caught fish and must always be a subset of `caughtFishIds` (a shiny implies caught). The table circle toggle cycles `not caught → caught → caught shiny → not caught`; the fish detail modal keeps binary "Mark as caught" plus a separate "Mark as shiny" button that only moves between `shiny` and `caught`.
   * `/users/{userId}/private/settings` is owner/admin-only private data (`friendUids`, `reminders`, `basketFishIds`, `treeLevel`, `lineLevel`, `ownedDecorationIds`, `ownedFossilPieces`, `luckyRaftFishIds`, legacy `activeDays`, `toolsUnlockedAt`, `lastLogin`, `updatedAt`). Never write private fields to `/users/{userId}`.
   * `/players_directory/shard_0..3` stores the 4-shard community directory (4 reads total instead of full `/users` scans); client self-syncs own entry matched against `/users/{uid}` in `firestore.rules`.
   * Never store user emails or personal Google data in Firestore (GDPR-free: only store nickname and avatar).
   * Always wrap Firestore operations in `try...catch` and maintain `localStorage` fallback.
4. **Fish Market Rules (Daily Archiving & Summary Model):**
   * The Fish Market is **strictly closed on Sundays** (`getUTCDay() === 0`, UTC server time).
   * Automated daily sync (`.github/workflows/sync-market-prices.yml` + `scripts/sync-market-prices.mjs`) is triggered primarily by an external **cron-job.org** job at **00:02 UTC** via `workflow_dispatch`, with GitHub Actions `schedule` (`00:05 UTC`) acting as a backup; `/fishao_market/sync_status` ensures idempotency so the day only syncs once.
   * No prices can be entered or imported for Sunday dates. On Sundays, price forms keep the Sunday date pre-filled (`getTodayISO()`) so the Sunday closed warning banner and disabled submit button are displayed immediately.
   * Prices are **shared across all players and change daily** (closed on Sundays). On a single date, each distinct `(fishId, date, price)` pair is stored at most once; repeating the same price across different dates is allowed and increments its occurrence count.
   * Storage uses 4 sharded compact summary documents `/fishao_market/prices_summary_0..3` (`{ prices: { [fid]: { p: "price:YYMMDD[:count]|...", td, t } }, lastUpdated }`) for fast initial load, paired with monthly archives `/fishao_market_daily/{YYYY-MM}` (`{ days: { [dateISO]: { [fid]: num | [nums] } }, lastUpdated }`) loaded on demand. Estimated market price ranges live in `data/estimated_prices.js`.
   * All price add/delete/bulk writes go through the Firestore transaction helpers in `js/firestore-tx.js` (`window.FISHAO_FS_TX.runTx` / `readModifyWrite` / `commitBatch`). Non-admin manual writes (when `manualImportEnabled === true`) are strictly additive-only and locked to today's UTC date (closed on Sundays) in both client code and `firestore.rules`.
   * Use `normalizePriceEntries()` from `js/market.js` for display paths (table range, modal min/max, counts, occurrence badges, and daily price lookups).
   * **Manual Price Entry & Bulk Import Feature Flag (`/fishao_market/config`):** Hidden by default (`manualImportEnabled: false`) and summary shards load via `localStorage` TTL + `/fishao_market/sync_status` rather than permanent `onSnapshot` listeners. When `manualImportEnabled === true`, `js/auth.js` attaches `onSnapshot` on `/fishao_market/prices_summary_0..3`. Admins can toggle this flag from the Profile modal (`toggleManualImportFlag()`).
   * **Admin Maintenance Workflows (manual-only):**
     - `scripts/delete-market-day.mjs` + `.github/workflows/delete-market-day.yml`: clears a single date's prices from monthly archive + `prices_summary_0..3` (`--dry-run` default, `--yes` required to write, optional `--backup-out`).
     - `scripts/purge-rare-fish-prices.mjs` + `.github/workflows/purge-rare-fish-prices.yml`: purges historical prices of fish with `rarity_factor != 1` (with `--keep-date` and backup artifact).
     - `scripts/analyze-activity.mjs`: local Admin SDK CLI for analyzing player activity and Tools eligibility.
5. **Multilingual Localization & Modular i18n (`data/i18n/`):**
   * Supported languages: Czech (`cs`, default), English (`en`), Polish (`pl`), Dutch (`nl`), Romanian (`ro`), and Turkish (`tr`).
   * Fallback chain in `data/i18n.js` (`LANGUAGES` registry): `pl`/`nl`/`ro`/`tr -> en -> cs`, `en -> cs`.
   * Dictionaries live in `data/i18n/ui_{cs,en,pl,nl,ro,tr}.js` (keep free of inline JS comments so `build_dist.py` can JSON-parse them), `data/i18n/taxonomies.js` (baits, waters, locations, cities, shop, fruits), and `data/i18n/fish_names.js` (615 fish translations auto-generated by `scripts/build_i18n.py`).
   * Add all new text keys to all 6 `ui_*.js` files and use `data-i18n`, `data-i18n-placeholder`, `data-i18n-title`, and `data-i18n-aria-label` for static elements.
6. **Modular Stylesheets (`css/`):**
   * `base.css` (includes centralized `--z-*` layering), `header.css`, `nav.css`, `filters.css`, `table.css`, `clubs.css`, `players.css`, `modals.css`, `chat.css`, `locations-calendar.css`, `guide.css`, `tools.css`, and `responsive.css`.
   * `style.css` acts as the master `@import` bundle for backward compatibility.
   * All action bar controls maintain a unified 32px height standard (`.pill-btn`, `.toggle-pill`, `.btn-subtle-link`, `.sign-in-btn.sm`).
7. **Modular JavaScript Architecture (`js/`):**
   * 19 cohesive modules: `state.js`, `firestore-tx.js`, `table.js`, `basket.js`, `snapshot-utils.js`, `table-snapshot.js`, `clubs.js`, `market.js`, `filters.js`, `auth.js`, `players.js`, `chat.js`, `locations.js`, `calendar.js`, `guide.js`, `reminders.js`, `herb.js`, `tools.js`, and `main.js`.
   * `js/firestore-tx.js` must remain free of app-specific collections, documents, and field names.
   * `js/herb.js`: Daily Herb quest synced from `/fishao_market/herb_daily` (`.github/workflows/sync-herb.yml` at `00:12 UTC` via cron-job.org / `00:15 UTC` backup + `scripts/sync-herb.mjs`).
   * `js/guide.js`: Money Tree, Fishing Line, Shop (including bait per-cast price), Private House Decorations & Fossil Collection catalogs with signed-in ownership tracking (`ownedDecorationIds`, `ownedFossilPieces`) and remaining cost totals.
   * `js/tools.js`: Active-Player Tools — Session Planner (`view === "tools_planner"`, TOP 3 spots/baits for next hour) and Fishing Profit Calculator (`view === "tools_profit"`, expected FB/cast). Gated by admin, `/users/{uid}.toolsAccess`, persisted `toolsUnlockedAt`, or automatic unlock (40 caught OR 2 backyard fish + level + custom nickname + `preferredLang`, mirrored in `firestore.rules` `meetsToolsAutoCriteria()`).
   * Public browser handlers are exposed on `window.fishaoApp` in `js/main.js`. Unit tests live in `tests/core.test.mjs` (`node --test tests/*.test.mjs`).
8. **Backyard Fish Breeding ("Za domem") & Community Directory:**
   * Logged-in players can specify which fish they breed in their backyard pond (`backyardFishIds`), strictly limited to the 83 `location_300` species.
   * **Backyard owners lookup must never trigger a full `/users` scan.** `renderModalBackyardOwners` (`js/players.js`) uses a targeted `where("backyardFishIds", "array-contains", fishId)` query with a 15-minute per-fish cache (`_backyardOwnersCache`) when the in-memory player directory is empty. Do not reintroduce `loadAllPlayers(false)` on the fish-modal path.
   * Friends (`friendUids`) are pinned at the top of the community list and reverse lookups.
9. **Private 1-on-1 Player Chat & Moderation (`js/chat.js`, `css/chat.css`, `scripts/cleanup-chat.mjs`):**
   * **Double Opt-In & Deterministic Pair IDs:** Requests use `/chats/{minUid_maxUid}` with structured `reason` (`meetup`, `backyard`, `club`, `trading`, `discord`, `general`).
   * **Strict Plain-Text Security:** Messages (`/chats/{pairId}/messages/{msgId}`) are immutable, 1–300 chars plain text (no `<`/`>`, URLs, link shorteners, bare domains, or IPs), with a 2-second per-sender cooldown enforced atomically via `window.FISHAO_FS_TX.commitBatch` + `getAfter()`.
   * **Privacy & Notice and Action:** `/chats` and `/messages` are strictly readable by the two participants. Abuse reports (`/chat_reports/{reporterUid}_{reportedUid}`) carry up to 6 server-verified evidence messages; max 1 `open` report per pair until resolved/dismissed.
   * **Block, Unblock & Deleted Profiles:** Unblocking restores previously `accepted` chats (or `lastMessageAt != null`) without orphaning `/messages`. Deleted accounts anonymize `participantInfo[uid]` with `deleted: true`; surviving peers hide `accepted` threads via `hiddenBy`.
   * **Daily GitHub Actions Cleanup (`.github/workflows/cleanup-chat.yml` + `scripts/cleanup-chat.mjs`):** Runs daily at `03:15 UTC` to delete messages >14 days, expired pending requests >14 days, orphaned chats of deleted accounts (`listDocuments()`), expired `/chat_bans`, and closed `/chat_reports` >90 days.
10. **Turnaj Moray Tracker (`view === "moray"`) & Lucky Raft Tracker (`view === "lucky_raft"`):**
    * **Turnaj Moray (`location_204`, 18 fish):** Fishdex sub-tab with a cloud toggle (`caughtFishIds`/`shinyFishIds`) plus a local toggle (`morayCaughtIds`, `localStorage` key `fishao_moray_caught_v1`). Local Moray catches are never written to Firestore. Sync rules are in `.agents/skills/fishao/references/architecture-and-modules.md`.
    * **Lucky Raft (`location_12`, 21 fish):** Fishdex sub-tab for saving Wheel-of-Fortune unlocks (`/users/{uid}/private/settings.luckyRaftFishIds`, 20 unlockable fish). Every fish on `location_12` requires unlocking first **except fish `#75` (Barracuda / Soltýn barakuda)**, which is also in the Boat tournament (`location_201`) and never requires unlocking. Unlocks are respected across Bait Advisor (`getActiveLuckyRaftPool()`), Session Planner, Profit Calculator (`getActiveSpotPool()`), Fishdex player-level filter, Locations biting counts, Fish Detail Modal, Seasonal Calendar, and Basket.
11. **Recommended Bait & Catch-Chance Formula (`js/state.js`, `js/market.js`):**
    * Per-cast catch chance uses star rarity rates (`RATING_SPAWN_WEIGHTS`: `1★ = 58%`, `2★ = 24%`, `3★ = 6.7%`, `4★ = 1.7%`, `5★ = 0.048%`) and `rarity_factor`: `rawChance = (RATING_SPAWN_WEIGHTS[rating] * 100) * (targetRf / Math.max(1, sameRatingRfSum))`.
    * For Backyard (`location_300`), competitors are filtered against `getActiveBackyardPool()` (viewed player's or own `backyardFishIds`). For Lucky Raft (`location_12`), competitors are filtered against `getActiveLuckyRaftPool()` (`#75` + signed-in player's `luckyRaftFishIds`).
    * `compareBaitScores` ranks by exact `rawChance` descending, resolving ties first by **bait store economy** (`BAIT_ECONOMY_RANK`) and second by **lower bycatch weight** (`competitorWeight`, then `competitorCount` and `commonCount`).
    * UI displays pure percentage badges (`~X%`) and the per-star competitor breakdown (**excluding the target fish**). Keep `advisor_info_desc` in all 6 `ui_*.js` files synced with any formula changes.
12. **Feature Announcements:**
    * After completing a new user-facing feature, ask the user whether they want to add a feature announcement (if yes, use the `.agents/skills/publish-feature-announcement/SKILL.md` skill).

For detailed documentation, refer to the Antigravity Skill at `.agents/skills/fishao/SKILL.md`.
