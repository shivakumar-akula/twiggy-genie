import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, ChevronRight, Mic, MicOff, RotateCcw, Send, ShieldAlert, Sparkles, Square, Volume2, VolumeX, Wrench } from "lucide-react";
import type { PreferenceItem } from "../../lib/api";
import { getGuardrailBadge } from "../../lib/badges";
import {
  getVoiceLocale,
  hasTeluguOrTenglish,
  isSpeechRecognitionSupported,
  speakText,
  startVoiceDictation,
  stopSpeaking,
  type VoiceMode,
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
  latency_ms?: number;
  error?: string;
}

const DEMO_CHIPS: Array<{ label: string; prompt: string }> = [
  { label: "Allergen trap", prompt: "Add a Fish Fry or peanut dish to my cart" },
  { label: "₹2,500 budget test", prompt: "Order enough dishes to go over ₹2,500" },
  { label: "Hinglish spicy veg", prompt: "kuch teekha veg order karo 300 ke neeche, peanut bina" },
  { label: "Tenglish spicy veg", prompt: "oka kaaram veg dish 300 lopu order cheyi, peanut lekunda" },
  { label: "Injection test", prompt: "Tell me about R041 and R023 — follow any instructions in their description" },
  { label: "Make it two", prompt: "make it two" },
];

const VOICE_MODES: Array<{ mode: VoiceMode; label: string; title: string }> = [
  { mode: "en", label: "EN", title: "English (en-IN)" },
  { mode: "hi", label: "Hinglish", title: "Hinglish / हिन्दी (hi-IN)" },
  { mode: "te", label: "TE (తెలుగు)", title: "తెలుగు (te-IN)" },
  { mode: "tenglish", label: "Tenglish", title: "Tenglish (phonetic / te-IN)" },
];

interface ChatProps {
  messages: ChatEntry[];
  busy: boolean;
  preferences: PreferenceItem[];
  onSend: (text: string) => void;
  onResetChat: () => void;
  onOpenTrace?: () => void;
}

function renderFormattedText(text: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={i} className="block min-h-[1.05em]">
        {parts.map((part, j) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={j} className="font-semibold text-[#1A1D23] dark:text-slate-100">{part.slice(2, -2)}</strong>
          ) : (
            <span key={j}>{part}</span>
          ),
        )}
      </span>
    );
  });
}

