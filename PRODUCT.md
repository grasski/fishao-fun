# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Active players of the browser/mobile fishing game **FISHAO** (primary communities in Czech, English, Polish, Dutch, Romanian, and Turkish). They use FISHAO Tracker alongside the live game on desktop and mobile to decide where and what to fish next, track caught/shiny species, check daily Fish Market prices, coordinate club unlocks, browse backyard ponds, and look up game progression (Money Tree, Fishing Line, Shop, Decorations, Fossils).

## Product Purpose

Provide a fast, accurate, community-driven encyclopedia and live fishing workbench for all 615 FISHAO fish species — combining real-time catch windows, Sibiri thaw timers, Smart Bait catch-chance math, daily Herb and Ben status, Fish Market buyback history, personal collection/backyard/Lucky Raft tracking, clubs, player directory, and private 1-on-1 player chat.

## Positioning

A zero-bloat, multilingual, GDPR-free fan utility hosted statically on GitHub Pages that replaces scattered wikis and spreadsheets with live UTC/local catchability, mathematically modeled bait competition odds, automated daily market/Herb sync, and instant cross-filtering across a player's real unlocked locations, club milestones, fossils, and backyard pond.

## Operating Context

- **Co-pilot usage:** Often kept open next to the live game (desktop widescreen or mobile phone), frequently glanced at for what is biting right now, Sibiri thaw windows, daily Herb/Ben status, and optimal bait/spot choices.
- **Multilingual:** 6 full UI + fish-name + taxonomy languages (`cs` default, `en`, `pl`, `nl`, `ro`, `tr`) with full Latin-Extended diacritics.
- **Offline & quota sensitive:** PWA with Service Worker (`sw.js`), `localStorage` offline fallback, and strict Firestore read/write economy (single-session modular SPA to avoid re-attaching `onSnapshot` listeners across views).

## Capabilities and Constraints

- **Stack constraints:** Vanilla ES6 JS and modular CSS loading natively in local dev without a bundler; GitHub Pages production bundle built via `scripts/build_dist.py` (with `esbuild`, pre-rendered 6-language pages, and 615 static fish wiki pages).
- **Testing & CI:** Every JS edit must pass `node --check` and `node --test tests/core.test.mjs` (including 6-language i18n key/placeholder parity).
- **Privacy & security:** Google Auth popup only (no email or personal Google data stored in Firestore), strict key-masked `firestore.rules`, Fish Market strictly closed on Sundays (UTC), plain-text double-opt-in chat.
- **Preserved table layout:** Existing fish table columns and horizontal mobile table scroll must be preserved for player muscle memory and PNG table snapshot compatibility.
- **Profile UX (#12):** Profile modal selections (country flag, preset avatar, backyard fish) should auto-save immediately without requiring a separate Save button click.

## Brand Commitments

- **Name:** FISHAO Tracker (`fishao-tracker.cz`) — unofficial community fan project.
- **Game-native assets to preserve:** WebP fish artwork (`/images/fish_*.webp`), bait icons (`/images/bait_*.webp`), Herb (`/images/herb.svg`), Ben (`/images/ben.webp`), and real country flags (`flagcdn.com`).

## Product Principles

1. **Data above chrome:** Minimize vertical chrome above the fish table so players scan live species, odds, and prices immediately.
2. **One glance for live game state:** Keep daily Herb, Ben FC status, Sibiri hourly thaw countdown, and game clock (Local/UTC) immediately visible.
3. **Calm precision over visual noise:** Reserve color for meaningful game states (caught, shiny, biting now, thawed/frozen, closed/locked), never decorative rainbows or glowing boxes.
4. **Progressive disclosure for power filters:** Keep the core fishing workflow (`Search`, `Location/Area`, combined `My Locations / Unlocked`, `Sort`, `More Filters`) on one crisp row while keeping every advanced filter 1 click away.
5. **Respect Firestore quotas & player flow:** Modular SPA with clean URLs so view switches stay instant without re-subscribing real-time listeners.

## Accessibility & Inclusion

- Minimum WCAG AA contrast (`>= 4.5:1` for body/interactive text, `>= 3:1` for large text).
- Functional UI text floor `>= 11px` (prefer `12px–14px` for labels, badges, metadata, and table controls).
- Full keyboard navigation, visible focus rings (`:focus-visible`), `skip-to-main`, and `aria-*` semantics.
