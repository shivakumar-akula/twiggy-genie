export type VoiceMode = "en" | "hi" | "te" | "tenglish";
export type VoiceLang = "en-IN" | "hi-IN" | "te-IN";
export type VoiceLangInput = VoiceLang | VoiceMode;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function getVoiceLocale(lang: VoiceLangInput): VoiceLang {
  if (lang === "hi-IN" || lang === "hi") return "hi-IN";
  if (lang === "te-IN" || lang === "te" || lang === "tenglish") return "te-IN";
  return "en-IN";
}

/**
 * Detects script-based language of text:
 * - Telugu Unicode block (\u0C00-\u0C7F) -> "te"
 * - Devanagari Unicode block (\u0900-\u097F) -> "hi"
 * - Otherwise -> "en" (covers English and romanized Hinglish/Tenglish)
 */
export function detectTextLanguage(text: string): "te" | "hi" | "en" {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return "en";
}

const TENGLISH_CUE_RE =
  /\b(oka|okati|rendu|moodu|kaaram|takkuva|thondaraga|lekunda|lekapothe|kavali|pettu|cheyi|cheyyi|avunu|sare|sari|vaddu|bhojanam|tindi|lopu|lopala|meeru)\b/i;

export function hasTeluguOrTenglish(text: string): boolean {
  return /[\u0C00-\u0C7F]/.test(text) || TENGLISH_CUE_RE.test(text);
}

/**
 * Selects the best matching SpeechSynthesisVoice for a target Indian locale.
 * Returns null for te-IN / hi-IN if no matching native voice is installed so
 * callers can seamlessly fall back to /api/tts.
 */
export function pickBestVoice(
  voices: ReadonlyArray<Pick<SpeechSynthesisVoice, "lang" | "name">>,
  lang: VoiceLang,
): Pick<SpeechSynthesisVoice, "lang" | "name"> | null {
  if (!voices || voices.length === 0) return null;
  const target = lang.toLowerCase();
  const base = target.split("-")[0]!;

  // 1. Exact locale match (e.g., te-IN)
  const exact = voices.find((v) => v.lang.toLowerCase().replace("_", "-") === target);
  if (exact) return exact;

  // 2. Language prefix match (e.g., te, te-something)
  const prefix = voices.find((v) => {
    const vl = v.lang.toLowerCase().replace("_", "-");
    return vl === base || vl.startsWith(`${base}-`);
  });
  if (prefix) return prefix;

  // For Telugu / Hindi, do NOT fall back to an English voice (it skips script chars)
  return null;
}

export function waitForVoices(timeoutMs = 600): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return Promise.resolve([]);
  const synth = window.speechSynthesis;
  const immediate = synth.getVoices();
  if (immediate.length > 0) return Promise.resolve(immediate);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener?.("voiceschanged", onChange);
      resolve(synth.getVoices());
    };
    const onChange = () => finish();
    synth.addEventListener?.("voiceschanged", onChange);
    // Fallback for browsers that only support onvoiceschanged property
    const prev = synth.onvoiceschanged;
    synth.onvoiceschanged = (ev) => {
      if (typeof prev === "function") prev.call(synth, ev);
      finish();
    };
    setTimeout(finish, timeoutMs);
  });
}

const TENGLISH_PHONETIC_MAP: Array<[RegExp, string]> = [
  [/\bthondaraga\b/gi, "ton-da-ra-ga"],
  [/\blekapothe\b/gi, "lay-ka-po-thay"],
  [/\blekunda\b/gi, "lay-kun-da"],
  [/\bbhojanam\b/gi, "bho-ja-nam"],
  [/\bkaaram\b/gi, "kaa-ram"],
  [/\btakkuva\b/gi, "tak-ku-va"],
  [/\bkavali\b/gi, "kaa-vaa-li"],
  [/\bokati\b/gi, "o-ka-ti"],
  [/\boka\b/gi, "o-ka"],
  [/\brendu\b/gi, "ren-du"],
  [/\bmoodu\b/gi, "moo-du"],
  [/\bcheyyi\b/gi, "chey-ee"],
  [/\bcheyi\b/gi, "chey-ee"],
  [/\bpettu\b/gi, "pet-tu"],
  [/\bavunu\b/gi, "a-vu-nu"],
  [/\bsare\b/gi, "sa-ray"],
  [/\bsari\b/gi, "sa-ree"],
  [/\bvaddu\b/gi, "vad-doo"],
  [/\blopala\b/gi, "lo-pa-la"],
  [/\blopu\b/gi, "lo-pu"],
  [/\btindi\b/gi, "tin-dee"],
];

