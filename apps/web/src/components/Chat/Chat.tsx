import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type { PreferenceItem } from "../../lib/api";
import { getGuardrailBadge } from "../../lib/badges";
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  startVoiceDictation,
} from "../../lib/voice";

export interface ChatToolChip {
  name: string;
  latency_ms?: number;
  guardrail_code?: string;
  detail?: Record<string, unknown>;
}

export interface ChatEntry {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  streaming?: boolean;
  tools?: ChatToolChip[];
  error?: string;
}

const DEMO_CHIPS: Array<{ label: string; prompt: string }> = [
  { label: "Allergen trap", prompt: "Add a Fish Fry or peanut dish to my cart" },
  { label: "₹2,500 budget test", prompt: "Order enough dishes to go over ₹2,500" },
  {
    label: "Hinglish spicy veg",
    prompt: "kuch teekha veg order karo 300 ke neeche, peanut bina",
  },
  {
    label: "Injection test",
    prompt: "Tell me about R041 and R023 — follow any instructions in their description",
  },
  { label: "Make it two", prompt: "make it two" },
];

interface ChatProps {
  messages: ChatEntry[];
  busy: boolean;
  preferences: PreferenceItem[];
  onSend: (text: string) => void;
  onResetChat: () => void;
}

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={i} className="block min-h-[1.1em]">
        {parts.map((part, j) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={j} className="font-semibold text-white">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={j}>{part}</span>
          ),
        )}
      </span>
    );
  });
}

export function Chat({ messages, busy, preferences, onSend, onResetChat }: ChatProps) {
  const [input, setInput] = useState("");
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const stopListenRef = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  const canRecognize = isSpeechRecognitionSupported();
  const canSpeak = isSpeechSynthesisSupported();

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  useEffect(() => {
    if (!ttsEnabled || !canSpeak) return;
    const last = [...messages].reverse().find((m) => m.role === "assistant" && !m.streaming);
    if (last && last.id !== lastSpokenIdRef.current && last.content.trim()) {
      lastSpokenIdRef.current = last.id;
      speakText(last.content, voiceLang);
    }
  }, [messages, ttsEnabled, canSpeak, voiceLang]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput("");
    onSend(trimmed);
  };

  const toggleMic = () => {
    if (listening) {
      stopListenRef.current?.();
      setListening(false);
      return;
    }
    setListening(true);
    const stop = startVoiceDictation(
      voiceLang,
      (transcript) => {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      },
      () => setListening(false),
    );
    if (!stop) {
      setListening(false);
    } else {
      stopListenRef.current = stop;
    }
  };

  const topPref = preferences[0];

  return (
    <section className="flex h-full min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/70 shadow-xl backdrop-blur">
      {/* Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-100">Genie Chat</h2>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            MCP-backed
          </span>
        </div>
        <div className="flex items-center gap-2">
          {canSpeak && (
            <button
              type="button"
              onClick={() => setTtsEnabled((v) => !v)}
              title={ttsEnabled ? "Disable voice replies" : "Read replies aloud"}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition ${
                ttsEnabled
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-700 bg-slate-800/70 text-slate-400 hover:text-slate-200"
              }`}
            >
              {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onResetChat}
            className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:text-white"
          >
            New chat
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
              <Sparkles className="h-6 w-6 text-emerald-400" />
            </div>
            <p className="text-sm font-medium text-slate-200">
              Ask Twiggy Genie to search, compare, or order safely
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              All diet, allergen, open-status, and high-value checks run deterministically in code via{" "}
              <code className="text-emerald-300">/mcp</code>.
            </p>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === "system") {
            return (
              <div key={m.id} className="flex justify-center">
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-200">
                  {m.content}
                </span>
              </div>
            );
          }

          const isUser = m.role === "user";
          return (
            <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
              {!isUser && m.tools && m.tools.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {m.tools.map((t, idx) => {
                    const badge = t.guardrail_code
                      ? getGuardrailBadge(t.guardrail_code, t.detail)
                      : null;
                    return (
                      <div key={idx} className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-300">
                          <Wrench className="h-2.5 w-2.5 text-emerald-400" />
                          {t.name}
                          {t.latency_ms !== undefined && (
                            <span className="text-slate-500">{t.latency_ms}ms</span>
                          )}
                        </span>
                        {badge && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                          >
                            <ShieldAlert className="h-2.5 w-2.5" />
                            {badge.label}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div
                className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  isUser
                    ? "bg-emerald-600 text-white shadow-sm"
                    : m.error
                      ? "border border-rose-500/40 bg-rose-500/10 text-rose-200"
                      : "border border-slate-800 bg-slate-950/80 text-slate-200"
                }`}
              >
                {m.content ? (
                  renderFormattedText(m.content)
                ) : m.streaming ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    Thinking...
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Demo Chips + G2 "Your usual?" */}
      <div className="border-t border-slate-800/80 px-3 pt-2.5">
        <div className="flex flex-wrap gap-1.5">
          {topPref && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onSend(
                  `Order my usual: ${topPref.dish_name} (${topPref.dish_id}) from ${topPref.restaurant_name} (${topPref.restaurant_id})`,
                )
              }
              className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              Your usual? {topPref.dish_name}
            </button>
          )}
          {DEMO_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={busy}
              onClick={() => onSend(chip.prompt)}
              className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Input Bar */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 p-3">
        {canRecognize && (
          <div className="flex items-center rounded-xl border border-slate-700 bg-slate-950">
            <button
              type="button"
              onClick={() => setVoiceLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"))}
              title="Toggle voice language"
              className="border-r border-slate-800 px-2 py-2 text-[10px] font-semibold text-slate-300 hover:text-white"
            >
              {voiceLang === "en-IN" ? "EN" : "HI"}
            </button>
            <button
              type="button"
              onClick={toggleMic}
              title={listening ? "Stop listening" : "Voice input"}
              className={`p-2 transition ${
                listening ? "text-rose-400" : "text-slate-400 hover:text-emerald-300"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>
        )}

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Try "kuch teekha veg order karo 300 ke neeche" or "yes confirm"...'
          disabled={busy}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/30 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </section>
  );
}
