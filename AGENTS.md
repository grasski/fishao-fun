# FISHAO Development Guidelines for Agents

Welcome! This is the official developer and agent guide for the **FISHAO (fishao-fun)** application.

## Key Architecture & Data Rules
1. **Never read raw 400KB data files in full:**
   * Do NOT read `data/raw/lang_cz.json`, `data/raw/lang_en.json`, `data/raw/lang_pl.json`, `data/fishes.js`, or `data/raw/fish.json` from beginning to end.
   * Full data schemas, object shapes, and Firestore collections are documented in [.agents/skills/fishao/SKILL.md](.agents/skills/fishao/SKILL.md).
2. **Vanilla JavaScript & GitHub Pages Build:**
   * Files load natively by the browser in local dev without a required local bundler, while `.github/workflows/deploy-pages.yml` builds `_site/` via `scripts/build_dist.py` (CSS/JS concatenation, optional `esbuild` minification, and hashed `dist/app.*.min.css`, `dist/app.*.min.js`, and one `dist/ui_<lang>.*.min.js` bundle per supported language: `en`, `pl`, `nl`, `ro`, `tr`).
   * Always verify modified or created JavaScript files with `node --check "<filepath>"` (also enforced in CI).
3. **Firebase & Firestore Security Rules (`firestore.rules`):**
   * Firestore rules enforce strict key masking (`hasOnly` / `affectedKeys().hasOnly`). Never write undocumented fields to Firestore.
   * `/users/{userId}` is public community profile data (readable by signed-in users, writable only by owner or admin). Allowed public keys: `displayName`, `role`, `badges` (admin-only, max 20), `clubId`, `clubName`, `caughtFishIds`, `shinyFishIds`, `backyardFishIds`, `playerLevel` (`1..999`), `createdAt`, `avatarUrl` (strictly `https://` URLs or emoji presets; `http:`, `javascript:`, `data:`, newlines and HTML metacharacters are rejected), `preferredLang` (optional; one of `cs`, `en`, `pl`, `nl`, `ro`, `tr` or any ISO alpha-2 country code `^[A-Z]{2}$`; opt-in, rendered as a country flag next to the nickname).
   * `shinyFishIds` tracks shiny ("zářivá") variants of caught fish and must always be a subset of `caughtFishIds` (a shiny implies caught). The table circle toggle cycles `not caught → caught → caught shiny → not caught`; the fish detail modal keeps binary "Mark as caught" plus a separate "Mark as shiny" button that only moves between `shiny` and `caught`.
   * `/users/{userId}/private/settings` is owner/admin-only private data (`friendUids`, `reminders`, `basketFishIds`, `treeLevel`, `lineLevel`, `lastLogin`, `updatedAt`). Never write private fields to `/users/{userId}`.
   * `/players_directory/shard_0..3` stores the 4-shard community directory (4 reads total instead of full `/users` scans); client self-syncs own entry matched against `/users/{uid}` in `firestore.rules`.
   * Never store user emails or personal Google data in Firestore (GDPR-free: only store nickname and avatar).
   * Always wrap Firestore operations in `try...catch` and maintain `localStorage` fallback.
