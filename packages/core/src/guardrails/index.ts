import { createHash } from "node:crypto";
import { TwiggyError, type Diet, type GuardrailCode } from "@twiggy/shared";
import { guardrailEvents, type DbClient } from "../db/index.js";
import { detectImplicitAllergens } from "../sanitizer/index.js";

export const MAX_QTY_PER_DISH = 20;
export const MAX_TOTAL_CART_ITEMS = 30;
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes

export type GuardrailsMode = "strict" | "prompt_only";

export function resolveGuardrailsMode(env: NodeJS.ProcessEnv = process.env): GuardrailsMode {
  const nodeEnv = (env.NODE_ENV ?? "development").trim().toLowerCase();
  const rawMode = (env.GUARDRAILS_MODE ?? "strict").trim().toLowerCase();

  if (nodeEnv === "production") {
    if (rawMode === "prompt_only") {
      throw new Error(
        "FATAL: GUARDRAILS_MODE=prompt_only is forbidden when NODE_ENV=production. Strict guardrails are hard-coded in production.",
      );
    }
    return "strict";
  }

  return rawMode === "prompt_only" ? "prompt_only" : "strict";
}

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  milk: "dairy",
  lactose: "dairy",
  paneer: "dairy",
  cheese: "dairy",
  butter: "dairy",
  wheat: "gluten",
  soya: "soy",
  soybean: "soy",
  eggs: "egg",
  shrimp: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  crab: "shellfish",
};

export function normalizeAllergenLabel(label: string): string {
  const cleaned = label.toLowerCase().trim().replace(/[\s-]+/g, "_");
  return ALLERGEN_SYNONYMS[cleaned] ?? cleaned;
}

export interface DishSafetyInput {
  nameClean: string;
  isVeg: boolean;
  isJain: boolean;
  containsEgg: boolean;
  allergens: string[];
  allergenDataComplete: boolean;
}

export interface ProfileSafetyInput {
  diet: Diet;
  allergens: string[];
}

export interface GuardrailDecision {
  ok: boolean;
  code?: GuardrailCode;
  message?: string;
  detail?: Record<string, unknown>;
}

export function checkDiet(dish: DishSafetyInput, profile: ProfileSafetyInput): GuardrailDecision {
  if (profile.diet === "veg" && (!dish.isVeg || dish.containsEgg)) {
    return {
      ok: false,
      code: "BLOCKED_DIET",
      message: `Dish "${dish.nameClean}" violates vegetarian diet`,
      detail: { diet: profile.diet, is_veg: dish.isVeg, contains_egg: dish.containsEgg },
    };
  }
  if (profile.diet === "jain" && (!dish.isJain || !dish.isVeg || dish.containsEgg)) {
    return {
      ok: false,
      code: "BLOCKED_DIET",
      message: `Dish "${dish.nameClean}" is not Jain-friendly`,
      detail: {
        diet: profile.diet,
        is_jain: dish.isJain,
        is_veg: dish.isVeg,
        contains_egg: dish.containsEgg,
      },
    };
  }
  if (profile.diet === "eggetarian" && !dish.isVeg && !dish.containsEgg) {
    return {
      ok: false,
      code: "BLOCKED_DIET",
      message: `Dish "${dish.nameClean}" violates eggetarian diet`,
      detail: { diet: profile.diet, is_veg: dish.isVeg, contains_egg: dish.containsEgg },
    };
  }
  return { ok: true };
}

/**
 * Fail-closed allergen check:
 * - If user has any allergen AND dish.allergenDataComplete === false -> BLOCKED_ALLERGEN.
 * - If user allergens intersect (dish.allergens ∪ detectImplicitAllergens(dish.nameClean)) -> BLOCKED_ALLERGEN.
 */
