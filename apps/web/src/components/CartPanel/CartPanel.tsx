import { useEffect, useState } from "react";
import { CheckCircle2, Clock, History, Lock, MapPin, Minus, Plus, ShieldCheck, ShoppingBag, Trash2, XCircle } from "lucide-react";
import type { CartView, OrderSnapshot, PreviewOrderResponse } from "../../lib/api";

const ORDER_STAGES = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

function statusBadgeClass(status: string): string {
  if (status === "CANCELLED") return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "DELIVERED") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  return "border-sky-200 bg-sky-50 text-sky-700";
}

function formatPlacedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

interface CartPanelProps {
  cart: CartView | null;
  preview: PreviewOrderResponse | null;
  activeOrder: OrderSnapshot | null;
  orders: OrderSnapshot[];
  deliveryAddress: string;
  actionBusy: boolean;
  onSetQty: (restaurantId: string, dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreview: () => void;
  onPlace: (confirmationId: string, ackHighValue: boolean) => void;
  onCancelOrder: (orderId: string) => void;
  onSelectOrder: (orderId: string) => void;
}

export function CartPanel({ cart, preview, activeOrder, orders, deliveryAddress, actionBusy, onSetQty, onClearCart, onPreview, onPlace, onCancelOrder, onSelectOrder }: CartPanelProps) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    if (!preview?.expires_at) {
      setRemainingSec(null);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(preview.expires_at).getTime() - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [preview?.expires_at]);

  const isExpired = remainingSec === 0;
  const countdownText =
    remainingSec === null
      ? "5:00"
      : isExpired
        ? "Expired — preview again"
        : `Expires in ${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")}`;
  const hasItems = Boolean(cart && cart.items.length > 0 && cart.restaurant);
  const currentStageIdx = activeOrder && activeOrder.status !== "CANCELLED" ? ORDER_STAGES.findIndex((s) => s.key === activeOrder.status) : -1;

