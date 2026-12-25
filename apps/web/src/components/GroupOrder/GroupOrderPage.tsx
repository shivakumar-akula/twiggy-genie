import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Flame, MapPin, Moon, Plus, RefreshCw, ShieldCheck, ShoppingBag, Sparkles, Sun, Users } from "lucide-react";
import type { Diet } from "@twiggy/shared";
import {
  addGroupItemApi, ApiError, CITIES, COMMON_ALLERGENS, fetchGroupCatalog, fetchGroupOrder,
  getStoredToken, joinGroupOrderApi, loadGroupIntoCartApi, switchGroupRestaurantApi, updateProfileApi,
  type GroupCatalogDish, type GroupCatalogRestaurant, type GroupOrderView,
} from "../../lib/api";
import { formatAllergen, formatAllergens } from "../../lib/badges";
import { FoodImage } from "../CategoryCard";
import { assignRestaurantImages, getDishImage, getRestaurantImage } from "../../lib/foodImages";
import { useTheme } from "../../lib/theme";

interface GroupOrderPageProps { token: string; }
const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
const formatDiet = (d: Diet) => (d === "jain" ? "Jain" : d === "veg" ? "Veg" : d === "eggetarian" ? "Eggetarian" : "Non-Veg");
const getStoredMemberId = (t: string) => { try { return localStorage.getItem(`twiggy_group_member_${t}`); } catch { return null; } };

