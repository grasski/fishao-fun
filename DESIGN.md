# Design System — FISHAO Tracker (Maritime Dark Atlas)

## Aesthetic Direction & Mode

- **Surface mode:** **Operate** — high-scanability fishing encyclopedia, price workbench, and live game tracker.
- **World:** **Calm Dark Maritime Atlas** — deep oceanic slate-ink grounds, hairline chart borders, flat stepped elevation, disciplined single primary accent, crisp technical typography with tabular numerals, and clean geometric SVG UI icons.
- **Anti-AI-Slop Rules (enforced mechanically via `impeccable detect`):**
  - No neon glow shadows (`box-shadow: 0 0 ...` or colored halos on dark surfaces) and no glowing `text-shadow`.
  - No gradient text (`background-clip: text`) or decorative radial/rainbow gradients.
  - No thick one-sided accent stripes (`border-left: 3px/4px` or `border-top: 3px/4px` on rounded boxes or rows).
  - No nested card stacks — use full-bleed sticky bars with hairline dividers, flat sub-navigation, and single-surface containers.
  - No UI emojis for navigation, buttons, or structural labels — use unified inline SVG icons (`1.75px` stroke, `currentColor`); preserve native WebP fish/bait/Herb/Ben art and country flags.
  - Functional UI text `>= 11px` everywhere; WCAG AA `>= 4.5:1` contrast on every text/button pair.

## Color System (AB1 – Deep Slate Maritime & Ocean Cobalt)

### Surfaces (Balanced Oceanic Slate)
- `--bg-void`: `#0b1017` — Top live utility strip, table header ground, deepest inset
- `--bg`: `#0f151f` — Page canvas ground
- `--surface`: `#151d2a` — Primary header bar, filter bar, table surface, cards
- `--surface-subnav`: `#121925` — Sticky Tier 3 sub-section rail
- `--surface-raised`: `#1d2738` — Popovers, dropdown menus, elevated panels, modals
- `--surface-hover`: `#253146` — Interactive hover fill
- `--surface-input`: `#0c111a` — Form inputs, selects

### Borders (Crisp Neutral Hairlines)
- `--border-subtle`: `rgba(255, 255, 255, 0.07)` — Row dividers, inner splits
- `--border`: `rgba(255, 255, 255, 0.11)` — Structural hairlines, inputs, panels
- `--border-strong`: `rgba(255, 255, 255, 0.21)` — Hover borders, active splits

### Typography Ink
- `--text-main`: `#eef1f5` — Primary headings, fish names, key numbers
- `--text-secondary`: `#b6c0ce` — Body copy, table values, secondary labels
- `--text-muted`: `#828e9e` — Metadata, hints, placeholders (>= 5.2:1 on `#0f151f`)

### Primary Accent (Ocean Cobalt – harmonized with original `/favicon.svg`)
- `--accent-rgb`: `69, 160, 240`
- `--accent`: `#45a0f0` — Active rail indicator, focus rings, key numeric highlights
- `--accent-bright`: `#80c2fa` — High-contrast text on dark accent tints
- `--accent-solid`: `#166ab8` — Solid primary fill buttons (paired with `#ffffff` ink, `5.5:1` WCAG AA contrast)
- `--accent-solid-hover`: `#1c78cc` — Solid button hover fill
- `--accent-soft`: `rgba(var(--accent-rgb), 0.14)` — Tinted active surfaces
- `--accent-border`: `rgba(var(--accent-rgb), 0.38)` — Active tinted borders

### Semantic Data & Game State Colors (Strictly Data Only)
- **Caught / Biting Now / Thawed / Ben Yes:** `--state-ok`: `#48bb8a` (`--state-ok-text`: `#7fe0b6`, `--state-ok-bg`: `rgba(72, 187, 138, 0.13)`, `--state-ok-border`: `rgba(72, 187, 138, 0.34)`)
- **Shiny / Stars / Herb / Club Milestones:** `--state-gold`: `#d8a852` (`--state-gold-text`: `#ecc77c`, `--state-gold-bg`: `rgba(216, 168, 82, 0.13)`, `--state-gold-border`: `rgba(216, 168, 82, 0.34)`)
- **Frozen / Info / Water:** `--state-info`: `#5ba8dc` (`--state-info-text`: `#92cbf0`, `--state-info-bg`: `rgba(91, 168, 220, 0.13)`, `--state-info-border`: `rgba(91, 168, 220, 0.34)`)
- **Closed / Locked / Error / Ben No:** `--state-danger`: `#e06c75` (`--state-danger-text`: `#f2a3a9`, `--state-danger-bg`: `rgba(224, 108, 117, 0.13)`, `--state-danger-border`: `rgba(224, 108, 117, 0.34)`)

## Typography

- **UI & Tables:** `"IBM Plex Sans"`, self-hosted WOFF2 (`latin` + `latin-ext` in `/assets/fonts/`) with system fallback.
- **Data, Timers, Prices & Sizes:** `"IBM Plex Mono"`, self-hosted WOFF2 (`400, 500, 600`), always with `font-variant-numeric: tabular-nums`.
- **Scale:**
  - Brand / Modal title: `16px–18px` (`600–700`, `-0.02em`)
  - Fish name / Card title: `14px–15px` (`600`)
  - Body / Nav / Inputs: `13px–14px` (`400–500`)
  - Table metadata / Badges / Utility strip: `12px` (`500–600`)
  - Compact table headers / Micro-counters: `11.5px` (never below `11px`!)

## Shell & Layout Architecture

1. **Live Utility Strip (`34px` full-width):** Left: Herb daily quest, Ben FC status, Sibiri hourly thaw countdown (with hairline vertical dividers); Right: Live clock (`IBM Plex Mono`) + compact `Local / UTC` segmented toggle.
2. **Sticky Main Header (`52px` full-width):** Left: Geometric fish emblem + `FISHAO Tracker` (solid typography); Center: 5 primary navigation links (`Fishdex`, `Fish Market`, `Club`, `Players`, `Guide`) with `2px` bottom active indicator; Right: Language switcher, Reminders bell, Private Chat, User/Sign-in.
3. **Flat Sub-Navigation & Context Strip:** Clean horizontal sub-tabs with hairline bottom border + compact view summary/controls right below without boxed banners or colored left stripes.
4. **Compact 1-Row Primary Filter Bar + Expandable Drawer:**
   - Primary row: `Search` · `Location` · `Area` · unified split-button **`My Locations ▾`** (left click toggles player-level locations; right `▾` opens the Unlocked Scopes popover for Backyard / Club / Fossils) · `Sort By` · **`More Filters (N)`** toggle.
   - Collapsible drawer (`#advancedFiltersPanel`): `Bait`, `Rating`, `Time & Activity`, `Size (cm) + quick presets`, and quick pills (`Biting Now`, `Best Chance`, `Top Prices Today ≥ %`, `Only Caught`).
   - Active filter summary & inline Reset directly beneath.
5. **Fish Table:** Preserves existing column order and horizontal mobile scroll while refining spacing, borders, rating stars, bait competition tags, catch circles, and price typography.