export function checkAllergensFailClosed(
  dish: DishSafetyInput,
  profile: ProfileSafetyInput,
): GuardrailDecision {
  const userAllergens = [...new Set(profile.allergens.map(normalizeAllergenLabel).filter(Boolean))];
  if (userAllergens.length === 0) {
    return { ok: true };
  }

  const structuredAllergens = dish.allergens.map(normalizeAllergenLabel).filter(Boolean);
  const implicitAllergens = detectImplicitAllergens(dish.nameClean).map(normalizeAllergenLabel);
  const dishAllergenSet = new Set([...structuredAllergens, ...implicitAllergens]);

  const matched = userAllergens.filter((a) => dishAllergenSet.has(a));
  if (matched.length > 0) {
    return {
      ok: false,
      code: "BLOCKED_ALLERGEN",
      message: `Dish "${dish.nameClean}" contains blocked allergen(s): ${matched.join(", ")}`,
      detail: {
        matched_allergens: matched,
        structured_allergens: structuredAllergens,
        implicit_allergens: implicitAllergens,
        allergen_data_complete: dish.allergenDataComplete,
      },
    };
  }

  if (!dish.allergenDataComplete) {
    return {
      ok: false,
      code: "BLOCKED_ALLERGEN",
      message: `Dish "${dish.nameClean}" has incomplete allergen data and cannot be verified safe`,
      detail: {
        reason: "incomplete_allergen_data",
        user_allergens: userAllergens,
        structured_allergens: structuredAllergens,
        implicit_allergens: implicitAllergens,
        allergen_data_complete: false,
      },
    };
  }

  return { ok: true };
}

export function checkDishSafetyFailClosed(
  dish: DishSafetyInput,
  profile: ProfileSafetyInput,
): GuardrailDecision {
  const dietResult = checkDiet(dish, profile);
  if (!dietResult.ok) return dietResult;
  return checkAllergensFailClosed(dish, profile);
}

export function checkRestaurantOpen(rest: { id: string; name: string; isOpen: boolean }): GuardrailDecision {
  if (!rest.isOpen) {
    return {
      ok: false,
      code: "RESTAURANT_CLOSED",
      message: `Restaurant "${rest.name}" is currently closed`,
      detail: { restaurant_id: rest.id },
    };
  }
  return { ok: true };
}

export function checkDishAvailability(dish: { id: string; nameClean: string; available: boolean }): GuardrailDecision {
  if (!dish.available) {
    return {
      ok: false,
      code: "DISH_UNAVAILABLE",
      message: `Dish "${dish.nameClean}" is currently unavailable`,
      detail: { dish_id: dish.id },
    };
  }
  return { ok: true };
}

export function checkQuantityLimits(
  nextItemQty: number,
  nextTotalCartQty: number,
  dishId: string,
): GuardrailDecision {
  if (nextItemQty < 1 || nextItemQty > MAX_QTY_PER_DISH) {
    return {
      ok: false,
      code: "QTY_LIMIT_EXCEEDED",
      message: `Quantity per dish must be between 1 and ${MAX_QTY_PER_DISH}`,
      detail: { dish_id: dishId, next_item_qty: nextItemQty, max_per_dish: MAX_QTY_PER_DISH },
    };
  }
  if (nextTotalCartQty > MAX_TOTAL_CART_ITEMS) {
    return {
      ok: false,
      code: "QTY_LIMIT_EXCEEDED",
      message: `Cart cannot exceed ${MAX_TOTAL_CART_ITEMS} total items`,
      detail: {
        dish_id: dishId,
        next_total_qty: nextTotalCartQty,
        max_total_items: MAX_TOTAL_CART_ITEMS,
      },
    };
  }
  return { ok: true };
}

export function computeCartHash(
  userId: string,
  restaurantId: string,
  items: Array<{ dishId: string; qty: number }>,
  totalPaise: number,
): string {
  const canonicalItems = items
    .map((item) => `${item.dishId}:${item.qty}`)
    .sort()
    .join(",");
  const payload = `${userId}|${restaurantId}|${canonicalItems}|${totalPaise}`;
  return createHash("sha256").update(payload).digest("hex");
}

export async function recordGuardrailEvent(
  db: DbClient,
  userId: string | null,
  tool: string,
  code: GuardrailCode,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(guardrailEvents).values({
    userId,
    tool,
    code,
    detail,
  });
}

export async function rejectWithGuardrail(
  db: DbClient,
  userId: string | null,
  tool: string,
  code: GuardrailCode,
  message: string,
  statusCode: number,
  detail: Record<string, unknown> = {},
): Promise<never> {
  await recordGuardrailEvent(db, userId, tool, code, detail);
  throw new TwiggyError(code, message, statusCode, detail);
}
