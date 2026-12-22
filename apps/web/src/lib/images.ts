import type { SyntheticEvent } from "react";

const u = (id: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=600&q=80`;

// 77 live-verified HTTP 200 Unsplash food photos grouped strictly by cuisine.
// Healthy contains 100% vegetarian/plant-based bowls, salads, smoothies, and grains (zero chicken/meat).
export const CUISINE_IMAGE_POOLS: Record<string, string[]> = {
  biryani: [
    u("1563379091339-03b21ab4a4f8"),
    u("1589302168068-964664d93dc0"),
    u("1631515243349-e0cb75fb8d3a"),
    u("1633945274405-b6c8069047b0"),
    u("1642821373181-696a54913e93"),
    u("1596797038530-2c107229654b"),
    u("1645177628172-a94c1f96e6db"),
    u("1512058564366-18510be2db19"),
    u("1536304993881-ff6e9eefa2a6"),
    u("1599043513900-ed6fe01d3833"),
  ],
  "south indian": [
    u("1668236543090-82eba5ee5976"),
    u("1589301760014-d929f3979dbc"),
    u("1630383249896-424e482df921"),
    u("1610192244261-3f33de3f55e4"),
    u("1645696301019-35adcc18fc21"),
    u("1567337710282-00832b415979"),
    u("1626132647523-66f5bf380027"),
    u("1505253758473-96b7015fcd40"),
  ],
  "north indian": [
    u("1567188040759-fb8a883dc6d8"),
    u("1603894584373-5ac82b2ae398"),
    u("1585937421612-70a008356fbe"),
    u("1565557623262-b51c2513a641"),
    u("1546833999-b9f581a1996d"),
    u("1610057099443-fde8c4d50f91"),
    u("1631452180519-c014fe946bc7"),
    u("1588166524941-3bf61a9c41db"),
    u("1574484284002-952d92456975"),
    u("1606491956689-2ea866880c84"),
  ],
  chinese: [
    u("1585032226651-759b368d7246"),
    u("1603133872878-684f208fb84b"),
    u("1569718212165-3a8278d5f624"),
    u("1552611052-33e04de081de"),
    u("1525755662778-989d0524087e"),
    u("1534422298391-e4f8c172dddb"),
    u("1563245372-f21724e3856d"),
    u("1617093727343-374698b1b08d"),
    u("1541696432-82c6da8ce7bf"),
  ],
  "street food": [
    u("1601050690117-94f5f6fa8bd7"),
    u("1601050690597-df0568f70950"),
    u("1626700051175-6818013e1d4f"),
    u("1565299507177-b0ac66763828"),
    u("1565299585323-38d6b0865b47"),
    u("1551782450-a2132b4ba21d"),
    u("1528735602780-2552fd46c7af"),
    u("1606755962773-d324e0a13086"),
  ],
  healthy: [
    u("1512621776951-a57141f2eefd"),
    u("1546069901-ba9599a7e63c"),
    u("1540420773420-3366772f4999"),
    u("1490645935967-10de6ba17061"),
    u("1511690656952-34342bb7c2f2"),
    u("1505576399279-565b52d4ac71"),
    u("1543339308-43e59d6b73a6"),
    u("1547592180-85f173990554"),
    u("1502741338009-cac2772e18bc"),
    u("1484723091739-30a097e8f929"),
    u("1525351484163-7529414344d8"),
    u("1494390248081-4e521a5940db"),
  ],
  seafood: [
    u("1519708227418-c8fd9a32b7a2"),
    u("1559737558-2f5a35f4523b"),
    u("1565680018434-b513d5e5fd47"),
    u("1534604973900-c43ab4c2e0ab"),
    u("1467003909585-2f8a72700288"),
    u("1551248429-40975aa4de74"),
    u("1559847844-5315695dadae"),
    u("1615141982883-c7ad0e69fd62"),
    u("1535400255456-984241443b29"),
  ],
  desserts: [
    u("1666190092159-3171cf0fbb12"),
    u("1564355808539-22fda35bed7e"),
    u("1578985545062-69928b1d9587"),
    u("1563805042-7684c019e1cb"),
    u("1551024601-bec78aea704b"),
    u("1587314168485-3236d6710814"),
    u("1488477181946-6428a0291777"),
    u("1551024506-0bccd828d307"),
    u("1509440159596-0249088772ff"),
    u("1558326567-98ae2405596b"),
    u("1565958011703-44f9829ba187"),
  ],
};

function stableIndex(key: string, length: number): number {
  const numMatch = key.match(/(\d+)$/);
  if (numMatch) {
    return (Number(numMatch[1]) * 7 + key.charCodeAt(0)) % length;
  }
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % length;
}

export const FALLBACK_FOOD_IMAGE =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFF4EB"/>
          <stop offset="100%" stop-color="#FFE0C2"/>
        </linearGradient>
      </defs>
      <rect width="600" height="400" fill="url(#g)"/>
      <circle cx="300" cy="185" r="56" fill="#FC8019" fill-opacity="0.16"/>
      <circle cx="300" cy="185" r="34" fill="#FC8019" fill-opacity="0.28"/>
      <text x="300" y="275" font-family="Inter,Arial,sans-serif" font-size="22" font-weight="700" fill="#E56F0E" text-anchor="middle">Twiggy Genie</text>
    </svg>`,
  );

export function handleImageFallback(e: SyntheticEvent<HTMLImageElement>): void {
  const img = e.currentTarget;
  if (img.dataset.fallbackApplied === "true") return;
  img.dataset.fallbackApplied = "true";
  img.src = FALLBACK_FOOD_IMAGE;
}

