import { describe, expect, it } from "vitest";
import {
  detectTextLanguage,
  getVoiceLocale,
  normalizeTenglishForSpeech,
  pickBestVoice,
  sanitizeTextForSpeech,
  splitTextIntoSpeechChunks,
} from "./voice";

describe("voice helpers", () => {
  it("maps language selector codes to exact BCP-47 Indian locales (en-IN, hi-IN, te-IN, tenglish)", () => {
    expect(getVoiceLocale("en-IN")).toBe("en-IN");
    expect(getVoiceLocale("hi-IN")).toBe("hi-IN");
    expect(getVoiceLocale("te-IN")).toBe("te-IN");
    expect(getVoiceLocale("en")).toBe("en-IN");
    expect(getVoiceLocale("hi")).toBe("hi-IN");
    expect(getVoiceLocale("te")).toBe("te-IN");
    expect(getVoiceLocale("tenglish")).toBe("te-IN");
  });

  it("detects Telugu script, Devanagari Hindi, and English/Tenglish text accurately", () => {
    expect(detectTextLanguage("మీ ఆర్డర్ సిద్ధంగా ఉంది")).toBe("te");
    expect(detectTextLanguage("Your order మీ ఆర్డర్ is ready")).toBe("te");
    expect(detectTextLanguage("आपका ऑर्डर")).toBe("hi");
    expect(detectTextLanguage("oka spicy biryani order cheyi")).toBe("en");
  });

  it("picks te-IN when present and returns null when only en-US is installed", () => {
    const withTelugu = [
      { name: "English US", lang: "en-US" },
      { name: "Google తెలుగు", lang: "te-IN" },
    ];
    expect(pickBestVoice(withTelugu, "te-IN")?.lang).toBe("te-IN");

    const englishOnly = [{ name: "English US", lang: "en-US" }];
    expect(pickBestVoice(englishOnly, "te-IN")).toBeNull();
    expect(pickBestVoice(englishOnly, "hi-IN")).toBeNull();
  });

  it("normalizes common Tenglish words for clearer pronunciation", () => {
    const out = normalizeTenglishForSpeech("oka kaaram dish rendu pettu, peanut lekunda, sare");
    expect(out).not.toBe("oka kaaram dish rendu pettu, peanut lekunda, sare");
    expect(out).toContain("o-ka");
    expect(out).toContain("kaa-ram");
    expect(out).toContain("ren-du");
    expect(out).toContain("lay-kun-da");
  });

  it("splits long text into <= 180-char chunks without breaking mid-word", () => {
    const longText = Array.from({ length: 45 }, (_, i) => `biryani${i}`).join(" ");
    const chunks = splitTextIntoSpeechChunks(longText, 180);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(180);
    }
    expect(chunks.join(" ")).toBe(longText);
  });

  it("strips markdown, code blocks, links, and JSON blobs before speechSynthesis", () => {
    const raw = [
      "### Order Summary",
      "- **Masala Dosa** (₹286)",
      "See [menu](https://example.com) for details.",
      '```json\n{"dish_id":"D0001","qty":1}\n```',
      'Raw payload: {"status":"ok"}',
    ].join("\n");

    const clean = sanitizeTextForSpeech(raw);
    expect(clean).not.toContain("###");
    expect(clean).not.toContain("**");
    expect(clean).not.toContain("```");
    expect(clean).not.toContain("https://example.com");
    expect(clean).not.toContain('"dish_id"');
    expect(clean).not.toContain('"status"');
    expect(clean).toContain("Order Summary");
    expect(clean).toContain("Masala Dosa");
  });
});
