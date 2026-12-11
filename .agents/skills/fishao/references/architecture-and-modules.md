# FISHAO Code Architecture, Modules & Feature Mechanics

---

## 1. Modular JavaScript Architecture (`js/` – 19 modules)

Raw ES6 files load directly in local dev (`index.html`) without a bundler and are concatenated/minified by `scripts/build_dist.py` for production:

1. `js/state.js` — Global state, derived `clubFishes`, fish & location helpers (`getFishWater`, `getFishParentLocationLabels`, `getFishAreaLabels`, `getFishAreasForLocation`, `getFishLocationLabels`), Smart Bait Advisor engine (`RATING_SPAWN_WEIGHTS`, `BAIT_ECONOMY_RANK`, `getActiveBackyardPool`, `computeFishBaitRecommendations`, `compareBaitScores`), date/string utilities (`getTodayISO`, `getYesterdayISO`, `isDateSunday`, `normStr`, `escapeHtml`), `t()`, toast (`showToast`), and confirm modal (`showConfirmModal`).
2. `js/firestore-tx.js` — App-agnostic Firestore transaction helpers exposed as `window.FISHAO_FS_TX` (`loadFirestoreModule`, `readModifyWrite`, `setDocument`, `runTx`, `commitBatch`). Keep free of collection/field names.
3. `js/table.js` — Fish table rendering (`renderTableHead`, `renderTableBody`), UTC-to-local time formatting (`formatCatchTime`, `isFishActiveNow`), rating/fruit/price badges, caught/shiny 3-state cycle (`not caught → caught → caught shiny → not caught` via `setFishCatchState`, `toggleCaughtFish`, `cycleCaughtState`, `updateCaughtStats`), and Moray dual-toggle cell (`renderMorayCaughtCell`).
4. `js/basket.js` — Fish Basket ("Plán lovu") modal, quick-pick table mode, and private Firestore sync (`/users/{uid}/private/settings.basketFishIds`).
5. `js/snapshot-utils.js` — Shared canvas drawing and PNG export/clipboard utilities (`window.FISHAO_SNAPSHOT_UTILS`) used by `js/table-snapshot.js` and `js/guide.js`.
6. `js/table-snapshot.js` — Localized PNG snapshot generator for the current filtered fish table (`#tableSnapshotFab`).
7. `js/clubs.js` — Real-time club sync (`bindClubListener`), deterministic member roster (`renderClubMembers`), club search/create/join/leave, club points, milestone roadmap (`renderClubMilestones`), and FC/Monster special fish unlocks.
8. `js/market.js` — 4-shard price summary expansion, Sunday detection, `normalizePriceEntries()`, price lookups (`getLatestPrice`, `getMaxPrice`), transactional add/delete (`submitNewPrice`, `deletePriceEntry`), fish detail modal (`openPriceModal`, `renderModalBaitAdvisor`, `renderModalHistory`, `computePriceStats`, `renderModalPriceScale`), bulk import (`processBulkImport`), and JSON export.
9. `js/filters.js` — Multi-criteria fish filtering (`applyFilters`, `resetFilters`), parent-location & specific-area dropdowns (`onLocationFilterChange`, `updateAreaFilterOptions`), player-level location toggle (`getLocationsForPlayerLevel`), backyard location scoping, size range mission filters, collection filters (`all`/`caught`/`missing`/`missing_shiny`), Market "missing price" toggle (`toggleNeedsPrice`), and `chance_desc`/`chance_asc` sorting (`#btnBestChance`).
10. `js/auth.js` — Firebase Google Auth (`signIn`, `signOut`), GDPR-compliant profile & private settings sync (`loadUserProfile`, `saveProfile`, `savePrivateUserSettings`), `manualImportEnabled` config watcher, `deleteAccount` (+ chat cleanup), and admin profile controls.
11. `js/players.js` — 4-shard community directory (`/players_directory/shard_0..3`), friends (`friendUids`), backyard fish breeding (`backyardFishIds`, 83 species), universal player modal (`openPlayerModal`), and targeted reverse backyard lookups (`renderModalBackyardOwners`).
12. `js/chat.js` — Private 1-on-1 plain-text chat (`initChatSync`, `openChatModal`, `openChatWithPlayer`, `submitChatRequest`, `sendChatMessage`), sidebar player search, block/unblock (`preBlockStatus`), deleted-peer dismissal, Notice & Action abuse reporting, and admin moderation views.
13. `js/locations.js` — Locations Overview dashboard, `LOCATION_UNLOCK_INFO` (`free`, `home`, `level`, `fish`, `fc`, `club`, `backyard`), unlock badges, and `getLocationsForPlayerLevel`.
14. `js/calendar.js` — Seasonal Fish Calendar timeline and status filters (47 seasonal fish).
15. `js/guide.js` — Guide views (`renderGuideView`): Money Tree (20 levels, From→To calculator, FC payback ROI), Fishing Line (20 levels, max length & color chips), In-game Shop catalog (baits with per-cast price, rods, bobbers, resources), Private House Decorations & Fossil Collection catalogs with signed-in ownership tracking (`ownedDecorationIds`, `ownedFossilPieces`) and remaining cost totals.
16. `js/reminders.js` — Custom game event reminders persisted to `/users/{uid}/private/settings.reminders` with `localStorage` fallback.
17. `js/herb.js` — Daily Herb quest display & popup synced from `/fishao_market/herb_daily`.
18. `js/tools.js` — Active-Player Tools: access gate (`evaluateToolsAccess`, `syncToolsAccessFromProfile`, `recordToolsDailyActivity`, `maybePersistToolsUnlock`), Session Planner ("Co teď lovit?" — TOP 3 spots/baits for next hour), and Fishing Profit Calculator (expected FB/cast across spots & baits).
19. `js/main.js` — Live clock & timezone switching, language/flag switcher, release notice, view & URL routing (`switchView`), static DOM translation (`updateStaticTranslations`), `z-index`-aware modal focus trap (`getTopActiveModal`), Moray local tracker helpers (`toggleMorayCaughtFish`, `resetMorayCaught`, `setMorayFilter`), `window.fishaoApp` exports, and app boot.