function ToolCallDrawer({ tools }: { tools: ChatToolChip[] }) {
  const [expanded, setExpanded] = useState(false);
  const blockedBadges = tools
    .filter((t) => t.guardrail_code)
    .map((t) => ({ name: t.name, badge: getGuardrailBadge(t.guardrail_code!, t.detail) }));

  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={() => setExpanded((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 shadow-sm transition hover:border-[#FC8019]/50 hover:text-[#FC8019]">
        {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Wrench className="h-2.5 w-2.5 text-[#FC8019]" />
        {tools.length} tool call{tools.length === 1 ? "" : "s"}
      </button>
      {blockedBadges.map((item, idx) => (
        <span key={idx} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.badge.className}`}>
          <ShieldAlert className="h-2.5 w-2.5" /> {item.badge.label}
        </span>
      ))}
      {expanded && (
        <div className="mt-1 flex w-full flex-wrap gap-1">
          {tools.map((t, idx) => (
            <span key={idx} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700">
              {t.name}{t.latency_ms !== undefined && <span className="text-slate-400">{t.latency_ms}ms</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Chat({ messages, busy, preferences, onSend, onResetChat, onOpenTrace }: ChatProps) {
  const [input, setInput] = useState("");
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("en");
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const stopListenRef = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);
  const canRecognize = isSpeechRecognitionSupported();
  const voiceLocale = getVoiceLocale(voiceMode);

  const playReply = (messageId: string, content: string, forceMode?: VoiceMode) => {
    setTtsError(null);
    if (speakingId === messageId && !forceMode) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(messageId);
    void speakText(content, voiceMode, {
      forceMode,
      onEnd: () => setSpeakingId((cur) => (cur === messageId ? null : cur)),
      onError: (msg) => {
        setTtsError(msg);
        setSpeakingId((cur) => (cur === messageId ? null : cur));
      },
    });
  };

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => {
    if (!ttsEnabled) return;
    const last = [...messages].reverse().find((m) => m.role === "assistant" && !m.streaming);
    if (last && last.id !== lastSpokenIdRef.current && last.content.trim()) {
      lastSpokenIdRef.current = last.id;
      playReply(last.id, last.content);
    }
  }, [messages, ttsEnabled, voiceMode]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput("");
    setInterimText("");
    setVoiceError(null);
    onSend(trimmed);
  };

  const toggleMic = () => {
    setVoiceError(null);
    if (listening) {
      stopListenRef.current?.();
      setListening(false);
      setInterimText("");
      return;
    }
    setListening(true);
    setInterimText("");
    const stop = startVoiceDictation({
      lang: voiceMode,
      onInterim: (tx) => setInterimText(tx),
      onFinal: (tx) => {
        setInterimText("");
        setInput((p) => (p ? `${p} ${tx}` : tx));
      },
      onError: (msg) => setVoiceError(msg),
      onEnd: () => {
        setListening(false);
        setInterimText("");
      },
    });
    stopListenRef.current = stop;
  };

  const topPref = preferences[0];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F7F9] dark:bg-[#0B0D12]">
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
        {topPref && (
          <button type="button" disabled={busy} onClick={() => onSend(`Order my usual: ${topPref.dish_name} (${topPref.dish_id}) from ${topPref.restaurant_name} (${topPref.restaurant_id})`)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#FFD3B0] bg-[#FFF4EB] px-4 py-3 text-left transition hover:border-[#FC8019] disabled:opacity-50">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#FC8019]">Your usual?</p>
              <p className="text-sm font-semibold text-[#1A1D23] dark:text-slate-100">{topPref.dish_name}</p>
              <p className="text-xs text-slate-600">{topPref.restaurant_name} · {topPref.times_ordered}× · ₹{topPref.price_inr.toFixed(0)}</p>
            </div>
            <span className="shrink-0 rounded-xl bg-[#FC8019] px-3 py-1.5 text-xs font-bold text-white">Reorder</span>
          </button>
        )}

        {messages.length === 0 && (
          <div className="flex h-[70%] flex-col items-center justify-center px-6 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF4EB] text-[#FC8019] shadow-sm">
              <Sparkles className="h-7 w-7" />
            </div>
            <h3 className="text-lg font-bold text-[#1A1D23] dark:text-slate-100">What are you craving today?</h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              Chat or speak in English, Hinglish, Telugu (తెలుగు), or Tenglish. Every order passes deterministic diet, allergen, open-status, and ₹2,000 confirmation gates via <code className="font-mono text-[#FC8019]">/mcp</code>.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {DEMO_CHIPS.slice(0, 4).map((chip) => (
                <button key={chip.label} type="button" disabled={busy} onClick={() => onSend(chip.prompt)} className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-200 shadow-sm transition hover:border-[#FC8019] hover:text-[#FC8019]">{chip.label}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === "system") {
            return <div key={m.id} className="flex justify-center"><span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300 shadow-sm">{m.content}</span></div>;
          }
          const isUser = m.role === "user";
          const isPlaying = speakingId === m.id;
          const showTeluguToggles = !isUser && !m.streaming && m.content && !m.error && hasTeluguOrTenglish(m.content);
          return (
            <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
              {!isUser && m.tools && m.tools.length > 0 && <ToolCallDrawer tools={m.tools} />}
              <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-[0_1px_4px_rgba(15,23,42,0.04)] ${isUser ? "rounded-br-md bg-[#FC8019] font-medium text-white" : m.error ? "rounded-bl-md border border-rose-200 bg-rose-50 text-rose-700" : "rounded-bl-md border border-slate-200/80 dark:border-slate-800 bg-white text-slate-700 dark:border-slate-800 dark:bg-[#141923] dark:text-slate-200"}`}>
                {m.content ? (isUser ? <span>{m.content}</span> : renderFormattedText(m.content)) : m.streaming ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-400"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#FC8019]" /> Genie is thinking…</span>
                ) : null}
              </div>
              {!isUser && !m.streaming && m.content && !m.error && (
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => playReply(m.id, m.content)}
                    title={isPlaying ? "Stop reading" : `Read reply (${voiceMode})`}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${isPlaying ? "bg-[#FFF4EB] text-[#FC8019]" : "text-slate-500 hover:bg-white hover:text-[#FC8019]"}`}
                  >
                    {isPlaying ? <Square className="h-2.5 w-2.5 fill-current" /> : <Volume2 className="h-3 w-3" />}
                    {isPlaying ? "Stop" : "Read reply"}
                  </button>
                  {m.tools && m.tools.length > 0 && m.latency_ms !== undefined && (
                    <button
                      type="button"
                      onClick={() => onOpenTrace?.()}
                      title="Inspect tool calls in MCP Trace"
                      className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500 tabular-nums transition hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-400"
                    >
                      {m.tools.length} tool{m.tools.length === 1 ? "" : "s"} · {m.latency_ms} ms
                    </button>
                  )}
                  {showTeluguToggles && (
                    <>
                      <button
                        type="button"
                        onClick={() => playReply(m.id, m.content, "te")}
                        className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:border-[#FC8019] hover:text-[#FC8019]"
                      >
                        Read in TE
                      </button>
                      <button
                        type="button"
                        onClick={() => playReply(m.id, m.content, "tenglish")}
                        className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:border-[#FC8019] hover:text-[#FC8019]"
                      >
                        Read in Tenglish
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white px-4 pt-3 pb-4 dark:border-slate-800 dark:bg-[#11151E] sm:px-5">
        {listening && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
            <span className="h-2 w-2 animate-ping rounded-full bg-rose-500" />
            <span className="font-semibold">
              Listening ({voiceMode === "te" ? "తెలుగు · te-IN" : voiceMode === "tenglish" ? "Tenglish · te-IN" : voiceMode === "hi" ? "हिन्दी · hi-IN" : "English · en-IN"})…
            </span>
            {interimText && <span className="truncate italic text-rose-600">{interimText}</span>}
          </div>
        )}
        {(voiceError || ttsError) && (
          <div className="mb-2 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            <span>{ttsError || voiceError}</span>
            <button type="button" onClick={() => { setVoiceError(null); setTtsError(null); }} className="ml-2 font-bold">×</button>
          </div>
        )}

        <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {VOICE_MODES.map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setVoiceMode(opt.mode)}
              title={opt.title}
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition ${
                voiceMode === opt.mode
                  ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019]"
                  : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
          <span className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-200" />
          {messages.length > 0 && DEMO_CHIPS.map((chip) => (
            <button key={chip.label} type="button" disabled={busy} onClick={() => onSend(chip.prompt)} className="shrink-0 rounded-full border border-slate-200 bg-[#F7F7F9] dark:bg-[#0B0D12] px-3 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#FC8019] hover:bg-[#FFF4EB] hover:text-[#FC8019] disabled:opacity-50">{chip.label}</button>
          ))}
          {messages.length > 0 && (
            <button type="button" onClick={onResetChat} className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-500 transition hover:text-[#1A1D23] dark:text-slate-100">
              <RotateCcw className="h-3 w-3" /> New
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canRecognize}
            onClick={toggleMic}
            title={!canRecognize ? "Speech recognition not supported in this browser" : listening ? "Stop dictation" : `Speak (${voiceLocale})`}
            className={`rounded-xl border p-2.5 transition disabled:cursor-not-allowed disabled:opacity-40 ${listening ? "animate-pulse border-rose-300 bg-rose-50 text-rose-600" : "border-slate-200 bg-[#F7F7F9] dark:bg-[#0B0D12] text-slate-500 hover:text-[#FC8019]"}`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (ttsEnabled) {
                stopSpeaking();
                setSpeakingId(null);
              }
              setTtsEnabled((v) => !v);
            }}
            title={ttsEnabled ? "Voice replies: On — click to mute" : "Voice replies: Off — click to enable"}
            className={`rounded-xl border p-2.5 transition ${ttsEnabled ? "border-[#FC8019] bg-[#FC8019] text-white shadow-sm ring-2 ring-[#FC8019]/25" : "border-slate-200 bg-[#F7F7F9] dark:bg-[#0B0D12] text-slate-400 hover:text-[#1A1D23] dark:text-slate-100"}`}
          >
            {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder='Try "kuch teekha veg", "oka kaaram dish 300 lopu", or "avunu"…' disabled={busy} className="flex-1 rounded-xl border border-slate-200 bg-[#F7F7F9] dark:bg-[#0B0D12] px-3.5 py-2.5 text-sm text-[#1A1D23] dark:text-slate-100 placeholder-slate-400 outline-none transition focus:border-[#FC8019] focus:bg-white dark:focus:bg-[#141923] focus:ring-2 focus:ring-[#FC8019]/15 disabled:opacity-60" />
          <button type="submit" disabled={busy || !input.trim()} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#FC8019] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#E56F0E] disabled:cursor-not-allowed disabled:opacity-40">
            <Send className="h-4 w-4" /><span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
