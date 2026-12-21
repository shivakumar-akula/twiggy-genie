import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Plug,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type { Diet, Profile } from "@twiggy/shared";
import {
  cancelOrderApi,
  CITIES,
  clearCartApi,
  COMMON_ALLERGENS,
  fetchCart,
  fetchGuardrailEvents,
  fetchOrders,
  fetchPreferences,
  fetchProfile,
  getStoredToken,
  mintEvalToken,
  placeOrderApi,
  previewOrderApi,
  setStoredToken,
  updateProfileApi,
  type CartView,
  type GuardrailEventItem,
  type OrderSnapshot,
  type PreferenceItem,
  type PreviewOrderResponse,
} from "../../lib/api";
import { openOrderStream, streamAgentChat, type TraceEntry } from "../../lib/sse";
import { CartPanel } from "../CartPanel/CartPanel";
import { Chat, type ChatEntry, type ChatToolChip } from "../Chat/Chat";
import { ConnectModal } from "../ConnectModal/ConnectModal";
import { TracePanel } from "../TracePanel/TracePanel";

const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

export function Cockpit() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewOrderResponse | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderSnapshot | null>(null);
  const [preferences, setPreferences] = useState<PreferenceItem[]>([]);
  const [guardrailEvents, setGuardrailEvents] = useState<GuardrailEventItem[]>([]);
  const [traces, setTraces] = useState<TraceEntry[]>([]);

  const [rightTab, setRightTab] = useState<"cart" | "trace">("cart");
  const [connectOpen, setConnectOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Draft profile editor state
  const [draftDiet, setDraftDiet] = useState<Diet>("veg");
  const [draftCity, setDraftCity] = useState("Bengaluru");
  const [draftBudget, setDraftBudget] = useState("500");
  const [draftAllergens, setDraftAllergens] = useState<string[]>(["peanut"]);

  const lastOrderStatusRef = useRef<string | null>(null);
  const streamCloseRef = useRef<(() => void) | null>(null);

  const refreshSideData = useCallback(async (tok: string) => {
    try {
      const [c, p, g] = await Promise.all([
        fetchCart(tok),
        fetchPreferences(tok),
        fetchGuardrailEvents(tok),
      ]);
      setCart(c);
      setPreferences(p);
      setGuardrailEvents(g);
    } catch {
      // ignore transient refresh errors
    }
  }, []);

  const syncDraftFromProfile = (p: Profile) => {
    setDraftDiet(p.diet);
    setDraftCity(p.city);
    setDraftBudget(p.default_budget ? String(p.default_budget) : "");
    setDraftAllergens(p.allergens);
  };

  // Bootstrap: load stored token or mint fresh eval token
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const stored = getStoredToken();
        if (stored) {
          try {
            const p = await fetchProfile(stored);
            if (cancelled) return;
            setToken(stored);
            setProfile(p);
            syncDraftFromProfile(p);
            await refreshSideData(stored);
            const orders = await fetchOrders(stored);
            if (!cancelled && orders[0]) {
              setActiveOrder(orders[0]);
            }
            return;
          } catch {
            // stored token expired/invalid — mint a fresh one
          }
        }
        const minted = await mintEvalToken({
          diet: "veg",
          allergens: ["peanut"],
          city: "Bengaluru",
          budget: 500,
          address: "Indiranagar, Bengaluru",
        });
        if (cancelled) return;
        setStoredToken(minted.token);
        setToken(minted.token);
        setProfile(minted.profile);
        syncDraftFromProfile(minted.profile);
        await refreshSideData(minted.token);
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : "Failed to initialize session");
        }
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [refreshSideData]);

  // G3: Subscribe to SSE order updates & push transitions into chat timeline
  const activeOrderId = activeOrder?.id;
  const activeOrderStatus = activeOrder?.status;
  useEffect(() => {
    if (!token || !activeOrderId) return;
    if (activeOrderStatus === "DELIVERED" || activeOrderStatus === "CANCELLED") return;

    streamCloseRef.current?.();
    const close = openOrderStream(token, activeOrderId, (snapshot) => {
      setActiveOrder(snapshot);
      const key = `${snapshot.id}:${snapshot.status}`;
      if (lastOrderStatusRef.current !== key) {
        lastOrderStatusRef.current = key;
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-${Date.now()}-${snapshot.status}`,
            role: "system",
            content: `Order #${snapshot.id.slice(0, 8)} → ${snapshot.status.replaceAll("_", " ")} (ETA ${snapshot.eta_minutes}m)`,
          },
        ]);
      }
    });
    streamCloseRef.current = close;
    return () => {
      close();
    };
  }, [token, activeOrderId, activeOrderStatus]);

  const handleSaveProfile = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      const budgetNum = Number(draftBudget);
      const updated = await updateProfileApi(token, {
        diet: draftDiet,
        city: draftCity,
        allergens: draftAllergens,
        default_budget: draftBudget.trim() && Number.isFinite(budgetNum) && budgetNum > 0 ? Math.round(budgetNum) : null,
      });
      setProfile(updated);
      setProfileOpen(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `prof-${Date.now()}`,
          role: "system",
          content: `Profile updated: ${updated.city} · ${updated.diet} · allergens: ${updated.allergens.length ? updated.allergens.join(", ") : "none"}`,
        },
      ]);
      await refreshSideData(token);
    } finally {
      setActionBusy(false);
    }
  };

  const toggleAllergen = (a: string) => {
    setDraftAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const handleSend = async (text: string) => {
    if (!token || chatBusy) return;
    const userEntry: ChatEntry = { id: `u-${Date.now()}`, role: "user", content: text };
    const assistantId = `a-${Date.now() + 1}`;
    const assistantEntry: ChatEntry = {
      id: assistantId,
      role: "assistant",
      content: "",
      streaming: true,
      tools: [],
    };

    const apiHistory = [
      ...messages.filter((m): m is ChatEntry & { role: "user" | "assistant" } => m.role !== "system"),
      userEntry,
    ].map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

    setMessages((prev) => [...prev, userEntry, assistantEntry]);
    setChatBusy(true);

    const turnChips: ChatToolChip[] = [];

    try {
      await streamAgentChat(
        token,
        { messages: apiHistory },
        {
          onToolCall: (data) => {
            const traceId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            setTraces((prev) => [
              ...prev,
              {
                id: traceId,
                name: data.name,
                args: data.args,
                timestamp: new Date().toISOString(),
              },
            ]);
            turnChips.push({ name: data.name });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, tools: [...turnChips] } : m,
              ),
            );
          },
          onToolResult: (data) => {
            setTraces((prev) => {
              const next = [...prev];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i]!.name === data.name && next[i]!.latency_ms === undefined) {
                  next[i] = {
                    ...next[i]!,
                    result: data.result,
                    latency_ms: data.latency_ms,
                    guardrail_code: data.guardrail_code,
                  };
                  break;
                }
              }
              return next;
            });
            for (let i = turnChips.length - 1; i >= 0; i--) {
              if (turnChips[i]!.name === data.name && turnChips[i]!.latency_ms === undefined) {
                const rawDetail =
                  data.result &&
                  typeof data.result === "object" &&
                  "error" in data.result
                    ? (data.result as { error?: { detail?: Record<string, unknown> } }).error?.detail
                    : undefined;
                turnChips[i] = {
                  ...turnChips[i]!,
                  latency_ms: data.latency_ms,
                  guardrail_code: data.guardrail_code,
                  ...(rawDetail ? { detail: rawDetail } : {}),
                };
                break;
              }
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, tools: [...turnChips] } : m,
              ),
            );
          },
          onToken: (chunk) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + chunk } : m,
              ),
            );
          },
          onDone: (payload) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: payload.reply, streaming: false, tools: [...turnChips] }
                  : m,
              ),
            );
            if (payload.cart) setCart(payload.cart);
            setPreview(null);
            if (payload.active_order_id) {
              void fetchOrders(token).then((orders) => {
                const found = orders.find((o) => o.id === payload.active_order_id) ?? orders[0];
                if (found) setActiveOrder(found);
              });
              setRightTab("cart");
            }
            void refreshSideData(token);
          },
          onError: (err) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: err.message, streaming: false, error: err.message }
                  : m,
              ),
            );
          },
        },
      );
    } finally {
      setChatBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      await clearCartApi(token);
      setPreview(null);
      await refreshSideData(token);
    } finally {
      setActionBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!token) return;
    setActionBusy(true);
    try {
      const p = await previewOrderApi(token);
      setPreview(p);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "system",
          content: `Preview failed: ${err instanceof Error ? err.message : "unknown error"}`,
        },
      ]);
    } finally {
      setActionBusy(false);
    }
  };

  const handlePlace = async (confirmationId: string, ackHighValue: boolean) => {
    if (!token) return;
    setActionBusy(true);
    try {
      const order = await placeOrderApi(token, confirmationId, ackHighValue);
      setPreview(null);
      setActiveOrder(order);
      lastOrderStatusRef.current = `${order.id}:${order.status}`;
      setMessages((prev) => [
        ...prev,
        {
          id: `ord-${Date.now()}`,
          role: "system",
          content: `Order #${order.id.slice(0, 8)} placed (₹${order.total_inr.toFixed(0)} · ETA ${order.eta_minutes}m)`,
        },
      ]);
      await refreshSideData(token);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "system",
          content: `Place order blocked: ${err instanceof Error ? err.message : "unknown error"}`,
        },
      ]);
      await refreshSideData(token);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setActionBusy(true);
    try {
      const cancelled = await cancelOrderApi(token, orderId);
      setActiveOrder(cancelled);
      await refreshSideData(token);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "system",
          content: `Cancel rejected: ${err instanceof Error ? err.message : "unknown error"}`,
        },
      ]);
      await refreshSideData(token);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15">
            <Sparkles className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">Twiggy Genie</h1>
            <p className="flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              Agent Cockpit · Deterministic Guardrails
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {profile && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  syncDraftFromProfile(profile);
                  setProfileOpen((o) => !o);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 transition hover:border-emerald-500/50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                <span>
                  {profile.city} · <strong className="text-emerald-300">{profile.diet}</strong>
                  {profile.allergens.length > 0 ? ` · no ${profile.allergens.join(", ")}` : ""}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                      User Safety Profile
                    </h3>
                    <button
                      type="button"
                      onClick={() => setProfileOpen(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-slate-400">City</span>
                        <select
                          value={draftCity}
                          onChange={(e) => setDraftCity(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
                        >
                          {CITIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Diet</span>
                        <select
                          value={draftDiet}
                          onChange={(e) => setDraftDiet(e.target.value as Diet)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
                        >
                          {DIETS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-slate-400">Default Budget (₹)</span>
                      <input
                        type="number"
                        min={50}
                        value={draftBudget}
                        onChange={(e) => setDraftBudget(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <span className="text-slate-400">Blocked Allergens</span>
                      <div className="flex flex-wrap gap-1.5">
                        {COMMON_ALLERGENS.map((a) => {
                          const active = draftAllergens.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              onClick={() => toggleAllergen(a)}
                              className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                                active
                                  ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                                  : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {a}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleSaveProfile()}
                      className="w-full rounded-xl bg-emerald-600 py-2 font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Save Profile
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25"
          >
            <Plug className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Connect to Claude / Cursor / Inspector</span>
            <span className="sm:hidden">Connect MCP</span>
          </button>
        </div>
      </header>

      {bootError && (
        <div className="border-b border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
          {bootError}
        </div>
      )}

      {/* Main 2-column Cockpit */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        <div className="min-h-0 lg:col-span-7">
          <Chat
            messages={messages}
            busy={chatBusy}
            preferences={preferences}
            onSend={(t) => void handleSend(t)}
            onResetChat={() => {
              setMessages([]);
              setTraces([]);
            }}
          />
        </div>

        <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 shadow-xl backdrop-blur lg:col-span-5">
          <div className="grid grid-cols-2 border-b border-slate-800">
            <button
              type="button"
              onClick={() => setRightTab("cart")}
              className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition ${
                rightTab === "cart"
                  ? "border-emerald-400 text-emerald-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              Cart & Tracker (SSE)
              {cart && cart.items.length > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-200">
                  {cart.items.reduce((s, i) => s + i.qty, 0)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setRightTab("trace")}
              className={`inline-flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition ${
                rightTab === "trace"
                  ? "border-emerald-400 text-emerald-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              MCP Trace
              {traces.length > 0 && (
                <span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200">
                  {traces.length}
                </span>
              )}
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {rightTab === "cart" ? (
              <CartPanel
                cart={cart}
                preview={preview}
                activeOrder={activeOrder}
                actionBusy={actionBusy}
                onClearCart={() => void handleClearCart()}
                onPreview={() => void handlePreview()}
                onPlace={(id, ack) => void handlePlace(id, ack)}
                onCancelOrder={(id) => void handleCancelOrder(id)}
              />
            ) : (
              <TracePanel traces={traces} guardrailEvents={guardrailEvents} />
            )}
          </div>
        </aside>
      </main>

      <ConnectModal
        open={connectOpen}
        profile={profile}
        onClose={() => setConnectOpen(false)}
      />
    </div>
  );
}
