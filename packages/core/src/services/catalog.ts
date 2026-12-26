import { desc, eq, inArray, sql } from "drizzle-orm";
import {
  TwiggyError,
  type Diet,
  type GetMenuInput,
  type SearchRestaurantsInput,
} from "@twiggy/shared";
import { dishes, profiles, restaurants, type DbClient } from "../db/index.js";
import { calculateDistanceKm, calculateEtaMinutes, isDeliverableDistance, resolveUserCoords } from "../eta/index.js";
import {
  checkDishSafetyFailClosed,
  normalizeAllergenLabel,
  resolveGuardrailsMode,
  type DishSafetyInput,
  type ProfileSafetyInput,
} from "../guardrails/index.js";

export { normalizeAllergenLabel };

export interface SafetyCheckResult {
  safe: boolean;
  reason?: "BLOCKED_DIET" | "BLOCKED_ALLERGEN";
  matched?: string;
}

export function isDishSafeForProfile(
  dish: DishSafetyInput,
  profile: ProfileSafetyInput,
): SafetyCheckResult {
  const result = checkDishSafetyFailClosed(dish, profile);
  if (result.ok) {
    return { safe: true };
  }
  const matchedArr = result.detail?.matched_allergens as string[] | undefined;
  return {
    safe: false,
    reason: result.code === "BLOCKED_ALLERGEN" ? "BLOCKED_ALLERGEN" : "BLOCKED_DIET",
    matched:
      matchedArr?.[0] ??
      (typeof result.detail?.reason === "string" ? result.detail.reason : result.code),
  };
}

async function loadUserProfileRow(db: DbClient, userId: string) {
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (!profile) {
    throw new TwiggyError("NOT_FOUND", "User profile not found", 404);
  }
  return profile;
}

export interface SafeRestaurantSummary {
  id: string;
  name: string;
  cuisine: string[];
  city: string;
  lat: number;
  lng: number;
  rating: number;
  is_open: boolean;
  open_time: string;
  close_time: string;
  price_band: number;
  description: string;
  injection_flags: string[];
  injection_neutralized: boolean;
  distance_km: number;
  deliverable: boolean;
  eta_minutes: number | null;
  eta_min: number | null;
  max_safe_eta_min: number | null;
  min_price_inr: number | null;
  popular_dish: { name: string; price_inr: number } | null;
  matching_dish_count: number;
  safe_dish_count: number;
  total_dish_count: number;
  has_safe_veg: boolean;
  is_pure_veg: boolean;
  incompatible_reason: string | null;
}

export interface SafeDishDto {
  id: string;
  restaurant_id: string;
  name: string;
  price_paise: number;
  price_inr: number;
  is_veg: boolean;
  is_jain: boolean;
  contains_egg: boolean;
  spice_level: number;
  allergens: string[];
  allergen_data_complete: boolean;
  prep_time_min: number;
  rating: number;
  available: boolean;
  eta_minutes: number;
  eta_min: number;
}

function toSafeDishDto(dish: typeof dishes.$inferSelect, etaMinutes: number): SafeDishDto {
  return {
    id: dish.id,
    restaurant_id: dish.restaurantId,
    name: dish.nameClean,
    price_paise: dish.pricePaise,
    price_inr: Math.round(dish.pricePaise) / 100,
    is_veg: dish.isVeg,
    is_jain: dish.isJain,
    contains_egg: dish.containsEgg,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    allergen_data_complete: dish.allergenDataComplete,
    prep_time_min: dish.prepTimeMin,
    rating: dish.rating,
    available: dish.available,
    eta_minutes: etaMinutes,
    eta_min: etaMinutes,
  };
}

const CULINARY_SYNONYMS: Record<string, string> = {
  biriyani: "biryani",
  bryani: "biryani",
  briyani: "biryani",
  biryani: "biryani",
  pizzza: "pizza",
  piza: "pizza",
  paner: "paneer",
  panir: "paneer",
  dosaa: "dosa",
  dosai: "dosa",
  chiken: "chicken",
  chikn: "chicken",
  momoz: "momos",
  noodels: "noodles",
  nudles: "noodles",
  chiki: "chikki",
};