---

## 2. Modular Stylesheets (`css/` – 13 modules)

`style.css` acts as the master `@import` bundle for backward compatibility. All action bar controls follow a unified 32px height standard (`.pill-btn`, `.toggle-pill`, `.btn-subtle-link`, `.sign-in-btn.sm`).

1. `css/base.css` — `:root` color tokens, centralized `--z-*` scale (`--z-dropdown: 200`, `--z-banner: 900`, `--z-fab: 949`, `--z-heavy-banner: 980`, `--z-modal: 1000`, `--z-modal-2: 1050`, `--z-modal-3: 1100`, `--z-modal-4: 1200`, `--z-confirm: 10000`, `--z-toast: 10002`), resets, typography, container layout.
2. `css/header.css` — Header bar, logo, clock widget, timezone/language/flag switchers, auth pill.
3. `css/nav.css` — Main navigation bar tabs, sub-navigation bars, and view action bars.
4. `css/filters.css` — Search box, filter card grid, size range inputs, toggle pills.
5. `css/table.css` — Table layout, sticky headers, fish images, rating/fruit badges, price cells, caught/shiny/Moray buttons.
6. `css/clubs.css` — Active club header bar, milestone roadmap, member roster cards, special fish cards.
7. `css/players.css` — Community player directory cards, friends, backyard chips.
8. `css/modals.css` — Modal overlay `z-index` layering (via `--z-modal*` tokens), fish detail hero, price forms, bulk modal, profile/player modals, toasts.
9. `css/chat.css` — Header chat badge, 2-pane chat dialog, sidebar player search, message bubbles, safety banner, admin report/ban cards.
10. `css/locations-calendar.css` — Locations Overview cards and Seasonal Fish Calendar timeline/grid.
11. `css/guide.css` — Money Tree / Fishing Line calculator cards, Shop catalog, Decorations & Fossils ownership tracker UI.
12. `css/tools.css` — Active-Player Tools gate checklist, Session Planner TOP 3 cards, and Profit Calculator table/detail styles.
13. `css/responsive.css` — Unified media queries (`<=900px`, `<=768px`, `<=640px`, `<=420px`).

---

## 3. Key Feature Mechanics

### Smart Bait Competition & Catch-Chance Advisor (`js/state.js`, `js/filters.js`, `js/market.js`)
* **Formula:** Uses star rarity spawn rates (`RATING_SPAWN_WEIGHTS`: `1★ = 58%`, `2★ = 24%`, `3★ = 6.7%`, `4★ = 1.7%`, `5★ = 0.048%`) and `rarity_factor`:
  `rawChance = (RATING_SPAWN_WEIGHTS[rating] * 100) * (targetRf / Math.max(1, sameRatingRfSum))`