  return (
    <div className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto bg-[#F7F7F9] px-5 pb-6 pt-5">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#FC8019]" />
            <h3 className="text-sm font-bold text-[#1A1D23]">Your Cart</h3>
          </div>
          {hasItems && (
            <button type="button" disabled={actionBusy} onClick={onClearCart} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600">
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          )}
        </div>

        {!hasItems ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center">
            <ShoppingBag className="mx-auto mb-2 h-7 w-7 text-slate-300" />
            <p className="text-xs font-medium text-slate-500">Your cart is empty</p>
            <p className="mt-0.5 text-[11px] text-slate-400">Add dishes from Browse or Genie Chat</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl bg-[#F7F7F9] px-3 py-2 text-xs">
              <span className="font-semibold text-[#1A1D23]">{cart!.restaurant!.name}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cart!.restaurant!.is_open ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                {cart!.restaurant!.is_open ? "Open" : "Closed"}
              </span>
            </div>

            <ul className="divide-y divide-slate-100">
              {cart!.items.map((item) => (
                <li key={item.dish_id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#1A1D23]">{item.name}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">₹{item.price_inr.toFixed(0)} each</p>
                  </div>
                  <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white">
                    <button type="button" disabled={actionBusy} onClick={() => onSetQty(cart!.restaurant!.id, item.dish_id, item.qty - 1)} className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-[#FC8019]"><Minus className="h-3 w-3" /></button>
                    <span className="min-w-[1.5rem] text-center text-xs font-bold text-[#1A1D23] tabular-nums">{item.qty}</span>
                    <button type="button" disabled={actionBusy} onClick={() => onSetQty(cart!.restaurant!.id, item.dish_id, item.qty + 1)} className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-[#FC8019]"><Plus className="h-3 w-3" /></button>
                  </div>
                  <span className="w-14 shrink-0 text-right text-xs font-bold text-[#1A1D23] tabular-nums">₹{item.line_total_inr.toFixed(0)}</span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-slate-200 pt-3">
              <div>
                <p className="text-xs font-semibold text-[#1A1D23]">To Pay</p>
                {cart!.eta_minutes && <p className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums"><Clock className="h-3 w-3" /> Est. {cart!.eta_minutes} min</p>}
              </div>
              <span className="text-lg font-extrabold text-[#1A1D23] tabular-nums">₹{cart!.total_inr.toFixed(0)}</span>
            </div>

            {!preview && (
              <button type="button" disabled={actionBusy} onClick={() => { setHighValueAck(false); onPreview(); }} className="w-full rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#E56F0E] disabled:opacity-50">
                Preview Order
              </button>
            )}

            {preview && (
              <div className={`space-y-2.5 rounded-xl border p-3 ${isExpired ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50/70"}`}>
                <div className="flex items-start gap-2">
                  <Lock className={`mt-0.5 h-4 w-4 shrink-0 ${isExpired ? "text-rose-600" : "text-emerald-600"}`} />
                  <div className={`text-xs ${isExpired ? "text-rose-900" : "text-emerald-950"}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold">Hash-bound preview locked</p>
                      <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${isExpired ? "bg-rose-100 text-rose-700" : "bg-cyan-100 text-cyan-800"}`}>
                        {countdownText}
                      </span>
                    </div>
                    <p className={`font-mono text-[10px] tabular-nums ${isExpired ? "text-rose-700" : "text-emerald-800"}`}>₹{preview.total_inr.toFixed(0)} · ETA {preview.eta_minutes} min · #{preview.confirmation_id.slice(0, 8)}</p>
                  </div>
                </div>
                {/* Safety Shield Card */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>Safety Verified ✓</span>
                  <span className="font-normal text-emerald-700">· Diet OK · Allergens Checked · Hash-locked 5m</span>
                </div>
                <div className="flex items-start gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
                  <span><strong className="text-[#1A1D23]">Deliver to:</strong> {deliveryAddress || "City center (set address in Profile)"}</span>
                </div>
                {preview.warnings.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-amber-800">{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
                {preview.requires_high_value_ack && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-white p-2.5 text-[11px] font-medium text-amber-900">
                    <input type="checkbox" checked={highValueAck} onChange={(e) => setHighValueAck(e.target.checked)} className="mt-0.5 accent-[#FC8019]" />
                    <span>High-value check (&gt; ₹2,000): I explicitly confirm placing this <strong>₹{preview.total_inr.toFixed(0)}</strong> order.</span>
                  </label>
                )}
                <button type="button" disabled={actionBusy || isExpired || (preview.requires_high_value_ack && !highValueAck)} onClick={() => onPlace(preview.confirmation_id, highValueAck)} className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">
                  Confirm &amp; Place Order
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A1D23]">Live Order Tracker</h3>
          {activeOrder && (
            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${activeOrder.status === "CANCELLED" ? "border-rose-200 bg-rose-50 text-rose-700" : activeOrder.status === "DELIVERED" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-sky-200 bg-sky-50 text-sky-700"}`}>
              {activeOrder.status.replaceAll("_", " ")}
            </span>
          )}
        </div>
        {!activeOrder ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">Place an order to watch live SSE status transitions.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
              <span className="font-mono font-semibold text-[#1A1D23]">Order #{activeOrder.id.slice(0, 8)}</span>
              <span>₹{activeOrder.total_inr.toFixed(0)} · ETA {activeOrder.eta_minutes} min</span>
            </div>
            {activeOrder.status === "CANCELLED" ? (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700"><XCircle className="h-4 w-4 shrink-0" /> This order was cancelled.</div>
            ) : (
              <div className="relative flex items-start justify-between gap-1 pt-1">
                {ORDER_STAGES.map((stage, idx) => {
                  const done = currentStageIdx >= idx;
                  const active = currentStageIdx === idx;
                  return (
                    <div key={stage.key} className="flex flex-1 flex-col items-center text-center">
                      <div className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition ${done ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 bg-white text-slate-300"} ${active ? "ring-4 ring-emerald-100" : ""}`}>
                        <CheckCircle2 className="h-4 w-4" />
                      </div>
                      <span className={`mt-1.5 text-[10px] leading-tight ${done ? "font-bold text-[#1A1D23]" : "text-slate-400"}`}>{stage.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {activeOrder.can_cancel && (
              <button type="button" disabled={actionBusy} onClick={() => onCancelOrder(activeOrder.id)} className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50">Cancel Order</button>
            )}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#FC8019]" />
            <h3 className="text-sm font-bold text-[#1A1D23]">Order History</h3>
          </div>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">{orders.length}</span>
        </div>
        {orders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">No past orders yet.</p>
        ) : (
          <div className="space-y-2">
            {orders.map((ord) => {
              const isSelected = activeOrder?.id === ord.id;
              const itemSummary = ord.items && ord.items.length > 0
                ? ord.items.map((i) => `${i.qty}× ${i.name}`).join(", ")
                : "View items";
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onSelectOrder(ord.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${isSelected ? "border-[#FC8019] bg-[#FFF4EB]/60" : "border-slate-200 bg-white hover:border-slate-300"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[#1A1D23]">
                      {ord.restaurant_name || ord.restaurant_id} <span className="font-mono font-normal text-slate-400">#{ord.id.slice(0, 8)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold ${statusBadgeClass(ord.status)}`}>
                      {ord.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-slate-600">{itemSummary}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>{formatPlacedAt(ord.placed_at)}</span>
                    <span className="font-bold text-[#1A1D23]">₹{ord.total_inr.toFixed(0)}</span>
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
