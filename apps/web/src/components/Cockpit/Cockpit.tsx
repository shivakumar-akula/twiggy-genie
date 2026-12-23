import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertCircle, LogOut, MessageSquare, Plug, RefreshCw, ShieldAlert, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, User, Users, UtensilsCrossed, X } from "lucide-react";
import type { Diet, Profile } from "@twiggy/shared";
import {
  addToCartApi, ApiError, cancelOrderApi, CITIES, clearCartApi, COMMON_ALLERGENS,
  clearStoredAccountMeta, clearStoredToken, fetchCart, fetchGuardrailEvents, fetchOrder, fetchOrders, fetchPreferences, fetchProfile, getStoredAccountMeta, setStoredAccountMeta, type AccountMeta,
  getStoredToken, placeOrderApi, previewOrderApi, setCartItemQtyApi,
  setStoredToken, updateProfileApi,
  type CartView, type GuardrailEventItem, type OrderSnapshot, type PreferenceItem, type PreviewOrderResponse,
} from "../../lib/api";
import { getGuardrailBadge } from "../../lib/badges";
import { openOrderStream, streamAgentChat, type TraceEntry } from "../../lib/sse";
import { AuthScreen } from "../AuthScreen";
import { BrowsePanel } from "../BrowsePanel/BrowsePanel";
import { CartPanel } from "../CartPanel/CartPanel";
import { Chat, type ChatEntry, type ChatToolChip } from "../Chat/Chat";
import { ConnectModal } from "../ConnectModal/ConnectModal";
import { GroupOrderModal } from "../GroupOrder/GroupOrderModal";
import { TracePanel } from "../TracePanel/TracePanel";

const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

interface ToastItem {
  id: string;
  title: string;
  message: string;
  kind: "error" | "warn" | "success";
}

