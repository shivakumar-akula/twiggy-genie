import { useState } from "react";
import { Bike, CheckCircle2, Clock, History, MapPin, Package, RefreshCw, X, XCircle } from "lucide-react";
import type { OrderSnapshot } from "../../lib/api";

const ORDER_STAGES = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

function statusBadgeClass(status: string): string {
  if (status === "CANCELLED") return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
  if (status === "DELIVERED") return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
  return "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300";
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

export function AnimatedOrderTracker({ order }: { order: OrderSnapshot }) {
  if (order.status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
        <XCircle className="h-4 w-4 shrink-0" />
        This order was cancelled.
      </div>
    );
  }

  const stageIdx = Math.max(0, ORDER_STAGES.findIndex((s) => s.key === order.status));
  const progressPct = (stageIdx / (ORDER_STAGES.length - 1)) * 100;
  const isDelivered = order.status === "DELIVERED";
  const isRiding = order.status === "OUT_FOR_DELIVERY";

  return (
    <div className="px-4 pt-9 pb-2">
      <div className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-in-out motion-reduce:transition-none ${isDelivered ? "bg-emerald-500" : "bg-[#FC8019]"}`}
          style={{ width: `${progressPct}%` }}
        />
        <div className="absolute -top-8 z-10 -translate-x-1/2 transition-all duration-700 ease-in-out motion-reduce:transition-none" style={{ left: `${progressPct}%` }}>
          <div className={`flex h-9 w-9 items-center justify-center rounded-full border-2 border-white text-white shadow-lg dark:border-[#141923] ${isDelivered ? "bg-emerald-500" : "bg-[#FC8019]"} ${isRiding ? "animate-bounce motion-reduce:animate-none" : ""}`} title={ORDER_STAGES[stageIdx]?.label}>
            {isDelivered ? <CheckCircle2 className="h-5 w-5 animate-[tg-check-pop_0.35s_ease-out] motion-reduce:animate-none" /> : <Bike className="h-4 w-4" />}
          </div>
        </div>
        {ORDER_STAGES.map((stage, idx) => {
          const pct = (idx / (ORDER_STAGES.length - 1)) * 100;
          const reached = stageIdx >= idx;
          return (
            <div key={stage.key} className="absolute -top-1 -translate-x-1/2" style={{ left: `${pct}%` }}>
              <div className={`h-4 w-4 rounded-full border-2 transition-colors duration-500 motion-reduce:transition-none ${reached ? (isDelivered ? "border-emerald-500 bg-emerald-500" : "border-[#FC8019] bg-[#FC8019]") : "border-slate-300 bg-white dark:border-slate-600 dark:bg-[#141923]"}`} />
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center justify-between text-[11px]">
        {ORDER_STAGES.map((stage, idx) => (
          <span key={stage.key} className={`text-center ${stageIdx === idx ? "font-extrabold text-[#FC8019]" : stageIdx >= idx ? "font-semibold text-[#1A1D23] dark:text-slate-200" : "text-slate-400 dark:text-slate-400"}`}>
            {stage.label}
          </span>
        ))}
      </div>
    </div>
  );
}

interface OrdersViewProps {
  orders: OrderSnapshot[];
  activeOrder: OrderSnapshot | null;
  actionBusy: boolean;
  onCancelOrder: (orderId: string) => void;
  onSelectOrder: (orderId: string) => void;
  onReorderOrder: (order: OrderSnapshot) => void;
  onBrowse: () => void;
}

export function OrdersView({ orders, activeOrder, actionBusy, onCancelOrder, onSelectOrder, onReorderOrder, onBrowse }: OrdersViewProps) {
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const detailOrder = detailOrderId ? orders.find((o) => o.id === detailOrderId) ?? (activeOrder?.id === detailOrderId ? activeOrder : null) : null;

  const openDetails = (ord: OrderSnapshot) => {
    onSelectOrder(ord.id);
    setDetailOrderId(ord.id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#F7F7F9] p-5 sm:p-6 dark:bg-[#0B0D12]">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-[#141923]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15"><Bike className="h-5 w-5" /></div>
              <div>
                <h2 className="text-base font-extrabold text-[#1A1D23] dark:text-white">Live Order Tracker</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Real-time stateless SSE status · survives server restarts</p>
              </div>
            </div>
            {activeOrder && <span className={`rounded-full border px-3 py-1 text-[11px] font-bold ${statusBadgeClass(activeOrder.status)}`}>{activeOrder.status.replaceAll("_", " ")}</span>}
          </div>

          {!activeOrder ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center dark:border-slate-700">
              <Package className="mx-auto mb-2.5 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No active order yet</p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-400">Place an order to watch the delivery bike move live.</p>
              <button type="button" onClick={onBrowse} className="mt-4 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-bold text-white hover:bg-[#E56F0E]">Browse Restaurants</button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F7F9] px-4 py-2.5 text-xs dark:bg-[#0E121A]">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#1A1D23] dark:text-white">{activeOrder.restaurant_name || activeOrder.restaurant_id}</span>
                  <span className="font-mono text-slate-400">#{activeOrder.id.slice(0, 8)}</span>
                </div>
                <div className="flex items-center gap-3 font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                  <span>₹{activeOrder.total_inr.toFixed(0)}</span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400"><Clock className="h-3.5 w-3.5" /> ETA {activeOrder.eta_minutes} min</span>
                </div>
              </div>
              <AnimatedOrderTracker order={activeOrder} />
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => openDetails(activeOrder)} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-200">View Details</button>
                {activeOrder.can_cancel && (
                  <button type="button" disabled={actionBusy} onClick={() => onCancelOrder(activeOrder.id)} className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">Cancel Order</button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-[#141923]">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2"><History className="h-4 w-4 text-[#FC8019]" /><h3 className="text-sm font-bold text-[#1A1D23] dark:text-white">Order History</h3></div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">{orders.length}</span>
          </div>
          {orders.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-700 dark:text-slate-400">No past orders yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {orders.map((ord) => {
                const isSelected = activeOrder?.id === ord.id;
                const itemSummary = ord.items && ord.items.length > 0 ? ord.items.map((i) => `${i.qty}× ${i.name}`).join(", ") : "Click to view order details";
                return (
                  <button key={ord.id} type="button" onClick={() => openDetails(ord)} className={`rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md ${isSelected ? "border-[#FC8019] bg-[#FFF4EB]/50 dark:bg-[#FC8019]/10" : "border-slate-200 bg-white hover:border-[#FC8019]/50 dark:border-slate-800 dark:bg-[#0E121A]"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-[#1A1D23] dark:text-white">{ord.restaurant_name || ord.restaurant_id}</span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold ${statusBadgeClass(ord.status)}`}>{ord.status.replaceAll("_", " ")}</span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">{itemSummary}</p>
                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
                      <span className="font-mono">#{ord.id.slice(0, 8)} · {formatDateTime(ord.placed_at)}</span>
                      <span className="text-xs font-extrabold text-[#1A1D23] dark:text-white">₹{ord.total_inr.toFixed(0)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {detailOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#141923]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-[#F7F7F9] px-5 py-4 dark:border-slate-800 dark:bg-[#0E121A]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold text-[#1A1D23] dark:text-white">{detailOrder.restaurant_name || detailOrder.restaurant_id}</h3>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(detailOrder.status)}`}>{detailOrder.status.replaceAll("_", " ")}</span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">Order ID: {detailOrder.id}</p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Placed: {formatDateTime(detailOrder.placed_at)} · ETA {detailOrder.eta_minutes} min</p>
              </div>
              <button type="button" onClick={() => setDetailOrderId(null)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-[#1A1D23] dark:hover:bg-slate-800 dark:hover:text-white" aria-label="Close order details"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-5">
              <AnimatedOrderTracker order={detailOrder} />
              {detailOrder.address_snapshot && (
                <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-[#F7F7F9] px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0E121A] dark:text-slate-300">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
                  <span><strong className="text-[#1A1D23] dark:text-white">Delivered to:</strong> {detailOrder.address_snapshot}</span>
                </div>
              )}
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Itemized Breakdown</h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {(detailOrder.items ?? []).length === 0 ? (
                    <p className="p-3 text-xs text-slate-400">No item details available.</p>
                  ) : detailOrder.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1A1D23] dark:text-slate-100">{item.qty}× {item.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">₹{item.price_inr.toFixed(0)} unit</p>
                      </div>
                      <span className="shrink-0 font-bold text-[#1A1D23] tabular-nums dark:text-white">₹{(item.price_inr * item.qty).toFixed(0)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between bg-[#F7F7F9] px-3.5 py-3 text-sm font-extrabold dark:bg-[#0E121A]">
                    <span className="text-[#1A1D23] dark:text-white">Total Paid</span>
                    <span className="tabular-nums text-[#FC8019]">₹{detailOrder.total_inr.toFixed(0)}</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button type="button" disabled={actionBusy || (detailOrder.items ?? []).length === 0} onClick={() => { onReorderOrder(detailOrder); setDetailOrderId(null); }} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white transition hover:bg-[#E56F0E] disabled:opacity-50">
                  <RefreshCw className="h-3.5 w-3.5" /> Reorder to Cart
                </button>
                {detailOrder.can_cancel && (
                  <button type="button" disabled={actionBusy} onClick={() => onCancelOrder(detailOrder.id)} className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">Cancel Order</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
