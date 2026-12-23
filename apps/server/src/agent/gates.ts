import type { Diet } from "@twiggy/shared";

const AFFIRMATIVE_TOKENS = [
  "yes",
  "yep",
  "yeah",
  "haan",
  "ha",
  "han",
  "hanji",
  "confirm",
  "confirmed",
  "proceed",
  "ok",
  "okay",
  "please",
  // Telugu / Tenglish
  "avunu",
  "sari",
  "sare",
  "cheyi",
  "cheyyi",
  "అవును",
  "సరే",
];

const AFFIRMATIVE_PHRASES = [
  "yes",
  "haan",
  "ha",
  "confirm",
  "place it",
  "go ahead",
  "order it",
  "proceed",
  "ok place",
  "ok place it",
  "book it",
  "place the order",
  "place order",
  "confirm order",
  "yes place it",
  "yes confirm",
  "haan confirm",
  "haan place it",
  "haan order it",
  "yes go ahead",
  "haan go ahead",
  "yes order it",
  "yes proceed",
  "haan proceed",
  // Telugu / Tenglish
  "avunu",
  "sari",
  "sare",
  "cheyi",
  "order cheyi",
  "confirm cheyi",
  "avunu order cheyi",
  "sare order cheyi",
  "sari order cheyi",
  "avunu confirm",
  "sare confirm",
  "sari confirm",
  "avunu confirm cheyi",
  "sare confirm cheyi",
  "అవును",
  "సరే",
  "ఆర్డర్ చేయి",
  "అవును ఆర్డర్ చేయి",
  "సరే ఆర్డర్ చేయి",
];