export function GroupOrderPage({ token }: GroupOrderPageProps) {
  const { isDark, toggleTheme } = useTheme();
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
  const [switchTarget, setSwitchTarget] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Single latest feedback banner (never stack old success under new error)
  const [feedback, setFeedback] = useState<{ kind: "error" | "success" | "warn"; message: string } | null>(null);

  const authToken = getStoredToken();

  const loadGroupAndCatalog = useCallback(async (restaurantId?: string | null) => {
    try {
      const g = await fetchGroupOrder(token);
      setGroup(g);
      const targetRestId = restaurantId !== undefined ? restaurantId : (g.restaurant?.id ?? null);
      if (targetRestId) {
        const cat = await fetchGroupCatalog(token, targetRestId);
        setSelectedRestId(targetRestId);
        setSelectedRest(cat.restaurant ?? null);
        setDishes(cat.dishes ?? []);
        setRestaurants(cat.restaurants ?? []);
        setHiddenCount(cat.hidden_for_safety);
        setSwitchTarget(targetRestId);
      } else {
        const cat = await fetchGroupCatalog(token);
        setSelectedRestId(null);
        setSelectedRest(null);
        setDishes([]);
        setRestaurants(cat.restaurants ?? []);
        setHiddenCount(cat.hidden_for_safety);
        setSwitchTarget("");
      }
    } catch (err) {
      setFeedback({ kind: "error", message: err instanceof Error ? err.message : "Failed to load group order" });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void loadGroupAndCatalog(); }, [loadGroupAndCatalog]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinName.trim()) { setFeedback({ kind: "error", message: "Please enter your name to join." }); return; }
    setBusy(true); setFeedback(null);
    try {
      const res = await joinGroupOrderApi(token, { display_name: joinName.trim(), diet: joinDiet, allergens: joinAllergens });
      setMemberId(res.member_id);
      try { localStorage.setItem(`twiggy_group_member_${token}`, res.member_id); } catch { /* ignore */ }
      setFeedback({ kind: "success", message: `Joined! Safety lock updated to ${formatDiet(res.effective_diet)}${res.effective_allergens.length ? ` · No ${formatAllergens(res.effective_allergens)}` : ""}.` });
      await loadGroupAndCatalog(selectedRestId);
    } catch (err) {
      setFeedback({ kind: "error", message: err instanceof Error ? err.message : "Could not join group" });
    } finally { setBusy(false); }
  };

  const handleAddDish = async (dishId: string) => {
    if (!memberId) { setFeedback({ kind: "error", message: "Join the group first so we can apply your diet and allergen rules." }); return; }
    setBusy(true); setFeedback(null);
    try {
      const updated = await addGroupItemApi(token, { member_id: memberId, dish_id: dishId, qty: 1 });
      setGroup(updated);
      setFeedback({ kind: "success", message: "Added to group order!" });
    } catch (err) {
      const msg = err instanceof ApiError && err.code ? `[${err.code}] ${err.message}` : err instanceof Error ? err.message : "Could not add dish";
      setFeedback({ kind: "error", message: msg });
    } finally { setBusy(false); }
  };

  const handleSwitchRestaurant = async (newRestId: string) => {
    if (!newRestId) return;
    setBusy(true); setFeedback(null);
    try {
      await switchGroupRestaurantApi(token, newRestId);
      setFeedback({ kind: "success", message: group?.items.length ? "Restaurant switched and previous group cart cleared." : "Restaurant updated for the group." });
      await loadGroupAndCatalog(newRestId);
    } catch (err) {
      setFeedback({ kind: "error", message: err instanceof Error ? err.message : "Could not switch restaurant" });
    } finally { setBusy(false); }
  };

  const handleChangeHostCity = async (city: string) => {
    if (!authToken) { setFeedback({ kind: "warn", message: "Open the main Cockpit Preferences to change the host delivery city." }); return; }
    setBusy(true); setFeedback(null);
    try {
      await updateProfileApi(authToken, { city });
      setFeedback({ kind: "success", message: `Delivery city updated to ${city}. Refreshing deliverable restaurants…` });
      await loadGroupAndCatalog(selectedRestId);
    } catch (err) {
      setFeedback({ kind: "error", message: err instanceof Error ? err.message : "Only the group host can update delivery city." });
    } finally { setBusy(false); }
  };

  const handleLoadIntoCart = async () => {
    if (!authToken) { setFeedback({ kind: "error", message: "Open the main Cockpit first to sign in as the group host." }); return; }
    setBusy(true); setFeedback(null);
    try {
      await loadGroupIntoCartApi(authToken, token);
      window.location.href = "/";
    } catch (err) {
      setFeedback({ kind: "error", message: err instanceof Error ? err.message : "Could not load group into cart" });
    } finally { setBusy(false); }
  };

  const activeMember = group?.members.find((m) => m.id === memberId) ?? null;
  const hostCity = group?.host_city ?? "Bengaluru";
  const currentDeliverable = selectedRest ? selectedRest.deliverable !== false : group?.restaurant ? group.restaurant.deliverable !== false : true;
  const restaurantImages = useMemo(() => assignRestaurantImages(restaurants), [restaurants]);
  const safetyLockText = group
    ? `Group Safety Lock: ${formatDiet(group.effective_diet)}${group.effective_allergens.length ? ` • No ${formatAllergens(group.effective_allergens)}` : " • No Allergens Blocked"}`
    : "Loading safety lock…";

  return (
    <div className="min-h-screen bg-[#F7F7F9] text-[#1A1D23] dark:bg-[#0B0D12] dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11151E]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 overflow-hidden px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <a href="/" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300">
            <ArrowLeft className="h-3.5 w-3.5" /> Cockpit
          </a>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FC8019] text-white shadow-sm"><Sparkles className="h-4 w-4" /></div>
            <h1 className="text-sm font-extrabold tracking-tight text-[#1A1D23] dark:text-white">Twiggy Genie <span className="font-semibold text-slate-400">Group Order</span></h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={toggleTheme} title="Toggle light/dark theme" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300">
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => void loadGroupAndCatalog(selectedRestId)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300 dark:hover:bg-slate-800">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141923]">Loading group order…</div>
        ) : !group ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">{feedback?.message || "This group order link could not be found."}</div>
        ) : (
          <>
            {/* Safety Lock + Deliverable city summary */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm dark:border-emerald-800/80 dark:bg-emerald-950/40">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white"><ShieldCheck className="h-5 w-5" /></div>
                  <div>
                    <p className="text-sm font-extrabold text-emerald-950 dark:text-emerald-100">{safetyLockText}</p>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300">Host delivery city: <strong>{hostCity}</strong> (showing open restaurants within 15 km)</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {group.members.map((m) => (
                    <span key={m.id} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${m.id === memberId ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15" : "border-emerald-200 bg-white text-emerald-900 dark:border-emerald-800 dark:bg-[#0E121A] dark:text-emerald-200"}`}>
                      <Users className="h-3 w-3" />{m.display_name} · {formatDiet(m.diet)}{m.allergens.length > 0 ? ` (no ${formatAllergens(m.allergens)})` : ""}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Single latest feedback banner (never stacks success under error) */}
            {feedback && (
              <div className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${feedback.kind === "error" ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200" : feedback.kind === "warn" ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200" : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"}`}>
                <span className="inline-flex items-center gap-2">
                  {feedback.kind === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                  {feedback.message}
                </span>
                <button type="button" onClick={() => setFeedback(null)} className="font-bold opacity-70 hover:opacity-100">×</button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_360px]">
              <div className="space-y-5">
                {!activeMember && (
                  <form onSubmit={(e) => void handleJoin(e)} className="rounded-2xl border border-[#FFD3B0] bg-white p-5 shadow-sm dark:border-[#FC8019]/40 dark:bg-[#141923]">
                    <h2 className="mb-1 text-sm font-bold text-[#1A1D23] dark:text-white">Join this group order</h2>
                    <p className="mb-4 text-xs text-slate-500 dark:text-slate-300">Add your diet &amp; allergens — the group safety lock tightens automatically.</p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Your name</label>
                        <input value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="e.g. Priya" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#FC8019] focus:outline-none dark:border-slate-700 dark:bg-[#0E121A] dark:text-white" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Diet</label>
                        <div className="flex flex-wrap gap-1.5">
                          {DIETS.map((d) => (
                            <button key={d} type="button" onClick={() => setJoinDiet(d)} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${joinDiet === d ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15" : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-300"}`}>{formatDiet(d)}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="mt-4">
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Allergens to block</label>
                      <div className="flex flex-wrap gap-1.5">
                        {COMMON_ALLERGENS.map((a) => (
                          <button key={a} type="button" onClick={() => setJoinAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))} className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${joinAllergens.includes(a) ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200" : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-300"}`}>{formatAllergen(a)}</button>
                        ))}
                      </div>
                    </div>
                    <button type="submit" disabled={busy} className="mt-4 rounded-xl bg-[#FC8019] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50">{busy ? "Joining…" : "Join & Update Safety Lock"}</button>
                  </form>
                )}

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141923]">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#1A1D23] dark:text-white">{selectedRest ? selectedRest.name : `Open, deliverable restaurants in ${hostCity}`}</h2>
                      {selectedRest && (
                        <p className={`mt-0.5 inline-flex items-center gap-1 text-xs font-medium ${currentDeliverable ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                          <MapPin className="h-3.5 w-3.5" />
                          {selectedRest.city}
                          {selectedRest.distance_km !== undefined ? ` · ${selectedRest.distance_km} km away` : ""}
                          {currentDeliverable ? " — Deliverable" : ` — Not deliverable to your ${hostCity} address`}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">{hiddenCount > 0 ? `${hiddenCount} dishes hidden automatically by the group safety lock` : "Showing safe options only"}</p>
                    </div>

                    {restaurants.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={switchTarget}
                          disabled={busy}
                          onChange={(e) => void handleSwitchRestaurant(e.target.value)}
                          aria-label="Switch restaurant"
                          className="rounded-xl border border-slate-200 bg-[#F7F7F9] px-3 py-1.5 text-xs font-semibold text-[#1A1D23] outline-none focus:border-[#FC8019] dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-100"
                        >
                          <option value="">Switch Restaurant ({hostCity})…</option>
                          {restaurants.map((r) => (
                            <option key={r.id} value={r.id}>{r.name} · {r.city}{r.distance_km !== undefined ? ` (${r.distance_km} km)` : ""}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Undeliverable banner + 1-click Change Delivery City */}
                  {selectedRest && !currentDeliverable && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      <span><strong>Not deliverable to {hostCity}.</strong> Switch to a {hostCity} restaurant above (clears current group cart) or change delivery city to {selectedRest.city}.</span>
                      {authToken && CITIES.includes(selectedRest.city as (typeof CITIES)[number]) && (
                        <button type="button" disabled={busy} onClick={() => void handleChangeHostCity(selectedRest.city)} className="shrink-0 rounded-lg bg-[#FC8019] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#E56F0E]">
                          Change Delivery City to {selectedRest.city}
                        </button>
                      )}
                    </div>
                  )}

                  {selectedRest && group.items.length > 0 && (
                    <p className="mb-3 text-[11px] text-slate-500 dark:text-slate-300">Note: Switching restaurants clears the current group cart items and locks the new restaurant.</p>
                  )}

                  {!selectedRest ? (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {restaurants.map((r) => (
                        <button key={r.id} type="button" onClick={() => void loadGroupAndCatalog(r.id)} className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition hover:border-[#FC8019] hover:shadow-md dark:border-slate-800 dark:bg-[#0E121A]">
                          <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                            <FoodImage src={restaurantImages[r.id] ?? getRestaurantImage(r.cuisine[0] ?? "North Indian", r.id)} alt={r.name} cuisine={r.cuisine[0] ?? "North Indian"} title={r.name} />
                          </div>
                          <div className="p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-bold text-[#1A1D23] dark:text-white">{r.name}</span>
                              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">★ {r.rating.toFixed(1)}</span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{r.cuisine.join(", ")} · {r.city}{r.distance_km !== undefined ? ` · ${r.distance_km} km` : ""} · {r.safe_dish_count ?? 0} safe dishes</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {dishes.length === 0 ? (
                        <p className="rounded-xl bg-[#F7F7F9] p-6 text-center text-xs text-slate-500 dark:bg-[#0E121A] dark:text-slate-300">No dishes at this restaurant satisfy the group&apos;s current safety lock.</p>
                      ) : dishes.map((d) => (
                        <div key={d.id} className="flex items-center gap-3.5 rounded-2xl border border-slate-200 p-3 transition hover:border-slate-300 dark:border-slate-800 dark:bg-[#0E121A]">
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"><FoodImage src={getDishImage(d.name, selectedRest.cuisine[0] ?? "Indian", d.id)} alt={d.name} cuisine={selectedRest.cuisine[0] ?? "Indian"} title={d.name} compact /></div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${d.is_veg ? "border-emerald-600" : d.contains_egg ? "border-amber-500" : "border-rose-600"}`}
                                title={d.is_veg ? "Veg" : d.contains_egg ? "Egg" : "Non-veg"}
                              >
                                <span className={`h-2 w-2 rounded-full ${d.is_veg ? "bg-emerald-600" : d.contains_egg ? "bg-amber-500" : "bg-rose-600"}`} />
                              </span>
                              <p className="truncate text-sm font-bold text-[#1A1D23] dark:text-white">{d.name}</p>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-300">
                              <span className="font-bold text-[#1A1D23] dark:text-slate-100 tabular-nums">₹{d.price_inr.toFixed(0)}</span>
                              {d.spice_level > 0 && (
                                <span className="inline-flex items-center gap-0.5" title={`Spice ${Math.min(d.spice_level, 5)}/5`}>
                                  {Array.from({ length: 5 }).map((_, i) => (
                                    <Flame key={i} className={`h-3 w-3 ${i < Math.min(d.spice_level, 5) ? "fill-[#FC8019] text-[#FC8019]" : "text-slate-300 dark:text-slate-600"}`} />
                                  ))}
                                </span>
                              )}
                              {d.is_jain && (
                                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Jain-friendly</span>
                              )}
                            </div>
                          </div>
                          <button type="button" disabled={busy || !currentDeliverable} onClick={() => void handleAddDish(d.id)} className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#FC8019] bg-[#FFF4EB] px-3 py-1.5 text-xs font-bold text-[#FC8019] transition hover:bg-[#FC8019] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#FC8019]/15">
                            <Plus className="h-3.5 w-3.5" /> {currentDeliverable ? "Add" : "Out of range"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-20 dark:border-slate-800 dark:bg-[#141923]">
                <div className="mb-4 flex items-center gap-2"><ShoppingBag className="h-4 w-4 text-[#FC8019]" /><h2 className="text-sm font-bold text-[#1A1D23] dark:text-white">Group Cart</h2></div>
                {group.restaurant && (
                  <p className={`mb-3 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${group.restaurant.deliverable === false ? "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" : "bg-[#FFF4EB] text-[#C85A0A] dark:bg-[#FC8019]/15 dark:text-[#FC8019]"}`}>
                    Locked to: {group.restaurant.name} ({group.restaurant.city})
                  </p>
                )}
                {group.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">No items added yet. Pick safe dishes from the menu.</p>
                ) : (
                  <div className="space-y-2.5">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 text-xs dark:border-slate-800">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1D23] dark:text-slate-100">{item.qty}× {item.dish_name}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-300">Added by {item.member_name}</p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#1A1D23] dark:text-white">₹{item.line_total_inr.toFixed(0)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-2 text-sm font-extrabold"><span>Total</span><span className="tabular-nums text-[#FC8019]">₹{group.total_inr.toFixed(0)}</span></div>
                  </div>
                )}
                {authToken && group.items.length > 0 && (
                  <button type="button" disabled={busy || group.restaurant?.deliverable === false} onClick={() => void handleLoadIntoCart()} className="mt-4 w-full rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-40">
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
