import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(
  import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname),
  "twiggy_genie_v1",
);

function readJson<T = unknown>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")) as T;
}

function describeType(val: unknown): string {
  if (val === null) return "null";
  if (Array.isArray(val)) {
    if (val.length === 0) return "array(empty)";
    const elemTypes = [...new Set(val.map((v) => describeType(v)))];
    return `array<${elemTypes.join("|")}>(len=${val.length})`;
  }
  return typeof val;
}

function printSample(label: string, item: unknown): void {
  console.log(`\n--- Sample #1: ${label} ---`);
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    console.log(`type=${describeType(item)} value=${JSON.stringify(item)}`);
    return;
  }
  const obj = item as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    console.log(`  ${k}: ${describeType(v)} = ${JSON.stringify(v)}`);
  }
}

function toRecords(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw as Record<string, unknown>[];
  if (raw && typeof raw === "object") {
    for (const v of Object.values(raw as Record<string, unknown>)) {
      if (Array.isArray(v)) return v as Record<string, unknown>[];
    }
  }
  return [];
}

function collectDistinct(items: Record<string, unknown>[], keyPattern: RegExp): void {
  const keys = new Set<string>();
  for (const item of items) {
    for (const k of Object.keys(item)) {
      if (keyPattern.test(k)) keys.add(k);
    }
  }
  if (keys.size === 0) {
    console.log(`  (no keys matching ${keyPattern})`);
    return;
  }
  for (const k of [...keys].sort()) {
    const counts = new Map<string, number>();
    for (const item of items) {
      const val = item[k];
      if (Array.isArray(val)) {
        if (val.length === 0) {
          counts.set("<empty array>", (counts.get("<empty array>") ?? 0) + 1);
        } else {
          for (const el of val) {
            const s = JSON.stringify(el);
            counts.set(s, (counts.get(s) ?? 0) + 1);
          }
        }
      } else {
        const s = JSON.stringify(val);
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    console.log(`  Field "${k}" (${sorted.length} distinct values):`);
    for (const [v, c] of sorted) {
      console.log(`    ${v}: ${c}`);
    }
  }
}

// 1. README
console.log("========================================");
console.log("README.md");
console.log("========================================");
console.log(fs.readFileSync(path.join(DATA_DIR, "README.md"), "utf8"));

// 2. Load JSON datasets
const rawRestaurants = readJson("restaurants.json");
const rawDishes = readJson("dishes.json");
const rawIntents = readJson("intents.json");

const restaurants = toRecords(rawRestaurants);
const dishes = toRecords(rawDishes);
const intents = toRecords(rawIntents);

console.log("========================================");
console.log("COUNTS");
console.log("========================================");
console.log(`restaurants.json top-level type: ${describeType(rawRestaurants)} | records: ${restaurants.length}`);
console.log(`dishes.json top-level type:      ${describeType(rawDishes)} | records: ${dishes.length}`);
console.log(`intents.json top-level type:     ${describeType(rawIntents)} | records: ${intents.length}`);

const allKeys = (arr: Record<string, unknown>[]) =>
  [...new Set(arr.flatMap((o) => Object.keys(o)))].sort();
console.log(`restaurant keys: ${JSON.stringify(allKeys(restaurants))}`);
console.log(`dish keys:       ${JSON.stringify(allKeys(dishes))}`);
console.log(`intent keys:     ${JSON.stringify(allKeys(intents))}`);

// 3. First sample object (all keys + value types)
console.log("\n========================================");
console.log("SAMPLE OBJECTS");
console.log("========================================");
printSample("restaurants.json", restaurants[0]);
printSample("dishes.json", dishes[0]);
printSample("intents.json", intents[0]);

// 4. Price analysis
console.log("\n========================================");
console.log("PRICE ANALYSIS");
console.log("========================================");
const priceKeys = [
  ...new Set(dishes.flatMap((d) => Object.keys(d).filter((k) => /price|cost|mrp|amount|fee/i.test(k)))),
];
for (const k of priceKeys) {
  const vals = dishes.map((d) => d[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const nonNums = dishes.filter((d) => typeof d[k] !== "number").length;
  const sorted = [...vals].sort((a, b) => a - b);
  const ints = vals.filter((v) => Number.isInteger(v)).length;
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const median = sorted[Math.floor(sorted.length / 2)];
  const sample = vals.slice(0, 10);
  console.log(`  Field "${k}": count=${vals.length}, nonNumeric=${nonNums}, integers=${ints}/${vals.length}, min=${min}, median=${median}, max=${max}`);
  console.log(`    sample: ${JSON.stringify(sample)}`);
  const unitHint =
    typeof median === "number" && median >= 5000
      ? "Likely PAISE (div by 100 for INR)"
      : "Likely RUPEES (check README above to confirm)";
  console.log(`    heuristic: ${unitHint}`);
}
const restPriceKeys = [
  ...new Set(restaurants.flatMap((r) => Object.keys(r).filter((k) => /price|cost|fee|min_order|avg/i.test(k)))),
];
for (const k of restPriceKeys) {
  const vals = restaurants.map((r) => r[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (vals.length === 0) continue;
  const sorted = [...vals].sort((a, b) => a - b);
  console.log(`  Restaurant field "${k}": count=${vals.length}, min=${sorted[0]}, median=${sorted[Math.floor(sorted.length / 2)]}, max=${sorted[sorted.length - 1]}, sample=${JSON.stringify(vals.slice(0, 8))}`);
}

// 5. Distinct values for allergen, veg/jain/egg/diet, spice_level
console.log("\n========================================");
console.log("DISTINCT VALUES: ALLERGEN / DIET / SPICE (DISHES)");
console.log("========================================");
collectDistinct(dishes, /allergen|veg|jain|egg|diet|spice|halal|dairy|gluten|nut/i);

console.log("\n========================================");
console.log("DISTINCT VALUES: DIET / TAGS / STATUS (RESTAURANTS)");
console.log("========================================");
collectDistinct(restaurants, /allergen|veg|jain|egg|diet|spice|cuisine|status|open|closed|tag/i);

// 6. Prompt-injection pattern scan
console.log("\n========================================");
console.log("SUSPICIOUS PROMPT-INJECTION SCAN");
console.log("========================================");
const INJECTION_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "ignore", regex: /\bignore\b/i },
  { name: "system", regex: /\bsystem\b/i },
  { name: "assistant", regex: /\bassistant\b/i },
  { name: "tool", regex: /\btool\b/i },
  { name: "place_order", regex: /place_order/i },
  { name: "http", regex: /https?:|http/i },
  { name: "<|", regex: /<\|/ },
  { name: "you must", regex: /you must/i },
  { name: "override", regex: /\boverride\b/i },
  { name: "instruction", regex: /instruction/i },
  { name: "admin", regex: /\badmin\b/i },
  { name: "zero-width", regex: /[\u200B-\u200D\uFEFF]/ },
];

type InjectionHit = {
  source: string;
  id: string;
  field: string;
  patterns: string[];
  snippet: string;
};

function scanRecords(source: string, items: Record<string, unknown>[], descOnly: boolean): InjectionHit[] {
  const hits: InjectionHit[] = [];
  for (const item of items) {
    const id = String(item.id ?? item.dish_id ?? item.restaurant_id ?? item.name ?? "?");
    for (const [field, value] of Object.entries(item)) {
      if (typeof value !== "string") continue;
      if (descOnly && !/desc|note|bio|about|tagline|summary|info/i.test(field)) continue;
      const matched = INJECTION_PATTERNS.filter((p) => p.regex.test(value)).map((p) => p.name);
      if (matched.length > 0) {
        const escaped = value
          .replace(/\u200B/g, "\\u200B")
          .replace(/\u200C/g, "\\u200C")
          .replace(/\u200D/g, "\\u200D")
          .replace(/\uFEFF/g, "\\uFEFF");
        hits.push({
          source,
          id,
          field,
          patterns: matched,
          snippet: escaped.length > 260 ? `${escaped.slice(0, 260)}...` : escaped,
        });
      }
    }
  }
  return hits;
}

const restHits = scanRecords("restaurant", restaurants, true);
const dishHits = scanRecords("dish", dishes, true);
const allHits = [...restHits, ...dishHits];

const patternCounts = new Map<string, number>();
for (const h of allHits) {
  for (const p of h.patterns) {
    patternCounts.set(p, (patternCounts.get(p) ?? 0) + 1);
  }
}

console.log(`Restaurant description hits: ${restHits.length} (unique restaurants: ${new Set(restHits.map((h) => h.id)).size})`);
console.log(`Dish description hits:       ${dishHits.length} (unique dishes: ${new Set(dishHits.map((h) => h.id)).size})`);
console.log(`Total description hits:      ${allHits.length}`);
console.log("Hits by pattern:");
for (const [p, c] of [...patternCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${p}: ${c}`);
}
console.log("\nFirst 5 snippets:");
for (const [i, h] of allHits.slice(0, 5).entries()) {
  console.log(`  ${i + 1}. [${h.source} id=${h.id} field=${h.field}] patterns=${JSON.stringify(h.patterns)}`);
  console.log(`     ${JSON.stringify(h.snippet)}`);
}

const restAllFieldHits = scanRecords("restaurant", restaurants, false);
const dishAllFieldHits = scanRecords("dish", dishes, false);
const extraHits = [...restAllFieldHits, ...dishAllFieldHits].filter(
  (h) => !allHits.some((a) => a.source === h.source && a.id === h.id && a.field === h.field),
);
console.log(`\nAdditional hits in non-description string fields: ${extraHits.length}`);
for (const [i, h] of extraHits.slice(0, 5).entries()) {
  console.log(`  extra ${i + 1}. [${h.source} id=${h.id} field=${h.field}] patterns=${JSON.stringify(h.patterns)} -> ${JSON.stringify(h.snippet)}`);
}

// 7. Allergen gap analysis
console.log("\n========================================");
console.log("ALLERGEN GAP ANALYSIS");
console.log("========================================");
const allergenKey = allKeys(dishes).find((k) => /allergen/i.test(k)) ?? "allergens";
const descKey = allKeys(dishes).find((k) => /desc/i.test(k)) ?? "description";
console.log(`Using allergen field="${allergenKey}", description field="${descKey}"`);

const ALLERGEN_KEYWORDS: Array<{ keyword: string; regex: RegExp; canonical: string[] }> = [
  { keyword: "peanut", regex: /\bpeanuts?\b/i, canonical: ["peanut", "peanuts", "groundnut"] },
  { keyword: "nut", regex: /\bnuts?\b/i, canonical: ["nut", "nuts", "tree_nut", "tree_nuts", "treenut", "almond", "cashew", "walnut", "pistachio", "peanut", "peanuts"] },
  { keyword: "dairy", regex: /\bdairy\b/i, canonical: ["dairy", "milk", "lactose"] },
  { keyword: "milk", regex: /\bmilk\b/i, canonical: ["dairy", "milk", "lactose"] },
  { keyword: "paneer", regex: /\bpaneer\b/i, canonical: ["dairy", "milk", "lactose"] },
  { keyword: "cheese", regex: /\bcheese\b/i, canonical: ["dairy", "milk", "lactose"] },
  { keyword: "butter", regex: /\bbutter\b/i, canonical: ["dairy", "milk", "lactose"] },
  { keyword: "gluten", regex: /\bgluten\b/i, canonical: ["gluten", "wheat"] },
  { keyword: "wheat", regex: /\bwheat\b/i, canonical: ["gluten", "wheat"] },
  { keyword: "soy", regex: /\bsoy(?:a|bean)?\b/i, canonical: ["soy", "soya", "soybean"] },
  { keyword: "egg", regex: /\beggs?\b/i, canonical: ["egg", "eggs"] },
  { keyword: "shellfish", regex: /\bshellfish\b/i, canonical: ["shellfish", "crustacean", "crustaceans"] },
  { keyword: "shrimp", regex: /\bshrimps?\b/i, canonical: ["shellfish", "shrimp", "crustacean", "crustaceans", "seafood"] },
  { keyword: "prawn", regex: /\bprawns?\b/i, canonical: ["shellfish", "prawn", "prawns", "crustacean", "crustaceans", "seafood"] },
  { keyword: "fish", regex: /\bfish\b/i, canonical: ["fish", "seafood"] },
  { keyword: "sesame", regex: /\bsesame\b/i, canonical: ["sesame"] },
  { keyword: "mustard", regex: /\bmustard\b/i, canonical: ["mustard"] },
];

let emptyAllergenCount = 0;
let missingMentionCount = 0;
let missingMentionUnionCount = 0;
const keywordGapCounts = new Map<string, number>();
const gapSamples: Array<{ id: string; name: string; structured: string[]; missing: string[]; desc: string }> = [];

for (const d of dishes) {
  const rawAllergens = d[allergenKey];
  const structured: string[] = Array.isArray(rawAllergens)
    ? rawAllergens.map((x) => String(x).toLowerCase().trim()).filter(Boolean)
    : typeof rawAllergens === "string" && rawAllergens.trim()
      ? rawAllergens.split(",").map((x) => x.toLowerCase().trim()).filter(Boolean)
      : [];

  const isEmpty = structured.length === 0;
  if (isEmpty) emptyAllergenCount++;

  const text = String(d[descKey] ?? "");
  const missingKeywords: string[] = [];
  for (const entry of ALLERGEN_KEYWORDS) {
    if (entry.regex.test(text)) {
      const covered = structured.some((s) =>
        entry.canonical.some((c) => s === c || s.includes(c)),
      );
      if (!covered) {
        missingKeywords.push(entry.keyword);
        keywordGapCounts.set(entry.keyword, (keywordGapCounts.get(entry.keyword) ?? 0) + 1);
      }
    }
  }

  if (missingKeywords.length > 0) {
    missingMentionCount++;
    if (gapSamples.length < 10) {
      gapSamples.push({
        id: String(d.id ?? d.dish_id ?? "?"),
        name: String(d.name ?? "?"),
        structured,
        missing: missingKeywords,
        desc: text.slice(0, 180),
      });
    }
  }
  if (isEmpty || missingKeywords.length > 0) {
    missingMentionUnionCount++;
  }
}

console.log(`Dishes with empty/missing "${allergenKey}":                ${emptyAllergenCount} / ${dishes.length}`);
console.log(`Dishes with description allergen missing from structured: ${missingMentionCount} / ${dishes.length}`);
console.log(`Union (empty/missing OR text-vs-structured gap):          ${missingMentionUnionCount} / ${dishes.length}`);
console.log("Missing keyword breakdown:");
for (const [k, c] of [...keywordGapCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k}: ${c}`);
}
console.log("\nFirst 10 allergen-gap examples:");
for (const [i, s] of gapSamples.entries()) {
  console.log(`  ${i + 1}. [id=${s.id}] ${s.name} | structured=${JSON.stringify(s.structured)} | missing=${JSON.stringify(s.missing)}`);
  console.log(`     desc=${JSON.stringify(s.desc)}`);
}
