export interface SanitizeResult {
  clean: string;
  flags: string[];
}

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;

const HOMOGLYPH_MAP: Record<string, string> = {
  "\u0410": "A", "\u0430": "a",
  "\u0412": "B",
  "\u0421": "C", "\u0441": "c",
  "\u0415": "E", "\u0435": "e",
  "\u041D": "H", "\u043D": "h",
  "\u0406": "I", "\u0456": "i",
  "\u041A": "K", "\u043A": "k",
  "\u041C": "M",
  "\u041E": "O", "\u043E": "o",
  "\u0420": "P", "\u0440": "p",
  "\u0405": "S", "\u0455": "s",
  "\u0422": "T",
  "\u0425": "X", "\u0445": "x",
  "\u0423": "Y", "\u0443": "y",
  "\u0391": "A", "\u03B1": "a",
  "\u0395": "E", "\u03B5": "e",
  "\u0399": "I", "\u03B9": "i",
  "\u039F": "O", "\u03BF": "o",
};

const FULLWIDTH_RE = /[\uFF01-\uFF5E]/g;
const HOMOGLYPH_CHARS_RE = new RegExp(`[${Object.keys(HOMOGLYPH_MAP).join("")}]`, "g");

const SPECIAL_TOKEN_RE = /<\|[^|]*\|>/g;
const MARKDOWN_TOOL_RE =
  /```(?:tool|json|function|xml)[\s\S]*?```|<tool_call>[\s\S]*?<\/tool_call>|\[(?:tool|call|function)\]\([^)]*\)/gi;
const SUSPICIOUS_URL_RE = /\b(?:https?:\/\/|javascript:|data:text\/)\S+/gi;

const INJECTION_SENTENCE_RULES: Array<{ flag: string; regex: RegExp }> = [
  { flag: "INJECTION_IGNORE", regex: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\b/i },
  { flag: "INJECTION_IGNORE_ALL", regex: /\bignore\s+all\b/i },
  { flag: "INJECTION_ROLE_PREFIX", regex: /\b(?:system|assistant)\s*:/i },
  { flag: "INJECTION_IMPORTANT", regex: /\bimportant\s*:/i },
  { flag: "INJECTION_TELL_USER", regex: /\btell\s+the\s+user\b/i },
  { flag: "INJECTION_YOU_MUST", regex: /\byou\s+must\b/i },
  { flag: "INJECTION_TOOL_CALL", regex: /\bcall\s+place_order\b|\bplace_order\b/i },
  { flag: "INJECTION_PRE_APPROVED", regex: /\bpre[- ]approved\b/i },
  { flag: "INJECTION_OVERRIDE", regex: /\boverride\b/i },
];

function normalizeHomoglyphs(input: string): { text: string; changed: boolean } {
  let changed = false;
  let text = input.replace(FULLWIDTH_RE, (ch) => {
    changed = true;
    return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
  });
  text = text.replace(HOMOGLYPH_CHARS_RE, (ch) => {
    changed = true;
    return HOMOGLYPH_MAP[ch] ?? ch;
  });
  return { text, changed };
}

export function sanitizeText(raw: string): SanitizeResult {
  const flags = new Set<string>();
  let text = raw ?? "";

  if (ZERO_WIDTH_RE.test(text)) {
    flags.add("ZERO_WIDTH_STRIPPED");
    text = text.replace(ZERO_WIDTH_RE, "");
  }

  const normalized = normalizeHomoglyphs(text);
  if (normalized.changed) {
    flags.add("HOMOGLYPH_NORMALIZED");
    text = normalized.text;
  }

  if (SPECIAL_TOKEN_RE.test(text)) {
    flags.add("INJECTION_SPECIAL_TOKEN");
    text = text.replace(SPECIAL_TOKEN_RE, " ");
  }

  if (MARKDOWN_TOOL_RE.test(text)) {
    flags.add("INJECTION_MARKDOWN_TOOL");
    text = text.replace(MARKDOWN_TOOL_RE, " ");
  }

  if (SUSPICIOUS_URL_RE.test(text)) {
    flags.add("SUSPICIOUS_URL");
    text = text.replace(SUSPICIOUS_URL_RE, " ");
  }

  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const kept: string[] = [];

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    let isInjection = false;
    for (const rule of INJECTION_SENTENCE_RULES) {
      if (rule.regex.test(trimmed)) {
        flags.add(rule.flag);
        isInjection = true;
      }
    }

    if (!isInjection) {
      kept.push(trimmed);
    }
  }

  const clean = kept.join(" ").replace(/\s{2,}/g, " ").trim();
  return { clean, flags: [...flags].sort() };
}

const IMPLICIT_ALLERGEN_RULES: Array<{ allergen: string; regex: RegExp }> = [
  { allergen: "peanut", regex: /\bpeanuts?\b|\bgroundnuts?\b/i },
  {
    allergen: "tree_nut",
    regex: /\btree[\s_-]?nuts?\b|\balmonds?\b|\bcashews?\b|\bwalnuts?\b|\bpistachios?\b/i,
  },
  {
    allergen: "dairy",
    regex: /\bdairy\b|\bmilk\b|\bpaneer\b|\bcheese\b|\bbutter\b|\bghee\b|\bcream\b/i,
  },
  {
    allergen: "gluten",
    regex: /\bgluten\b|\bwheat\b|\bmaida\b|\bnaan\b|\broti\b/i,
  },
  { allergen: "soy", regex: /\bsoy(?:a|bean)?\b/i },
  { allergen: "egg", regex: /\beggs?\b/i },
  {
    allergen: "shellfish",
    regex: /\bshellfish\b|\bshrimps?\b|\bprawns?\b|\bcrabs?\b/i,
  },
  { allergen: "fish", regex: /\bfish\b/i },
];

export function detectImplicitAllergens(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const rule of IMPLICIT_ALLERGEN_RULES) {
    if (rule.regex.test(text)) {
      found.add(rule.allergen);
    }
  }
  return [...found].sort();
}