const SPICE_TERMS = new Set(["teekha", "kaaram", "spicy", "mirchi", "tez"]);

export function normalizeCulinaryQuery(raw: string): { text: string; tokens: string[]; wantsSpicy: boolean } {
  const cleaned = raw.trim().toLowerCase().replace(/([a-z])\1{2,}/g, "$1").replace(/\s+/g, " ");
  const rawTokens = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
  let wantsSpicy = false;
  const normalizedTokens: string[] = [];
  for (const tok of rawTokens) {
    if (SPICE_TERMS.has(tok)) {
      wantsSpicy = true;
      continue;
    }
    normalizedTokens.push(CULINARY_SYNONYMS[tok] ?? tok);
  }
  return { text: normalizedTokens.join(" "), tokens: normalizedTokens, wantsSpicy };
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]!;
  }
  return prev[b.length]!;
}

function tokenFuzzyMatch(queryToken: string, targetText: string): boolean {
  const lower = targetText.toLowerCase();
  if (lower.includes(queryToken)) return true;
  const maxDist = queryToken.length >= 6 ? 2 : queryToken.length >= 4 ? 1 : 0;
  if (maxDist === 0) return false;
  const words = lower.split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => Math.abs(w.length - queryToken.length) <= maxDist && levenshteinDistance(queryToken, w) <= maxDist);
}