* **Spot Pool, Backyard Pond & Lucky Raft:** `isFishInSpot(fish, locKey, placeKey)` includes general location fish (`places` empty) as competitors inside sub-areas of the same location while keeping sub-area exclusives out of shore-only (`placeKey === null`) pools. For `location_300` (Backyard), `computeFishBaitRecommendations` filters competitors against `getActiveBackyardPool()` (either the viewed player's `activePlayerBackyardFilter.fishIds` or the signed-in user's `backyardFishIds`). For `location_12` (Lucky Raft), signed-in players' competitors are filtered against `getActiveLuckyRaftPool()` (`#75` + `luckyRaftFishIds`).
* **Star Breakdown:** `starCounts` (`{ 1..5 }`) counts **competitors only (excluding the target fish)**, matching the UI breakdown and `advisor_info_desc` across all 6 `ui_*.js` files.
* **Ranking & Tie-Breaking:** `compareBaitScores(a, b)` sorts by exact `rawChance` descending, resolving ties first by **bait store economy** (`BAIT_ECONOMY_RANK`: free `hook`/`dough` > `vegetal` > `lures` > `insects` > unlimited Pirate Cave lures > `meat` > `fish` > `shark`/`prehistoric` > craft baits) and second by **lower bycatch weight** (`competitorWeight`, then `competitorCount` and `commonCount`).
* **UI:** Table displays sorted bait chips (`.bait-best`), `+N` competitors, and `~X%` chance badges; `#sortBy` supports `chance_desc`/`chance_asc` plus quick toggle `#btnBestChance`. Fish detail modal renders per-spot rankings (`renderModalBaitAdvisor`) with `now`/`overlap` time toggle and spot jump (`filterTableByBaitSpot`).

### Active-Player Tools (`js/tools.js`, `css/tools.css`)
* **Access Gate (`evaluateToolsAccess`):** Unlocked for admins (`role === 'admin'`), users with manual admin grant (`/users/{uid}.toolsAccess === true`), users with persisted `toolsUnlockedAt`, or automatically when a signed-in player meets all 5 criteria:
  1. Custom nickname (not default `* #0000`)
  2. Player level set (`1..999`)
  3. Preferred language/country set (`preferredLang`)
  4. Collection progress: `>= 40` caught fish **OR** `>= 2` backyard fish
  5. Activity: `>= 5` distinct UTC active days within the last 14 days (`activeDays`)
* Once auto-criteria are met, `toolsUnlockedAt` is persisted permanently to `/users/{uid}/private/settings` (verified server-side by `meetsToolsAutoCriteria()` in `firestore.rules`).
* **Session Planner (`view === "tools_planner"`):** Evaluates active spots/baits for the next hour in `missing` / `shiny` / `both` modes and recommends the TOP 3 spots.
* **Fishing Profit Calculator (`view === "tools_profit"`):** Ranks spot + bait combinations by expected FB value per cast using today's or 14-day median market prices (with optional FC locations / FC baits toggles).

### Turnaj Moray & Lucky Raft Trackers (`view === "moray"`, `view === "lucky_raft"`)
* **Turnaj Moray (`?tab=moray`):** Reuses `#filterCard` and `#sectionFishTable`, restricted to the 18 `location_204` fish. Each row has a cloud toggle (`caughtFishIds`/`shinyFishIds`, Firestore) and a local toggle (`morayCaughtIds`, `localStorage` key `fishao_moray_caught_v1`, never written to Firestore). Local `off → on` marks cloud `caught` if not caught yet (when signed in); cloud `none → caught` or `caught → shiny` (while in Moray view) marks local `on`; all other transitions leave the other toggle untouched.
* **Lucky Raft (`?tab=lucky_raft`):** Reuses `#filterCard` and `#sectionFishTable`, restricted to the 21 `location_12` fish. Stores Wheel-of-Fortune unlocks in `/users/{uid}/private/settings.luckyRaftFishIds` (20 unlockable fish; `#75` Barracuda is always unlocked because it is also in `location_201` Boat tournament). Catching a Lucky Raft fish auto-unlocks it; unlocks are respected across Bait Advisor, Session Planner, Profit Calculator, Locations, Calendar, Basket, and Fishdex player-level filter.
