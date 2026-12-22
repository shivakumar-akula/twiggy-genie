import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
} from "lucide-react";
import type { Diet } from "@twiggy/shared";
import {
  addGroupItemApi,
  ApiError,
  COMMON_ALLERGENS,
  fetchGroupCatalog,
  fetchGroupOrder,
  getStoredToken,
  joinGroupOrderApi,
  loadGroupIntoCartApi,
  type GroupCatalogDish,
  type GroupCatalogRestaurant,
  type GroupOrderView,
} from "../../lib/api";
import { getDishImage, getRestaurantImage, handleImageFallback } from "../../lib/images";

interface GroupOrderPageProps {
  token: string;
}

const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

function formatDietLabel(diet: Diet): string {
  if (diet === "jain") return "Jain";
  if (diet === "veg") return "Veg";
  if (diet === "eggetarian") return "Eggetarian";
  return "Non-Veg";
}

function getStoredMemberId(groupToken: string): string | null {
  try {
    return localStorage.getItem(`twiggy_group_member_${groupToken}`);
  } catch {
    return null;
  }
}

export function GroupOrderPage({ token }: GroupOrderPageProps) {
  const [group, setGroup] = useState<GroupOrderView | null>(null);
  const [restaurants, setRestaurants] = useState<GroupCatalogRestaurant[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [selectedRest, setSelectedRest] = useState<GroupCatalogRestaurant | null>(null);
  const [dishes, setDishes] = useState<GroupCatalogDish[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);

  const [memberId, setMemberId] = useState<string | null>(() => getStoredMemberId(token));
  const [joinName, setJoinName] = useState("");
  const [joinDiet, setJoinDiet] = useState<Diet>("veg");
  const [joinAllergens, setJoinAllergens] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const authToken = getStoredToken();

  const loadGroupAndCatalog = useCallback(
    async (restaurantId?: string | null) => {
      setError(null);
      try {
        const g = await fetchGroupOrder(token);
        setGroup(g);

        const targetRestId = restaurantId ?? g.restaurant?.id ?? null;
        if (targetRestId) {
          const cat = await fetchGroupCatalog(token, targetRestId);
          setSelectedRestId(targetRestId);
          setSelectedRest(cat.restaurant ?? null);
          setDishes(cat.dishes ?? []);
          setHiddenCount(cat.hidden_for_safety);
        } else {
          const cat = await fetchGroupCatalog(token);
          setSelectedRestId(null);
          setSelectedRest(null);
          setDishes([]);
          setRestaurants(cat.restaurants ?? []);
          setHiddenCount(cat.hidden_for_safety);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load group order");
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadGroupAndCatalog();
  }, [loadGroupAndCatalog]);

  const toggleJoinAllergen = (allergen: string) => {
    setJoinAllergens((prev) =>
      prev.includes(allergen) ? prev.filter((a) => a !== allergen) : [...prev, allergen],
    );
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinName.trim()) {
      setError("Please enter your name to join.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await joinGroupOrderApi(token, {
        display_name: joinName.trim(),
        diet: joinDiet,
        allergens: joinAllergens,
      });
      setMemberId(res.member_id);
      try {
        localStorage.setItem(`twiggy_group_member_${token}`, res.member_id);
      } catch {
        // ignore
      }
      setNotice(
        `Joined! Group Safety Lock updated to ${formatDietLabel(res.effective_diet)}${
          res.effective_allergens.length > 0 ? ` · No ${res.effective_allergens.join(", ")}` : ""
        }.`,
      );
      await loadGroupAndCatalog(selectedRestId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join group");
    } finally {
      setBusy(false);
    }
  };

  const handleAddDish = async (dishId: string) => {
    if (!memberId) {
      setError("Join the group first so we can apply your diet and allergen rules.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await addGroupItemApi(token, { member_id: memberId, dish_id: dishId, qty: 1 });
      setGroup(updated);
      setNotice("Added to group order!");
    } catch (err) {
      if (err instanceof ApiError && err.code) {
        setError(`[${err.code}] ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : "Could not add dish");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLoadIntoCart = async () => {
    if (!authToken) {
      setError("Open the main Cockpit first to sign in as the group host.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await loadGroupIntoCartApi(authToken, token);
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load group into cart");
    } finally {
      setBusy(false);
    }
  };

  const activeMember = group?.members.find((m) => m.id === memberId) ?? null;
  const safetyLockText = group
    ? `Group Safety Lock: ${formatDietLabel(group.effective_diet)}${
        group.effective_allergens.length > 0
          ? ` • No ${group.effective_allergens.map((a) => a.charAt(0).toUpperCase() + a.slice(1)).join(", ")}`
          : " • No Allergens Blocked"
      }`
    : "Loading safety lock…";

  return (
    <div className="min-h-screen bg-[#F7F7F9] text-[#1A1D23]">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 shadow-sm sm:px-6">
        <div className="flex items-center gap-3">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-[#FC8019] hover:text-[#FC8019]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Cockpit
          </a>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FC8019] text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            <h1 className="text-sm font-extrabold tracking-tight text-[#1A1D23]">
              Twiggy Genie <span className="font-semibold text-slate-400">Group Order</span>
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadGroupAndCatalog(selectedRestId)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading group order…
          </div>
        ) : !group ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            {error || "This group order link could not be found."}
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-emerald-950">{safetyLockText}</p>
                    <p className="text-xs text-emerald-800">
                      Every dish added by any member is enforced against the strictest diet and combined allergens in code.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {group.members.map((m) => (
                    <span
                      key={m.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        m.id === memberId
                          ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019]"
                          : "border-emerald-200 bg-white text-emerald-900"
                      }`}
                    >
                      <Users className="h-3 w-3" />
                      {m.display_name} · {formatDietLabel(m.diet)}
                      {m.allergens.length > 0 ? ` (no ${m.allergens.join("/")})` : ""}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{notice}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_360px]">
              <div className="space-y-5">
                {!activeMember && (
                  <form
                    onSubmit={(e) => void handleJoin(e)}
                    className="rounded-2xl border border-[#FFD3B0] bg-white p-5 shadow-sm"
                  >
                    <h2 className="mb-1 text-sm font-bold text-[#1A1D23]">Join this group order</h2>
                    <p className="mb-4 text-xs text-slate-500">
                      Add your diet &amp; allergens — we&apos;ll automatically tighten the group&apos;s safety lock.
                    </p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Your name</label>
                        <input
                          value={joinName}
                          onChange={(e) => setJoinName(e.target.value)}
                          placeholder="e.g. Priya"
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#FC8019] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Diet</label>
                        <div className="flex flex-wrap gap-1.5">
                          {DIETS.map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setJoinDiet(d)}
                              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                                joinDiet === d
                                  ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019]"
                                  : "border-slate-200 bg-white text-slate-600"
                              }`}
                            >
                              {formatDietLabel(d)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="mt-4">
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">Allergens to block</label>
                      <div className="flex flex-wrap gap-1.5">
                        {COMMON_ALLERGENS.map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleJoinAllergen(a)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                              joinAllergens.includes(a)
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : "border-slate-200 bg-white text-slate-500"
                            }`}
                          >
                            {a}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="mt-4 rounded-xl bg-[#FC8019] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50"
                    >
                      {busy ? "Joining…" : "Join & Update Safety Lock"}
                    </button>
                  </form>
                )}

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-[#1A1D23]">
                        {selectedRest ? selectedRest.name : "Choose a restaurant for the group"}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {hiddenCount > 0
                          ? `${hiddenCount} dishes hidden automatically by the group safety lock`
                          : "Showing safe options only"}
                      </p>
                    </div>
                    {selectedRest && !group.restaurant && (
                      <button
                        type="button"
                        onClick={() => void loadGroupAndCatalog(null)}
                        className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        ← All restaurants
                      </button>
                    )}
                  </div>

                  {!selectedRest ? (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {restaurants.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => void loadGroupAndCatalog(r.id)}
                          className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition hover:border-[#FC8019] hover:shadow-md"
                        >
                          <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100">
                            <img
                              src={getRestaurantImage(r.cuisine[0] ?? "North Indian", r.id)}
                              alt={r.name}
                              onError={handleImageFallback}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-bold text-[#1A1D23]">{r.name}</span>
                              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                ★ {r.rating.toFixed(1)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {r.cuisine.join(", ")} · {r.city} · {r.safe_dish_count ?? 0} safe dishes
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {dishes.length === 0 ? (
                        <p className="rounded-xl bg-[#F7F7F9] p-6 text-center text-xs text-slate-500">
                          No dishes at this restaurant satisfy the group&apos;s current safety lock.
                        </p>
                      ) : (
                        dishes.map((d) => (
                          <div
                            key={d.id}
                            className="flex items-center gap-3.5 rounded-2xl border border-slate-200 p-3 transition hover:border-slate-300"
                          >
                            <img
                              src={getDishImage(d.name, selectedRest.cuisine[0], d.id)}
                              alt={d.name}
                              onError={handleImageFallback}
                              className="h-16 w-16 shrink-0 rounded-xl bg-slate-100 object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-block h-2.5 w-2.5 rounded-sm border ${
                                    d.is_veg
                                      ? "border-emerald-600 bg-emerald-500"
                                      : "border-rose-600 bg-rose-500"
                                  }`}
                                />
                                <p className="truncate text-sm font-bold text-[#1A1D23]">{d.name}</p>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500">
                                ₹{d.price_inr.toFixed(0)} · Spice {d.spice_level}/5
                                {d.is_jain ? " · Jain" : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleAddDish(d.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#FC8019] bg-[#FFF4EB] px-3 py-1.5 text-xs font-bold text-[#FC8019] transition hover:bg-[#FC8019] hover:text-white disabled:opacity-50"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-20">
                <div className="mb-4 flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-[#FC8019]" />
                  <h2 className="text-sm font-bold text-[#1A1D23]">Group Cart</h2>
                </div>
                {group.restaurant && (
                  <p className="mb-3 rounded-lg bg-[#FFF4EB] px-2.5 py-1.5 text-xs font-semibold text-[#C85A0A]">
                    Locked to: {group.restaurant.name}
                  </p>
                )}
                {group.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No items added yet. Pick safe dishes from the menu.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1D23]">
                            {item.qty}× {item.dish_name}
                          </p>
                          <p className="text-[11px] text-slate-500">Added by {item.member_name}</p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#1A1D23]">
                          ₹{item.line_total_inr.toFixed(0)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-2 text-sm font-extrabold">
                      <span>Total</span>
                      <span className="tabular-nums text-[#FC8019]">₹{group.total_inr.toFixed(0)}</span>
                    </div>
                  </div>
                )}

                {authToken && group.items.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadIntoCart()}
                    className="mt-4 w-full rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50"
                  >
                    Host: Load into My Cart to Checkout
                  </button>
                )}
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
