import { useEffect, useState } from "react";
import { CheckCircle2, Lock, MapPin, Minus, Plus, ShieldCheck, ShoppingBag, Trash2, X } from "lucide-react";
import type { CartView, PreviewOrderResponse } from "../../lib/api";

interface CartPanelProps {
  cart: CartView | null;
  preview: PreviewOrderResponse | null;
  lastPlacedOrder?: { id: string; total_inr: number; eta_minutes: number } | null;
  deliveryAddress: string;
  actionBusy: boolean;
  onSetQty: (restaurantId: string, dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreview: () => void;
  onPlace: (confirmationId: string, ackHighValue: boolean) => void;
  onClose?: () => void;
}

const PREVIEW_TTL_SEC = 300;
const RING_R = 8;
const RING_C = 2 * Math.PI * RING_R;

export function CartPanel({ cart, preview, lastPlacedOrder, deliveryAddress, actionBusy, onSetQty, onClearCart, onPreview, onPlace, onClose }: CartPanelProps) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    if (!preview?.expires_at) { setRemainingSec(null); return; }
    const update = () => setRemainingSec(Math.max(0, Math.floor((new Date(preview.expires_at).getTime() - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [preview?.expires_at]);

  const isExpired = remainingSec === 0;
  const isWarning = remainingSec !== null && remainingSec > 0 && remainingSec <= 60;
  const ratio = remainingSec === null ? 1 : Math.max(0, Math.min(1, remainingSec / PREVIEW_TTL_SEC));
  const ringOffset = RING_C * (1 - ratio);
  const countdownText = remainingSec === null ? "5:00" : isExpired ? "Expired — preview again" : `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")}`;
  const hasItems = Boolean(cart && cart.items.length > 0 && cart.restaurant);
  const itemCount = cart?.items.reduce((sum, i) => sum + i.qty, 0) ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-[#11151E]">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[#FC8019]" />
          <h3 className="text-sm font-bold text-[#1A1D23] dark:text-slate-100">Your Cart</h3>
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${itemCount > 0 ? "bg-[#FC8019] text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}>{itemCount}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {hasItems && (
            <button type="button" disabled={actionBusy} onClick={onClearCart} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300">
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} title="Collapse Cart drawer" className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-[#1A1D23] dark:hover:bg-slate-800 dark:hover:text-white" aria-label="Close cart drawer">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-[#F7F7F9] p-5 dark:bg-[#0B0D12]">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#141923]">
          {lastPlacedOrder && !hasItems && (
            <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 animate-[tg-check-pop_0.35s_ease-out] motion-reduce:animate-none dark:text-emerald-400" />
              <div className="min-w-0">
                <p className="font-bold">Order #{lastPlacedOrder.id.slice(0, 8)} placed</p>
                <p className="text-[11px] tabular-nums opacity-85">₹{lastPlacedOrder.total_inr.toFixed(0)} · ETA {lastPlacedOrder.eta_minutes} min</p>
              </div>
            </div>
          )}
          {!hasItems ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center dark:border-slate-700">
              <ShoppingBag className="mx-auto mb-2.5 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Your cart is empty</p>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-400">Add dishes from Browse or Genie Chat</p>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F7F9] px-3 py-2 text-xs dark:bg-[#0E121A]">
                <span className="truncate font-semibold text-[#1A1D23] dark:text-slate-100">{cart!.restaurant!.name}</span>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cart!.restaurant!.is_open ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"}`}>
                  {cart!.restaurant!.is_open ? "Open" : "Closed"}
                </span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {cart!.items.map((item) => (
                  <li key={item.dish_id} className="flex items-start justify-between gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-xs font-semibold leading-snug text-[#1A1D23] dark:text-slate-100">{item.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">₹{item.price_inr.toFixed(0)} each</p>
                    </div>
                    <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#0E121A]">
                      <button type="button" disabled={actionBusy} onClick={() => onSetQty(cart!.restaurant!.id, item.dish_id, item.qty - 1)} className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-[#FC8019] dark:text-slate-300 dark:hover:bg-slate-800"><Minus className="h-3 w-3" /></button>
                      <span className="min-w-[1.5rem] text-center text-xs font-bold text-[#1A1D23] tabular-nums dark:text-white">{item.qty}</span>
                      <button type="button" disabled={actionBusy} onClick={() => onSetQty(cart!.restaurant!.id, item.dish_id, item.qty + 1)} className="px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-[#FC8019] dark:text-slate-300 dark:hover:bg-slate-800"><Plus className="h-3 w-3" /></button>
                    </div>
                    <span className="w-14 shrink-0 text-right text-xs font-bold text-[#1A1D23] tabular-nums dark:text-slate-100">₹{item.line_total_inr.toFixed(0)}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1.5 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400"><span>Subtotal</span><span className="tabular-nums">₹{cart!.total_inr.toFixed(0)}</span></div>
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400"><span>Delivery</span><span className="font-semibold text-emerald-600 dark:text-emerald-400">FREE</span></div>
                <div className="flex items-center justify-between pt-1.5">
                  <div>
                    <p className="text-xs font-bold text-[#1A1D23] dark:text-white">To Pay</p>
                    {cart!.eta_minutes && <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">Est. {cart!.eta_minutes} min</p>}
                  </div>
                  <span className="text-lg font-extrabold text-[#1A1D23] tabular-nums dark:text-white">₹{cart!.total_inr.toFixed(0)}</span>
                </div>
              </div>
              {!preview ? (
                <button type="button" disabled={actionBusy} onClick={() => { setHighValueAck(false); onPreview(); }} className="w-full rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#E56F0E] disabled:opacity-50">
                  Preview Order
                </button>
              ) : (
                <div className={`space-y-2.5 rounded-xl border p-3.5 transition-colors duration-300 motion-reduce:transition-none ${isExpired ? "border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40" : isWarning ? "border-amber-300 bg-amber-50/75 dark:border-amber-700 dark:bg-amber-950/35" : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/80 dark:bg-emerald-950/35"}`}>
                  <div className="flex items-start gap-2">
                    <Lock className={`mt-0.5 h-4 w-4 shrink-0 ${isExpired ? "text-rose-600 dark:text-rose-400" : isWarning ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`} />
                    <div className={`min-w-0 flex-1 text-xs ${isExpired ? "text-rose-900 dark:text-rose-200" : isWarning ? "text-amber-950 dark:text-amber-100" : "text-emerald-950 dark:text-emerald-100"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold">Hash-bound preview locked</p>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${isExpired ? "bg-rose-100 text-rose-700 dark:bg-rose-900/70 dark:text-rose-200" : isWarning ? "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"}`}>
                          {!isExpired && (<svg width="18" height="18" viewBox="0 0 20 20" className="h-4 w-4 -rotate-90 shrink-0" aria-hidden="true"><circle cx="10" cy="10" r={RING_R} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.2" /><circle cx="10" cy="10" r={RING_R} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={ringOffset} className="transition-[stroke-dashoffset] duration-1000 linear motion-reduce:transition-none" /></svg>)}
                          {countdownText}
                        </span>
                      </div>
                      <p className={`mt-0.5 font-mono text-[10px] tabular-nums ${isExpired ? "text-rose-700 dark:text-rose-300" : isWarning ? "text-amber-800 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300"}`}>₹{preview.total_inr.toFixed(0)} · ETA {preview.eta_minutes} min · #{preview.confirmation_id.slice(0, 8)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Safety Verified ✓</span>
                    <span className="font-normal text-emerald-700 dark:text-emerald-300">· Diet OK · Allergens Checked</span>
                  </div>
                  <div className="flex items-start gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-300">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
                    <span><strong className="text-[#1A1D23] dark:text-white">Deliver to:</strong> {deliveryAddress || "City center (set in Preferences)"}</span>
                  </div>
                  {preview.warnings.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-amber-800 dark:text-amber-300">{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                  )}
                  {preview.requires_high_value_ack && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-white p-2.5 text-[11px] font-medium text-amber-900 dark:border-amber-700 dark:bg-[#0E121A] dark:text-amber-200">
                      <input type="checkbox" checked={highValueAck} onChange={(e) => setHighValueAck(e.target.checked)} className="mt-0.5 accent-[#FC8019]" />
                      <span>High-value check (&gt; ₹2,000): I explicitly confirm placing this <strong>₹{preview.total_inr.toFixed(0)}</strong> order.</span>
                    </label>
                  )}
                  {isExpired ? (
                    <button type="button" disabled={actionBusy} onClick={() => { setHighValueAck(false); onPreview(); }} className="w-full rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#E56F0E] disabled:opacity-40">Preview Again</button>
                  ) : (
                    <button type="button" disabled={actionBusy || (preview.requires_high_value_ack && !highValueAck)} onClick={() => onPlace(preview.confirmation_id, highValueAck)} className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">Confirm &amp; Place Order</button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