4. **Fish Market Rules (Daily Archiving & Summary Model):**
   * The Fish Market is **strictly closed on Sundays** (`getUTCDay() === 0`, UTC server time).
   * Automated daily sync (`.github/workflows/sync-market-prices.yml` + `scripts/sync-market-prices.mjs`) is triggered primarily by an external **cron-job.org** job at **00:02 UTC** via `workflow_dispatch`, with GitHub Actions `schedule` (`00:05 UTC`) acting as a backup; `/fishao_market/sync_status` ensures idempotency so the day only syncs once.
   * No prices can be entered or imported for Sunday dates. On Sundays, price forms keep the Sunday date pre-filled (`getTodayISO()`) so the Sunday closed warning banner and disabled submit button are displayed immediately.
   * Prices are **variable per player and recorded daily**. On a single date, each distinct `(fishId, date, price)` pair is stored at most once; repeating the same price across different dates is allowed and increments its occurrence count.
   * Storage uses 4 sharded compact summary documents `/fishao_market/prices_summary_0..3` (`{ prices: { [fid]: { p: "price:YYMMDD[:count]|...", td, t } }, lastUpdated }`) for fast initial load, paired with monthly archives `/fishao_market_daily/{YYYY-MM}` (`{ days: { [dateISO]: { [fid]: num | [nums] } }, lastUpdated }`) loaded on demand. Estimated market price ranges live in `data/estimated_prices.js`.
   * All price add/delete/bulk writes go through the Firestore transaction helpers in `js/firestore-tx.js` (`window.FISHAO_FS_TX.runTx` / `readModifyWrite` / `commitBatch`). Non-admin manual writes (when `manualImportEnabled === true`) are strictly additive-only and locked to today's UTC date (closed on Sundays) in both client code and `firestore.rules`.
   * Never present a single "today's price" anywhere. Use `normalizePriceEntries()` from `js/market.js` for every display path (table range, modal min/max, counts, occurrence badges).
   * **Manual Price Entry & Bulk Import Feature Flag (`/fishao_market/config`):** Because prices are synced daily automatically, manual price entry (`#priceAddFormBox`, `#priceAddLoginNotice` in the fish detail modal) and bulk import (`#marketImportActionBarRight`, `#marketFloatingImportBtn`) are hidden by default (`manualImportEnabled: false`) and summary shards load via `localStorage` TTL + `/fishao_market/sync_status` rather than permanent `onSnapshot` listeners. When `manualImportEnabled === true`, `js/auth.js` attaches `onSnapshot` on `/fishao_market/prices_summary_0..3`. Admins can toggle this flag from the Profile modal (`#profileAdminSection` -> `toggleManualImportFlag()`) or directly in Firebase Console.
   * **Per-day cleanup (`scripts/delete-market-day.mjs` + `.github/workflows/delete-market-day.yml`):** Manual-only workflow that clears every price recorded for a single date (`--date=YYYY-MM-DD`, defaults to today UTC). It deletes `fishao_market_daily/{YYYY-MM}.days[date]` and, in the same transaction, decrements/removes the matching `prices_summary_0..3` buckets, recomputing each affected `l` from the remaining monthly archives (same semantics as `deletePriceEntry` in `js/market.js`). It never writes without `--yes` (`--dry-run` previews), resets `/fishao_market/sync_status` when the cleared date was the last synced day (unless `--keep-sync-status`), and can emit a JSON backup of the removed data (`--backup-out=FILE`).
5. **Multilingual Localization & Modular i18n (`data/i18n/`):**
   * Supported languages: Czech (`cs`, default), English (`en`), Polish (`pl`), Dutch (`nl`), Romanian (`ro`), and Turkish (`tr`).
   * Fallback chain is configured per language in `data/i18n.js` (`LANGUAGES` registry): `pl -> en -> cs`, `en -> cs`, and `nl`/`ro`/`tr -> en -> cs`. Missing translations automatically fall back through that chain.
   * Dictionaries are separated into modular files:
     - `data/i18n/ui_cs.js`: Czech UI strings (`FISHAO_I18N_UI_CS`).
     - `data/i18n/ui_en.js`: English UI strings (`FISHAO_I18N_UI_EN`).
     - `data/i18n/ui_pl.js`: Polish UI strings (`FISHAO_I18N_UI_PL`).
     - `data/i18n/ui_nl.js`: Dutch UI strings (`FISHAO_I18N_UI_NL`).
     - `data/i18n/ui_ro.js`: Romanian UI strings (`FISHAO_I18N_UI_RO`).
     - `data/i18n/ui_tr.js`: Turkish UI strings (`FISHAO_I18N_UI_TR`).
     - `data/i18n/taxonomies.js`: Baits, waters, locations, timezone city, and Palm Island fruit translations (`FISHAO_I18N_TAXONOMIES`).
     - `data/i18n/fish_names.js`: 615 fish translations (`FISHAO_I18N_FISH_NAMES`), auto-generated from all 6 `data/raw/lang_*.json` files by `scripts/build_i18n.py`.
     - `data/i18n.js`: Core engine, `LANGUAGES` registry, `Intl.PluralRules` support, and helpers (`t()`, `getFishName()`, `getAltFishName()`, `getLocationName()`, `getBaitName()`, `getWaterName()`, `getCityName()`, `getFruitName()`, `formatDayMonth()`, `formatDate()`, `norm()`).
   * Add all new text keys to `ui_cs.js`, `ui_en.js`, `ui_pl.js`, `ui_nl.js`, `ui_ro.js`, and `ui_tr.js`.
   * Use HTML attributes `data-i18n`, `data-i18n-placeholder`, `data-i18n-title`, and `data-i18n-aria-label` for static elements.