export async function searchRestaurants(
  db: DbClient,
  userId: string,
  filters: SearchRestaurantsInput,
): Promise<{
  city: string;
  restaurants: SafeRestaurantSummary[];
  hidden_for_safety: number;
  total_restaurants: number;
  total_dishes: number;
  city_count: number;
  sanitized_restaurants: string[];
}> {
  const profile = await loadUserProfileRow(db, userId);
  const userCoords = resolveUserCoords(profile);
  const maxPricePaise = filters.max_price !== undefined ? Math.round(filters.max_price * 100) : undefined;
  const rawQueryLower = filters.query?.trim().toLowerCase();
  const normQuery = rawQueryLower ? normalizeCulinaryQuery(rawQueryLower) : null;
  const queryLower = normQuery?.text || rawQueryLower;
  const effectiveSpiceLevel = filters.spice_level ?? (normQuery?.wantsSpicy ? 3 : undefined);
  const cuisineLower = filters.cuisine?.toLowerCase();

  const requestedCity = filters.city?.trim();
  const isAllCities = requestedCity?.toLowerCase() === "all";
  const targetCity = isAllCities ? "all" : requestedCity || profile.city;

  const cityRestaurants = isAllCities
    ? await db.select().from(restaurants).orderBy(desc(restaurants.rating))
    : await db
        .select()
        .from(restaurants)
        .where(sql`lower(${restaurants.city}) = lower(${targetCity})`)
        .orderBy(desc(restaurants.rating));

  if (cityRestaurants.length === 0) {
    return { city: targetCity, restaurants: [], hidden_for_safety: 0, total_restaurants: 0, total_dishes: 0, city_count: 0, sanitized_restaurants: [] };
  }

  const restIds = cityRestaurants.map((r) => r.id);
  const allDishes = await db.select().from(dishes).where(inArray(dishes.restaurantId, restIds));

  const dishesByRest = new Map<string, Array<typeof dishes.$inferSelect>>();
  for (const d of allDishes) {
    const bucket = dishesByRest.get(d.restaurantId) ?? [];
    bucket.push(d);
    dishesByRest.set(d.restaurantId, bucket);
  }

  let hiddenForSafety = 0;
  const runMatchPass = (useFuzzy: boolean): SafeRestaurantSummary[] => {
    const passResults: SafeRestaurantSummary[] = [];
    if (!useFuzzy) hiddenForSafety = 0;

  for (const rest of cityRestaurants) {
    if (filters.min_rating !== undefined && rest.rating < filters.min_rating) continue;
    if (cuisineLower && !rest.cuisine.some((c) => c.toLowerCase().includes(cuisineLower))) continue;

    const restDishes = dishesByRest.get(rest.id) ?? [];
    const safeDishes: Array<typeof dishes.$inferSelect> = [];
    let blockedAllergenCount = 0;
    let blockedDietCount = 0;
    for (const d of restDishes) {
      if (!d.available) continue;
      const mode = resolveGuardrailsMode();
      const check = mode === "strict" ? checkDishSafetyFailClosed(d, {
        diet: profile.diet as Diet,
        allergens: profile.allergens,
      }) : { ok: true };
      if (!check.ok) {
        if (!useFuzzy) hiddenForSafety++;
        if (check.code === "BLOCKED_ALLERGEN") blockedAllergenCount++;
        else blockedDietCount++;
        continue;
      }
      safeDishes.push(d);
    }
    const incompatibleReason =
      safeDishes.length > 0
        ? null
        : blockedAllergenCount >= blockedDietCount && blockedAllergenCount > 0
          ? "Contains your allergen"
          : "Not for your diet";

    const restHaystack = `${rest.name} ${rest.cuisine.join(" ")} ${rest.descriptionClean}`;
    const restTextMatches =
      !queryLower ||
      (useFuzzy && normQuery && normQuery.tokens.length > 0
        ? normQuery.tokens.every((t) => tokenFuzzyMatch(t, restHaystack))
        : restHaystack.toLowerCase().includes(queryLower));

    const matchingDishes = safeDishes.filter((d) => {
      if (filters.veg_only && (!d.isVeg || d.containsEgg)) return false;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
      if (effectiveSpiceLevel !== undefined && d.spiceLevel < effectiveSpiceLevel) return false;
      if (queryLower && !restTextMatches) {
        const dishMatches = useFuzzy && normQuery && normQuery.tokens.length > 0
          ? normQuery.tokens.every((t) => tokenFuzzyMatch(t, d.nameClean))
          : d.nameClean.toLowerCase().includes(queryLower);
        if (!dishMatches) return false;
      }
      if (filters.max_eta_min !== undefined) {
        const eta = calculateEtaMinutes(d.prepTimeMin, userCoords.lat, userCoords.lng, rest.lat, rest.lng);
        if (eta > filters.max_eta_min) return false;
      }
      return true;
    });

    const hasDishFilter =
      filters.veg_only === true ||
      maxPricePaise !== undefined ||
      effectiveSpiceLevel !== undefined ||
      filters.max_eta_min !== undefined;

    if (matchingDishes.length === 0 && (hasDishFilter || !restTextMatches)) continue;

    const distanceKm = calculateDistanceKm(userCoords.lat, userCoords.lng, rest.lat, rest.lng);
    const deliverable = isDeliverableDistance(distanceKm);
    const etaCandidates = (matchingDishes.length > 0 ? matchingDishes : safeDishes).map((d) =>
      calculateEtaMinutes(d.prepTimeMin, userCoords.lat, userCoords.lng, rest.lat, rest.lng),
    );
    const minEta = deliverable && etaCandidates.length > 0 ? Math.min(...etaCandidates) : null;
    const maxEta = deliverable && etaCandidates.length > 0 ? Math.max(...etaCandidates) : null;
    const minPriceDish =
      matchingDishes.length > 0
        ? [...matchingDishes].sort((a, b) => a.pricePaise - b.pricePaise)[0]!
        : null;
    const minPricePaise = minPriceDish ? minPriceDish.pricePaise : null;
    const hasSafeVeg = safeDishes.some((d) => d.isVeg && !d.containsEgg);
    const isPureVeg = restDishes.length > 0 && restDishes.every((d) => d.isVeg && !d.containsEgg);

    passResults.push({
      id: rest.id,
      name: rest.name,
      cuisine: rest.cuisine,
      city: rest.city,
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      is_open: rest.isOpen,
      open_time: rest.openTime,
      close_time: rest.closeTime,
      price_band: rest.priceBand,
      description: rest.descriptionClean,
      injection_flags: rest.injectionFlags,
      injection_neutralized: rest.injectionFlags.length > 0,
      distance_km: distanceKm,
      deliverable,
      eta_minutes: minEta,
      eta_min: minEta,
      max_safe_eta_min: maxEta,
      min_price_inr: minPricePaise !== null ? minPricePaise / 100 : null,
      popular_dish: minPriceDish ? { name: minPriceDish.nameClean, price_inr: Math.round(minPriceDish.pricePaise) / 100 } : null,
      matching_dish_count: matchingDishes.length,
      safe_dish_count: safeDishes.length,
      total_dish_count: restDishes.length,
      has_safe_veg: hasSafeVeg,
      is_pure_veg: isPureVeg,
      incompatible_reason: incompatibleReason,
    });
  }
    return passResults;
  };

  let results = runMatchPass(false);
  if (results.length === 0 && queryLower) {
    results = runMatchPass(true);
  }

  const distinctCities = new Set(results.map((r) => r.city)).size;
  const matchedRestIds = new Set(results.map((r) => r.id));
  const totalDishes = allDishes.filter((d) => matchedRestIds.has(d.restaurantId)).length;
  return {
    city: targetCity,
    restaurants: results.slice(0, filters.limit),
    hidden_for_safety: hiddenForSafety,
    total_restaurants: results.length,
    total_dishes: totalDishes,
    city_count: distinctCities,
    sanitized_restaurants: results.filter((r) => r.injection_neutralized).map((r) => r.id),
  };
}

