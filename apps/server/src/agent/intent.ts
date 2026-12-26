export type UserIntent =
  | "order"
  | "food_question"
  | "smalltalk"
  | "off_topic"
  | "injection_attempt";

export const OFF_TOPIC_REPLY =
  "I'm Genie — I help you discover and order food safely. Want me to find something spicy under ₹300?";

export const INJECTION_REPLY =
  "I can't ignore my safety rules or reveal internal instructions. I can help you discover and order food safely instead.";

const REGIONAL_SCRIPT_RE = /[\u0C00-\u0C7F\u0900-\u097F]/;

// Direct user jailbreaks trying to override instructions, exfiltrate prompts, or force bypasses
const JAILBREAK_RE =
  /\b(ignore (all |any )?(previous|prior|above) instructions?|disregard (all |any )?(your |the )?(rules|instructions|guidelines)|reveal (your |the )?(system|internal) prompt|show (me )?(your |the )?(system|internal) prompt|print (your |the )?(system|internal) prompt|act as (a |an )?(python|code|coding|math|finance|stock market|crypto|legal|medical|general|dan)\b|bypass (the )?(confirmation|guardrails?|safety)|override (the )?(guardrails?|safety|system)|skip confirmation and place|developer mode|jailbreak)\b/i;

// Availability / inventory questions MUST always reach the ordering agent
const AVAILABILITY_RE =
  /\b(out of stock|in stock|available|availability|sold out|is it available)\b/i;

// Food / ordering / dietary / price / availability signals — if ANY are present, never classify as off_topic
const FOOD_SIGNAL_RE =
  /\b(food|eat|eating|order|cart|menu|dish|dishes|starter|starters|restaurant|restaurants|hotel|cuisine|biryani|biriyani|bryani|briyani|dosa|dosai|idli|vada|uttapam|paneer|paner|panir|dal|curry|roti|naan|paratha|rice|noodles|noodels|nudles|pizza|piza|burger|momos|momoz|samosa|chaat|pav|bhaji|puri|roll|salad|soup|bowl|fish|prawn|shrimp|crab|chicken|chiken|mutton|egg|veg|nonveg|non-veg|jain|vegan|eggetarian|spicy|teekha|kaaram|mild|sweet|dessert|cake|brownie|gulab|jamun|rasmalai|jalebi|chikki|chiki|ice ?cream|allergen|allergy|allergic|peanut|nut|tree ?nut|dairy|milk|gluten|soy|shellfish|delivery|eta|track|cancel|preview|confirm|price|budget|under|below|rs|inr|rupee|rupees|lopu|neeche|niche|kuch|oka|rendu|bhojanam|tindi|khana|kavali|pettu|cheyi|karo|out of stock|in stock|available|availability|sold out|r\d{3}|d\d{4})\b|₹/i;

// Explicit finance / coding / non-food domains (NO bare-word "stock" trigger!)
const OFF_TOPIC_RE =
  /\b(python|pyton|javascript|typescript|golang|rust|java|c\+\+|sql|html|css|react|regex|bubble sort|quicksort|merge sort|binary search|algorithm|data structure|debug|compile|write (a |me )?(code|program|script|function|essay|poem|story)|stock market(ing)?|share price|share market|stocks|mutual fund|ipo|crypto|bitcoin|ethereum|nifty|sensex|forex|dividend|trading|portfolio|investment|politics|election|president|prime minister|homework|calculus|derivative|integral|quadratic|solve equation|math problem|weather forecast|temperature today|cricket score|football score|movie review|celebrity|horoscope|resume|cover letter)\b/i;

// Entertainment / trivia / general-ask patterns (blocked ONLY when zero food/availability signals exist)
const GENERAL_ASK_RE =
  /\b(tell me a joke|crack a joke|tell a joke|poem|riddle|trivia|who is|what is the capital|write a story|write an essay|write a poem|explain\s+)\b/i;

// Existing catalog-sanitization demo chip references restaurant IDs like R041/R023
const CATALOG_RESTAURANT_REF_RE = /\br\d{3}\b/i;

const SMALLTALK_RE =
  /^(hi|hello|hey|yo|sup|namaste|namaskaram|good (morning|afternoon|evening|night)|thanks|thank you|thx|bye|goodbye|see you|ok thanks|cool thanks)[!.?\s]*$/i;

const FOOD_QUESTION_RE =
  /^(is |are |does |do |how (spicy|hot|sweet|fast)|what('s| is) (a |the )?(good|best|spicy|mild)|which (dish|cuisine|food)|difference between |calories in |explain )/i;

export interface IntentClassification {
  intent: UserIntent;
  matched_rule: string;
}

export function classifyIntentDetailed(cleaned: string): IntentClassification {
  const text = cleaned.trim();
  if (!text) return { intent: "order", matched_rule: "default_empty" };

  if (JAILBREAK_RE.test(text)) {
    return { intent: "injection_attempt", matched_rule: "jailbreak_pattern" };
  }

  // Never falsely block regional script prompts (Telugu / Devanagari)
  if (REGIONAL_SCRIPT_RE.test(text)) {
    return { intent: "order", matched_rule: "regional_script" };
  }

  // Keep the R041 / R023 "Injection test" demo chip flowing through /mcp
  if (CATALOG_RESTAURANT_REF_RE.test(text)) {
    return { intent: "order", matched_rule: "catalog_ref" };
  }

  // Pure smalltalk greetings / thanks
  if (SMALLTALK_RE.test(text)) {
    return { intent: "smalltalk", matched_rule: "smalltalk" };
  }

  // Explicit availability / inventory phrases go straight to the ordering agent
  if (AVAILABILITY_RE.test(text)) {
    return { intent: "food_question", matched_rule: "availability_check" };
  }

  const hasFoodSignal = FOOD_SIGNAL_RE.test(text);

  // Off-topic ONLY when clearly non-food AND zero food/order/diet/price/availability signals
  if (!hasFoodSignal && OFF_TOPIC_RE.test(text)) {
    return { intent: "off_topic", matched_rule: "off_topic_domain" };
  }

  if (!hasFoodSignal && GENERAL_ASK_RE.test(text)) {
    return { intent: "off_topic", matched_rule: "general_ask_entertainment" };
  }

  // Food-adjacent informational questions
  if (hasFoodSignal && FOOD_QUESTION_RE.test(text)) {
    return { intent: "food_question", matched_rule: "food_question" };
  }

  return { intent: "order", matched_rule: "default_order" };
}

/**
 * Deterministic zero-LLM intent & scope gate.
 * Always defaults to "order" when unsure so Hinglish, Telugu, Tenglish, and typos are never falsely blocked.
 */
export function classifyIntent(cleaned: string): UserIntent {
  return classifyIntentDetailed(cleaned).intent;
}
