/**
 * FISHAO - Estimated Fish Market Price Generator (scripts/build_estimated_prices.mjs)
 * -----------------------------------------------------------------------------------
 * Generates `data/estimated_prices.js` (`window.FISHAO_ESTIMATED_PRICES`) for all
 * 615 fish from `data/fishes.js`.
 *
 * Formula Summary:
 *   1. Star Base Price:
 *        1★ = 4.5, 2★ = 13.5, 3★ = 36, 4★ = 108, 5★ = 360
 *        (equal to 90% of [5, 15, 40, 120, 400])
 *   2. Location Multiplier:
 *        Takes the lowest multiplier among all locations where the fish can be caught
 *        (1.0 default, 1.25 Cool Mountain, 1.5 Mystic Desert, 2.0 Aquayama,
 *        2.5 Seagull Harbor, 2.7 Thombani Town, 3.7 Marshville).
 *        Exception: #184 (Flying Fish) always uses 2.0.
 *   3. Rarity Factor:
 *        Divides by `fish.rarity_factor` (defaults to 1.0; e.g. 0.2 -> 5x price,
 *        0.1 -> 10x price, 0.01 -> 100x price).
 *   4. Final Base & Min/Max Rounding:
 *        base = ((starBase * locationMultiplier) / rarityFactor) * (isMonster ? 2 : 1)
 *        min  = Math.round(base * 0.8)          // 80% of base (.5 rounds UP)
 *        max  = Math.ceil(base * 1.3 - 0.5)     // 130% of base (.5 rounds DOWN
 *                                               // because random rolls stay < 1.3)
 *
 * Usage:
 *   node scripts/build_estimated_prices.mjs [--dry-run]
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const FISHES_JS_PATH = path.join(ROOT_DIR, 'data/fishes.js');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data/estimated_prices.js');

/** Step 1: Base price by star rating (90% of [5, 15, 40, 120, 400]). */
const STAR_BASE_PRICE = {
  1: 4.5,
  2: 13.5,
  3: 36,
  4: 108,
  5: 360,
};

/** Step 2: Location bonus multipliers (all unlisted locations default to 1.0). */
const LOCATION_MULTIPLIERS = {
  location_4: 1.25, // Cool Mountain
  location_5: 1.5,  // Mystic Desert
  location_7: 2.0,  // Aquayama
  location_8: 2.5,  // Seagull Harbor
  location_9: 2.7,  // Thombani Town
  location_10: 3.7, // Marshville
};

/** Per-fish multiplier overrides (fish ID -> multiplier); these ignore location multipliers. */
const FISH_MULTIPLIER_OVERRIDES = {
  184: 2.0, // Letoun středomořský / Flying Fish (location_8)
};

const MIN_PRICE_FACTOR = 0.8;         // 80% of base price
const MAX_PRICE_FACTOR = 1.3;         // 130% of base price
const MONSTER_BASE_MULTIPLIER = 2.0;  // 2x base price (720 -> 576..936) for Monster bait fish

/**
 * Standard round-half-up for positive numbers (e.g. 28.8 -> 29, 2.5 -> 3).
 */
function roundHalfUp(value) {
  return Math.round(value);
}

/**
 * Round-half-down for positive numbers (e.g. 58.5 -> 58, 5.85 -> 6, 468.0 -> 468).
 * Used on `max` because the game's random multiplier is strictly below 1.3 (129.999...%),
 * so an exact `.5` ceiling never crosses `.5` and always rounds down.
 */
function roundHalfDown(value) {
  return Math.ceil(value - 0.5);
}

function getLocationMultiplier(fish) {
  const override = FISH_MULTIPLIER_OVERRIDES[Number(fish.id)];
  if (override !== undefined) {
    return override;
  }
  const locations = Array.isArray(fish.locations) && fish.locations.length > 0
    ? fish.locations
    : ['location_1'];
  let minMult = Infinity;
  for (const locKey of locations) {
    const mult = LOCATION_MULTIPLIERS[locKey] ?? 1.0;
    if (mult < minMult) minMult = mult;
  }
  return Number.isFinite(minMult) ? minMult : 1.0;
}