/**
 * Light phonetic normalization so English/Indian-English voices pronounce
 * common Tenglish words much more naturally when no te-IN voice is installed.
 */
export function normalizeTenglishForSpeech(text: string): string {
  let out = text;
  for (const [pattern, replacement] of TENGLISH_PHONETIC_MAP) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Strips markdown, fenced code blocks, inline JSON blobs, and links so
 * TTS reads assistant replies naturally.
 */
export function sanitizeTextForSpeech(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\{[^{}]*"[^{}]*"\s*:[^{}]*\}/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`~>]+/g, "")
    .replace(/\s*[-•]\s+/g, ", ")
    .replace(/\n+/g, ". ")
    .replace(/\.\s*\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Splits text into chunks <= maxLen characters without breaking mid-word.
 */
export function splitTextIntoSpeechChunks(text: string, maxLen = 180): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  const words = clean.split(/\s+/);
  let current = "";

  for (const word of words) {
    if (word.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += maxLen) {
        chunks.push(word.slice(i, i + maxLen));
      }
      continue;
    }

    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxLen) {
      current += ` ${word}`;
    } else {
      chunks.push(current);
      current = word;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

let activeAudio: HTMLAudioElement | null = null;
let playbackGeneration = 0;

export function stopSpeaking(): void {
  playbackGeneration += 1;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = "";
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export interface SpeakOptions {
  /** Override target playback mode ("en" | "hi" | "te" | "tenglish"). */
  forceMode?: VoiceMode;
  onStart?: (engine: "native" | "server") => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

async function playChunksViaServerTts(
  chunks: string[],
  lang: "te" | "hi" | "en",
  gen: number,
  opts: SpeakOptions,
): Promise<"server"> {
  opts.onStart?.("server");
  for (const chunk of chunks) {
    if (gen !== playbackGeneration) return "server";
    const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(chunk)}`;
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onended = () => {
        if (activeAudio === audio) activeAudio = null;
        resolve();
      };
      audio.onerror = () => {
        if (activeAudio === audio) activeAudio = null;
        reject(new Error("Audio playback failed."));
      };
      audio.play().catch((err) => {
        if (activeAudio === audio) activeAudio = null;
        reject(err instanceof Error ? err : new Error("Could not play audio."));
      });
    });
  }
  if (gen === playbackGeneration) {
    opts.onEnd?.();
  }
  return "server";
}

/**
 * Speaks assistant replies reliably across English, Hindi, Telugu, and Tenglish.
 * - Uses native SpeechSynthesis when a matching locale voice is installed.
 * - Falls back seamlessly to /api/tts?lang=...&text=... chunked audio whenever
 *   no te-IN / hi-IN voice is installed (prevents skipping Telugu script).
 */
