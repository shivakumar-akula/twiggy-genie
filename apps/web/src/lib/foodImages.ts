export const CUISINE_IMAGE_POOLS: Record<string, string[]> = {
  desserts: [
    "/food/dishes/chocolate-cake.jpg",
    "/food/dishes/gulab-jamun.jpg",
    "/food/dishes/rasmalai.jpg",
    "/food/dishes/ice-cream-sundae.jpg",
    "/food/dishes/jalebi.jpg",
    "/food/dishes/peanut-chikki.jpg",
  ],
  "south indian": [
    "/food/dishes/masala-dosa.jpg",
    "/food/dishes/idli-sambar.jpg",
    "/food/dishes/onion-uttapam.jpg",
    "/food/dishes/medu-vada.jpg",
    "/food/dishes/lemon-rice.jpg",
  ],
  "north indian": [
    "/food/dishes/butter-chicken-naan.jpg",
    "/food/dishes/dal-makhani.jpg",
    "/food/dishes/paneer-tikka-masala.jpg",
    "/food/dishes/chole-bhature.jpg",
    "/food/dishes/veg-thali.jpg",
  ],
  biryani: [
    "/food/dishes/hyderabadi-biryani.jpg",
    "/food/dishes/veg-biryani.jpg",
    "/food/dishes/handi-biryani.jpg",
    "/food/dishes/biryani-raita.jpg",
  ],
  chinese: [
    "/food/dishes/hakka-noodles.jpg",
    "/food/dishes/veg-fried-rice.jpg",
    "/food/dishes/gobi-manchurian.jpg",
    "/food/dishes/steamed-momos.jpg",
  ],
  "street food": [
    "/food/dishes/samosa-chutney.jpg",
    "/food/dishes/pav-bhaji.jpg",
    "/food/dishes/pani-puri.jpg",
    "/food/dishes/vada-pav.jpg",
    "/food/dishes/kathi-roll.jpg",
  ],
  healthy: [
    "/food/dishes/salad-bowl.jpg",
    "/food/dishes/smoothie-bowl.jpg",
    "/food/dishes/grilled-vegetables.jpg",
    "/food/dishes/sprouts-chaat.jpg",
  ],
  seafood: [
    "/food/dishes/fish-curry-rice.jpg",
    "/food/dishes/fried-fish.jpg",
    "/food/dishes/garlic-prawns.jpg",
  ],
};

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getPool(cuisine?: string): { key: string; pool: string[] } {
  const key = (cuisine ?? "").trim().toLowerCase();
  const pool = CUISINE_IMAGE_POOLS[key] ?? CUISINE_IMAGE_POOLS["north indian"]!;
  return { key: CUISINE_IMAGE_POOLS[key] ? key : "north indian", pool };
}

/**
 * Deterministic fallback single-restaurant image lookup keyed strictly by cuisine + restaurantId.
 */
export function getRestaurantImage(cuisine: string, restaurantId?: string): string {
  const { pool } = getPool(cuisine);
  const idx = restaurantId ? stableHash(restaurantId) % pool.length : 0;
  return pool[idx]!;
}

/**
 * Assigns non-repeating local food images across the currently visible restaurant grid.
 *
 * Rules:
 * 1) Always draws from the restaurant's cuisine pool (never popular_dish).
 * 2) Tracks used images per cuisine so every variant is used before repeating.
 * 3) Avoids matching adjacent cards (index - 1 and 3-column row above index - 3).
 */
export function assignRestaurantImages(
  restaurants: ReadonlyArray<{ id: string; cuisine: ReadonlyArray<string> }>,
): Record<string, string> {
  const result: Record<string, string> = {};
  const placed: string[] = [];
  const usedByCuisine = new Map<string, Set<string>>();

  for (let i = 0; i < restaurants.length; i++) {
    const rest = restaurants[i]!;
    const { key, pool } = getPool(rest.cuisine[0]);
    let used = usedByCuisine.get(key);
    if (!used) {
      used = new Set<string>();
      usedByCuisine.set(key, used);
    }

    const blockedNeighbors = new Set<string>();
    if (i > 0 && placed[i - 1]) blockedNeighbors.add(placed[i - 1]!);
    if (i >= 3 && placed[i - 3]) blockedNeighbors.add(placed[i - 3]!);

    const start = stableHash(rest.id) % pool.length;
    const rotated: string[] = [];
    for (let offset = 0; offset < pool.length; offset++) {
      rotated.push(pool[(start + offset) % pool.length]!);
    }

    // Priority 1: unused in cuisine AND not colliding with neighbors
    let chosen = rotated.find((src) => !used!.has(src) && !blockedNeighbors.has(src));

    // Priority 2: unused in cuisine (even if pool is tight around neighbors)
    if (!chosen) {
      chosen = rotated.find((src) => !used!.has(src));
    }

    // Priority 3: cuisine pool exhausted -> pick one not colliding with neighbors and reset cycle
    if (!chosen) {
      chosen = rotated.find((src) => !blockedNeighbors.has(src)) ?? rotated[0]!;
      used.clear();
    }

    used.add(chosen);
    placed.push(chosen);
    result[rest.id] = chosen;
  }

  return result;
}

