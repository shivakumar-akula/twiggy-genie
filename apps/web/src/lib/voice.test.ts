import { describe, expect, it } from "vitest";
import { getVoiceLocale, sanitizeTextForSpeech } from "./voice";

describe("voice helpers", () => {
  it("maps language selector to exact BCP-47 Indian locales", () => {
    expect(getVoiceLocale("en-IN")).toBe("en-IN");
    expect(getVoiceLocale("hi-IN")).toBe("hi-IN");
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
    expect(clean).not.toContain("**");
    expect(clean).not.toContain("###");
    expect(clean).not.toContain("https://");
    expect(clean).not.toContain("dish_id");
    expect(clean).not.toContain('"status"');
    expect(clean).toContain("Order Summary");
    expect(clean).toContain("Masala Dosa (₹286)");
  });
});