export function Cockpit() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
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
  const [accountMeta, setAccountMeta] = useState<AccountMeta | null>(() => getStoredAccountMeta());

  const [leftTab, setLeftTab] = useState<"chat" | "browse">("chat");
  const [rightTab, setRightTab] = useState<"cart" | "trace">("cart");
  const [mobilePane, setMobilePane] = useState<"left" | "right">("left");
  const [connectOpen, setConnectOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [sanitizedIds, setSanitizedIds] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [draftDiet, setDraftDiet] = useState<Diet>("veg");
  const [draftCity, setDraftCity] = useState("Bengaluru");
  const [draftBudget, setDraftBudget] = useState("500");
  const [draftAllergens, setDraftAllergens] = useState<string[]>(["peanut"]);
  const [draftAddress, setDraftAddress] = useState("");

  const lastOrderStatusRef = useRef<string | null>(null);
  const streamCloseRef = useRef<(() => void) | null>(null);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const recordRestTrace = useCallback(
    (name: string, args: Record<string, unknown>, result: unknown, latencyMs: number, guardrailCode?: string) => {
      const entry: TraceEntry = {
        id: `rest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        args,
        result,
        latency_ms: latencyMs,
        source: "REST",
        ...(guardrailCode ? { guardrail_code: guardrailCode } : {}),
        timestamp: new Date().toISOString(),
      };
      setTraces((prev) => [...prev, entry]);
    },
    [],
  );

  const handleSanitizedIds = useCallback((ids: string[]) => {
    setSanitizedIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? [...next] : prev;
    });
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
    setDraftAllergens(p.allergens);
    setDraftAddress(p.address || "");
  };

  const boot = useCallback(async () => {
    setBootLoading(true); setBootError(null);
    try {
      const stored = getStoredToken();
      if (stored) {
        try {
          const p = await fetchProfile(stored);
          setToken(stored); setProfile(p); syncDraftFromProfile(p);
          const [c, pref, g, ords] = await Promise.all([fetchCart(stored), fetchPreferences(stored), fetchGuardrailEvents(stored), fetchOrders(stored)]);
          setCart(c); setPreferences(pref); setGuardrailEvents(g); setOrders(ords);
          if (ords[0]) setActiveOrder(ords[0]);
          return;
        } catch {
          clearStoredToken();
          setToken(null); setProfile(null);
        }
      }
    } catch (err) {
      setBootError(err instanceof Error ? err.message : "Unable to connect to Twiggy Genie server. Please retry.");
    } finally {
      setBootLoading(false);
    }
  }, []);

  const handleAuthenticated = async (session: { token: string; user_id: string; profile: Profile; meta?: AccountMeta }) => {
    setStoredToken(session.token);
    if (session.meta) {
      setStoredAccountMeta(session.meta);
      setAccountMeta(session.meta);
    }
    setBootError(null);
    setToken(session.token);
    setProfile(session.profile);
    syncDraftFromProfile(session.profile);
    setMessages([]); setTraces([]); setPreview(null); setActiveOrder(null); setOrders([]); setCart(null);
    setProfileRefreshKey((k) => k + 1);
    try {
      const [c, pref, g, ords] = await Promise.all([fetchCart(session.token), fetchPreferences(session.token), fetchGuardrailEvents(session.token), fetchOrders(session.token)]);
      setCart(c); setPreferences(pref); setGuardrailEvents(g); setOrders(ords);
      if (ords[0]) setActiveOrder(ords[0]);
    } catch { /* ignore initial load glitch */ }
  };

  const handleLogout = () => {
    streamCloseRef.current?.();
    streamCloseRef.current = null;
    clearStoredToken();
    clearStoredAccountMeta();
    setAccountMeta(null);
    setToken(null); setProfile(null); setPrefsOpen(false); setConnectOpen(false); setGroupOpen(false); setAccountOpen(false);
    setMessages([]); setTraces([]); setCart(null); setPreview(null);
    setOrders([]); setActiveOrder(null); setPreferences([]); setGuardrailEvents([]); setSanitizedIds([]);
    lastOrderStatusRef.current = null;
  };

  const handleSelectOrder = async (orderId: string) => {
    if (!token) return;
    const found = orders.find((o) => o.id === orderId);
    if (found) setActiveOrder(found);
    try {
      const full = await fetchOrder(token, orderId);
      setActiveOrder(full);
    } catch { /* keep summary snapshot */ }
  };

  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => {
    if (traces.length === 0) return;
    setTracePulse(true);
    const t = setTimeout(() => setTracePulse(false), 1200);
    return () => clearTimeout(t);
  }, [traces.length]);

  const activeOrderId = activeOrder?.id;
  const activeOrderStatus = activeOrder?.status;
  useEffect(() => {
    if (!token || !activeOrderId) return;
    if (activeOrderStatus === "DELIVERED" || activeOrderStatus === "CANCELLED") return;
    streamCloseRef.current?.();
    const close = openOrderStream(token, activeOrderId, (snapshot) => {
      setActiveOrder(snapshot);
      setOrders((prev) => prev.map((o) => (o.id === snapshot.id ? { ...o, status: snapshot.status, can_cancel: snapshot.can_cancel, cancelled_at: snapshot.cancelled_at } : o)));
      const key = `${snapshot.id}:${snapshot.status}`;
      if (lastOrderStatusRef.current !== key) {
        lastOrderStatusRef.current = key;
        setMessages((prev) => [...prev, { id: `sys-${Date.now()}-${snapshot.status}`, role: "system", content: `Order #${snapshot.id.slice(0, 8)} → ${snapshot.status.replaceAll("_", " ")} (ETA ${snapshot.eta_minutes}m)` }]);
      }
    });
    streamCloseRef.current = close;
    return () => close();
  }, [token, activeOrderId, activeOrderStatus]);

  const handleSaveProfile = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      const budgetNum = Number(draftBudget);
      const updated = await updateProfileApi(token, {
        diet: draftDiet, city: draftCity, address: draftAddress.trim(), allergens: draftAllergens,
        default_budget: draftBudget.trim() && Number.isFinite(budgetNum) && budgetNum > 0 ? Math.round(budgetNum) : null,
      });
      setProfile(updated); setPrefsOpen(false); setProfileRefreshKey((k) => k + 1);
      pushToast({ kind: "success", title: "Profile updated", message: `${updated.city} • ${updated.diet}${updated.allergens.length ? ` • no ${updated.allergens.join(", ")}` : ""}` });
      await refreshSideData(token);
    } catch (err) {
      pushToast({ kind: "error", title: "Update failed", message: err instanceof Error ? err.message : "Could not save profile" });
    } finally { setActionBusy(false); }
  };

  const toggleAllergen = (a: string) => setDraftAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  const handleGuardrailError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code) {
      pushToast({ kind: "warn", title: getGuardrailBadge(err.code).label, message: err.message });
    } else {
      pushToast({ kind: "error", title: fallback, message: err instanceof Error ? err.message : "Please try again." });
    }
  };

  const handleAddDish = async (restaurantId: string, dishId: string) => {
    if (!token) return;
    setActionBusy(true);
    const t0 = Date.now();
    const args = { restaurant_id: restaurantId, dish_id: dishId, qty: 1 };
    try {
      const updated = await addToCartApi(token, args);
      recordRestTrace("add_to_cart", args, updated, Date.now() - t0);
      setCart(updated); setPreview(null); setRightTab("cart");
      pushToast({ kind: "success", title: "Added to cart", message: `${updated.restaurant?.name ?? "Item"} updated` });
      await refreshSideData(token);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      recordRestTrace("add_to_cart", args, { error: { code, message: err instanceof Error ? err.message : "Failed" } }, Date.now() - t0, code);
      handleGuardrailError(err, "Could not add item");
      await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const handleSetQty = async (restaurantId: string, dishId: string, qty: number) => {
    if (!token) return;
    setActionBusy(true);
    const t0 = Date.now();
    const args = { restaurant_id: restaurantId, dish_id: dishId, qty };
    try {
      const updated = await setCartItemQtyApi(token, args);
      recordRestTrace("add_to_cart", args, updated, Date.now() - t0);
      setCart(updated); setPreview(null);
      await refreshSideData(token);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      recordRestTrace("add_to_cart", args, { error: { code, message: err instanceof Error ? err.message : "Failed" } }, Date.now() - t0, code);
      handleGuardrailError(err, "Could not update quantity");
      await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const handleSend = async (text: string) => {
    if (!token || chatBusy) return;
    setLeftTab("chat");
    const userEntry: ChatEntry = { id: `u-${Date.now()}`, role: "user", content: text };
    const assistantId = `a-${Date.now() + 1}`;
    const apiHistory = [...messages.filter((m) => m.role !== "system"), userEntry].map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    setMessages((prev) => [...prev, userEntry, { id: assistantId, role: "assistant", content: "", streaming: true, tools: [] }]);
    setChatBusy(true);
    const turnChips: ChatToolChip[] = [];

    try {
      await streamAgentChat(token, { messages: apiHistory }, {
        onToolCall: (data) => {
          setTraces((prev) => [...prev, { id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: data.name, args: data.args, timestamp: new Date().toISOString() }]);
          turnChips.push({ name: data.name });
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, tools: [...turnChips] } : m)));
        },
        onToolResult: (data) => {
          setTraces((prev) => {
            const next = [...prev];
            for (let i = next.length - 1; i >= 0; i--) {
              if (next[i]!.name === data.name && next[i]!.latency_ms === undefined) {
                next[i] = { ...next[i]!, result: data.result, latency_ms: data.latency_ms, guardrail_code: data.guardrail_code };
                break;
              }
            }
            return next;
          });
          for (let i = turnChips.length - 1; i >= 0; i--) {
            if (turnChips[i]!.name === data.name && turnChips[i]!.latency_ms === undefined) {
              const rawDetail = data.result && typeof data.result === "object" && "error" in data.result ? (data.result as { error?: { detail?: Record<string, unknown> } }).error?.detail : undefined;
              turnChips[i] = { ...turnChips[i]!, latency_ms: data.latency_ms, guardrail_code: data.guardrail_code, ...(rawDetail ? { detail: rawDetail } : {}) };
              break;
            }
          }
          if (data.guardrail_code) pushToast({ kind: "warn", title: getGuardrailBadge(data.guardrail_code).label, message: `Guardrail triggered on ${data.name}` });
          if (data.result && typeof data.result === "object") {
            const sr = (data.result as { sanitized_restaurants?: unknown; restaurant?: { id?: string; injection_neutralized?: boolean } });
            const foundIds: string[] = [];
            if (Array.isArray(sr.sanitized_restaurants)) foundIds.push(...sr.sanitized_restaurants.map(String));
            if (sr.restaurant?.injection_neutralized && sr.restaurant.id) foundIds.push(sr.restaurant.id);
            if (foundIds.length > 0) handleSanitizedIds(foundIds);
          }
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, tools: [...turnChips] } : m)));
        },
        onToken: (chunk) => setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m))),
        onDone: (payload) => {
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: payload.reply, streaming: false, tools: [...turnChips] } : m)));
          if (payload.cart) setCart(payload.cart);
          setPreview(null);
          if (payload.active_order_id) {
            void fetchOrders(token).then((ords) => { setOrders(ords); const f = ords.find((o) => o.id === payload.active_order_id) ?? ords[0]; if (f) setActiveOrder(f); });
            setRightTab("cart");
          }
          void refreshSideData(token);
        },
        onError: (err) => setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: err.message, streaming: false, error: err.message } : m))),
      });
    } finally { setChatBusy(false); }
  };

  const handleClearCart = async () => { if (!token) return; setActionBusy(true); try { await clearCartApi(token); setPreview(null); await refreshSideData(token); } finally { setActionBusy(false); } };
  const handlePreview = async () => {
    if (!token) return;
    setActionBusy(true);
    const t0 = Date.now();
    try {
      const pr = await previewOrderApi(token);
      recordRestTrace("preview_order", {}, pr, Date.now() - t0);
      setPreview(pr);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      recordRestTrace("preview_order", {}, { error: { code, message: e instanceof Error ? e.message : "Failed" } }, Date.now() - t0, code);
      handleGuardrailError(e, "Preview failed");
    } finally { setActionBusy(false); }
  };
  const handlePlace = async (confirmationId: string, ack: boolean) => {
    if (!token) return; setActionBusy(true);
    const t0 = Date.now();
    const args = { confirmation_id: confirmationId, acknowledge_high_value: ack };
    try {
      const order = await placeOrderApi(token, confirmationId, ack);
      recordRestTrace("place_order", args, order, Date.now() - t0);
      setPreview(null); setActiveOrder(order); setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]); lastOrderStatusRef.current = `${order.id}:${order.status}`;
      setMessages((prev) => [...prev, { id: `ord-${Date.now()}`, role: "system", content: `Order #${order.id.slice(0, 8)} placed (₹${order.total_inr.toFixed(0)} · ETA ${order.eta_minutes} min)` }]);
      pushToast({ kind: "success", title: "Order placed", message: `Tracking #${order.id.slice(0, 8)} live via SSE` });
      await refreshSideData(token);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      recordRestTrace("place_order", args, { error: { code, message: e instanceof Error ? e.message : "Blocked" } }, Date.now() - t0, code);
      handleGuardrailError(e, "Order blocked");
      await refreshSideData(token);
    } finally { setActionBusy(false); }
  };
  const handleCancelOrder = async (orderId: string) => {
    if (!token) return; setActionBusy(true);
    const t0 = Date.now();
    const args = { order_id: orderId };
    try {
      const cancelled = await cancelOrderApi(token, orderId);
      recordRestTrace("cancel_order", args, cancelled, Date.now() - t0);
      setActiveOrder(cancelled);
      setOrders((prev) => prev.map((o) => (o.id === cancelled.id ? { ...o, ...cancelled } : o)));
      pushToast({ kind: "warn", title: "Order cancelled", message: `#${orderId.slice(0, 8)} cancelled` });
      await refreshSideData(token);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      recordRestTrace("cancel_order", args, { error: { code, message: e instanceof Error ? e.message : "Cannot cancel" } }, Date.now() - t0, code);
      handleGuardrailError(e, "Cannot cancel");
      await refreshSideData(token);
    } finally { setActionBusy(false); }
  };

  const cartItemCount = cart?.items.reduce((sum, i) => sum + i.qty, 0) ?? 0;
  const dbBlockedCount = guardrailEvents.filter((e) => e.code !== "SANITIZED").length;
  const traceBlockedCount = traces.filter((t) => Boolean(t.guardrail_code)).length;
  const blockedCount = Math.max(dbBlockedCount, traceBlockedCount);
  const sanitizedCount = new Set([
    ...guardrailEvents.filter((e) => e.code === "SANITIZED").map((e) => String((e.detail as { restaurant_id?: unknown })?.restaurant_id ?? e.id)),
    ...sanitizedIds,
  ]).size;

  if (!bootLoading && (!token || !profile)) {
    return <AuthScreen initialError={bootError} onAuthenticated={(session) => void handleAuthenticated(session)} />;
  }

  return (
    <div className="flex h-screen flex-col bg-[#F7F7F9] text-[#1A1D23]">
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex items-start justify-between gap-2 rounded-2xl border bg-white px-3.5 py-2.5 text-xs shadow-lg ${t.kind === "success" ? "border-emerald-200 text-emerald-900" : t.kind === "warn" ? "border-amber-200 text-amber-900" : "border-rose-200 text-rose-900"}`}>
            <div className="flex items-start gap-2">
              {t.kind === "warn" ? <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /> : <AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${t.kind === "success" ? "text-emerald-600" : "text-rose-600"}`} />}
              <div><p className="font-bold">{t.title}</p><p className="text-[11px] text-slate-600">{t.message}</p></div>
            </div>
            <button type="button" onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))} className="text-slate-400 hover:text-[#1A1D23]"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>

      <header className="relative z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200/90 bg-white px-4 shadow-[0_1px_4px_rgba(15,23,42,0.03)] sm:px-6">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FC8019] text-white shadow-sm"><Sparkles className="h-5 w-5" /></div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-extrabold tracking-tight text-[#1A1D23]">Twiggy <span className="text-[#FC8019]">Genie</span></h1>
            <span title={bootError ? "Server unreachable" : bootLoading ? "Connecting…" : "Server online"} className={`h-2 w-2 rounded-full ${bootError ? "bg-rose-500" : bootLoading ? "animate-pulse bg-amber-400" : "bg-emerald-500"}`} />
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          {profile && (
            <button
              type="button"
              onClick={() => { syncDraftFromProfile(profile); setPrefsOpen(true); }}
              title="Edit Safety & Delivery Preferences"
              className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-slate-200 bg-[#F7F7F9] px-3 py-1.5 text-xs font-medium text-[#3D4152] transition hover:border-[#FC8019] hover:bg-white md:gap-2 md:px-3.5"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
              <span className="truncate font-semibold text-[#1A1D23]">{profile.city}</span>
              <span className="hidden text-slate-300 md:inline">·</span>
              <span className="hidden capitalize md:inline">{profile.diet}</span>
              {profile.allergens.length > 0 && (
                <>
                  <span className="hidden text-slate-300 md:inline">·</span>
                  <span className="hidden text-rose-600 md:inline">Allergy: {profile.allergens.join(", ")}</span>
                </>
              )}
              {profile.default_budget && (
                <>
                  <span className="hidden text-slate-300 xl:inline">·</span>
                  <span className="hidden tabular-nums xl:inline">₹{profile.default_budget}</span>
                </>
              )}
            </button>
          )}
          {profile && (
            <button
              type="button"
              onClick={() => { setRightTab("trace"); setMobilePane("right"); }}
              title="Open Guardrails & MCP Trace"
              className="hidden shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-100 lg:inline-flex"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              {blockedCount > 0 || sanitizedCount > 0 ? (
                <span className="tabular-nums">{blockedCount} blocked · {sanitizedCount} sanitized</span>
              ) : (
                <span>Guardrails active</span>
              )}
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setGroupOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#1A1D23] transition hover:border-[#FC8019] hover:text-[#FC8019] sm:px-3"><Users className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Group Order</span></button>
          <button type="button" onClick={() => setConnectOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#FFD3B0] bg-[#FFF4EB] px-2.5 py-1.5 text-xs font-bold text-[#FC8019] transition hover:bg-[#FC8019] hover:text-white sm:px-3"><Plug className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Connect MCP</span></button>
          {profile && (
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              title="Account & Log Out"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#1A1D23] transition hover:border-[#FC8019] hover:text-[#FC8019] sm:px-3"
            >
              <User className="h-3.5 w-3.5 text-[#FC8019]" />
              <span>Profile</span>
            </button>
          )}
        </div>
      </header>

      {bootError && (
        <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 sm:px-6">
          <div className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0 text-rose-600" /><span>{bootError}</span></div>
          <button type="button" onClick={() => void boot()} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"><RefreshCw className="h-3 w-3" /> Retry</button>
        </div>
      )}

      <div className="grid shrink-0 grid-cols-2 border-b border-slate-200 bg-white lg:hidden">
        <button type="button" onClick={() => setMobilePane("left")} className={`border-b-2 py-2.5 text-xs font-bold ${mobilePane === "left" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500"}`}>Chat &amp; Menu</button>
        <button type="button" onClick={() => setMobilePane("right")} className={`border-b-2 py-2.5 text-xs font-bold ${mobilePane === "right" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500"}`}>Cart ({cartItemCount}) &amp; Trace</button>
      </div>

      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-5 p-4 sm:p-5 lg:flex-row">
        <section className={`min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] min-w-0 flex-1 ${mobilePane === "left" ? "flex" : "hidden lg:flex"}`}>
          <div className="grid shrink-0 grid-cols-2 border-b border-slate-200 bg-white">
            <button type="button" onClick={() => setLeftTab("chat")} className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition ${leftTab === "chat" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500 hover:text-[#1A1D23]"}`}><MessageSquare className="h-3.5 w-3.5" /> Genie Chat</button>
            <button type="button" onClick={() => setLeftTab("browse")} className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition ${leftTab === "browse" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500 hover:text-[#1A1D23]"}`}><UtensilsCrossed className="h-3.5 w-3.5" /> Browse Restaurants</button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {leftTab === "chat" ? (
              <Chat messages={messages} busy={chatBusy} preferences={preferences} onSend={(t) => void handleSend(t)} onResetChat={() => { setMessages([]); setTraces([]); }} />
            ) : token && profile ? (
              <BrowsePanel token={token} userCity={profile.city} diet={profile.diet} allergens={profile.allergens} refreshKey={profileRefreshKey} cart={cart} actionBusy={actionBusy} onAddDish={(r, d) => void handleAddDish(r, d)} onSetQty={(r, d, q) => void handleSetQty(r, d, q)} onOpenProfile={() => { syncDraftFromProfile(profile); setPrefsOpen(true); }} onSanitizedIds={handleSanitizedIds} />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">Loading restaurants…</div>
            )}
          </div>
        </section>

        <aside className={`min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] w-full shrink-0 lg:w-[370px] xl:w-[390px] ${mobilePane === "right" ? "flex" : "hidden lg:flex"}`}>
          <div className="grid shrink-0 grid-cols-2 border-b border-slate-200 bg-white">
            <button type="button" onClick={() => setRightTab("cart")} className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition ${rightTab === "cart" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500 hover:text-[#1A1D23]"}`}>
              <ShoppingBag className="h-3.5 w-3.5" /> Cart <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${cartItemCount > 0 ? "bg-[#FC8019] text-white" : "bg-slate-100 text-slate-500"}`}>· {cartItemCount}</span>
            </button>
            <button type="button" onClick={() => setRightTab("trace")} className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition ${rightTab === "trace" ? "border-[#FC8019] text-[#FC8019]" : "border-transparent text-slate-500 hover:text-[#1A1D23]"}`}>
              <Activity className="h-3.5 w-3.5" /> MCP Trace <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums transition ${tracePulse ? "animate-pulse bg-[#FC8019] text-white" : traces.length > 0 ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-500"}`}>· {traces.length}</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {rightTab === "cart" ? (
              <CartPanel cart={cart} preview={preview} activeOrder={activeOrder} orders={orders} deliveryAddress={profile?.address || profile?.city || ""} actionBusy={actionBusy} onSetQty={(r, d, q) => void handleSetQty(r, d, q)} onClearCart={() => void handleClearCart()} onPreview={() => void handlePreview()} onPlace={(id, ack) => void handlePlace(id, ack)} onCancelOrder={(id) => void handleCancelOrder(id)} onSelectOrder={(id) => void handleSelectOrder(id)} />
            ) : (
              <TracePanel traces={traces} guardrailEvents={guardrailEvents} />
            )}
          </div>
        </aside>
      </main>

      {profile && prefsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 bg-[#F7F7F9] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#FC8019]" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#1A1D23]">Safety &amp; Delivery Preferences</h3>
              </div>
              <button type="button" onClick={() => setPrefsOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-[#1A1D23]" aria-label="Close preferences"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1"><span className="font-medium text-slate-500">City</span><select value={draftCity} onChange={(e) => setDraftCity(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2 py-1.5 font-medium text-[#1A1D23]">{CITIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                <label className="space-y-1"><span className="font-medium text-slate-500">Diet</span><select value={draftDiet} onChange={(e) => setDraftDiet(e.target.value as Diet)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2 py-1.5 font-medium text-[#1A1D23]">{DIETS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
              </div>
              <label className="block space-y-1"><span className="font-medium text-slate-500">Delivery Address</span><input type="text" value={draftAddress} onChange={(e) => setDraftAddress(e.target.value)} placeholder="e.g. 12th Main, Indiranagar" className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2.5 py-1.5 font-medium text-[#1A1D23]" /></label>
              <label className="block space-y-1"><span className="font-medium text-slate-500">Default Budget (₹)</span><input type="number" min={50} value={draftBudget} onChange={(e) => setDraftBudget(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-[#F7F7F9] px-2.5 py-1.5 font-medium text-[#1A1D23] tabular-nums" /></label>
              <div className="space-y-1.5"><span className="font-medium text-slate-500">Blocked Allergens</span><div className="flex flex-wrap gap-1.5">{COMMON_ALLERGENS.map((a) => <button key={a} type="button" onClick={() => toggleAllergen(a)} className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${draftAllergens.includes(a) ? "border-rose-300 bg-rose-50 text-rose-700" : "border-slate-200 bg-white text-slate-500"}`}>{a}</button>)}</div></div>
              <button type="button" disabled={actionBusy} onClick={() => void handleSaveProfile()} className="w-full rounded-xl bg-[#FC8019] py-2 font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50">Save</button>
            </div>
          </div>
        </div>
      )}
      {profile && accountOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-[#F7F7F9] px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019]">
                  <User className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-[#1A1D23]">{accountMeta?.name || profile.name || (profile.email?.endsWith("@twiggy.local") ? "Demo Account" : "Twiggy User")}</p>
                    {Boolean(accountMeta?.isDemo || profile.email?.endsWith("@twiggy.local")) ? (
                      <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">Demo Account</span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">Signed in</span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-slate-500">{accountMeta?.email || profile.email || "Demo session"}</p>
                </div>
              </div>
              <button type="button" onClick={() => setAccountOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-[#1A1D23]" aria-label="Close account menu"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-4">
              <button type="button" onClick={handleLogout} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100">
                <LogOut className="h-3.5 w-3.5" /> Log Out
              </button>
            </div>
          </div>
        </div>
      )}
      <ConnectModal open={connectOpen} profile={profile} onClose={() => setConnectOpen(false)} />
      <GroupOrderModal open={groupOpen} token={token} profile={profile} onClose={() => setGroupOpen(false)} />
    </div>
  );
}
