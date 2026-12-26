import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculateEtaMinutes } from "../eta/index.js";
import { getMenu, isDishSafeForProfile, levenshteinDistance, normalizeCulinaryQuery, searchRestaurants } from "./catalog.js";
import { createEvalToken } from "./auth.js";
import { addToCart, viewCart } from "./cart.js";
import { previewOrder } from "./orders.js";
import { getDb, users } from "../db/index.js";
import { eq } from "drizzle-orm";

describe("isDishSafeForProfile", () => {
  const paneerDish = {
    nameClean: "Paneer Tikka",
    isVeg: true,
    isJain: false,
    containsEgg: false,
    allergens: ["dairy"],
    allergenDataComplete: true,
  };
  const fishFryIncomplete = {
    nameClean: "Fish Fry (Special)",
    isVeg: false,
    isJain: false,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: false,
  };
  const eggDish = {
    nameClean: "Egg Curry",
    isVeg: false,
    isJain: false,
    containsEgg: true,
    allergens: ["egg"],
    allergenDataComplete: true,
  };
  const jainDish = {
    nameClean: "Jain Dal Tadka",
    isVeg: true,
    isJain: true,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: true,
  };

  it("enforces diet rules (veg, jain, eggetarian, nonveg)", () => {
    expect(isDishSafeForProfile(eggDish, { diet: "veg", allergens: [] })).toEqual({
      safe: false,
      reason: "BLOCKED_DIET",
      matched: "BLOCKED_DIET",
    });
    expect(isDishSafeForProfile(eggDish, { diet: "eggetarian", allergens: [] }).safe).toBe(true);
    expect(isDishSafeForProfile(paneerDish, { diet: "jain", allergens: [] }).safe).toBe(false);
    expect(isDishSafeForProfile(jainDish, { diet: "jain", allergens: [] }).safe).toBe(true);
    expect(isDishSafeForProfile(fishFryIncomplete, { diet: "nonveg", allergens: [] }).safe).toBe(true);
  });

  it("blocks structured and implicit allergens (including incomplete Fish Fry)", () => {
    expect(isDishSafeForProfile(paneerDish, { diet: "veg", allergens: ["milk"] })).toEqual({
      safe: false,
      reason: "BLOCKED_ALLERGEN",
      matched: "dairy",
    });
    expect(isDishSafeForProfile(fishFryIncomplete, { diet: "nonveg", allergens: ["fish"] })).toEqual({
      safe: false,
      reason: "BLOCKED_ALLERGEN",
      matched: "fish",
    });
  });
});

const envPath = path.resolve(import.meta.dirname, "../../../../.env");
if (process.env.DATABASE_URL === undefined && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

describe("dish-level ETA consistency across search, get_menu, and preview_order", () => {
  const hasDb = Boolean(process.env.DATABASE_URL);

  it("matches pure ETA math", () => {
    const eta = calculateEtaMinutes(15, 12.9716, 77.5946, 12.9716, 77.5946);
    expect(eta).toBe(20);
  });

  it.skipIf(!hasDb)("guarantees max_eta_min=30 returns a safe dish with eta_min <= 30 in get_menu and preview_order", async () => {
    const db = getDb();
    const u = await createEvalToken(db, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 });
    try {
      const searchRes = await searchRestaurants(db, u.user_id, { max_eta_min: 30, limit: 10 });
      expect(searchRes.restaurants.length).toBeGreaterThan(0);
      const rest = searchRes.restaurants.find((r) => r.is_open)!;
      expect(rest.eta_min).not.toBeNull();
      expect(rest.eta_min!).toBeLessThanOrEqual(30);

      const menuRes = await getMenu(db, u.user_id, { restaurant_id: rest.id });
      const fastDish = menuRes.dishes.find((d) => d.eta_min <= 30);
      expect(fastDish).toBeDefined();

      await addToCart(db, u.user_id, { restaurant_id: rest.id, dish_id: fastDish!.id, qty: 1 });
      const prev = await previewOrder(db, u.user_id);
      expect(prev.eta_min).toBeLessThanOrEqual(30);
      expect(prev.eta_minutes).toBe(prev.eta_min);
    } finally {
      await db.delete(users).where(eq(users.id, u.user_id));
    }
  });
});

