---
name: publish-feature-announcement
description: >-
  Publish a new feature announcement in FISHAO Tracker using the What's New
  release modal system (WHATS_NEW_RELEASES in js/feedback.js, #whatsNewModalOverlay in
  index.html, and all 6 data/i18n/ui_*.js files). Use when the user asks to announce
  new features, add a What's New entry, or publish release notes.
---

# Publish Feature Announcement (What's New)

FISHAO Tracker uses a paginated **What's New** modal (`#whatsNewModalOverlay` in `index.html`) driven by `WHATS_NEW_RELEASES` in `js/feedback.js`. Users see the latest release automatically once within 5 days (unless `autoShow: false`), and can browse all past releases anytime from the footer, Ideas & Roadmap, or the app update banner.

> Do **not** use the legacy `RELEASE_ANNOUNCEMENT_*` modal in `js/tools.js` — it is retired.

## Procedure

### 1. Prepend the release in `js/feedback.js`

Add the new release object at **index `0`** of `WHATS_NEW_RELEASES` (newest first; `WHATS_NEW_RELEASE = WHATS_NEW_RELEASES[0]` is derived automatically):

```js
  {
    id: 'YYYY-MM-DD-short-slug',
    releasedAtUtc: 'YYYY-MM-DDT00:00:00Z',
    autoShow: true, // omit or true for 5-day one-time auto-popup; false for silent/footer-only
    expiresAtUtc: 'YYYY-MM-DDT23:59:59Z', // 5 days after releasedAtUtc
    introKey: 'wn_r6_intro',
    items: [
      { icon: 'icon-sparkles', color: 'is-gold', titleKey: 'wn_r6_item1_title', descKey: 'wn_r6_item1_desc' }
    ]
  },
```

- **Unique `id`**: Changing `id` resets the `localStorage` seen key (`fishao_whats_new_seen_v1`) so players see the new release once.
- **Unique `introKey` / `titleKey` / `descKey`**: Check `data/i18n/ui_cs.js` for existing `wn_r*` keys and pick the next unused prefix (e.g., `wn_r6_*`).
- **Optional `inlineIcon`**: Add `inlineIcon: 'icon-...'` on an item if its `descKey` text contains `{icon}` to render an inline SVG icon.
- **Valid `color` classes** (`css/feedback.css`): `is-blue`, `is-gold`, `is-green`, `is-purple`.
- **Valid `icon` IDs** (`index.html` SVG sprite): `icon-fish`, `icon-compass`, `icon-coins`, `icon-shield`, `icon-users`, `icon-book`, `icon-list`, `icon-map`, `icon-calendar`, `icon-trophy`, `icon-raft`, `icon-fossil`, `icon-target`, `icon-calc`, `icon-tree`, `icon-spool`, `icon-cart`, `icon-home`, `icon-bell`, `icon-chat`, `icon-search`, `icon-sliders`, `icon-pin`, `icon-unlock`, `icon-lock`, `icon-reset`, `icon-chevron-down`, `icon-snowflake`, `icon-droplet`, `icon-edit`, `icon-ruler`, `icon-info`, `icon-alert`, `icon-lightbulb`, `icon-sparkles`.

### 2. Add i18n keys to all 6 language files

Add `introKey` and every item's `titleKey` and `descKey` to all 6 dictionaries:
- `data/i18n/ui_cs.js` (Czech, base)
- `data/i18n/ui_en.js` (English)
- `data/i18n/ui_pl.js` (Polish)
- `data/i18n/ui_nl.js` (Dutch)
- `data/i18n/ui_ro.js` (Romanian)
- `data/i18n/ui_tr.js` (Turkish)

Keep `ui_*.js` files strictly free of inline JS comments so `scripts/build_dist.py` can JSON-parse them.

### 3. Update static fallbacks in `index.html`

In `#whatsNewModalOverlay` (`index.html`):
- Update `#whatsNewReleaseDate` fallback text (e.g., `20. 12. 2026`).
- Update `#whatsNewIntro` `data-i18n` attribute to the new `introKey` and its fallback Czech text.
- Bump `?v=` query parameters on `data/i18n/ui_cs.js?v=...` and `js/feedback.js?v=...` if needed for cache busting.

### 4. Update `tests/core.test.mjs` if `autoShow` changed

`tests/core.test.mjs` tests `WHATS_NEW_RELEASE` and `shouldAutoShowWhatsNew(...)` using `WHATS_NEW_RELEASES[0]`. If the new release toggles `autoShow` (e.g. `true` vs `false`), update the `shouldAutoShowWhatsNew` assertion in `tests/core.test.mjs` to match the new default state of `WHATS_NEW_RELEASES[0]`.

### 5. Verify

Run syntax checks and the test suite:

```bash
node --check "js/feedback.js"
node --check "data/i18n/ui_cs.js"
node --check "data/i18n/ui_en.js"
node --check "data/i18n/ui_pl.js"
node --check "data/i18n/ui_nl.js"
node --check "data/i18n/ui_ro.js"
node --check "data/i18n/ui_tr.js"
node --test tests/*.test.mjs
```
