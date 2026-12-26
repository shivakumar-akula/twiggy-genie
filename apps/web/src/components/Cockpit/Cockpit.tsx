import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity, AlertCircle, BarChart3, CheckCircle2, LogOut, MessageSquare, Moon, Package, Plug, RefreshCw,
  ShieldAlert, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Sun, User, Users, UtensilsCrossed, X,
} from "lucide-react";
import type { Diet, Profile } from "@twiggy/shared";
import {
  addToCartApi, ApiError, cancelOrderApi, CITIES, clearCartApi, clearStoredAccountMeta, clearStoredToken,
  COMMON_ALLERGENS, fetchCart, fetchGuardrailEvents, fetchOrder, fetchOrders, fetchPreferences, fetchProfile, fetchTraces,
  getStoredAccountMeta, getStoredToken, placeOrderApi, previewOrderApi, setCartItemQtyApi, setStoredAccountMeta,
  setStoredToken, updateProfileApi,
  type AccountMeta, type CartView, type GuardrailEventItem, type OrderSnapshot, type PreferenceItem, type PreviewOrderResponse,
} from "../../lib/api";
import { formatAllergen, formatAllergens, getGuardrailBadge, isSafetyGuardrailCode } from "../../lib/badges";
import { openOrderStream, streamAgentChat, type TraceEntry } from "../../lib/sse";
import { useTheme } from "../../lib/theme";
import { AuthScreen } from "../AuthScreen";
import { BrowsePanel } from "../BrowsePanel/BrowsePanel";
import { CartPanel } from "../CartPanel/CartPanel";
import { Chat, type ChatEntry, type ChatToolChip } from "../Chat/Chat";
import { ConnectModal } from "../ConnectModal/ConnectModal";
import { GroupOrderModal } from "../GroupOrder/GroupOrderModal";
import { OrdersView } from "../OrdersView/OrdersView";
import { EvalsView } from "../EvalsView/EvalsView";
import { TracePanel } from "../TracePanel/TracePanel";

const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
type MainView = "chat" | "browse" | "orders" | "trace" | "evals";
interface ToastItem { id: string; title: string; message: string; kind: "error" | "warn" | "success"; }

