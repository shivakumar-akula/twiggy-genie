import { describe, expect, it } from "vitest";
import { isDishSafeForProfile } from "./catalog.js";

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
