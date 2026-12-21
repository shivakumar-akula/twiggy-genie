import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShoppingCart,
  Trash2,
  XCircle,
} from "lucide-react";
import type { CartView, OrderSnapshot, PreviewOrderResponse } from "../../lib/api";

const ORDER_STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

interface CartPanelProps {
  cart: CartView | null;
  preview: PreviewOrderResponse | null;
  activeOrder: OrderSnapshot | null;
  actionBusy: boolean;
  onClearCart: () => void;
  onPreview: () => void;
  onPlace: (confirmationId: string, ackHighValue: boolean) => void;
  onCancelOrder: (orderId: string) => void;
}

export function CartPanel({
  cart,
  preview,
  activeOrder,
  actionBusy,
  onClearCart,
  onPreview,
  onPlace,
  onCancelOrder,
}: CartPanelProps) {
  const [highValueAck, setHighValueAck] = useState(false);

  const hasItems = Boolean(cart && cart.items.length > 0);
  const currentStageIdx =
    activeOrder && activeOrder.status !== "CANCELLED"
      ? ORDER_STAGES.indexOf(activeOrder.status as (typeof ORDER_STAGES)[number])
      : -1;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {/* Live Cart */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">Live Cart</h3>
          </div>
          {hasItems && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={onClearCart}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        {!hasItems ? (
          <p className="py-4 text-center text-xs text-slate-500">
            Your cart is empty. Ask Genie to add safe dishes.
          </p>
        ) : (
          <div className="space-y-3">
            {cart!.restaurant && (
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">{cart!.restaurant.name}</span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    cart!.restaurant.is_open
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  {cart!.restaurant.is_open ? "Open" : "Closed"}
                </span>
              </div>
            )}

            <ul className="divide-y divide-slate-800/80 text-xs">
              {cart!.items.map((item) => (
                <li key={item.dish_id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-medium text-slate-200">{item.name}</p>
                    <p className="text-slate-500">
                      Qty {item.qty} × ₹{item.price_inr.toFixed(0)}
                    </p>
                  </div>
                  <span className="font-mono font-medium text-slate-100">
                    ₹{item.line_total_inr.toFixed(0)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-slate-800 pt-2.5 text-sm">
              <span className="text-slate-400">
                Total{" "}
                {cart!.eta_minutes ? (
                  <span className="ml-1 inline-flex items-center gap-1 text-xs text-slate-500">
                    <Clock className="h-3 w-3" /> {cart!.eta_minutes}m
                  </span>
                ) : null}
              </span>
              <span className="font-mono text-base font-semibold text-white">
                ₹{cart!.total_inr.toFixed(0)}
              </span>
            </div>

            {!preview && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setHighValueAck(false);
                  onPreview();
                }}
                className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                Preview & Lock Confirmation
              </button>
            )}

            {preview && (
              <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <div className="text-xs text-amber-100">
                    <p className="font-semibold">Confirmation locked (5m TTL)</p>
                    <p className="mt-0.5 font-mono text-[10px] text-amber-200/80">
                      ID: {preview.confirmation_id.slice(0, 12)}… · ₹{preview.total_inr.toFixed(0)} · ETA {preview.eta_minutes}m
                    </p>
                  </div>
                </div>

                {preview.warnings.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-amber-200">
                    {preview.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}

                {preview.requires_high_value_ack && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-500/40 bg-slate-950/60 p-2 text-[11px] text-amber-100">
                    <input
                      type="checkbox"
                      checked={highValueAck}
                      onChange={(e) => setHighValueAck(e.target.checked)}
                      className="mt-0.5 accent-amber-400"
                    />
                    <span>
                      Re-confirmation required &gt; ₹2,000: I confirm placing this ₹
                      {preview.total_inr.toFixed(0)} order.
                    </span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={actionBusy || (preview.requires_high_value_ack && !highValueAck)}
                  onClick={() => onPlace(preview.confirmation_id, highValueAck)}
                  className="w-full rounded-lg bg-amber-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Confirm & Place Order
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Order Tracker (SSE) */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Live Order Tracker</h3>
          {activeOrder && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                activeOrder.status === "CANCELLED"
                  ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                  : activeOrder.status === "DELIVERED"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-sky-500/40 bg-sky-500/15 text-sky-300"
              }`}
            >
              {activeOrder.status}
            </span>
          )}
        </div>

        {!activeOrder ? (
          <p className="py-4 text-center text-xs text-slate-500">
            No active order yet. Place an order to watch live SSE status transitions.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono">#{activeOrder.id.slice(0, 8)}</span>
              <span>
                ₹{activeOrder.total_inr.toFixed(0)} · ETA {activeOrder.eta_minutes}m
              </span>
            </div>

            {activeOrder.status === "CANCELLED" ? (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <XCircle className="h-4 w-4 shrink-0" />
                Order was cancelled.
              </div>
            ) : (
              <div className="space-y-1.5">
                {ORDER_STAGES.map((stage, idx) => {
                  const done = currentStageIdx >= idx;
                  const active = currentStageIdx === idx;
                  return (
                    <div key={stage} className="flex items-center gap-2.5 text-xs">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          done ? "text-emerald-400" : "text-slate-700"
                        } ${active ? "animate-pulse" : ""}`}
                      />
                      <span
                        className={
                          done ? "font-medium text-slate-100" : "text-slate-500"
                        }
                      >
                        {stage.replaceAll("_", " ")}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {activeOrder.can_cancel && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onCancelOrder(activeOrder.id)}
                className="w-full rounded-lg border border-rose-500/40 bg-rose-500/10 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                Cancel Order (allowed before PREPARING)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