// Longest / most-specific word-boundary rules first.
const DISH_KEYWORDS: Array<[RegExp, string]> = [
  [/\bpeanut\s+chikki\b|\bchikki\b/i, "/food/dishes/peanut-chikki.jpg"],
  [/\bgulab\s+jamun\b/i, "/food/dishes/gulab-jamun.jpg"],
  [/\brasmalai\b|\bras\s+malai\b/i, "/food/dishes/rasmalai.jpg"],
  [/\bjalebi\b/i, "/food/dishes/jalebi.jpg"],
  [/\bice\s*cream\b|\bsundae\b|\bkulfi\b/i, "/food/dishes/ice-cream-sundae.jpg"],
  [/\bcake\b|\bbrownie\b|\bpastry\b/i, "/food/dishes/chocolate-cake.jpg"],

  [/\bmysore\s+masala\s+dosa\b|\bmasala\s+dosa\b|\bdosa\b/i, "/food/dishes/masala-dosa.jpg"],
  [/\bidli\b/i, "/food/dishes/idli-sambar.jpg"],
  [/\buttapa?m\b|\boothappam\b/i, "/food/dishes/onion-uttapam.jpg"],
  [/\bvada\s+pav\b|\bwada\s+pav\b/i, "/food/dishes/vada-pav.jpg"],
  [/\bmedu\s+vada\b|\bvada\b/i, "/food/dishes/medu-vada.jpg"],
  [/\blemon\s+rice\b|\bchitranna\b/i, "/food/dishes/lemon-rice.jpg"],

  [/\bbutter\s+chicken\b|\bmurgh\s+makhani\b|\bnaan\b/i, "/food/dishes/butter-chicken-naan.jpg"],
  [/\bdal\s+makhani\b|\bdal\b/i, "/food/dishes/dal-makhani.jpg"],
  [/\bpaneer\s+tikka\b|\bpaneer\b|\btikka\b/i, "/food/dishes/paneer-tikka-masala.jpg"],
  [/\bchole\b|\bchana\s+masala\b|\bbhature\b/i, "/food/dishes/chole-bhature.jpg"],
  [/\bthali\b/i, "/food/dishes/veg-thali.jpg"],

  [/\bhyderabadi\b.*\bbiryani\b/i, "/food/dishes/hyderabadi-biryani.jpg"],
  [/\bveg\b.*\bbiryani\b|\bvegetable\s+biryani\b/i, "/food/dishes/veg-biryani.jpg"],
  [/\bhandi\b.*\bbiryani\b|\bmatka\b.*\bbiryani\b|\bdum\b.*\bbiryani\b/i, "/food/dishes/handi-biryani.jpg"],
  [/\braita\b.*\bbiryani\b|\bbiryani\b.*\braita\b/i, "/food/dishes/biryani-raita.jpg"],

  [/\bschezwan\s+fried\s+rice\b|\bfried\s+rice\b/i, "/food/dishes/veg-fried-rice.jpg"],
  [/\bhakka\b|\bnoodles\b|\bchow\s*mein\b/i, "/food/dishes/hakka-noodles.jpg"],
  [/\bmanchurian\b/i, "/food/dishes/gobi-manchurian.jpg"],
  [/\bmomo(s)?\b/i, "/food/dishes/steamed-momos.jpg"],

  [/\bpav\s+bhaji\b/i, "/food/dishes/pav-bhaji.jpg"],
  [/\bpani\s+puri\b|\bgolgappa\b|\bpuchka\b/i, "/food/dishes/pani-puri.jpg"],
  [/\bsamosa\b/i, "/food/dishes/samosa-chutney.jpg"],
  [/\bkathi\s+roll\b|\bkati\s+roll\b|\broll\b/i, "/food/dishes/kathi-roll.jpg"],

  [/\bsprouts?\b/i, "/food/dishes/sprouts-chaat.jpg"],
  [/\bsmoothie\b|\bacai\b/i, "/food/dishes/smoothie-bowl.jpg"],
  [/\bgrilled\b|\broasted\b/i, "/food/dishes/grilled-vegetables.jpg"],
  [/\bsalad\b|\bquinoa\b|\bbowl\b/i, "/food/dishes/salad-bowl.jpg"],

  [/\bprawn(s)?\b|\bshrimp\b/i, "/food/dishes/garlic-prawns.jpg"],
  [/\bfish\s+fry\b|\bfried\s+fish\b|\brava\s+fish\b/i, "/food/dishes/fried-fish.jpg"],
  [/\bfish\b|\bcrab\b|\bseafood\b/i, "/food/dishes/fish-curry-rice.jpg"],
];

/**
 * Matches specific dish keywords first, then falls back deterministically into the cuisine pool using dishId.
 */
export function getDishImage(dishName: string, cuisine?: string, dishId?: string): string {
  for (const [pattern, src] of DISH_KEYWORDS) {
    if (pattern.test(dishName)) return src;
  }
  const { pool } = getPool(cuisine);
  const key = dishId || dishName || cuisine || "dish";
  return pool[stableHash(key) % pool.length]!;
}
