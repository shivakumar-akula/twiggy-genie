export type VoiceLang = "en-IN" | "hi-IN";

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

export function getVoiceLocale(lang: VoiceLang): "en-IN" | "hi-IN" {
  return lang === "hi-IN" ? "hi-IN" : "en-IN";
}

/**
 * Strips markdown, fenced code blocks, inline JSON blobs, and links so
 * Web Speech API reads assistant replies naturally.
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

export interface VoiceDictationOptions {
  lang: VoiceLang;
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

export function speakText(text: string, lang: VoiceLang): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const clean = sanitizeTextForSpeech(text);
  if (!clean) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = getVoiceLocale(lang);
  window.speechSynthesis.speak(utterance);
  return true;
}