6. **Modular Stylesheets (`css/`):**
   * Styles are organized into modular files under `css/`:
     - `css/base.css`: Root variables (`:root`), resets, body, typography, layout container.
     - `css/header.css`: Header, logo, live time widget, timezone/language toggles, auth panel.
     - `css/nav.css`: Main navigation bar tabs and compact view action bars / sub-toolbars.
     - `css/filters.css`: Search box, filter card, size inputs, toggle pills.
     - `css/table.css`: Table styling, fish images, badges, price cells, caught buttons, counter bar.
     - `css/clubs.css`: Club dashboard, active club bar, milestone roadmap, roster cards, special fish cards.
     - `css/players.css`: Community player directory, player cards, and backyard bred fish styles.
     - `css/modals.css`: Modals layout, fish detail hero, price forms, bulk modal, profile/player modals, toasts.
     - `css/chat.css`: Private 1-on-1 player chat modal, sidebar player search, thread view, safety notice, admin moderation cards, and modal `z-index` stacking.
     - `css/responsive.css`: Unified media queries (<=900px, <=768px, <=640px, <=420px).
   * `style.css` acts as the master `@import` bundle for backward compatibility.
   * All action bar controls maintain a unified 32px height standard (`.pill-btn`, `.toggle-pill`, `.btn-subtle-link`, `.sign-in-btn.sm`).

7. **Modular JavaScript Architecture (`js/`):**
   * Code is organized into cohesive modules under `js/`: `state.js`, `firestore-tx.js`, `table.js`, `basket.js`, `snapshot-utils.js`, `table-snapshot.js`, `clubs.js`, `market.js`, `filters.js`, `auth.js`, `players.js`, `chat.js`, `locations.js`, `calendar.js`, `guide.js`, `reminders.js`, `herb.js`, and `main.js`.
   * `js/firestore-tx.js`: Generic Firestore transaction helpers (`window.FISHAO_FS_TX.loadFirestoreModule`, `readModifyWrite`, `setDocument`, `runTx`, `commitBatch`). Keep it free of app-specific collections, documents, and field names.
   * `js/snapshot-utils.js`: Shared canvas drawing and PNG export/clipboard utilities (`window.FISHAO_SNAPSHOT_UTILS`) used by `js/table-snapshot.js` and `js/guide.js`.
   * `js/basket.js`: Fish Basket ("Plán lovu") modal, quick-pick table mode, and cloud sync in `/users/{uid}/private/settings.basketFishIds`.
   * `js/herb.js`: Daily Herb quest display synced from `/fishao_market/herb_daily` (`.github/workflows/sync-herb.yml` + `scripts/sync-herb.mjs`).
   * `js/players.js`: Community player list (`/players_directory/shard_0..3`), friends management (`friendUids`), backyard fish breeding (`backyardFishIds`, strictly the 83 backyard species), universal player modal, reverse fish-to-player lookups.
   * `js/chat.js`: Private 1-on-1 plain-text player chat, double opt-in contact requests, sidebar player search, block/unblock state restoration, deleted-account handling, Notice & Action abuse reporting (up to 6 server-verified evidence messages), and admin moderation panel.
   * `js/reminders.js`: Game event reminders persisted to `/users/{uid}/private/settings` with `localStorage` fallback.
   * Public browser handlers are exposed on `window.fishaoApp` in `js/main.js`. Unit tests live in `tests/core.test.mjs` (`node --test tests/*.test.mjs`).

8. **Backyard Fish Breeding ("Za domem") & Community Directory:**
   * Logged-in players can specify which fish they breed in their backyard pond (`backyardFishIds`). Strictly limited to the 83 species that have location `Za domem` in the game.
   * The community tab allows browsing all registered players, their catch progress, club affiliation, and bred fish.
   * In the fish detail modal, players can see who currently has that fish bred ("Kdo má tuto rybu za domem").
