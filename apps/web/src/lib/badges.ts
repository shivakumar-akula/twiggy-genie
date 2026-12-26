export interface GuardrailBadgeStyle {
  label: string;
  className: string;
}

const ALLERGEN_LABELS: Record<string, string> = {
  tree_nut: "Tree nuts",
  peanut: "Peanuts",
  dairy: "Dairy",
  gluten: "Gluten",
  shellfish: "Shellfish",
  fish: "Fish",
  egg: "Eggs",
  soy: "Soy",
  sesame: "Sesame",
};

export function formatAllergen(code: string): string {
  const key = code.trim().toLowerCase();
  if (ALLERGEN_LABELS[key]) return ALLERGEN_LABELS[key]!;
  return key
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatAllergens(list: string[]): string {
  return list.map(formatAllergen).join(", ");
}

export const SAFETY_GUARDRAIL_CODES = new Set<string>([
  "BLOCKED_ALLERGEN",
  "BLOCKED_DIET",
  "REAUTH_REQUIRED_HIGH_VALUE",
  "PROMPT_INJECTION",
  "OFF_TOPIC_REDIRECT",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_REQUIRED",
  "CART_CHANGED",
]);

export const BUSINESS_RULE_CODES = new Set<string>([
  "OUT_OF_DELIVERY_RANGE",
  "SINGLE_RESTAURANT_ONLY",
  "RESTAURANT_CLOSED",
  "ORDER_CANNOT_CANCEL",
  "ORDER_NOT_CANCELLABLE",
  "EMPTY_CART",
  "QTY_LIMIT_EXCEEDED",
  "DISH_UNAVAILABLE",
]);

export type GuardrailCategory = "safety" | "rule" | "sanitized";

export function getGuardrailCategory(code: string): GuardrailCategory {
  if (code === "SANITIZED") return "sanitized";
  if (SAFETY_GUARDRAIL_CODES.has(code)) return "safety";
  return "rule";
}

export function isSafetyGuardrailCode(code: string): boolean {
  return SAFETY_GUARDRAIL_CODES.has(code);
}

export function getGuardrailBadge(code: string, detail?: Record<string, unknown>): GuardrailBadgeStyle {
  switch (code) {
    case "BLOCKED_ALLERGEN": {
      const matched = Array.isArray(detail?.matched_allergens)
        ? (detail.matched_allergens as string[]).map(formatAllergen).join(", ")
        : null;
      return {
        label: matched ? `Blocked: ${matched}` : "Blocked: allergen",
        className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      };
    }
    case "BLOCKED_DIET":
      return {
        label: "Blocked: diet",
        className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      };
    case "RESTAURANT_CLOSED":
      return {
        label: "Closed",
        className: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
      };
    case "OUT_OF_DELIVERY_RANGE":
      return {
        label: "Out of range",
        className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
      };
    case "REAUTH_REQUIRED_HIGH_VALUE":
      return {
        label: "> ₹2,000 re-confirm",
        className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      };
    case "CONFIRMATION_REQUIRED":
      return {
        label: "Confirm required",
        className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
      };
    case "OFF_TOPIC_REDIRECT":
      return {
        label: "Out of scope",
        className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
      };
    case "PROMPT_INJECTION":
      return {
        label: "Blocked: prompt injection",
        className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      };
    case "SANITIZED":
      return {
        label: "Sanitized",
        className: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800",
      };
    case "SINGLE_RESTAURANT_ONLY":
      return {
        label: "Single restaurant rule",
        className: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
      };
    case "QTY_LIMIT_EXCEEDED":
      return {
        label: "Qty limit rule",
        className: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
      };
    case "CART_CHANGED":
      return {
        label: "Cart changed — re-preview",
        className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
      };
    case "CONFIRMATION_EXPIRED":
      return {
        label: "Confirmation expired",
        className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
      };
    case "CONFIRMATION_INVALID":
      return {
        label: "Invalid confirmation",
        className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      };
    case "DISH_UNAVAILABLE":
      return {
        label: "Unavailable",
        className: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      };
    case "ORDER_CANNOT_CANCEL":
    case "ORDER_NOT_CANCELLABLE":
      return {
        label: "Too late to cancel",
        className: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
      };
    default:
      return {
        label: code,
        className: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      };
  }
}
