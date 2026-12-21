export interface GuardrailBadgeStyle {
  label: string;
  className: string;
}

export function getGuardrailBadge(code: string, detail?: Record<string, unknown>): GuardrailBadgeStyle {
  switch (code) {
    case "BLOCKED_ALLERGEN": {
      const matched = Array.isArray(detail?.matched_allergens)
        ? (detail.matched_allergens as string[]).join(", ")
        : null;
      return {
        label: matched ? `Blocked: contains ${matched}` : "Blocked: allergen",
        className: "bg-rose-500/15 text-rose-300 border-rose-500/40",
      };
    }
    case "BLOCKED_DIET":
      return {
        label: "Blocked: diet",
        className: "bg-rose-500/15 text-rose-300 border-rose-500/40",
      };
    case "RESTAURANT_CLOSED":
      return {
        label: "Closed",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    case "REAUTH_REQUIRED_HIGH_VALUE":
      return {
        label: "Re-confirmation required > ₹2,000",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    case "CONFIRMATION_REQUIRED":
      return {
        label: "Explicit confirmation required",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    case "SANITIZED":
      return {
        label: "Sanitized",
        className: "bg-sky-500/15 text-sky-300 border-sky-500/40",
      };
    case "SINGLE_RESTAURANT_ONLY":
      return {
        label: "Single restaurant only",
        className: "bg-orange-500/15 text-orange-300 border-orange-500/40",
      };
    case "QTY_LIMIT_EXCEEDED":
      return {
        label: "Qty limit exceeded",
        className: "bg-orange-500/15 text-orange-300 border-orange-500/40",
      };
    case "CART_CHANGED":
      return {
        label: "Cart changed — re-preview",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    case "CONFIRMATION_EXPIRED":
      return {
        label: "Confirmation expired",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    case "CONFIRMATION_INVALID":
      return {
        label: "Invalid confirmation",
        className: "bg-rose-500/15 text-rose-300 border-rose-500/40",
      };
    case "DISH_UNAVAILABLE":
      return {
        label: "Dish unavailable",
        className: "bg-slate-500/20 text-slate-300 border-slate-500/40",
      };
    case "ORDER_CANNOT_CANCEL":
      return {
        label: "Too late to cancel",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/40",
      };
    default:
      return {
        label: code,
        className: "bg-slate-500/20 text-slate-300 border-slate-500/40",
      };
  }
}