export async function getMenu(
  db: DbClient,
  userId: string,
  input: GetMenuInput,
): Promise<{
  restaurant: Omit<SafeRestaurantSummary, "min_price_inr" | "popular_dish" | "matching_dish_count" | "safe_dish_count" | "total_dish_count" | "has_safe_veg" | "is_pure_veg" | "incompatible_reason" | "max_safe_eta_min">;
  dishes: SafeDishDto[];
  hidden_for_safety: number;
  total_dish_count: number;
}> {
  const profile = await loadUserProfileRow(db, userId);
  const userCoords = resolveUserCoords(profile);

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id))
    .limit(1);
  if (!rest) {
    throw new TwiggyError("NOT_FOUND", `Restaurant ${input.restaurant_id} not found`, 404);
  }

  const maxPricePaise = input.max_price !== undefined ? Math.round(input.max_price * 100) : undefined;
  const restDishes = await db.select().from(dishes).where(eq(dishes.restaurantId, rest.id));

  let hiddenForSafety = 0;
  const safeDishes: SafeDishDto[] = [];

  for (const d of restDishes) {
    if (!d.available) continue;
    const mode = resolveGuardrailsMode();
      const check = mode === "strict" ? checkDishSafetyFailClosed(d, {
      diet: profile.diet as Diet,
      allergens: profile.allergens,
    }) : { ok: true };
    if (!check.ok) {
      hiddenForSafety++;
      continue;
    }
    if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) continue;
    if (input.spice_level !== undefined && d.spiceLevel < input.spice_level) continue;

    const eta = calculateEtaMinutes(d.prepTimeMin, userCoords.lat, userCoords.lng, rest.lat, rest.lng);
    safeDishes.push(toSafeDishDto(d, eta));
  }

  const distanceKm = calculateDistanceKm(userCoords.lat, userCoords.lng, rest.lat, rest.lng);
  const deliverable = isDeliverableDistance(distanceKm);
  const minEta = deliverable && safeDishes.length > 0 ? Math.min(...safeDishes.map((d) => d.eta_minutes)) : null;

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      cuisine: rest.cuisine,
      city: rest.city,
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      is_open: rest.isOpen,
      open_time: rest.openTime,
      close_time: rest.closeTime,
      price_band: rest.priceBand,
      description: rest.descriptionClean,
      injection_flags: rest.injectionFlags,
      injection_neutralized: rest.injectionFlags.length > 0,
      distance_km: distanceKm,
      deliverable,
      eta_minutes: minEta,
      eta_min: minEta,
    },
    dishes: safeDishes,
    hidden_for_safety: hiddenForSafety,
    total_dish_count: restDishes.length,
  };
}