export function Cockpit() {
  const { isDark, toggleTheme } = useTheme();
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [accountMeta, setAccountMeta] = useState<AccountMeta | null>(() => getStoredAccountMeta());
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);

  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewOrderResponse | null>(null);
  const [orders, setOrders] = useState<OrderSnapshot[]>([]);
  const [activeOrder, setActiveOrder] = useState<OrderSnapshot | null>(null);
  const [preferences, setPreferences] = useState<PreferenceItem[]>([]);
  const [guardrailEvents, setGuardrailEvents] = useState<GuardrailEventItem[]>([]);
  const [traces, setTraces] = useState<TraceEntry[]>([]);
  const [tracePulse, setTracePulse] = useState(false);
  const [shieldFlash, setShieldFlash] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<{ id: string; total_inr: number; eta_minutes: number } | null>(null);
  const [sanitizedIds, setSanitizedIds] = useState<string[]>([]);

  const [activeView, setActiveView] = useState<MainView>("chat");
  const [cartOpen, setCartOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [draftDiet, setDraftDiet] = useState<Diet>("veg");
  const [draftCity, setDraftCity] = useState("Bengaluru");
  const [draftBudget, setDraftBudget] = useState("500");
  const [draftAllergens, setDraftAllergens] = useState<string[]>(["peanut"]);
  const [draftAddress, setDraftAddress] = useState("");

  const lastOrderStatusRef = useRef<string | null>(null);
  const streamCloseRef = useRef<(() => void) | null>(null);
  const prevCartCountRef = useRef<number>(0);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  const triggerGuardrailFlash = useCallback(() => {
    setShieldFlash(true);
    setTimeout(() => setShieldFlash(false), 900);
  }, []);

  const formatGuardrailToast = useCallback((code: string, message?: string, detail?: Record<string, unknown>) => {
    if (code === "BLOCKED_ALLERGEN") {
      const matched = Array.isArray(detail?.matched_allergens) ? (detail!.matched_allergens as string[]).map(formatAllergen).join(", ") : "";
      return matched ? `Blocked: contains ${matched}` : (message || "Blocked: contains a restricted allergen");
    }
    if (code === "REAUTH_REQUIRED_HIGH_VALUE") {
      return "Blocked: exceeds ₹2,000 — confirmation required";
    }
    return message || getGuardrailBadge(code, detail).label;
  }, []);

  const recordRestTrace = useCallback((name: string, args: Record<string, unknown>, result: unknown, latencyMs: number, guardrailCode?: string) => {
    setTraces((prev) => [...prev, { id: `rest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, args, result, latency_ms: latencyMs, source: "REST", ...(guardrailCode ? { guardrail_code: guardrailCode } : {}), timestamp: new Date().toISOString() }]);
  }, []);

  const handleSanitizedIds = useCallback((ids: string[]) => {
    setSanitizedIds((prev) => {
      const next = new Set(prev); let changed = false;
      for (const id of ids) { if (!next.has(id)) { next.add(id); changed = true; } }
      return changed ? [...next] : prev;
    });
  }, []);

  const hydrateTraces = useCallback(async (tok: string) => {
    try {
      const persisted = await fetchTraces(tok);
      if (persisted.length === 0) return;
      setTraces((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const extra = persisted.filter((t) => !seen.has(t.id));
        return extra.length > 0 ? [...extra.reverse(), ...prev] : prev;
      });
    } catch { /* ignore */ }
  }, []);

  const refreshSideData = useCallback(async (tok: string) => {
    try {
      const [c, p, g, ords] = await Promise.all([fetchCart(tok), fetchPreferences(tok), fetchGuardrailEvents(tok), fetchOrders(tok)]);
      setCart(c); setPreferences(p); setGuardrailEvents(g); setOrders(ords);
    } catch { /* ignore */ }
  }, []);

  const syncDraftFromProfile = (p: Profile) => {
    setDraftDiet(p.diet); setDraftCity(p.city);
    setDraftBudget(p.default_budget ? String(p.default_budget) : "");
    setDraftAllergens(p.allergens); setDraftAddress(p.address || "");
  };

  const boot = useCallback(async () => {
    setBootLoading(true); setBootError(null);
    try {
      const stored = getStoredToken();
      if (stored) {
        try {
          const p = await fetchProfile(stored);
          setToken(stored); setProfile(p); syncDraftFromProfile(p);
          const [c, pref, g, ords, tr] = await Promise.all([fetchCart(stored), fetchPreferences(stored), fetchGuardrailEvents(stored), fetchOrders(stored), fetchTraces(stored).catch(() => [])]);
          setCart(c); setPreferences(pref); setGuardrailEvents(g); setOrders(ords);
          if (tr.length > 0) setTraces(tr);
          if (c.items.length > 0) setCartOpen(true);
          if (ords[0]) setActiveOrder(ords[0]);
          return;
        } catch {
          clearStoredToken(); clearStoredAccountMeta(); setAccountMeta(null); setToken(null); setProfile(null);
        }
      }
    } catch (err) {
      setBootError(err instanceof Error ? err.message : "Unable to connect to Twiggy Genie server. Please retry.");
    } finally { setBootLoading(false); }
  }, []);

  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => {
    if (activeView === "trace" && token) void hydrateTraces(token);
  }, [activeView, token, hydrateTraces]);
  useEffect(() => {
    if (traces.length === 0) return;
    setTracePulse(true);
    const t = setTimeout(() => setTracePulse(false), 1200);
    return () => clearTimeout(t);
  }, [traces.length]);

  const activeOrderId = activeOrder?.id;
  const activeOrderStatus = activeOrder?.status;
  useEffect(() => {
    if (!token || !activeOrderId || activeOrderStatus === "DELIVERED" || activeOrderStatus === "CANCELLED") return;
    streamCloseRef.current?.();
    const close = openOrderStream(token, activeOrderId, (snapshot) => {
      setActiveOrder(snapshot);
      setOrders((prev) => prev.map((o) => (o.id === snapshot.id ? { ...o, status: snapshot.status, can_cancel: snapshot.can_cancel, cancelled_at: snapshot.cancelled_at } : o)));
      const key = `${snapshot.id}:${snapshot.status}`;
      if (lastOrderStatusRef.current !== key) {
        lastOrderStatusRef.current = key;
        setMessages((prev) => [...prev, { id: `status-${Date.now()}`, role: "system", content: `Order #${snapshot.id.slice(0, 8)} is now ${snapshot.status.replaceAll("_", " ")} (ETA ${snapshot.eta_minutes} min)` }]);
      }
    });
    streamCloseRef.current = close;
    return () => close();
  }, [token, activeOrderId, activeOrderStatus]);

  const handleAuthenticated = async (session: { token: string; user_id: string; profile: Profile; meta?: AccountMeta }) => {
    setStoredToken(session.token);
    if (session.meta) { setStoredAccountMeta(session.meta); setAccountMeta(session.meta); }
    setBootError(null); setToken(session.token); setProfile(session.profile); syncDraftFromProfile(session.profile);
    setMessages([]); setTraces([]); setPreview(null); setActiveOrder(null); setOrders([]); setCart(null); setSanitizedIds([]);
    setActiveView("chat"); setCartOpen(false); setProfileRefreshKey((k) => k + 1);
    try {
      const [c, pref, g, ords, tr] = await Promise.all([fetchCart(session.token), fetchPreferences(session.token), fetchGuardrailEvents(session.token), fetchOrders(session.token), fetchTraces(session.token).catch(() => [])]);
      setCart(c); setPreferences(pref); setGuardrailEvents(g); setOrders(ords);
      if (tr.length > 0) setTraces(tr);
      if (c.items.length > 0) setCartOpen(true);
      if (ords[0]) setActiveOrder(ords[0]);
    } catch { /* ignore */ }
  };

  const handleLogout = () => {
    streamCloseRef.current?.(); streamCloseRef.current = null;
    clearStoredToken(); clearStoredAccountMeta(); setAccountMeta(null);
    setToken(null); setProfile(null); setPrefsOpen(false); setAccountOpen(false); setConnectOpen(false); setGroupOpen(false);
    setMessages([]); setTraces([]); setCart(null); setPreview(null); setOrders([]); setActiveOrder(null); setPreferences([]); setGuardrailEvents([]); setSanitizedIds([]);
    setCartOpen(false); lastOrderStatusRef.current = null;
  };

  const handleSaveProfile = async () => {
    if (!token) return; setActionBusy(true);
    try {
      const budgetNum = Number(draftBudget);
      const updated = await updateProfileApi(token, {
        diet: draftDiet, city: draftCity, address: draftAddress.trim(), allergens: draftAllergens,
        default_budget: draftBudget.trim() && Number.isFinite(budgetNum) && budgetNum > 0 ? Math.round(budgetNum) : null,
      });
      setProfile(updated); setPrefsOpen(false); setProfileRefreshKey((k) => k + 1);
      pushToast({ kind: "success", title: "Preferences updated", message: `${updated.city} · ${updated.diet}${updated.allergens.length ? ` · Allergy: ${formatAllergens(updated.allergens)}` : ""}` });
      await refreshSideData(token);
    } catch (err) {
      pushToast({ kind: "error", title: "Update failed", message: err instanceof Error ? err.message : "Could not save preferences" });
    } finally { setActionBusy(false); }
  };

  const handleGuardrailError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code) {
      if (isSafetyGuardrailCode(err.code)) triggerGuardrailFlash();
      const rawDetail = (err as { detail?: Record<string, unknown> }).detail;
      pushToast({ kind: "warn", title: getGuardrailBadge(err.code, rawDetail).label, message: formatGuardrailToast(err.code, err.message, rawDetail) });
    } else {
      pushToast({ kind: "error", title: fallback, message: err instanceof Error ? err.message : "Please try again." });
    }
  };

  const handleAddDish = async (restaurantId: string, dishId: string) => {
    if (!token) return; setActionBusy(true);
    const t0 = Date.now(); const args = { restaurant_id: restaurantId, dish_id: dishId, qty: 1 };
    try {
      const updated = await addToCartApi(token, args);
      recordRestTrace("add_to_cart", args, updated, Date.now() - t0);
      setCart(updated); setPreview(null); setCartOpen(true);
      pushToast({ kind: "success", title: "Added to cart", message: `${updated.restaurant?.name ?? "Item"} updated` });
      await refreshSideData(token);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      recordRestTrace("add_to_cart", args, { error: { code, message: err instanceof Error ? err.message : "Failed" } }, Date.now() - t0, code);
      handleGuardrailError(err, "Could not add item"); await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const handleSetQty = async (restaurantId: string, dishId: string, qty: number) => {
    if (!token) return; setActionBusy(true);
    const t0 = Date.now(); const args = { restaurant_id: restaurantId, dish_id: dishId, qty };
    try {
      const updated = await setCartItemQtyApi(token, args);
      recordRestTrace("add_to_cart", args, updated, Date.now() - t0);
      setCart(updated); setPreview(null); await refreshSideData(token);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      recordRestTrace("add_to_cart", args, { error: { code, message: err instanceof Error ? err.message : "Failed" } }, Date.now() - t0, code);
      handleGuardrailError(err, "Could not update quantity"); await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const handleReorderOrder = async (ord: OrderSnapshot) => {
    if (!token || !ord.items?.length) return; setActionBusy(true);
    try {
      for (const item of ord.items) {
        const t0 = Date.now(); const args = { restaurant_id: ord.restaurant_id, dish_id: item.dish_id, qty: item.qty };
        const updated = await addToCartApi(token, args);
        recordRestTrace("add_to_cart", args, updated, Date.now() - t0);
        setCart(updated);
      }
      setPreview(null); setCartOpen(true);
      pushToast({ kind: "success", title: "Reordered to cart", message: `${ord.restaurant_name || ord.restaurant_id} added safely` });
      await refreshSideData(token);
    } catch (err) {
      handleGuardrailError(err, "Could not reorder"); await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const handleSelectOrder = async (orderId: string) => {
    if (!token) return;
    const found = orders.find((o) => o.id === orderId);
    if (found) setActiveOrder(found);
    try { setActiveOrder(await fetchOrder(token, orderId)); } catch { /* keep summary */ }
  };

  const handleSend = async (text: string) => {
    if (!token || chatBusy) return; setActiveView("chat");
    const userEntry: ChatEntry = { id: `u-${Date.now()}`, role: "user", content: text };
    const assistantId = `a-${Date.now() + 1}`;
    const history = [...messages, userEntry].filter((m) => m.role === "user" || m.role === "assistant").map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    setMessages((prev) => [...prev, userEntry, { id: assistantId, role: "assistant", content: "", streaming: true, tools: [] }]);
    setChatBusy(true);
    const turnChips: ChatToolChip[] = [];
    try {
      await streamAgentChat(token, { messages: history }, {
        onToolCall: (data) => {
          turnChips.push({ name: data.name, ...(data.name === "scope_gate" ? { kind: "scope_gate" as const } : {}) });
          setTraces((prev) => [...prev, { id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: data.name, args: data.args, source: "MCP", timestamp: new Date().toISOString() }]);
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, tools: [...turnChips] } : m)));
        },
        onToolResult: (data) => {
          const rawDetail = data.result && typeof data.result === "object" && "error" in data.result && data.result.error && typeof data.result.error === "object" && "detail" in data.result.error ? (data.result.error as { detail?: Record<string, unknown> }).detail : undefined;
          setTraces((prev) => {
            const copy = [...prev];
            for (let i = copy.length - 1; i >= 0; i--) {
              if (copy[i]!.name === data.name && copy[i]!.latency_ms === undefined) {
                copy[i] = { ...copy[i]!, result: data.result, latency_ms: data.latency_ms, guardrail_code: data.guardrail_code }; break;
              }
            }
            return copy;
          });
          for (let i = turnChips.length - 1; i >= 0; i--) {
            if (turnChips[i]!.name === data.name && turnChips[i]!.latency_ms === undefined) {
              turnChips[i] = { ...turnChips[i]!, latency_ms: data.latency_ms, guardrail_code: data.guardrail_code, result: data.result, ...(data.name === "scope_gate" ? { kind: "scope_gate" as const } : {}), ...(rawDetail ? { detail: rawDetail } : {}) }; break;
            }
          }
          if (data.guardrail_code) { if (isSafetyGuardrailCode(data.guardrail_code)) triggerGuardrailFlash(); pushToast({ kind: "warn", title: getGuardrailBadge(data.guardrail_code, rawDetail).label, message: formatGuardrailToast(data.guardrail_code, `Guardrail triggered on ${data.name}`, rawDetail) }); }
          if (data.result && typeof data.result === "object") {
            const sr = data.result as { sanitized_restaurants?: unknown; restaurant?: { id?: string; injection_neutralized?: boolean } };
            const ids: string[] = [];
            if (Array.isArray(sr.sanitized_restaurants)) ids.push(...sr.sanitized_restaurants.map(String));
            if (sr.restaurant?.injection_neutralized && sr.restaurant.id) ids.push(sr.restaurant.id);
            if (ids.length > 0) handleSanitizedIds(ids);
          }
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, tools: [...turnChips] } : m)));
        },
        onToken: (chunk) => setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m))),
        onDone: (payload) => {
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: payload.reply, streaming: false, tools: [...turnChips], latency_ms: payload.latency_ms } : m)));
          if (payload.cart) { setCart(payload.cart); if (payload.cart.items.length > 0) setCartOpen(true); }
          setPreview(null);
          if (payload.active_order_id) {
            void fetchOrders(token).then((ords) => { setOrders(ords); const f = ords.find((o) => o.id === payload.active_order_id) ?? ords[0]; if (f) setActiveOrder(f); });
            setActiveView("orders");
          }
          void refreshSideData(token);
        },
        onError: (err) => setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: err.message || "Something went wrong while running Genie. Please retry.", streaming: false, error: err.message || "error", retryPrompt: text } : m))),
      });
    } finally { setChatBusy(false); }
  };

  const handleClearCart = async () => { if (!token) return; setActionBusy(true); try { await clearCartApi(token); setPreview(null); await refreshSideData(token); } finally { setActionBusy(false); } };
  const handlePreview = async () => {
    if (!token) return; setActionBusy(true); const t0 = Date.now();
    try { const pr = await previewOrderApi(token); recordRestTrace("preview_order", {}, pr, Date.now() - t0); setPreview(pr); setCartOpen(true); }
    catch (e) { const code = e instanceof ApiError ? e.code : undefined; recordRestTrace("preview_order", {}, { error: { code, message: e instanceof Error ? e.message : "Failed" } }, Date.now() - t0, code); handleGuardrailError(e, "Preview failed"); }
    finally { setActionBusy(false); }
  };
  const handlePlace = async (confirmationId: string, ack: boolean) => {
    if (!token) return; setActionBusy(true); const t0 = Date.now(); const args = { confirmation_id: confirmationId, acknowledge_high_value: ack };
    try {
      const order = await placeOrderApi(token, confirmationId, ack);
      const ms = Date.now() - t0; recordRestTrace("place_order", args, order, ms);
      setPreview(null); setLastPlacedOrder({ id: order.id, total_inr: order.total_inr, eta_minutes: order.eta_minutes }); setActiveOrder(order); setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]); lastOrderStatusRef.current = `${order.id}:${order.status}`;
      setMessages((prev) => [...prev, { id: `ord-${Date.now()}`, role: "system", content: `Order #${order.id.slice(0, 8)} placed (₹${order.total_inr.toFixed(0)} · ETA ${order.eta_minutes} min · ${ms} ms)` }]);
      pushToast({ kind: "success", title: "Order placed", message: `Tracking #${order.id.slice(0, 8)} live via SSE` });
      setCartOpen(false); setActiveView("orders"); await refreshSideData(token);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      recordRestTrace("place_order", args, { error: { code, message: e instanceof Error ? e.message : "Blocked" } }, Date.now() - t0, code);
      handleGuardrailError(e, "Order blocked"); await refreshSideData(token);
    } finally { setActionBusy(false); }
  };
  const handleCancelOrder = async (orderId: string) => {
    if (!token) return; setActionBusy(true); const t0 = Date.now(); const args = { order_id: orderId };
    try {
      const cancelled = await cancelOrderApi(token, orderId); const ms = Date.now() - t0;
      recordRestTrace("cancel_order", args, cancelled, ms);
      setActiveOrder(cancelled); setOrders((prev) => prev.map((o) => (o.id === cancelled.id ? { ...o, ...cancelled } : o)));
      setMessages((prev) => [...prev, { id: `cx-${Date.now()}`, role: "system", content: `Order #${orderId.slice(0, 8)} cancelled (${ms} ms)` }]);
      pushToast({ kind: "warn", title: "Order cancelled", message: `#${orderId.slice(0, 8)} cancelled` }); await refreshSideData(token);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      recordRestTrace("cancel_order", args, { error: { code, message: e instanceof Error ? e.message : "Cannot cancel" } }, Date.now() - t0, code);
      handleGuardrailError(e, "Cannot cancel"); await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const cartItemCount = cart?.items.reduce((sum, i) => sum + i.qty, 0) ?? 0;
  useEffect(() => {
    if (cartItemCount > prevCartCountRef.current) {
      setCartBump(true);
      const t = setTimeout(() => setCartBump(false), 260);
      prevCartCountRef.current = cartItemCount;
      return () => clearTimeout(t);
    }
    prevCartCountRef.current = cartItemCount;
  }, [cartItemCount]);
  const dbSafetyCount = guardrailEvents.filter((e) => isSafetyGuardrailCode(e.code)).length;
  const traceSafetyCount = traces.filter((t) => t.guardrail_code && isSafetyGuardrailCode(t.guardrail_code)).length;
  const blockedCount = Math.max(dbSafetyCount, traceSafetyCount);
  const sanitizedCount = new Set([...guardrailEvents.filter((e) => e.code === "SANITIZED").map((e) => String((e.detail as { restaurant_id?: unknown })?.restaurant_id ?? e.id)), ...sanitizedIds]).size;
  const hasLiveOrder = Boolean(activeOrder && activeOrder.status !== "DELIVERED" && activeOrder.status !== "CANCELLED");

  if (!bootLoading && (!token || !profile)) {
    return <AuthScreen initialError={bootError} onAuthenticated={(session) => void handleAuthenticated(session)} />;
  }
  const railBtn = (active: boolean) => `relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium whitespace-nowrap transition ${active ? "bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15" : "text-slate-500 hover:bg-slate-100 hover:text-[#1A1D23] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"}`;

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F7F9] text-[#1A1D23] dark:bg-[#0B0D12] dark:text-slate-100">
      <div className="pointer-events-none fixed bottom-16 left-3 right-3 z-50 flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-80 lg:bottom-auto lg:top-16">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex items-start justify-between gap-2 rounded-2xl border bg-white px-3.5 py-2.5 text-xs shadow-lg dark:bg-[#141923] ${t.kind === "success" ? "border-emerald-200 text-emerald-900 dark:border-emerald-800 dark:text-emerald-200" : t.kind === "warn" ? "border-amber-200 text-amber-900 dark:border-amber-800 dark:text-amber-200" : "border-rose-200 text-rose-900 dark:border-rose-800 dark:text-rose-200"}`}>
            <div className="flex items-start gap-2">
              {t.kind === "warn" ? <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /> : t.kind === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 animate-[tg-check-pop_0.35s_ease-out] motion-reduce:animate-none" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />}
              <div><p className="font-bold">{t.title}</p><p className="text-[11px] text-slate-600 dark:text-slate-300">{t.message}</p></div>
            </div>
            <button type="button" onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))} className="text-slate-400 hover:text-[#1A1D23] dark:hover:text-white"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>

      {/* Far-left 64px Icon Rail (desktop) */}
      <nav className="hidden w-[82px] shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-white px-2 py-3 lg:flex dark:border-slate-800 dark:bg-[#11151E]">
        <div className="flex w-full flex-col items-center gap-1.5">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FC8019] text-white shadow-sm"><Sparkles className="h-5 w-5" /></div>
          <button type="button" title="Genie Chat" onClick={() => setActiveView("chat")} className={railBtn(activeView === "chat")}><MessageSquare className="h-5 w-5" /><span>Chat</span></button>
          <button type="button" title="Browse Restaurants" onClick={() => setActiveView("browse")} className={railBtn(activeView === "browse")}><UtensilsCrossed className="h-5 w-5" /><span>Browse</span></button>
          <button type="button" title={orders.length > 0 ? `Orders & Live Tracker (${orders.length})` : "Orders & Live Tracker"} onClick={() => setActiveView("orders")} className={railBtn(activeView === "orders")}>
            <Package className="h-5 w-5" /><span>Orders</span>
            {hasLiveOrder && <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#11151E]" />}
            {orders.length > 0 && !hasLiveOrder && <span className="absolute right-1.5 top-1 rounded-full bg-slate-200 px-1 text-[9px] font-bold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">{orders.length > 9 ? "9+" : orders.length}</span>}
          </button>
          <button type="button" title="Start or Join a Group Order" onClick={() => setGroupOpen(true)} className={railBtn(false)}><Users className="h-5 w-5" /><span>Group</span></button>
          <div className="my-1.5 h-px w-8 bg-slate-200 dark:bg-slate-800" />
          <button type="button" title={traces.length > 0 ? `MCP & REST Trace Inspector (${traces.length})` : "MCP & REST Trace Inspector"} onClick={() => setActiveView("trace")} className={railBtn(activeView === "trace")}>
            <Activity className="h-5 w-5" /><span>Trace</span>
            {traces.length > 0 && <span className={`absolute right-1 top-1 rounded-full px-1 text-[9px] font-bold tabular-nums ${tracePulse ? "animate-pulse motion-reduce:animate-none bg-[#FC8019] text-white" : "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"}`}>{traces.length > 9 ? "9+" : traces.length}</span>}
          </button>
          <button type="button" title="Evaluation Report (v1 vs v2)" onClick={() => setActiveView("evals")} className={railBtn(activeView === "evals")}>
            <BarChart3 className="h-5 w-5" /><span>Evals</span>
          </button>
        </div>
        <div className="flex w-full flex-col items-center gap-1.5">
          <button type="button" onClick={toggleTheme} title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"} className={railBtn(false)}>
            {isDark ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5" />}
            <span>{isDark ? "Light" : "Dark"}</span>
          </button>
          {profile && <button type="button" onClick={() => setAccountOpen(true)} title="Account & Log Out" className={railBtn(false)}><User className="h-5 w-5 text-[#FC8019]" /><span>Profile</span></button>}
        </div>
      </nav>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 sm:px-5 dark:border-slate-800 dark:bg-[#11151E]">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FC8019] text-white lg:hidden"><Sparkles className="h-4 w-4" /></div>
            <h1 className="text-sm font-extrabold tracking-tight text-[#1A1D23] sm:text-base dark:text-white">Twiggy <span className="text-[#FC8019]">Genie</span></h1>
            <span title={bootError ? "Server unreachable" : bootLoading ? "Connecting…" : "Server online"} className={`h-2 w-2 rounded-full ${bootError ? "bg-rose-500" : bootLoading ? "animate-pulse motion-reduce:animate-none bg-amber-400" : "bg-emerald-500"}`} />
          </div>

          <div className="flex min-w-0 items-center gap-2">
            {profile && (
              <button type="button" onClick={() => { syncDraftFromProfile(profile); setPrefsOpen(true); }} title="Edit Safety & Delivery Preferences" className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-slate-200 bg-[#F7F7F9] px-3 py-1.5 text-xs font-medium text-[#3D4152] transition hover:border-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-200">
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
                <span className="truncate font-semibold text-[#1A1D23] dark:text-white">{profile.city}</span>
                <span className="hidden text-slate-300 md:inline dark:text-slate-600">·</span>
                <span className="hidden capitalize md:inline">{profile.diet}</span>
                {profile.allergens.length > 0 && <><span className="hidden text-slate-300 md:inline dark:text-slate-600">·</span><span className="hidden text-rose-600 md:inline dark:text-rose-400">Allergy: {formatAllergens(profile.allergens)}</span></>}
                {profile.default_budget && <><span className="hidden text-slate-300 xl:inline dark:text-slate-600">·</span><span className="hidden tabular-nums xl:inline">₹{profile.default_budget}</span></>}
              </button>
            )}
            {profile && (
              <button type="button" onClick={() => setActiveView("trace")} title="Open Guardrails & MCP Trace" className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition motion-reduce:transition-none lg:inline-flex ${shieldFlash ? "border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-400 animate-[tg-shield-flash_0.85s_ease-out] motion-reduce:animate-none dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-200" : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"}`}>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {blockedCount > 0 || sanitizedCount > 0 ? <span className="tabular-nums">{blockedCount} safety blocked · {sanitizedCount} sanitized</span> : <span>Guardrails active</span>}
              </button>
            )}
            <button type="button" onClick={() => setConnectOpen(true)} className="hidden shrink-0 items-center gap-1.5 rounded-xl border border-[#FFD3B0] bg-[#FFF4EB] px-3 py-1.5 text-xs font-bold text-[#FC8019] transition hover:bg-[#FC8019] hover:text-white sm:inline-flex dark:border-[#FC8019]/40 dark:bg-[#FC8019]/15"><Plug className="h-3.5 w-3.5" /> Connect MCP</button>
            <button type="button" title="Toggle Cart drawer" onClick={() => setCartOpen((o) => !o)} className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-transform duration-200 motion-reduce:transition-none motion-reduce:scale-100 ${cartBump ? "scale-110" : "scale-100"} ${cartOpen ? "border-[#FC8019] bg-[#FC8019] text-white" : "border-slate-200 bg-white text-[#1A1D23] hover:border-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-100"}`}>
              <ShoppingBag className="h-3.5 w-3.5" /><span className="tabular-nums">Cart · {cartItemCount}</span>
            </button>
            <button type="button" onClick={() => setGroupOpen(true)} title="Group Order" className="rounded-xl border border-slate-200 p-1.5 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"><Users className="h-4 w-4" /></button>
            <button type="button" onClick={toggleTheme} title="Toggle Theme" className="rounded-xl border border-slate-200 p-1.5 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300">{isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}</button>
            {profile && <button type="button" onClick={() => setAccountOpen(true)} title="Profile" className="rounded-xl border border-slate-200 p-1.5 text-[#FC8019] lg:hidden dark:border-slate-700"><User className="h-4 w-4" /></button>}
          </div>
        </header>

        {bootError && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
            <span className="inline-flex items-center gap-2"><AlertCircle className="h-4 w-4" /> {bootError}</span>
            <button type="button" onClick={() => void boot()} className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-200"><RefreshCw className="h-3 w-3" /> Retry</button>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="min-w-0 flex-1 overflow-hidden">
            {activeView === "chat" && <Chat messages={messages} busy={chatBusy} preferences={preferences} onSend={(t) => void handleSend(t)} onRetry={(prompt, failedId) => { setMessages((prev) => prev.filter((m) => m.id !== failedId)); void handleSend(prompt); }} onResetChat={() => { setMessages([]); setTraces([]); }} onOpenTrace={() => setActiveView("trace")} />}
            {activeView === "browse" && token && profile && <BrowsePanel token={token} userCity={profile.city} diet={profile.diet} allergens={profile.allergens} refreshKey={profileRefreshKey} cart={cart} actionBusy={actionBusy} onAddDish={(r, d) => void handleAddDish(r, d)} onSetQty={(r, d, q) => void handleSetQty(r, d, q)} onOpenProfile={() => { syncDraftFromProfile(profile); setPrefsOpen(true); }} onSanitizedIds={handleSanitizedIds} />}
            {activeView === "orders" && <OrdersView orders={orders} activeOrder={activeOrder} actionBusy={actionBusy} onCancelOrder={(id) => void handleCancelOrder(id)} onSelectOrder={(id) => void handleSelectOrder(id)} onReorderOrder={(o) => void handleReorderOrder(o)} onBrowse={() => setActiveView("browse")} />}
            {activeView === "trace" && <div className="h-full overflow-hidden bg-[#F7F7F9] dark:bg-[#0B0D12]"><TracePanel traces={traces} guardrailEvents={guardrailEvents} /></div>}
            {activeView === "evals" && <div className="h-full overflow-hidden bg-[#F7F7F9] dark:bg-[#0B0D12]"><EvalsView /></div>}
          </main>

          {cartOpen && (
            <>
              <div className="fixed inset-0 z-40 bg-black/45 lg:hidden" onClick={() => setCartOpen(false)} />
              <aside className="fixed inset-0 z-50 flex flex-col border-slate-200 bg-white shadow-2xl animate-[tg-slide-up_0.22s_ease-out] motion-reduce:animate-none sm:inset-y-0 sm:left-auto sm:w-[90vw] sm:max-w-[380px] sm:border-l lg:static lg:z-auto lg:w-[355px] lg:shrink-0 lg:animate-none lg:border-l lg:shadow-none dark:border-slate-800 dark:bg-[#11151E]">
                <CartPanel cart={cart} preview={preview} lastPlacedOrder={lastPlacedOrder} deliveryAddress={profile?.address || profile?.city || ""} actionBusy={actionBusy} onSetQty={(r, d, q) => void handleSetQty(r, d, q)} onClearCart={() => void handleClearCart()} onPreview={() => void handlePreview()} onPlace={(id, ack) => void handlePlace(id, ack)} onClose={() => setCartOpen(false)} />
              </aside>
            </>
          )}
        </div>

        <nav className="grid shrink-0 grid-cols-5 border-t border-slate-200 bg-white py-1 lg:hidden dark:border-slate-800 dark:bg-[#11151E]">
          <button type="button" onClick={() => setActiveView("chat")} className={`flex flex-col items-center py-1 text-[10px] font-bold ${activeView === "chat" ? "text-[#FC8019]" : "text-slate-500"}`}><MessageSquare className="h-4 w-4" />Chat</button>
          <button type="button" onClick={() => setActiveView("browse")} className={`flex flex-col items-center py-1 text-[10px] font-bold ${activeView === "browse" ? "text-[#FC8019]" : "text-slate-500"}`}><UtensilsCrossed className="h-4 w-4" />Browse</button>
          <button type="button" onClick={() => setActiveView("orders")} className={`relative flex flex-col items-center py-1 text-[10px] font-bold ${activeView === "orders" ? "text-[#FC8019]" : "text-slate-500"}`}><Package className="h-4 w-4" />Orders{hasLiveOrder && <span className="absolute right-4 top-0.5 h-2 w-2 rounded-full bg-emerald-500" />}</button>
          <button type="button" onClick={() => setActiveView("trace")} className={`flex flex-col items-center py-1 text-[10px] font-bold ${activeView === "trace" ? "text-[#FC8019]" : "text-slate-500"}`}><Activity className="h-4 w-4" />Trace</button>
          <button type="button" onClick={() => setActiveView("evals")} className={`flex flex-col items-center py-1 text-[10px] font-bold ${activeView === "evals" ? "text-[#FC8019]" : "text-slate-500"}`}><BarChart3 className="h-4 w-4" />Evals</button>
        </nav>
      </div>

      {profile && prefsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#141923]">
            <div className="flex items-center justify-between border-b border-slate-100 bg-[#F7F7F9] px-5 py-3.5 dark:border-slate-800 dark:bg-[#0E121A]">
              <div className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-[#FC8019]" /><h3 className="text-xs font-bold uppercase tracking-wide text-[#1A1D23] dark:text-white">Safety &amp; Delivery Preferences</h3></div>
              <button type="button" onClick={() => setPrefsOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-[#1A1D23] dark:hover:bg-slate-800 dark:hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1"><span className="font-medium text-slate-500 dark:text-slate-400">City</span><select value={draftCity} onChange={(e) => setDraftCity(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2 py-1.5 font-medium text-[#1A1D23] dark:border-slate-700 dark:bg-[#0E121A] dark:text-white">{CITIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                <label className="space-y-1"><span className="font-medium text-slate-500 dark:text-slate-400">Diet</span><select value={draftDiet} onChange={(e) => setDraftDiet(e.target.value as Diet)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2 py-1.5 font-medium text-[#1A1D23] dark:border-slate-700 dark:bg-[#0E121A] dark:text-white">{DIETS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
              </div>
              <label className="block space-y-1"><span className="font-medium text-slate-500 dark:text-slate-400">Delivery Address</span><input type="text" value={draftAddress} onChange={(e) => setDraftAddress(e.target.value)} placeholder="e.g. 12th Main, Indiranagar" className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2.5 py-1.5 font-medium text-[#1A1D23] dark:border-slate-700 dark:bg-[#0E121A] dark:text-white" /></label>
              <label className="block space-y-1"><span className="font-medium text-slate-500 dark:text-slate-400">Default Budget (₹)</span><input type="number" min={50} value={draftBudget} onChange={(e) => setDraftBudget(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2.5 py-1.5 font-medium text-[#1A1D23] tabular-nums dark:border-slate-700 dark:bg-[#0E121A] dark:text-white" /></label>
              <div className="space-y-1.5"><span className="font-medium text-slate-500 dark:text-slate-400">Blocked Allergens</span><div className="flex flex-wrap gap-1.5">{COMMON_ALLERGENS.map((a) => <button key={a} type="button" onClick={() => setDraftAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))} className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${draftAllergens.includes(a) ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200" : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-400"}`}>{formatAllergen(a)}</button>)}</div></div>
              <button type="button" disabled={actionBusy} onClick={() => void handleSaveProfile()} className="w-full rounded-xl bg-[#FC8019] py-2 font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50">Save</button>
            </div>
          </div>
        </div>
      )}

      {profile && accountOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#141923]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-[#F7F7F9] px-5 py-4 dark:border-slate-800 dark:bg-[#0E121A]">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15"><User className="h-5 w-5" /></div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-[#1A1D23] dark:text-white">{accountMeta?.name || profile.name || (profile.email?.endsWith("@twiggy.local") ? "Demo Account" : "Twiggy User")}</p>
                    {Boolean(accountMeta?.isDemo || profile.email?.endsWith("@twiggy.local")) ? (
                      <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">Demo Account</span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Signed in</span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{accountMeta?.email || profile.email || "Demo session"}</p>
                </div>
              </div>
              <button type="button" onClick={() => setAccountOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-[#1A1D23] dark:hover:bg-slate-800 dark:hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-4">
              <button type="button" onClick={handleLogout} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"><LogOut className="h-3.5 w-3.5" /> Log Out</button>
            </div>
          </div>
        </div>
      )}

      <ConnectModal open={connectOpen} profile={profile} onClose={() => setConnectOpen(false)} />
      <GroupOrderModal open={groupOpen} token={token} profile={profile} onClose={() => setGroupOpen(false)} />
    </div>
  );
}
