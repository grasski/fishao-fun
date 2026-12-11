---
name: fishao
description: >-
  Comprehensive guide, data schemas, Firestore models, and code architecture for
  the FISHAO (fishao-fun) web application. Activate whenever modifying features,
  inspecting fish data, club mechanics, Fish Market prices, Active-Player Tools,
  or localization.
---

# FISHAO Application & Architecture Guide

This skill is the authoritative reference for developing and maintaining **FISHAO Tracker (`fishao-fun`)**. It eliminates the need to read large raw data files (`data/fishes.js`, `data/raw/fish.json`, `data/raw/lang_*.json`) by documenting their exact schemas, Firestore contracts, and module boundaries.

## Reference Index

Read the specific reference file for the area you are working on:

* **[references/data-schemas.md](references/data-schemas.md)** — Fish object schema (`data/fishes.js`, 615 fish), EFPT specific places, Palm Island fruit recipes, Club fish breakdown, and the 6-language modular i18n & taxonomy system (`data/i18n/`).
* **[references/firestore-and-security.md](references/firestore-and-security.md)** — All Cloud Firestore collections, strict `firestore.rules` key masking, Fish Market 4-shard summary & monthly archive rules, Private 1-on-1 Chat & Notice-and-Action moderation, Active-Player Tools access gate, and GitHub Actions automation workflows.
* **[references/architecture-and-modules.md](references/architecture-and-modules.md)** — All 19 `js/` modules, all 13 `css/` modules (including `--z-*` layering), Smart Bait Competition & Catch-Chance Advisor, Active-Player Tools (Session Planner & Profit Calculator), Guide (Money Tree, Fishing Line, Shop, Decorations & Fossils tracker), and Turnaj Moray tracker.

---

## 1. Project Overview & Technical Stack

* **Platform:** Static Single-Page Application (SPA) + PWA (`sw.js`, `site.webmanifest`) hosted on **GitHub Pages** (`https://fishao-tracker.cz/`).
* **Repository:** `https://github.com/grasski/fishao-fun` on branch `main`.
* **Runtime Stack:** Pure **Vanilla JavaScript (ES6)**, native CSS3 with custom properties, HTML5.
* **Static Build & CI Pipeline:** Raw modular files load directly in local development without any bundler step. On deployment (`.github/workflows/deploy-pages.yml`), `scripts/build_dist.py` bundles & minifies (with pinned `esbuild`) CSS/JS and hashed `en`/`pl`/`nl`/`ro`/`tr` i18n chunks into `_site/dist/`, pre-renders 6 languages + 615 fish wiki pages + `sitemap.xml`, runs `node --check` across all JS files, and runs `node --test tests/*.test.mjs`.
* **Backend Services (Firebase):**
  * **Firebase Auth:** Google Identity Popup sign-in (GDPR-free: never store email or personal Google data).
  * **Cloud Firestore:** Synchronization of Fish Market prices, Daily Herb quest, Clubs, Community Directory shards, User Profiles, Private Settings, and Private 1-on-1 Chat.
  * **Local Fallback:** Full offline capability via `localStorage` when Firebase is unreachable or user is logged out.

---

## 2. UI Layout & View Routing

The application switches views via `window.fishaoApp.switchView(viewName)` in `js/main.js` (also synced with URL `?tab=` / hash aliases):

