const CUISINE_FILES: Record<string, string> = {
  biryani: "/food/cuisines/biryani.jpg",
  "south indian": "/food/cuisines/south-indian.jpg",
  "north indian": "/food/cuisines/north-indian.jpg",
  chinese: "/food/cuisines/chinese.jpg",
  healthy: "/food/cuisines/healthy.jpg",
  "street food": "/food/cuisines/street-food.jpg",
  seafood: "/food/cuisines/seafood.jpg",
  desserts: "/food/cuisines/desserts.jpg",
};

// Longest / most-specific word-boundary rules first (every file verified in apps/web/public/food/dishes/).
// Niche unverified dishes (e.g., chikki, rasmalai, dabeli, vada pav, custard) intentionally fall back
// to their authentic cuisine photo rather than showing a mismatched photo.
const DISH_FILES: Array<[RegExp, string]> = [
  [/\bmysore\s+masala\s+dosa\b/i, "/food/dishes/mysore-dosa.jpg"],
  [/\bchilli\s+paneer\b/i, "/food/dishes/chilli-paneer.jpg"],
  [/\bbutter\s+chicken\b/i, "/food/dishes/butter-chicken.jpg"],
  [/\bschezwan\s+fried\s+rice\b/i, "/food/dishes/fried-rice.jpg"],
  [/\bfried\s+rice\b/i, "/food/dishes/fried-rice.jpg"],
  [/\blemon\s+rice\b/i, "/food/dishes/lemon-rice.jpg"],
  [/\bjeera\s+rice\b/i, "/food/dishes/jeera-rice.jpg"],
  [/\bgulab\s+jamun\b/i, "/food/dishes/gulab-jamun.jpg"],
  [/\bpav\s+bhaji\b/i, "/food/dishes/pav-bhaji.jpg"],
  [/\bkung\s+pao\b/i, "/food/dishes/kung-pao.jpg"],
  [/\bkathi\s+roll\b/i, "/food/dishes/kathi-roll.jpg"],
  [/\bsprouts\s+chaat\b/i, "/food/dishes/sprouts.jpg"],
  [/\bmasala\s+dosa\b/i, "/food/dishes/dosa.jpg"],
  [/\bbiryani\b/i, "/food/dishes/biryani.jpg"],
  [/\bmanchurian\b/i, "/food/dishes/manchurian.jpg"],
  [/\bnoodles\b|\bhakka\b/i, "/food/dishes/noodles.jpg"],
  [/\bbrownie\b/i, "/food/dishes/brownie.jpg"],
  [/\bkhichdi\b/i, "/food/dishes/khichdi.jpg"],
  [/\bpaneer\b/i, "/food/dishes/paneer.jpg"],
  [/\btikka\b/i, "/food/dishes/tikka.jpg"],
  [/\bthali\b/i, "/food/dishes/thali.jpg"],
  [/\bprawn\b|\bshrimp\b/i, "/food/dishes/prawn.jpg"],
  [/\bcrab\b/i, "/food/dishes/crab.jpg"],
  [/\bfish\b/i, "/food/dishes/fish.jpg"],
  [/\bdosa\b/i, "/food/dishes/dosa.jpg"],
  [/\bidli\b/i, "/food/dishes/idli.jpg"],
  [/\bmedu\s+vada\b/i, "/food/dishes/vada.jpg"],
  [/\bupma\b/i, "/food/dishes/upma.jpg"],
  [/\bdal\b/i, "/food/dishes/dal.jpg"],
  [/\bsalad\b|\bquinoa\b/i, "/food/dishes/salad.jpg"],
  [/\bbowl\b/i, "/food/dishes/bowl.jpg"],
  [/\bsamosa\b/i, "/food/dishes/samosa.jpg"],
  [/\bchaat\b|\bpani\s+puri\b|\bbhel\s+puri\b/i, "/food/dishes/chaat.jpg"],
  [/\bcurry\b|\bmasala\b|\brogan\s+josh\b|\bchettinad\b/i, "/food/dishes/curry.jpg"],
];

/**
 * ALWAYS maps a restaurant card strictly by its cuisine (never by restaurant name).
 */
export function getRestaurantImage(cuisine: string): string {
  const key = cuisine.trim().toLowerCase();
  return CUISINE_FILES[key] ?? CUISINE_FILES["north indian"]!;
}

/**
 * Maps a dish by longest specific keyword match, falling back to its cuisine photo.
 */
export function getDishImage(dishName: string, cuisine?: string): string {
  for (const [pattern, src] of DISH_FILES) {
    if (pattern.test(dishName)) return src;
  }
  return getRestaurantImage(cuisine ?? "north indian");
}