export function computeEstimatedFishPrice(fish) {
  const starBase = STAR_BASE_PRICE[fish.rating];
  if (!Number.isFinite(starBase)) {
    throw new Error(`Invalid star rating ${fish.rating} on fish #${fish.id}`);
  }

  const locationMultiplier = getLocationMultiplier(fish);
  const rarityFactor = Number(fish.rarity_factor) > 0 ? Number(fish.rarity_factor) : 1.0;
  const monsterMultiplier = (Array.isArray(fish.baits) && fish.baits.includes('monster'))
    ? MONSTER_BASE_MULTIPLIER
    : 1.0;

  const basePrice = ((starBase * locationMultiplier) / rarityFactor) * monsterMultiplier;

  const min = roundHalfUp(basePrice * MIN_PRICE_FACTOR);
  const max = roundHalfDown(basePrice * MAX_PRICE_FACTOR);

  return { min, max };
}

function loadAllFishes() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(FISHES_JS_PATH, 'utf8'), ctx);
  const allFishes = ctx.window?.FISHAO_DATA?.allFishes;
  if (!Array.isArray(allFishes)) {
    throw new Error('Failed to load window.FISHAO_DATA.allFishes from data/fishes.js');
  }
  return allFishes;
}

function formatEstimatedPricesJs(priceMap) {
  const entries = Object.entries(priceMap)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([id, range]) => `${JSON.stringify(id)}: {"min": ${range.min}, "max": ${range.max}}`);

  const header = [
    '/**',
    ' * FISHAO - Estimated Min/Max Fish Prices (data/estimated_prices.js)',
    ' * -------------------------------------------------------------------',
    ' * Auto-generated by `node scripts/build_estimated_prices.mjs`. Do not edit by hand.',
    ' * Formula:',
    ' *   base = ((STAR_BASE[rating] * minLocationMultiplier) / rarityFactor) * (isMonster ? 2 : 1)',
    ' *   min  = Math.round(base * 0.8)',
    ' *   max  = Math.ceil(base * 1.3 - 0.5)',
    ' * Overrides:',
    ' *   - #184 (Flying Fish, location_8): fixed location multiplier (uses 2.0x).',
    ' *   - #1000, #1001, #1002 (bait: monster): base price doubled (360 -> 720, min/max 576–936).',
    ' */',
  ].join('\n');

  return `${header}\nwindow.FISHAO_ESTIMATED_PRICES = {${entries.join(', ')}};\n`;
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const allFishes = loadAllFishes();

  const sortedFishes = [...allFishes].sort((a, b) => Number(a.id) - Number(b.id));
  const generated = {};
  for (const fish of sortedFishes) {
    generated[String(fish.id)] = computeEstimatedFishPrice(fish);
  }

  let changedCount = 0;
  if (fs.existsSync(OUTPUT_PATH)) {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(OUTPUT_PATH, 'utf8'), ctx);
    const prev = ctx.window?.FISHAO_ESTIMATED_PRICES || {};
    for (const [id, nextRange] of Object.entries(generated)) {
      const oldRange = prev[id];
      if (!oldRange || oldRange.min !== nextRange.min || oldRange.max !== nextRange.max) {
        changedCount += 1;
      }
    }
  }

  if (dryRun) {
    console.log(`[dry-run] Computed estimated prices for ${sortedFishes.length} fish (${changedCount} changed vs current data/estimated_prices.js).`);
    return;
  }

  const content = formatEstimatedPricesJs(generated);
  fs.writeFileSync(OUTPUT_PATH, content, 'utf8');
  console.log(`Generated data/estimated_prices.js for ${sortedFishes.length} fish (${changedCount} updated).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
