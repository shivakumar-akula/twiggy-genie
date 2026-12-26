const DOUBLE_LETTER_WHITELIST = new Set(["z", "o", "e", "l", "t", "p"]);

/**
 * Deterministic input normalizer run BEFORE intent classification and agent search.
 * Preserves original text in UI while cleaning accidental stutters and stretched letters.
 */
export function normalizeUserMessage(raw: string): string {
  if (!raw) return "";

  // 1. Trim and collapse repeated whitespace
  let text = raw.trim().replace(/\s+/g, " ");
  if (!text) return "";

  // 2. Collapse stretched repeated Latin letters (3+ identical chars -> 1-2 chars)
  // e.g. "pizzza" -> "pizza", "plssss" -> "pls", "soooo" -> "soo", "dosaaa" -> "dosa"
  text = text.replace(/([a-zA-Z])\1{2,}/g, (_match, ch: string) => {
    const lower = ch.toLowerCase();
    return DOUBLE_LETTER_WHITELIST.has(lower) ? ch + ch : ch;
  });

  // 3. Collapse accidental consecutive duplicate ASCII letter words (case-insensitive)
  // Preserves meaningful numbers (e.g. "2 2") and Telugu/Devanagari script words.
  const tokens = text.split(" ");
  const out: string[] = [];
  for (const tok of tokens) {
    const prev = out[out.length - 1];
    const isPlainLatinWord = /^[a-zA-Z]+$/.test(tok);
    if (prev && isPlainLatinWord && /^[a-zA-Z]+$/.test(prev) && prev.toLowerCase() === tok.toLowerCase()) {
      continue;
    }
    out.push(tok);
  }

  return out.join(" ");
}