export function getRestaurantImage(cuisine: string, id: string): string {
  const key = cuisine.trim().toLowerCase();
  const pool = CUISINE_IMAGE_POOLS[key] ?? CUISINE_IMAGE_POOLS["north indian"]!;
  return pool[stableIndex(id, pool.length)]!;
}

const DISH_KEYWORD_RULES: Array<[RegExp, string]> = [
  [/hyderabadi|mutton biryani/i, u("1589302168068-964664d93dc0")],
  [/veg dum|paneer biryani/i, u("1631515243349-e0cb75fb8d3a")],
  [/egg biryani/i, u("1633945274405-b6c8069047b0")],
  [/biryani/i, u("1563379091339-03b21ab4a4f8")],
  [/mysore/i, u("1630383249896-424e482df921")],
  [/dosa/i, u("1668236543090-82eba5ee5976")],
  [/idli/i, u("1589301760014-d929f3979dbc")],
  [/vada/i, u("1626132647523-66f5bf380027")],
  [/upma|pongal|uttapam/i, u("1505253758473-96b7015fcd40")],
  [/lemon rice/i, u("1596797038530-2c107229654b")],
  [/jeera rice/i, u("1536304993881-ff6e9eefa2a6")],
  [/butter chicken|chettinad/i, u("1603894584373-5ac82b2ae398")],
  [/chilli paneer/i, u("1525755662778-989d0524087e")],
  [/paneer tikka salad/i, u("1512621776951-a57141f2eefd")],
  [/paneer/i, u("1567188040759-fb8a883dc6d8")],
  [/tikka/i, u("1565557623262-b51c2513a641")],
  [/dal makhani|dal|chole|rajma/i, u("1546833999-b9f581a1996d")],
  [/khichdi/i, u("1547592180-85f173990554")],
  [/noodles|hakka|chowmein/i, u("1585032226651-759b368d7246")],
  [/schezwan fried rice|fried rice/i, u("1603133872878-684f208fb84b")],
  [/manchurian/i, u("1563245372-f21724e3856d")],
  [/kung pao/i, u("1617093727343-374698b1b08d")],
  [/pav bhaji/i, u("1606491956689-2ea866880c84")],
  [/bhel|pani puri|chaat/i, u("1601050690117-94f5f6fa8bd7")],
  [/sprouts/i, u("1540420773420-3366772f4999")],
  [/vada pav|dabeli/i, u("1551782450-a2132b4ba21d")],
  [/samosa|pakora|naan|roti|paratha|kulcha/i, u("1601050690597-df0568f70950")],
  [/kathi|roll/i, u("1626700051175-6818013e1d4f")],
  [/quinoa|salad/i, u("1546069901-ba9599a7e63c")],
  [/grilled chicken bowl/i, u("1505576399279-565b52d4ac71")],
  [/bowl/i, u("1490645935967-10de6ba17061")],
  [/fish/i, u("1519708227418-c8fd9a32b7a2")],
  [/prawn|shrimp/i, u("1559737558-2f5a35f4523b")],
  [/crab/i, u("1565680018434-b513d5e5fd47")],
  [/gulab jamun|rasmalai|jalebi|chikki|lassi/i, u("1666190092159-3171cf0fbb12")],
  [/brownie/i, u("1564355808539-22fda35bed7e")],
  [/cake/i, u("1578985545062-69928b1d9587")],
  [/ice cream|kulfi/i, u("1563805042-7684c019e1cb")],
  [/custard/i, u("1488477181946-6428a0291777")],
  [/thali/i, u("1610057099443-fde8c4d50f91")],
  [/curry|masala/i, u("1585937421612-70a008356fbe")],
];

export function getDishImage(dishName: string, cuisine?: string, dishId?: string): string {
  // Prefer deterministic per-dish-ID rotation inside matching cuisine pool so adjacent
  // cards in a 25-dish menu always display visibly different photos.
  const nameLower = dishName.toLowerCase();
  const vegHint =
    /paneer|veg |dal |idli|dosa|upma|vada|sambar|salad|quinoa|khichdi|sprouts|chaat|bhel|pani puri|pav bhaji|gulab|rasmalai|brownie|cake|custard|chikki|dabeli|vada pav/i.test(
      nameLower,
    );

  // Use keyword match first when no dishId is supplied, or build a keyword-relevant subpool when dishId is supplied
  if (dishId) {
    const keywordMatches: string[] = [];
    for (const [regex, url] of DISH_KEYWORD_RULES) {
      if (regex.test(dishName) && !keywordMatches.includes(url)) {
        keywordMatches.push(url);
      }
    }
    const cuisineKey = (cuisine ?? "").trim().toLowerCase();
    const cuisinePool = CUISINE_IMAGE_POOLS[cuisineKey] ?? [];
    // Never pull meat/chicken photos into Healthy or obviously veg dishes
    const safePool =
      cuisineKey === "healthy"
        ? CUISINE_IMAGE_POOLS.healthy!
        : vegHint && cuisineKey === "north indian"
          ? CUISINE_IMAGE_POOLS["north indian"]!.filter(
              (url) => !url.includes("1603894584373") && !url.includes("1565557623262") && !url.includes("1588166524941") && !url.includes("1574484284002"),
            )
          : cuisinePool;
    const combined = [...new Set([...keywordMatches, ...safePool])];
    if (combined.length > 0) {
      return combined[stableIndex(dishId, combined.length)]!;
    }
  }

  for (const [regex, url] of DISH_KEYWORD_RULES) {
    if (regex.test(dishName)) return url;
  }
  if (cuisine) return getRestaurantImage(cuisine, dishName);
  return CUISINE_IMAGE_POOLS["north indian"]![0]!;
}