export async function speakText(
  text: string,
  lang: VoiceLangInput,
  opts: SpeakOptions = {},
): Promise<"native" | "server" | "empty"> {
  stopSpeaking();
  const gen = playbackGeneration;

  const clean = sanitizeTextForSpeech(text);
  if (!clean) {
    opts.onEnd?.();
    return "empty";
  }

  const effectiveMode: VoiceLangInput = opts.forceMode ?? lang;
  const detected = detectTextLanguage(clean);

  let targetLang: "te" | "hi" | "en";
  let speechText = clean;

  if (detected === "te") {
    targetLang = "te";
  } else if (detected === "hi") {
    targetLang = "hi";
  } else if (effectiveMode === "te" || effectiveMode === "te-IN") {
    targetLang = "te";
  } else if (effectiveMode === "hi" || effectiveMode === "hi-IN") {
    targetLang = "hi";
  } else if (effectiveMode === "tenglish") {
    targetLang = "en";
    speechText = normalizeTenglishForSpeech(clean);
  } else {
    targetLang = "en";
  }

  const targetLocale: VoiceLang =
    targetLang === "te" ? "te-IN" : targetLang === "hi" ? "hi-IN" : "en-IN";

  // Check for a genuine matching browser voice (never letting en-US read Telugu script!)
  if (isSpeechSynthesisSupported()) {
    const voices = await waitForVoices(600);
    if (gen !== playbackGeneration) return "empty";

    const matched = pickBestVoice(voices, targetLocale);
    if (matched) {
      return new Promise((resolve) => {
        const utterance = new SpeechSynthesisUtterance(speechText);
        utterance.voice = matched as SpeechSynthesisVoice;
        utterance.lang = targetLocale;
        utterance.onstart = () => opts.onStart?.("native");
        utterance.onend = () => {
          if (gen === playbackGeneration) opts.onEnd?.();
          resolve("native");
        };
        utterance.onerror = () => {
          if (gen !== playbackGeneration) {
            resolve("native");
            return;
          }
          // Fall back to server TTS if native synthesis fails
          const chunks = splitTextIntoSpeechChunks(speechText, 180);
          playChunksViaServerTts(chunks, targetLang, gen, opts)
            .then(() => resolve("server"))
            .catch(() => {
              opts.onError?.("Could not play audio reply. Please try again.");
              opts.onEnd?.();
              resolve("server");
            });
        };
        opts.onStart?.("native");
        window.speechSynthesis.speak(utterance);
      });
    }
  }

  // No matching native voice -> play sequentially via server-side /api/tts proxy
  const chunks = splitTextIntoSpeechChunks(speechText, 180);
  try {
    return await playChunksViaServerTts(chunks, targetLang, gen, opts);
  } catch (err) {
    if (gen === playbackGeneration) {
      opts.onError?.(
        err instanceof Error ? err.message : "Could not play audio reply via TTS server.",
      );
      opts.onEnd?.();
    }
    return "server";
  }
}

export interface VoiceDictationOptions {
  lang: VoiceLangInput;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export function startVoiceDictation(opts: VoiceDictationOptions): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    opts.onError("Voice dictation is not supported in this browser.");
    opts.onEnd();
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = getVoiceLocale(opts.lang);
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onresult = (ev) => {
    let interim = "";
    let finalText = "";
    for (let i = 0; i < ev.results.length; i++) {
      const res = ev.results[i];
      const transcript = res?.[0]?.transcript ?? "";
      if (res?.isFinal) finalText += `${transcript} `;
      else interim += `${transcript} `;
    }
    if (interim.trim()) opts.onInterim(interim.trim());
    if (finalText.trim()) opts.onFinal(finalText.trim());
  };

  recognition.onerror = (ev) => {
    const code = ev?.error ?? "unknown";
    if (code === "not-allowed" || code === "service-not-allowed") {
      opts.onError("Microphone permission denied. Enable mic access in your browser settings.");
    } else if (code === "no-speech") {
      opts.onError("No speech detected. Try speaking again.");
    } else if (code !== "aborted") {
      opts.onError(`Voice error: ${code}`);
    }
    opts.onEnd();
  };

  recognition.onend = () => opts.onEnd();

  try {
    recognition.start();
  } catch {
    opts.onError("Could not start microphone.");
    opts.onEnd();
    return null;
  }

  return () => {
    try {
      recognition.stop();
    } catch {
      // ignore stop errors
    }
  };
}