| View Key | Top Tab | Sub-Tab Button | Main Header / Sub-Toolbar |
| :--- | :--- | :--- | :--- |
| `"all"` | `#tabAll` | `#subTabAll` | `#bannerCollection` (Blue – catch/shiny stats or guest sign-in banner) |
| `"locations"` | `#tabAll` | `#tabLocations` | `#bannerLocations` (Cyan – Locations Overview with player-level unlock badges) |
| `"calendar"` | `#tabAll` | `#tabCalendar` | `#bannerCalendar` (Orange – Seasonal Fish Calendar timeline, 47 seasonal fish) |
| `"moray"` | `#tabAll` | `#tabMoray` | `#bannerMoray` (Gold – Turnaj Moray tracker, `location_204`, 18 fish; local + cloud toggles) |
| `"lucky_raft"` | `#tabAll` | `#tabLuckyRaft` | `#bannerLuckyRaft` (Teal – Lucky Raft Wheel-of-Fortune unlocks, `location_12`, 20 unlockable fish + `#75` always unlocked) |
| `"tools_planner"` | `#tabAll` | `#subTabToolsPlanner` | Session Planner ("Co teď lovit?" – TOP 3 spots/baits for next hour; active-player gated) |
| `"market"` | `#tabMarket` | `#subTabMarket` | `#bannerMarket` (Yellow – market stats, reset timers, Sunday notice, optional bulk import) |
| `"tools_profit"` | `#tabMarket` | `#subTabToolsProfit` | Fishing Profit Calculator (expected FB value per cast; active-player gated) |
| `"club_manage"` | `#tabClubManage` | `#subTabClubManage` | Full club management dashboard (member roster, milestone roadmap, special fish unlocks) |
| `"club"` | `#tabClubManage` | `#tabClub` | `#bannerClub` (Gold – 80 club fish table, unlocked milestones, hide locked toggle) |
| `"players"` | `#tabPlayers` | — | `#bannerPlayers` (Teal – sharded player directory, friends, backyard filter, bred fish dropdown) |
| `"guide_tree"` | `#tabGuide` | `#subTabGuideTree` | `#bannerGuide` (Green – Money Tree 20 levels, calculator & FC payback ROI) |
| `"guide_line"` | `#tabGuide` | `#subTabGuideLine` | `#bannerGuide` (Gold – Fishing Line 20 levels, calculator, max length & colors) |
| `"guide_shop"` | `#tabGuide` | `#subTabGuideShop` | `#bannerGuide` (Cyan – In-game Shop catalog for baits [with per-cast price], rods, bobbers & resources) |
| `"guide_decorations"` | `#tabGuide` | `#subTabGuideDecorations` | `#bannerGuide` (Purple – Private house decorations catalog + signed-in ownership & remaining cost tracker) |
| `"guide_fossils"` | `#tabGuide` | `#subTabGuideFossils` (also `#tabFishdexFossils`) | `#bannerGuide` (Amber – Fossil collection catalog + signed-in piece ownership tracker) |

---

## 3. Core Development Guidelines for Agents

1. **Do not read whole 400KB data files:** Never use `read_file` on `data/fishes.js`, `data/raw/fish.json`, or `data/raw/lang_*.json` without `StartLine` and `EndLine` limits.
2. **Preserve Vanilla JS compatibility:** Raw modular JS/CSS must run directly in the browser without requiring a dev server compiler, while `scripts/build_dist.py` prepares `_site/dist/` for GitHub Pages.
3. **Always syntax-check & test:** Validate any edited or created JS file with `node --check "<filepath>"` and run `node --test tests/*.test.mjs`.
4. **Strict Firestore key masking:** Never write undocumented fields to Firestore without updating `firestore.rules` first. Keep `js/firestore-tx.js` app-agnostic.
5. **Multilingual integrity:** When introducing new UI labels or messages, add keys in all 6 supported languages (`cs`, `en`, `pl`, `nl`, `ro`, `tr`) across `data/i18n/ui_*.js` (no JS comments inside JSON-parsed dictionaries, as `build_dist.py` parses them). Regenerate `data/i18n/fish_names.js` / `taxonomies.js` via `python scripts/build_i18n.py` when `data/raw/lang_*.json` changes.
6. **Enforce Fish Market rules:** Closed on Sundays (`getUTCDay() === 0`), per-day `(fishId, date, price)` dedupe, atomic dual-writes (`prices_summary_0..3` + `fishao_market_daily/{YYYY-MM}`) via `js/firestore-tx.js`, and `normalizePriceEntries()` on all display paths.
