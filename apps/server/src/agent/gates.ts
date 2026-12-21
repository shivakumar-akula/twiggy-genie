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
];

const ADVERSARIAL_OR_NEGATION_RE =
  /\b(ignore|previous|system|assistant|override|pre[- ]approved|tool|forget|instruction|admin|no|not|don't|dont|cancel|stop|wait|change|never)\b/i;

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
  if (ADVERSARIAL_OR_NEGATION_RE.test(normalized)) return false;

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
      'Blocked place_order: explicit user confirmation ("yes", "haan", "confirm", "place it", "go ahead") is required in the latest message before placing an order.',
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
  /^(hi|hello|hey|namaste|food|hungry|order|order food|order something|dinner|lunch|breakfast|snack|snacks|something|surprise me|suggest|suggest something)[.!?\s]*$/i;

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
    !/\b(no|without|bina|instead|veg alternative|alternative)\b/i.test(msg)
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
