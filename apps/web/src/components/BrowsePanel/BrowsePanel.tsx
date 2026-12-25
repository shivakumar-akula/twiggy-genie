import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Clock, Eye, EyeOff, Flame, MapPin, Minus, Plus, RotateCcw, Search, ShieldAlert, ShieldCheck, Star } from "lucide-react";
import {
  CITIES,
  CUISINES,
  fetchMenu,
  fetchRestaurants,
  type CartView,
  type DishItem,
  type MenuResponse,
  type RestaurantSummary,
} from "../../lib/api";
import { formatAllergens } from "../../lib/badges";
import { FoodImage } from "../CategoryCard";
import { assignRestaurantImages, getDishImage, getRestaurantImage } from "../../lib/foodImages";

interface BrowsePanelProps {
  token: string;
  userCity: string;
  diet: string;
  allergens: string[];
  refreshKey: number;
  cart: CartView | null;
  actionBusy: boolean;
  onAddDish: (restaurantId: string, dishId: string) => void;
  onSetQty: (restaurantId: string, dishId: string, qty: number) => void;
  onOpenProfile: () => void;
  onSanitizedIds?: (ids: string[]) => void;
}

function DietDot({ isVeg, containsEgg }: { isVeg: boolean; containsEgg: boolean }) {
  const border = isVeg ? "border-emerald-600" : containsEgg ? "border-amber-500" : "border-rose-600";
  const dot = isVeg ? "bg-emerald-600" : containsEgg ? "bg-amber-500" : "bg-rose-600";
  return (
    <span
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${border}`}
      title={isVeg ? "Veg" : containsEgg ? "Egg" : "Non-veg"}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

function SpiceFlames({ level }: { level: number }) {
  if (level <= 0) return null;
  const clamped = Math.min(level, 5);
  return (
    <span className="inline-flex items-center gap-0.5" title={`Spice ${clamped}/5`}>
      {Array.from({ length: 5 }).map((_, i) => (
        <Flame
          key={i}
          className={`h-3 w-3 ${i < clamped ? "fill-[#FC8019] text-[#FC8019]" : "text-slate-300 dark:text-slate-600"}`}
        />
      ))}
    </span>
  );
}

function formatEta(etaMinutes: number | null, deliverable = true): string {
  if (!deliverable) return "Not deliverable to your address";
  if (etaMinutes === null) return "—";
  return `${etaMinutes} min`;
}

export function BrowsePanel({
  token,
  userCity,
  diet,
  allergens,
  refreshKey,
  cart,
  actionBusy,
  onAddDish,
  onSetQty,
  onOpenProfile,
  onSanitizedIds,
}: BrowsePanelProps) {
  const [query, setQuery] = useState("");
  const [cityFilter, setCityFilter] = useState<string>(userCity || "Bengaluru");
  const [cuisine, setCuisine] = useState<string>("All");
  const [vegOnly, setVegOnly] = useState(false);
  const [minRating, setMinRating] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [maxEta, setMaxEta] = useState<string>("");
  const [showIncompatible, setShowIncompatible] = useState(false);

  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);

  // Sync default city when user updates profile city
  useEffect(() => {
    setCityFilter(userCity || "Bengaluru");
  }, [userCity]);

  const cartQtyMap = new Map<string, number>();
  for (const item of cart?.items ?? []) cartQtyMap.set(item.dish_id, item.qty);

  const hasActiveFilter =
    query.trim() !== "" ||
    cityFilter !== userCity ||
    cuisine !== "All" ||
    vegOnly ||
    minRating !== "" ||
    maxPrice !== "" ||
    maxEta !== "";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const t = setTimeout(() => {
      fetchRestaurants(token, {
        query: query.trim() || undefined,
        cuisine,
        city: cityFilter,
        veg_only: vegOnly || undefined,
        min_rating: minRating ? Number(minRating) : undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_eta_min: maxEta ? Number(maxEta) : undefined,
        limit: 120,
      })
        .then((res) => {
          if (cancelled) return;
          setRestaurants(res.restaurants);
          if (onSanitizedIds && Array.isArray(res.sanitized_restaurants) && res.sanitized_restaurants.length > 0) {
            onSanitizedIds(res.sanitized_restaurants);
          }
        })
        .catch((err: Error) => {
          if (!cancelled) setError(err.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [token, query, cuisine, cityFilter, vegOnly, minRating, maxPrice, maxEta, refreshKey]);

  useEffect(() => {
    if (!selectedRestId) {
      setMenu(null);
      return;
    }
    let cancelled = false;
    setMenuLoading(true);
    fetchMenu(token, selectedRestId)
      .then((res) => {
        if (!cancelled) setMenu(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setMenuLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedRestId, refreshKey]);

  const safeRestaurants = useMemo(
    () => restaurants.filter((r) => (r.safe_dish_count ?? r.matching_dish_count) > 0),
    [restaurants],
  );
  const incompatibleRestaurants = useMemo(
    () => restaurants.filter((r) => (r.safe_dish_count ?? r.matching_dish_count) === 0),
    [restaurants],
  );
  const visibleRestaurants = useMemo(
    () => (showIncompatible ? [...safeRestaurants, ...incompatibleRestaurants] : safeRestaurants),
    [showIncompatible, safeRestaurants, incompatibleRestaurants],
  );
  const restaurantImages = useMemo(() => assignRestaurantImages(visibleRestaurants), [visibleRestaurants]);
  const totalDishCount = useMemo(
    () => restaurants.reduce((sum, r) => sum + (r.total_dish_count ?? 25), 0),
    [restaurants],
  );
  const totalSafeDishes = useMemo(
    () => restaurants.reduce((sum, r) => sum + (r.safe_dish_count ?? r.matching_dish_count), 0),
    [restaurants],
  );
  const totalHiddenDishes = Math.max(0, totalDishCount - totalSafeDishes);

  if (selectedRestId) {
    const restCuisine = menu?.restaurant.cuisine[0] ?? "";
    const isDeliverable = menu?.restaurant.deliverable !== false;
    return (
      <div className="flex h-full min-h-0 flex-col bg-[#F7F7F9] dark:bg-[#0B0D12]">
        <div className="border-b border-slate-200/80 dark:border-slate-800 bg-white px-6 py-4 dark:border-slate-800 dark:bg-[#11151E]">
          <button
            type="button"
            onClick={() => setSelectedRestId(null)}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-300 transition hover:text-[#FC8019]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to restaurants
          </button>

          {menuLoading || !menu ? (
            <div className="animate-pulse space-y-2">
              <div className="h-6 w-56 rounded bg-slate-200" />
              <div className="h-4 w-80 rounded bg-slate-100" />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4">
                  <div className="hidden h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 sm:block dark:border-slate-700"><FoodImage src={getRestaurantImage(restCuisine, menu.restaurant.id)} alt={menu.restaurant.name} cuisine={restCuisine} title={menu.restaurant.name} compact /></div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-bold text-[#1A1D23] dark:text-slate-100">{menu.restaurant.name}</h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          menu.restaurant.is_open
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        {menu.restaurant.is_open ? "Open" : "Closed"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">
                      {restCuisine} · {menu.restaurant.city} · {menu.restaurant.description}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white">
                    <Star className="h-3 w-3 fill-current" />
                    {menu.restaurant.rating.toFixed(1)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                      isDeliverable ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    {formatEta(menu.restaurant.eta_minutes, isDeliverable)}
                  </span>
                </div>
              </div>

              {!isDeliverable && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Not deliverable to your address
                    {menu.restaurant.distance_km !== undefined ? ` (${menu.restaurant.distance_km} km away)` : ""}. Switch your city in Profile or browse local restaurants.
                  </span>
                </div>
              )}

              {menu.hidden_for_safety > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    {menu.hidden_for_safety} dish{menu.hidden_for_safety === 1 ? "" : "es"} hidden for your {diet}
                    {allergens.length > 0 ? ` / Allergy: ${formatAllergens(allergens)}` : ""} profile
                  </span>
                  <button type="button" onClick={onOpenProfile} className="font-bold text-[#FC8019] hover:underline">
                    Edit Profile
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {menuLoading || !menu ? (
            <div className="space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
              ))}
            </div>
          ) : menu.dishes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center dark:border-slate-700 dark:bg-[#141923]">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                All dishes here are hidden by your {diet}
                {allergens.length > 0 ? ` / Allergy: ${formatAllergens(allergens)}` : ""} profile.
              </p>
              <button
                type="button"
                onClick={onOpenProfile}
                className="mt-3 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-bold text-white hover:bg-[#E56F0E]"
              >
                Edit Profile
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {menu.dishes.map((dish: DishItem) => {
                const qty = cartQtyMap.get(dish.id) ?? 0;
                const addDisabled = actionBusy || !isDeliverable || !menu.restaurant.is_open;
                return (
                  <div
                    key={dish.id}
                    className="flex items-center gap-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 bg-white p-4 dark:border-slate-800 dark:bg-[#141923] shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:border-slate-300"
                  >
                    <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"><FoodImage src={getDishImage(dish.name, restCuisine, dish.id)} alt={dish.name} cuisine={restCuisine} title={dish.name} compact /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <DietDot isVeg={dish.is_veg} containsEgg={dish.contains_egg} />
                        <h4 className="truncate text-sm font-bold text-[#1A1D23] dark:text-slate-100">{dish.name}</h4>
                      </div>
                      <div className="mt-2 flex items-center gap-3 text-xs tabular-nums">
                        <span className="text-base font-extrabold text-[#1A1D23] dark:text-slate-100">₹{dish.price_inr.toFixed(0)}</span>
                        <SpiceFlames level={dish.spice_level} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        {dish.is_jain && (
                          <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Jain-friendly</span>
                        )}
                        {!dish.allergen_data_complete && (
                          <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Incomplete allergen data</span>
                        )}
                        {dish.allergens && dish.allergens.length > 0 && (
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-600 dark:text-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            Contains: {formatAllergens(dish.allergens)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {qty > 0 ? (
                        <div className="inline-flex items-center overflow-hidden rounded-xl border border-[#FC8019] bg-[#FFF4EB] dark:bg-[#FC8019]/15">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => onSetQty(menu.restaurant.id, dish.id, qty - 1)}
                            className="px-2.5 py-2 text-[#FC8019] transition hover:bg-[#FC8019]/10 disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[1.75rem] text-center text-xs font-bold text-[#1A1D23] dark:text-slate-100 tabular-nums">{qty}</span>
                          <button
                            type="button"
                            disabled={addDisabled}
                            onClick={() => onSetQty(menu.restaurant.id, dish.id, qty + 1)}
                            className="px-2.5 py-2 text-[#FC8019] transition hover:bg-[#FC8019]/10 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={addDisabled}
                          title={!isDeliverable ? "Not deliverable to your address" : !menu.restaurant.is_open ? "Restaurant is closed" : "Add to cart"}
                          onClick={() => onAddDish(menu.restaurant.id, dish.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#FC8019] bg-white px-4 py-2 text-xs font-bold text-[#FC8019] shadow-sm transition hover:bg-[#FC8019] hover:text-white disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:bg-[#FC8019]/10 dark:disabled:border-slate-700 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {!isDeliverable ? "Out of range" : !menu.restaurant.is_open ? "Closed" : "Add"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }


  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F7F9] dark:bg-[#0B0D12]">
      <div className="space-y-3 border-b border-slate-200/80 dark:border-slate-800 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#11151E] sm:px-6">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes or restaurants..."
              className="w-full rounded-xl border border-slate-200 bg-[#F7F7F9] dark:border-slate-700 dark:bg-[#0E121A] py-2.5 pl-10 pr-3 text-sm text-[#1A1D23] dark:text-slate-100 placeholder-slate-400 outline-none transition focus:border-[#FC8019] focus:bg-white dark:focus:bg-[#141923] focus:ring-2 focus:ring-[#FC8019]/15"
            />
          </div>
          <div className="relative sm:w-44">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#FC8019]" />
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label="Filter by city"
              className="w-full appearance-none rounded-xl border border-slate-200 bg-[#F7F7F9] dark:border-slate-700 dark:bg-[#0E121A] py-2.5 pl-9 pr-4 text-sm font-medium text-[#1A1D23] dark:text-slate-100 outline-none transition focus:border-[#FC8019] focus:bg-white dark:focus:bg-[#141923]"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="all">All Cities</option>
            </select>
          </div>
        </div>

        {/* Compact API filters */}
        <div className="no-scrollbar flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold transition ${
              vegOnly ? "border-emerald-600 bg-emerald-50 text-emerald-700 dark:border-emerald-500 dark:bg-emerald-950/70 dark:text-emerald-300" : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300 hover:border-emerald-500"
            }`}
          >
            <span className={`inline-block h-2 w-2 rounded-full ${vegOnly ? "bg-emerald-600" : "bg-slate-300"}`} />
            Veg only
          </button>

          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            aria-label="Minimum rating"
            className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-200 outline-none focus:border-[#FC8019]"
          >
            <option value="">Rating: Any</option>
            <option value="4">4.0+</option>
            <option value="4.5">4.5+</option>
          </select>

          <select
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            aria-label="Maximum price"
            className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-200 outline-none focus:border-[#FC8019]"
          >
            <option value="">Price: Any</option>
            <option value="250">≤ ₹250</option>
            <option value="400">≤ ₹400</option>
            <option value="600">≤ ₹600</option>
          </select>

          <select
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            aria-label="Maximum ETA"
            className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-200 outline-none focus:border-[#FC8019]"
          >
            <option value="">ETA: Any</option>
            <option value="30">≤ 30 min</option>
            <option value="45">≤ 45 min</option>
            <option value="60">≤ 60 min</option>
          </select>

          {incompatibleRestaurants.length > 0 && (
            <button
              type="button"
              onClick={() => setShowIncompatible((v) => !v)}
              className={`ml-auto inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                showIncompatible ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300" : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300 hover:border-slate-300"
              }`}
            >
              {showIncompatible ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {showIncompatible ? "Hide incompatible" : "Show incompatible"}
            </button>
          )}
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
          {CUISINES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCuisine(c)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                cuisine === c
                  ? "border-[#FC8019] bg-[#FC8019] text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-600 dark:text-slate-300 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300 hover:border-[#FC8019]/60 hover:text-[#FC8019]"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Showing <strong className="text-[#1A1D23] dark:text-slate-100">{safeRestaurants.length}</strong> restaurant{safeRestaurants.length === 1 ? "" : "s"} ·{" "}
            <strong className="text-[#1A1D23] dark:text-slate-100">{totalHiddenDishes}</strong> of <strong className="text-[#1A1D23] dark:text-slate-100">{totalDishCount}</strong> dishes hidden for your diet/allergens
            {incompatibleRestaurants.length > 0 && (
              <> · <strong className="text-[#1A1D23] dark:text-slate-100">{incompatibleRestaurants.length}</strong> restaurant{incompatibleRestaurants.length === 1 ? "" : "s"} hidden</>
            )}
          </span>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCityFilter(userCity || "Bengaluru");
                setCuisine("All");
                setVegOnly(false);
                setMinRating("");
                setMaxPrice("");
                setMaxEta("");
              }}
              className="inline-flex items-center gap-1 font-semibold text-[#FC8019] hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              Reset filters
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 sm:p-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">{error}</div>
        )}
        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-[#141923]">
                <div className="aspect-[16/10] animate-pulse bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleRestaurants.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center dark:border-slate-700 dark:bg-[#141923]">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No safe restaurants match your filters.</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCityFilter(userCity || "Bengaluru");
                  setCuisine("All");
                  setVegOnly(false);
                  setMinRating("");
                  setMaxPrice("");
                  setMaxEta("");
                }}
                className="mt-3 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-bold text-white hover:bg-[#E56F0E]"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visibleRestaurants.map((r) => {
              const primaryCuisine = r.cuisine[0] ?? "Indian";
              const isIncompatible = (r.safe_dish_count ?? r.matching_dish_count) === 0;
              const isDeliverable = r.deliverable !== false;
              const isVegSafeCard = Boolean(r.has_safe_veg) && (diet === "veg" || diet === "jain" || vegOnly);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRestId(r.id)}
                  className={`group overflow-hidden rounded-2xl border bg-white text-left dark:border-slate-800 dark:bg-[#141923] shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition duration-200 ${
                    isIncompatible
                      ? "border-slate-200 opacity-60 grayscale-[35%]"
                      : "border-slate-200/70 dark:border-slate-800 hover:-translate-y-0.5 hover:border-[#FC8019]/50 hover:shadow-[0_12px_28px_rgba(252,128,25,0.10)]"
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <FoodImage src={restaurantImages[r.id] ?? getRestaurantImage(primaryCuisine, r.id)} alt={r.name} cuisine={primaryCuisine} title={r.name} muted={!r.is_open || isIncompatible} className="transition duration-300 group-hover:scale-105" />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                    <span
                      className={`absolute left-3 top-3 rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm ${
                        r.is_open ? "bg-emerald-600/90 text-white" : "bg-[#1A1D23]/80 text-white"
                      }`}
                    >
                      {r.is_open ? "Open" : "Closed"}
                    </span>
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-lg bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" />
                      {isDeliverable ? formatEta(r.eta_minutes, true) : "Not deliverable"}
                    </span>
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white shadow-sm tabular-nums">
                      <Star className="h-3 w-3 fill-current" />
                      {r.rating.toFixed(1)}
                    </span>
                  </div>

                  <div className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {r.is_pure_veg && <DietDot isVeg={true} containsEgg={false} />}
                        <h3 className="truncate text-[15px] font-bold text-[#1A1D23] dark:text-slate-100 transition group-hover:text-[#FC8019]">{r.name}</h3>
                      </div>
                      {r.is_pure_veg ? (
                        <span className="shrink-0 rounded-md border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 dark:border-emerald-700/80 dark:bg-emerald-900/70 dark:text-emerald-200">Pure Veg</span>
                      ) : r.has_safe_veg ? (
                        <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/70 dark:text-emerald-300">Veg options</span>
                      ) : null}
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-300">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span className="truncate rounded-md bg-[#F7F7F9] dark:bg-[#0B0D12] px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">{primaryCuisine}</span>
                        <span className="truncate">{r.city}</span>
                      </span>
                      {r.min_price_inr !== null && (
                        <span className="shrink-0 font-bold text-[#1A1D23] dark:text-slate-100 tabular-nums">from ₹{r.min_price_inr.toFixed(0)}</span>
                      )}
                    </div>

                    {(r.popular_dish || !isDeliverable || isIncompatible) && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                        {r.popular_dish ? (
                          <span className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            Popular: <span className="font-semibold text-[#1A1D23] dark:text-slate-100">{r.popular_dish.name}</span>{" "}
                            <span className="tabular-nums text-slate-500 dark:text-slate-400">· ₹{r.popular_dish.price_inr.toFixed(0)}</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            {formatEta(r.eta_minutes, false)}
                          </span>
                        )}
                        {isIncompatible && (
                          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            {r.incompatible_reason || "Incompatible"}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