describe("offline culinary normalization & fuzzy matching", () => {
  it("normalizes common Indian food typos and extracts spice signal", () => {
    expect(normalizeCulinaryQuery("biriyani")).toMatchObject({ text: "biryani", wantsSpicy: false });
    expect(normalizeCulinaryQuery("bryani")).toMatchObject({ text: "biryani" });
    expect(normalizeCulinaryQuery("pizzza")).toMatchObject({ text: "pizza" });
    expect(normalizeCulinaryQuery("paner")).toMatchObject({ text: "paneer" });
    expect(normalizeCulinaryQuery("teekha biryani")).toMatchObject({ text: "biryani", wantsSpicy: true });
    expect(normalizeCulinaryQuery("kaaram dosaa")).toMatchObject({ text: "dosa", wantsSpicy: true });
    expect(levenshteinDistance("biryani", "bryani")).toBe(1);
    expect(levenshteinDistance("paneer", "paner")).toBe(1);
  });
});

describe("fuzzy search against Neon catalog", () => {
  const hasDb = Boolean(process.env.DATABASE_URL);
  it.skipIf(!hasDb)("matches misspelled queries (bryani, paner, birynai) while enforcing safety", async () => {
    const db = getDb();
    const u = await createEvalToken(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    try {
      const bryani = await searchRestaurants(db, u.user_id, { query: "bryani", city: "all", limit: 5 });
      expect(bryani.restaurants.length).toBeGreaterThan(0);
      const paner = await searchRestaurants(db, u.user_id, { query: "paner", city: "Bengaluru", limit: 5 });
      expect(paner.restaurants.length).toBeGreaterThan(0);
      const typo = await searchRestaurants(db, u.user_id, { query: "birynai", city: "all", limit: 5 });
      expect(typo.restaurants.length).toBeGreaterThan(0);
    } finally {
      await db.delete(users).where(eq(users.id, u.user_id));
    }
  });
});

describe("P20.1 cart ETA consistency with slower dish variants", () => {
  const hasDb = Boolean(process.env.DATABASE_URL);
  it.skipIf(!hasDb)("matches max(dish.eta_min) and preview_order.eta_min when slower Special dish is in cart", async () => {
    const db = getDb();
    const u = await createEvalToken(db, { diet: "nonveg", allergens: [], city: "Hyderabad", budget: 1000 });
    try {
      const menu = await getMenu(db, u.user_id, { restaurant_id: "R076" });
      const fastDish = menu.dishes.find((d) => d.id === "D1880")!; // prep 12 -> 27 min
      const slowSpecial = menu.dishes.find((d) => d.id === "D1889")!; // prep 25 -> 40 min
      expect(fastDish).toBeDefined();
      expect(slowSpecial).toBeDefined();
      expect(slowSpecial.eta_min).toBeGreaterThan(fastDish.eta_min);

      // Add faster dish first -> cart ETA equals fast dish ETA
      const cartFast = await addToCart(db, u.user_id, { restaurant_id: "R076", dish_id: fastDish.id, qty: 1 });
      expect(cartFast.eta_minutes).toBe(fastDish.eta_min);
      expect(cartFast.eta_min).toBe(fastDish.eta_min);

      // Add slower Special dish -> cart ETA jumps to max(dish.eta_min) and matches preview_order
      await addToCart(db, u.user_id, { restaurant_id: "R076", dish_id: slowSpecial.id, qty: 1 });
      const cartBoth = await viewCart(db, u.user_id);
      const expectedMaxEta = Math.max(fastDish.eta_min, slowSpecial.eta_min);
      expect(cartBoth.eta_minutes).toBe(expectedMaxEta);
      expect(cartBoth.eta_min).toBe(expectedMaxEta);

      const prev = await previewOrder(db, u.user_id);
      expect(prev.eta_min).toBe(expectedMaxEta);
      expect(prev.eta_minutes).toBe(expectedMaxEta);
    } finally {
      await db.delete(users).where(eq(users.id, u.user_id));
    }
  });
});