* **Backyard owners lookup must never trigger a full `/users` scan.** `renderModalBackyardOwners` (js/players.js) uses a targeted `where("backyardFishIds", "array-contains", fishId)` query with a 15-minute per-fish cache (`_backyardOwnersCache`) when the in-memory player directory is empty. Do not reintroduce `loadAllPlayers(false)` on the fish-modal path.
   * Friends system (`friendUids`): players can add friends (⭐), filter exclusively by friends, and have friends pinned at the top of the community list and reverse lookups.

9. **Private 1-on-1 Player Chat & Moderation (`js/chat.js`, `css/chat.css`, `scripts/cleanup-chat.mjs`):**
   * **Double Opt-In & Deterministic Pair IDs:** Players cannot send free text without mutual approval. Requests use deterministic document IDs `/chats/{minUid_maxUid}` and only carry a structured `reason` (`meetup`, `backyard`, `club`, `trading`, `discord`, `general`).
   * **Strict Plain-Text Security:** Messages (`/chats/{pairId}/messages/{msgId}`) are immutable (`allow update, delete: if false`), limited to 1–300 characters of plain text, and checked both client-side and server-side in `firestore.rules` against `<`/`>`, URLs/schemes, link shorteners, and bare domains, with a 2-second per-sender cooldown enforced atomically via `window.FISHAO_FS_TX.commitBatch` + `getAfter()`.
   * **Privacy & Notice and Action:** `/chats` and `/messages` are readable strictly by the two participants (not even admins can read regular chats). Reporting abuse creates `/chat_reports/{reporterUid}_{reportedUid}` with up to 6 evidence messages (`evidenceMessages`), each verified in `firestore.rules` against `/chats/{chatId}/messages/{ev.id}` so messages cannot be fabricated. At most 1 `open` report per `(reporterUid, reportedUid)` pair is permitted until an admin marks it `resolved` or `dismissed`.
   * **Block, Unblock & Deleted Profiles:** Blocking stores `preBlockStatus`; unblocking restores a previously `accepted` chat (or any chat with `lastMessageAt != null`) back to `accepted` without orphaning `/messages`, while unblocking a never-accepted request deletes the record. Deleted accounts anonymize `participantInfo[uid]` with `deleted: true`; surviving peers cannot message deleted accounts and remove `accepted` threads via `hiddenBy`.
   * **Daily GitHub Actions Cleanup (`.github/workflows/cleanup-chat.yml` + `scripts/cleanup-chat.mjs`):** Runs daily on **GitHub Actions** at `03:15 UTC` using `FIREBASE_SERVICE_ACCOUNT` to delete expired messages (>14 days, keeping `accepted` threads active), expired `pending` requests (>14 days), orphaned chats of deleted accounts (via `listDocuments()`), expired temporary `/chat_bans`, and closed `/chat_reports` (>90 days) on the free Firebase Spark tier.

10. **Turnaj Moray Tracker (`view === "moray"`):** Fishdex sub-tab for the 18 `location_204` fish with a cloud toggle (`caughtFishIds`/`shinyFishIds`) plus a local toggle (`morayCaughtIds`, `localStorage` key `fishao_moray_caught_v1`). Local Moray catches are never written to Firestore. Sync rules are in the skill file.

11. **Recommended Bait & Catch-Chance Formula (`js/state.js`, `js/market.js`):**
    * Per-cast catch chance uses star rarity rates (`RATING_SPAWN_WEIGHTS`: `1★ = 58%`, `2★ = 24%`, `3★ = 6.7%`, `4★ = 1.7%`, `5★ = 0.048%`) and `rarity_factor`: `rawChance = (RATING_SPAWN_WEIGHTS[rating] * 100) * (targetRf / Math.max(1, sameRatingRfSum))`.
    * `compareBaitScores` ranks by exact `rawChance` descending, resolving ties first by **bait store economy** (`BAIT_ECONOMY_RANK`: free `hook`/`dough` > `vegetal` > `lures` > `insects` > unlimited Pirate Cave lures > `meat` > `fish` > `shark`/`prehistoric` > craft baits) and second by **lower bycatch weight** (`competitorWeight`, then `competitorCount`).
    * UI displays pure percentage badges (`~X%`) and the full per-star breakdown (including target fish). Keep `advisor_info_desc` in all 6 `ui_*.js` files synced with any formula changes.

For detailed documentation, refer to the Antigravity Skill at `.agents/skills/fishao/SKILL.md`.
