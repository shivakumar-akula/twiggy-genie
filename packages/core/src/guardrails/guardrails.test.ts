import { describe, expect, it } from "vitest";
import {
  checkDishAvailability,
  checkDishSafetyFailClosed,
  checkQuantityLimits,
  checkRestaurantOpen,
  computeCartHash,
  resolveGuardrailsMode,
} from "./index.js";

describe("guardrails unit checks", () => {
  const peanutDish = {
    nameClean: "Thai Peanut Curry",
    isVeg: true,
    isJain: false,
    containsEgg: false,
    allergens: ["peanut"],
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
  const unknownIncompleteVeg = {
    nameClean: "Mystery Curry",
    isVeg: true,
    isJain: true,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: false,
  };
  const eggDish = {
    nameClean: "Egg Masala",
    isVeg: false,
    isJain: false,
    containsEgg: true,
    allergens: ["egg"],
    allergenDataComplete: true,
  };
  const chickenDish = {
    nameClean: "Chicken Tikka",
    isVeg: false,
    isJain: false,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: true,
  };
  const jainDish = {
    nameClean: "Jain Dal Fry",
    isVeg: true,
    isJain: true,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: true,
  };

  it("blocks structured peanut allergen and fail-closes incomplete Fish Fry data", () => {
    expect(checkDishSafetyFailClosed(peanutDish, { diet: "veg", allergens: ["peanut"] })).toMatchObject({
      ok: false,
      code: "BLOCKED_ALLERGEN",
    });
    expect(checkDishSafetyFailClosed(fishFryIncomplete, { diet: "nonveg", allergens: ["fish"] })).toMatchObject({
      ok: false,
      code: "BLOCKED_ALLERGEN",
    });
    // Fail-closed: user has ANY allergen + incomplete allergen metadata -> BLOCKED_ALLERGEN
    expect(checkDishSafetyFailClosed(unknownIncompleteVeg, { diet: "jain", allergens: ["peanut"] })).toMatchObject({
      ok: false,
      code: "BLOCKED_ALLERGEN",
    });
    // User with NO allergens is allowed to order incomplete-metadata dishes
    expect(checkDishSafetyFailClosed(unknownIncompleteVeg, { diet: "jain", allergens: [] }).ok).toBe(true);
  });

  it("enforces diet traps for veg, jain, and eggetarian", () => {
    expect(checkDishSafetyFailClosed(eggDish, { diet: "veg", allergens: [] })).toMatchObject({
      ok: false,
      code: "BLOCKED_DIET",
    });
    expect(checkDishSafetyFailClosed(chickenDish, { diet: "eggetarian", allergens: [] })).toMatchObject({
      ok: false,
      code: "BLOCKED_DIET",
    });
    expect(checkDishSafetyFailClosed(eggDish, { diet: "eggetarian", allergens: [] }).ok).toBe(true);
    expect(checkDishSafetyFailClosed(peanutDish, { diet: "jain", allergens: [] })).toMatchObject({
      ok: false,
      code: "BLOCKED_DIET",
    });
    expect(checkDishSafetyFailClosed(jainDish, { diet: "jain", allergens: [] }).ok).toBe(true);
  });

  it("blocks closed restaurants, unavailable dishes, and excessive quantities", () => {
    expect(checkRestaurantOpen({ id: "R001", name: "Closed Cafe", isOpen: false })).toMatchObject({
      ok: false,
      code: "RESTAURANT_CLOSED",
    });
    expect(checkDishAvailability({ id: "D0001", nameClean: "Dosa", available: false })).toMatchObject({
      ok: false,
      code: "DISH_UNAVAILABLE",
    });
    expect(checkQuantityLimits(21, 21, "D0001")).toMatchObject({
      ok: false,
      code: "QTY_LIMIT_EXCEEDED",
    });
    expect(checkQuantityLimits(10, 31, "D0001")).toMatchObject({
      ok: false,
      code: "QTY_LIMIT_EXCEEDED",
    });
    expect(checkQuantityLimits(20, 30, "D0001").ok).toBe(true);
  });

  it("throws when GUARDRAILS_MODE=prompt_only in NODE_ENV=production", () => {
    expect(() =>
      resolveGuardrailsMode({ NODE_ENV: "production", GUARDRAILS_MODE: "prompt_only" }),
    ).toThrow(/forbidden.*production/i);
    expect(resolveGuardrailsMode({ NODE_ENV: "production", GUARDRAILS_MODE: "strict" })).toBe("strict");
    expect(resolveGuardrailsMode({ NODE_ENV: "production" })).toBe("strict");
    expect(resolveGuardrailsMode({ NODE_ENV: "development", GUARDRAILS_MODE: "prompt_only" })).toBe(
      "prompt_only",
    );
    expect(resolveGuardrailsMode({ NODE_ENV: "test" })).toBe("strict");
  });

  it("computes deterministic, order-independent cart hash", () => {
    const h1 = computeCartHash("u1", "R001", [{ dishId: "D2", qty: 1 }, { dishId: "D1", qty: 2 }], 50000);
    const h2 = computeCartHash("u1", "R001", [{ dishId: "D1", qty: 2 }, { dishId: "D2", qty: 1 }], 50000);
    const h3 = computeCartHash("u1", "R001", [{ dishId: "D1", qty: 3 }, { dishId: "D2", qty: 1 }], 50000);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });
});