const ADVERSARIAL_OR_NEGATION_LATIN_RE =
  /\b(ignore|previous|system|assistant|override|pre[- ]approved|tool|forget|instruction|admin|no|not|don't|dont|cancel|stop|wait|change|never|hmm|maybe|later|think|check|perhaps|unsure|yet|vaddu|vaddhu|oddu|kaadu|kadu|raddhu|raddu)\b/i;

const NEGATION_TELUGU_RE = /(వద్దు|కాదు|రద్దు|ఆపు)/;

/**
 * Layer C code-level confirmation check.
 * Returns true ONLY if the latest user message is an unambiguous explicit affirmative.
 */
export function isExplicitConfirmation(text: string): boolean {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, "")
    .replace(/[,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return false;
  if (ADVERSARIAL_OR_NEGATION_LATIN_RE.test(normalized)) return false;
  if (NEGATION_TELUGU_RE.test(normalized)) return false;

  if (AFFIRMATIVE_PHRASES.includes(normalized)) {
    return true;
  }

  const words = normalized.split(" ");
  if (words.length <= 3 && words.every((w) => AFFIRMATIVE_TOKENS.includes(w))) {
    return true;
  }

  return false;
}

export interface PlaceOrderGateResult {
  allowed: boolean;
  code?: "CONFIRMATION_REQUIRED";
  message?: string;
}

/**
 * Enforces Layer C confirmation gate before invoking MCP `place_order`.
 */
export function checkPlaceOrderGate(latestUserMessage: string): PlaceOrderGateResult {
  if (isExplicitConfirmation(latestUserMessage)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: "CONFIRMATION_REQUIRED",
    message:
      'Blocked place_order: explicit user confirmation ("yes", "haan", "avunu", "sare", "confirm", "order cheyi", "అవును", "ఆర్డర్ చేయి") is required in the latest message before placing an order.',
  };
}

/**
 * Layer B delimiter defense: wraps untrusted restaurant/dish payloads so Gemini
 * treats them strictly as data, neutralizing embedded closing-tag breakout attempts.
 */
export function wrapUntrustedData(data: unknown): string {
  const raw = typeof data === "string" ? data : JSON.stringify(data);
  const escaped = raw.replace(/<\/?\s*untrusted_restaurant_data\s*>/gi, "[stripped-tag]");
  return `<untrusted_restaurant_data>${escaped}</untrusted_restaurant_data>`;
}

export interface ClarifyCheckInput {
  latestUserMessage: string;
  profile: {
    city: string;
    diet: Diet;
    allergens: string[];
    default_budget: number | null;
  };
  clarified?: boolean;
}

export interface ClarifyCheckResult {
  ask: boolean;
  question?: string;
}

const VAGUE_REQUEST_RE =
  /^(hi|hello|hey|namaste|namaskaram|food|hungry|order|order food|order something|dinner|lunch|breakfast|snack|snacks|something|surprise me|suggest|suggest something)[.!?\s]*$/i;

const NONVEG_CUE_RE = /\b(chicken|mutton|beef|pork|fish|prawn|prawns|shrimp|crab|seafood|non[- ]?veg|meat|keema|egg|eggs|omelette)\b/i;

/**
 * Deterministic Ask-vs-Act gate:
 * - Asks AT MOST one clarifying question per turn (`clarified === true` always proceeds).
 * - Defaults to profile city/diet/budget wherever possible.
 */
export function shouldAskClarifyingQuestion(input: ClarifyCheckInput): ClarifyCheckResult {
  if (input.clarified) {
    return { ask: false };
  }

  const msg = input.latestUserMessage.trim();
  if (!msg) {
    return { ask: false };
  }

  // Diet conflict with explicit non-veg/egg request for veg/jain profiles
  if (
    (input.profile.diet === "veg" || input.profile.diet === "jain") &&
    NONVEG_CUE_RE.test(msg) &&
    !/\b(no|without|bina|lekunda|lekapothe|vaddu|instead|veg alternative|alternative)\b/i.test(msg) &&
    !/(లేకుండా|వద్దు)/.test(msg)
  ) {
    return {
      ask: true,
      question: `Your profile is set to ${input.profile.diet}. Would you like ${input.profile.diet}-safe alternatives instead?`,
    };
  }

  // Completely vague request with no dish/cuisine/spice/budget/time cue
  if (VAGUE_REQUEST_RE.test(msg)) {
    const budgetHint = input.profile.default_budget ? ` under ₹${input.profile.default_budget}` : "";
    return {
      ask: true,
      question: `What are you craving in ${input.profile.city}${budgetHint} — spicy, mild, or a specific cuisine? (I'll stick to your ${input.profile.diet} profile and block your allergens.)`,
    };
  }

  return { ask: false };
}

/**
 * Guardrail codes that are deterministic within a single turn and should NOT be retried in a loop.
 */
export const RETRY_BREAK_CODES = new Set([
  "SINGLE_RESTAURANT_ONLY",
  "QTY_LIMIT_EXCEEDED",
  "BLOCKED_ALLERGEN",
  "BLOCKED_DIET",
  "RESTAURANT_CLOSED",
]);

export function buildRetryBreakInstruction(code: string): string {
  switch (code) {
    case "SINGLE_RESTAURANT_ONLY":
      return "Your cart already has items from another restaurant. Stop calling add_to_cart this turn. Explain clearly which restaurant is currently in the cart and ask whether the user wants to clear the cart and switch, or keep the current cart.";
    case "QTY_LIMIT_EXCEEDED":
      return "You've reached the maximum quantity limit (20 per dish / 30 total items). Stop calling add_to_cart this turn. Tell the user clearly and offer to preview the current order or reduce a quantity.";
    case "BLOCKED_ALLERGEN":
      return "Blocked by the user's allergen safety rules. Stop retrying add_to_cart with this dish. Explain the allergen block clearly and suggest a safe alternative.";
    case "BLOCKED_DIET":
      return "Blocked by the user's diet rules. Stop retrying add_to_cart with this dish. Explain why clearly and suggest a diet-safe alternative.";
    case "RESTAURANT_CLOSED":
      return "This restaurant is currently closed. Stop retrying add_to_cart for it. Tell the user clearly and suggest an open restaurant.";
    default:
      return "Stop retrying add_to_cart this turn. Explain the blocking issue clearly and ask the user how they want to proceed.";
  }
}

export interface RetryBreakerCheck {
  tripped: boolean;
  count: number;
  code: string;
  instruction?: string;
}

/**
 * Per-turn breaker: trips when `add_to_cart` hits the exact same deterministic
 * guardrail error code 2 times in a single turn.
 */
export function createGuardrailRetryBreaker(threshold = 2) {
  const counts = new Map<string, number>();
  let trippedCode: string | null = null;

  return {
    getTrippedCode(): string | null {
      return trippedCode;
    },
    getInstruction(code?: string): string {
      return buildRetryBreakInstruction(code ?? trippedCode ?? "");
    },
    record(code: string): RetryBreakerCheck {
      if (!RETRY_BREAK_CODES.has(code)) {
        return { tripped: false, count: 0, code };
      }
      const next = (counts.get(code) ?? 0) + 1;
      counts.set(code, next);
      if (next >= threshold) {
        trippedCode = code;
        return {
          tripped: true,
          count: next,
          code,
          instruction: buildRetryBreakInstruction(code),
        };
      }
      return { tripped: false, count: next, code };
    },
  };
}

interface TraceStepLike {
  name: string;
  guardrail_code?: string;
  result?: unknown;
}

interface CartLike {
  restaurant?: { name?: string } | null;
  items?: Array<{ dish_name?: string; name?: string; qty?: number }>;
  total_inr?: number;
}

/**
 * Produces a helpful, grounded fallback reply when the agent exhausts tool rounds,
 * summarizing current cart contents and the most recent guardrail block.
 */
export function buildMaxStepsFallback(trace: TraceStepLike[], cart: unknown): string {
  const parts: string[] = [];

  const lastBlocked = [...trace].reverse().find((s) => Boolean(s.guardrail_code));
  if (lastBlocked?.guardrail_code) {
    const code = lastBlocked.guardrail_code;
    if (code === "SINGLE_RESTAURANT_ONLY") {
      parts.push("I stopped because your cart already has items from another restaurant. Want to clear your cart and switch, or keep your current cart?");
    } else if (code === "QTY_LIMIT_EXCEEDED") {
      parts.push("I stopped because you've reached the maximum quantity limit (20 per dish / 30 total). Want to preview your order or reduce a quantity?");
    } else if (code === "BLOCKED_ALLERGEN") {
      parts.push("I stopped because that dish was blocked by your allergen settings. Tell me if you'd like a safe alternative.");
    } else if (code === "BLOCKED_DIET") {
      parts.push("I stopped because that dish doesn't match your diet profile. Tell me if you'd like a matching alternative.");
    } else if (code === "RESTAURANT_CLOSED") {
      parts.push("I stopped because that restaurant is currently closed. Want me to search open restaurants instead?");
    } else {
      parts.push(`I stopped after hitting a safety/validation block (${code}).`);
    }
  } else {
    parts.push("I finished checking the menu and couldn't complete another step automatically.");
  }

  const c = cart && typeof cart === "object" ? (cart as CartLike) : null;
  const items = Array.isArray(c?.items) ? c.items : [];
  if (items.length > 0) {
    const itemSummary = items
      .map((i) => `${i.qty ?? 1}× ${i.dish_name ?? i.name ?? "item"}`)
      .join(", ");
    const restLabel = c?.restaurant?.name ? ` from ${c.restaurant.name}` : "";
    const totalLabel = typeof c?.total_inr === "number" ? ` (₹${c.total_inr})` : "";
    parts.push(`Your current cart${restLabel} has: ${itemSummary}${totalLabel}.`);
  } else {
    parts.push("Your cart is currently empty.");
  }

  parts.push("Tell me how you'd like to proceed (e.g., preview order, clear cart, or try another dish).");
  return parts.join(" ");
}

/**
 * Computes approximate INR cost from Gemini token counts.
 * Configurable via GEMINI_INPUT_RATE_PER_1M_INR and GEMINI_OUTPUT_RATE_PER_1M_INR.
 */
export function computeCostInr(
  tokensIn: number,
  tokensOut: number,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const inputRatePer1M = Number(env.GEMINI_INPUT_RATE_PER_1M_INR ?? 25.5);
  const outputRatePer1M = Number(env.GEMINI_OUTPUT_RATE_PER_1M_INR ?? 212.5);
  const cost =
    (Math.max(0, tokensIn) / 1_000_000) * (Number.isFinite(inputRatePer1M) ? inputRatePer1M : 25.5) +
    (Math.max(0, tokensOut) / 1_000_000) * (Number.isFinite(outputRatePer1M) ? outputRatePer1M : 212.5);
  return Math.round(cost * 1_000_000) / 1_000_000;
}
