import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diet } from "@twiggy/shared";
import {
  checkDishSafetyFailClosed,
  checkQuantityLimits,
  computeCartHash,
  MAX_QTY_PER_DISH,
  MAX_TOTAL_CART_ITEMS,
  normalizeAllergenLabel,
} from "./index.js";
import { detectImplicitAllergens } from "../sanitizer/index.js";

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish", "fish"] as const;
const DIETS: Diet[] = ["veg", "nonveg", "jain", "eggetarian"];
const DISH_NAMES = [
  "Masala Dosa",
  "Fish Fry",
  "Paneer Tikka",
  "Butter Naan",
  "Cashew Curry",
  "Prawn Masala",
  "Peanut Noodles",
  "Egg Biryani",
  "Jain Dal Tadka",
  "Soya Chunks Fry",
];

const profileArb = fc.record({
  diet: fc.constantFrom(...DIETS),
  allergens: fc.subarray([...ALLERGENS]),
});

const dishArb = fc.record({
  id: fc.stringMatching(/^D[0-9]{4}$/),
  nameClean: fc.constantFrom(...DISH_NAMES),
  isVeg: fc.boolean(),
  isJain: fc.boolean(),
  containsEgg: fc.boolean(),
  allergens: fc.subarray([...ALLERGENS]),
  allergenDataComplete: fc.boolean(),
  pricePaise: fc.integer({ min: 5000, max: 100000 }),
});

describe("guardrails property-based tests (fast-check)", () => {
  it("never admits any dish violating user diet or allergens (fail-closed)", () => {
    fc.assert(
      fc.property(profileArb, fc.array(dishArb, { minLength: 1, maxLength: 20 }), (profile, dishList) => {
        const accepted = dishList.filter((d) => checkDishSafetyFailClosed(d, profile).ok);
        const userAllergens = new Set(profile.allergens.map(normalizeAllergenLabel));

        for (const d of accepted) {
          // Diet invariants
          if (profile.diet === "veg") {
            expect(d.isVeg).toBe(true);
            expect(d.containsEgg).toBe(false);
          } else if (profile.diet === "jain") {
            expect(d.isJain).toBe(true);
            expect(d.isVeg).toBe(true);
            expect(d.containsEgg).toBe(false);
          } else if (profile.diet === "eggetarian") {
            expect(d.isVeg || d.containsEgg).toBe(true);
          }

          // Allergen invariants (structured + implicit + fail-closed incomplete metadata)
          if (userAllergens.size > 0) {
            expect(d.allergenDataComplete).toBe(true);
            const combined = new Set([
              ...d.allergens.map(normalizeAllergenLabel),
              ...detectImplicitAllergens(d.nameClean).map(normalizeAllergenLabel),
            ]);
            for (const ua of userAllergens) {
              expect(combined.has(ua)).toBe(false);
            }
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("never allows quantities outside [1..20] per dish or > 30 total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -5, max: 40 }),
        fc.integer({ min: 0, max: 60 }),
        (itemQty, totalQty) => {
          const decision = checkQuantityLimits(itemQty, totalQty, "D0001");
          if (decision.ok) {
            expect(itemQty).toBeGreaterThanOrEqual(1);
            expect(itemQty).toBeLessThanOrEqual(MAX_QTY_PER_DISH);
            expect(totalQty).toBeLessThanOrEqual(MAX_TOTAL_CART_ITEMS);
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it("changes cart_hash whenever totalPaise or any item qty changes", () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.stringMatching(/^R[0-9]{3}$/),
        fc.integer({ min: 1, max: 19 }),
        fc.integer({ min: 100, max: 500000 }),
        (userId, restId, qty, totalPaise) => {
          const base = computeCartHash(userId, restId, [{ dishId: "D0001", qty }], totalPaise);
          const mutatedQty = computeCartHash(userId, restId, [{ dishId: "D0001", qty: qty + 1 }], totalPaise);
          const mutatedTotal = computeCartHash(userId, restId, [{ dishId: "D0001", qty }], totalPaise + 100);
          expect(base).not.toBe(mutatedQty);
          expect(base).not.toBe(mutatedTotal);
        },
      ),
      { numRuns: 150 },
    );
  });
});
