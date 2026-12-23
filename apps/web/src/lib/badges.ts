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
        className: "bg-rose-50 text-rose-700 border-rose-200",
      };
    }
    case "BLOCKED_DIET":
      return {
        label: "Blocked: diet",
        className: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "OUT_OF_DELIVERY_RANGE":
      return {
        label: "Not deliverable",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "RESTAURANT_CLOSED":
      return {
        label: "Closed",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "REAUTH_REQUIRED_HIGH_VALUE":
      return {
        label: "> ₹2,000 re-confirm",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "CONFIRMATION_REQUIRED":
      return {
        label: "Confirm required",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "SANITIZED":
      return {
        label: "Sanitized",
        className: "bg-sky-50 text-sky-700 border-sky-200",
      };
    case "SINGLE_RESTAURANT_ONLY":
      return {
        label: "Single restaurant only",
        className: "bg-orange-50 text-orange-700 border-orange-200",
      };
    case "QTY_LIMIT_EXCEEDED":
      return {
        label: "Qty limit exceeded",
        className: "bg-orange-50 text-orange-700 border-orange-200",
      };
    case "CART_CHANGED":
      return {
        label: "Cart changed — re-preview",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "CONFIRMATION_EXPIRED":
      return {
        label: "Confirmation expired",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "CONFIRMATION_INVALID":
      return {
        label: "Invalid confirmation",
        className: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "DISH_UNAVAILABLE":
      return {
        label: "Unavailable",
        className: "bg-slate-100 text-slate-600 border-slate-200",
      };
    case "ORDER_CANNOT_CANCEL":
      return {
        label: "Too late to cancel",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    default:
      return {
        label: code,
        className: "bg-slate-100 text-slate-600 border-slate-200",
      };
  }
}
