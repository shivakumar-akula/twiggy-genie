import { useEffect, useState } from "react";
import { ArrowLeft, Clock, MapPin, Minus, Plus, RotateCcw, Search, ShieldCheck, Star } from "lucide-react";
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
import { getDishImage, getRestaurantImage, handleImageFallback } from "../../lib/images";

interface BrowsePanelProps {
  token: string;
  diet: string;
  allergens: string[];
  refreshKey: number;
  cart: CartView | null;
  actionBusy: boolean;
  onAddDish: (restaurantId: string, dishId: string) => void;
  onSetQty: (restaurantId: string, dishId: string, qty: number) => void;
  onOpenProfile: () => void;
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

function SpiceDots({ level }: { level: number }) {
  if (level <= 0) return null;
  const clamped = Math.min(level, 5);
  return (
    <span className="inline-flex items-center gap-0.5" title={`Spice ${clamped}/5`}>
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={i}
          className={`h-1.5 w-1.5 rounded-full ${i < clamped ? "bg-[#FC8019]" : "bg-slate-200"}`}
        />
      ))}
    </span>
  );
}

export function BrowsePanel({
  token,
  diet,
  allergens,
  refreshKey,
  cart,
  actionBusy,
  onAddDish,
  onSetQty,
  onOpenProfile,
}: BrowsePanelProps) {
  const [query, setQuery] = useState("");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [cuisine, setCuisine] = useState<string>("All");
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [totalRestaurants, setTotalRestaurants] = useState(0);
  const [totalDishes, setTotalDishes] = useState(0);
  const [cityCount, setCityCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);

  const cartQtyMap = new Map<string, number>();
  for (const item of cart?.items ?? []) cartQtyMap.set(item.dish_id, item.qty);

  const hasActiveFilter = query.trim() !== "" || cityFilter !== "all" || cuisine !== "All";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const t = setTimeout(() => {
      fetchRestaurants(token, {
        query: query.trim() || undefined,
        cuisine,
        city: cityFilter,
        limit: 120,
      })
        .then((res) => {
          if (cancelled) return;
          setRestaurants(res.restaurants);
          setTotalRestaurants(res.total_restaurants ?? res.restaurants.length);
          setTotalDishes(res.total_dishes ?? res.restaurants.length * 25);
          setCityCount(res.city_count ?? new Set(res.restaurants.map((r) => r.city)).size);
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
  }, [token, query, cuisine, cityFilter, refreshKey]);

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

  if (selectedRestId) {
    const restCuisine = menu?.restaurant.cuisine[0] ?? "";
    return (
      <div className="flex h-full min-h-0 flex-col bg-[#F7F7F9]">
        <div className="border-b border-slate-200/80 bg-white px-6 py-4">
          <button
            type="button"
            onClick={() => setSelectedRestId(null)}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-[#FC8019]"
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
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                <img
                  src={getRestaurantImage(restCuisine, menu.restaurant.id)}
                  alt={menu.restaurant.name}
                  onError={handleImageFallback}
                  className="hidden h-16 w-24 shrink-0 rounded-xl object-cover sm:block"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-lg font-bold text-[#1A1D23]">
                      {menu.restaurant.name}
                    </h3>
                    {!menu.restaurant.is_open && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Closed
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {restCuisine} · {menu.restaurant.city} · {menu.restaurant.description}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums">
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white">
                  <Star className="h-3 w-3 fill-current" />
                  {menu.restaurant.rating.toFixed(1)}
                </span>
                {menu.restaurant.eta_minutes !== null && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                    <Clock className="h-3 w-3 text-slate-500" />
                    {menu.restaurant.eta_minutes}m
                  </span>
                )}
              </div>
            </div>
          )}

          {menu && menu.hidden_for_safety > 0 && (
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-800">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  <strong>{menu.hidden_for_safety}</strong> dish
                  {menu.hidden_for_safety === 1 ? "" : "es"} hidden by your{" "}
                  <strong>{diet}</strong>
                  {allergens.length > 0 ? ` / no-${allergens.join(", ")}` : ""} profile
                </span>
              </span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="font-semibold text-[#FC8019] underline-offset-2 hover:underline"
              >
                Edit profile
              </button>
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
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <p className="text-sm font-medium text-slate-600">
                All dishes here are hidden by your {diet}
                {allergens.length > 0 ? ` / no-${allergens.join(", ")}` : ""} profile.
              </p>
              <button
                type="button"
                onClick={onOpenProfile}
                className="mt-3 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-bold text-white hover:bg-[#E56F0E]"
              >
                Switch Profile
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {menu.dishes.map((dish: DishItem) => {
                const qty = cartQtyMap.get(dish.id) ?? 0;
                return (
                  <div
                    key={dish.id}
                    className="flex items-center gap-4 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:border-slate-300"
                  >
                    <img
                      src={getDishImage(dish.name, restCuisine, dish.id)}
                      alt={dish.name}
                      loading="lazy"
                      onError={handleImageFallback}
                      className="h-24 w-24 shrink-0 rounded-xl object-cover"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <DietDot isVeg={dish.is_veg} containsEgg={dish.contains_egg} />
                        <h4 className="truncate text-sm font-bold text-[#1A1D23]">{dish.name}</h4>
                      </div>

                      <div className="mt-2 flex items-center gap-3 text-xs tabular-nums">
                        <span className="text-base font-extrabold text-[#1A1D23]">
                          ₹{dish.price_inr.toFixed(0)}
                        </span>
                        <SpiceDots level={dish.spice_level} />
                      </div>

                      {(dish.is_jain || !dish.allergen_data_complete) && (
                        <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                          {dish.is_jain ? "Jain friendly" : ""}
                          {dish.is_jain && !dish.allergen_data_complete ? " · " : ""}
                          {!dish.allergen_data_complete ? "Incomplete allergen data" : ""}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0">
                      {!menu.restaurant.is_open ? (
                        <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                          Closed
                        </span>
                      ) : qty > 0 ? (
                        <div className="inline-flex items-center rounded-xl border border-[#FC8019] bg-[#FFF4EB]">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => onSetQty(menu.restaurant.id, dish.id, qty - 1)}
                            className="px-2.5 py-2 text-[#FC8019] transition hover:bg-[#FC8019]/10 disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[1.75rem] text-center text-xs font-bold text-[#1A1D23] tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => onSetQty(menu.restaurant.id, dish.id, qty + 1)}
                            className="px-2.5 py-2 text-[#FC8019] transition hover:bg-[#FC8019]/10 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => onAddDish(menu.restaurant.id, dish.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#FC8019] bg-white px-4 py-2 text-xs font-bold text-[#FC8019] shadow-sm transition hover:bg-[#FC8019] hover:text-white disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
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
    <div className="flex h-full min-h-0 flex-col bg-[#F7F7F9]">
      {/* Filter bar */}
      <div className="space-y-3 border-b border-slate-200/80 bg-white px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes or restaurants..."
              className="w-full rounded-xl border border-slate-200 bg-[#F7F7F9] py-2.5 pl-10 pr-3 text-sm text-[#1A1D23] placeholder-slate-400 outline-none transition focus:border-[#FC8019] focus:bg-white focus:ring-2 focus:ring-[#FC8019]/15"
            />
          </div>
          <div className="relative sm:w-44">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#FC8019]" />
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label="Filter by city"
              className="w-full appearance-none rounded-xl border border-slate-200 bg-[#F7F7F9] py-2.5 pl-9 pr-4 text-sm font-medium text-[#1A1D23] outline-none transition focus:border-[#FC8019] focus:bg-white"
            >
              <option value="all">All Cities</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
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
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#FC8019]/60 hover:text-[#FC8019]"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="tabular-nums">
            Showing <strong className="text-[#1A1D23]">{totalRestaurants}</strong> restaurant
            {totalRestaurants === 1 ? "" : "s"} •{" "}
            <strong className="text-[#1A1D23]">{totalDishes.toLocaleString("en-IN")}</strong> dishes
            {cityFilter === "all" && cityCount > 0 ? ` across ${cityCount} cities` : ` in ${cityFilter}`}
          </span>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCityFilter("all");
                setCuisine("All");
              }}
              className="inline-flex items-center gap-1 font-semibold text-[#FC8019] hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Appetizing restaurant grid */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="overflow-hidden rounded-2xl bg-white shadow-sm">
                <div className="aspect-[16/10] animate-pulse bg-slate-200" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
            <p className="text-sm font-medium text-slate-600">No restaurants match your filters.</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCityFilter("all");
                  setCuisine("All");
                }}
                className="mt-3 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-bold text-white hover:bg-[#E56F0E]"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {restaurants.map((r) => {
              const primaryCuisine = r.cuisine[0] ?? "Indian";
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRestId(r.id)}
                  className="group overflow-hidden rounded-2xl border border-slate-200/70 bg-white text-left shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-[#FC8019]/50 hover:shadow-[0_12px_28px_rgba(252,128,25,0.10)]"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                    <img
                      src={getRestaurantImage(primaryCuisine, r.id)}
                      alt={`${r.name} — ${primaryCuisine}`}
                      loading="lazy"
                      onError={handleImageFallback}
                      className={`h-full w-full object-cover transition duration-300 group-hover:scale-105 ${
                        !r.is_open ? "grayscale-[45%] opacity-80" : ""
                      }`}
                    />
                    {!r.is_open && (
                      <span className="absolute left-3 top-3 rounded-lg bg-[#1A1D23]/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white backdrop-blur-sm">
                        Closed
                      </span>
                    )}
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white shadow-sm tabular-nums">
                      <Star className="h-3 w-3 fill-current" />
                      {r.rating.toFixed(1)}
                    </span>
                  </div>

                  <div className="p-4">
                    <h3 className="truncate text-[15px] font-bold text-[#1A1D23] transition group-hover:text-[#FC8019]">
                      {r.name}
                    </h3>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                      <span className="truncate">
                        {primaryCuisine} · {r.city}
                      </span>
                      <span className="ml-2 shrink-0 inline-flex items-center gap-1 font-medium text-slate-600 tabular-nums">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {r.eta_minutes !== null ? `${r.eta_minutes}m` : "—"}
                      </span>
                    </div>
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
