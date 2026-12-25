import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, ShieldCheck, Sparkles, Zap } from "lucide-react";
import type { Diet, Profile } from "@twiggy/shared";
import { formatAllergen } from "../lib/badges";
import {
  CITIES,
  COMMON_ALLERGENS,
  loginApi,
  mintEvalToken,
  signupApi,
} from "../lib/api";

const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

interface AuthScreenProps {
  initialError?: string | null;
  onAuthenticated: (session: { token: string; user_id: string; profile: Profile; meta?: { name: string; email: string | null; isDemo: boolean } }) => void;
}

export function AuthScreen({ initialError, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Sign up fields
  const [name, setName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState("500");

  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Please enter both your email and password.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "login") {
        const res = await loginApi({ email: trimmedEmail, password });
        onAuthenticated({ ...res, meta: { name: trimmedEmail.split('@')[0] || 'Account', email: trimmedEmail, isDemo: false } });
      } else {
        if (password.length < 8) {
          setError("Password must be at least 8 characters long.");
          setBusy(false);
          return;
        }
        const parsedBudget = Number(budget);
        const res = await signupApi({
          email: trimmedEmail,
          password,
          name: name.trim() || trimmedEmail.split("@")[0] || "Twiggy User",
          city,
          address: address.trim(),
          diet,
          allergens,
          default_budget: Number.isFinite(parsedBudget) && parsedBudget > 0 ? Math.round(parsedBudget) : null,
        });
        onAuthenticated({ ...res, meta: { name: name.trim() || trimmedEmail.split('@')[0] || 'Twiggy User', email: trimmedEmail, isDemo: false } });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setDemoBusy(true);
    try {
      const res = await mintEvalToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
        address: "Indiranagar, Bengaluru",
      });
      onAuthenticated({ ...res, meta: { name: 'Demo Account', email: null, isDemo: true } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start demo account. Please retry.");
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0B0D12] px-4 py-10 text-slate-100">
      {/* Soft ambient glass glows */}
      <div className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-[#FC8019]/20 blur-[120px]" />
      <div className="pointer-events-none absolute -right-24 -bottom-32 h-96 w-96 rounded-full bg-amber-500/15 blur-[130px]" />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FC8019] text-white shadow-[0_8px_30px_rgba(252,128,25,0.4)]">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            Twiggy <span className="text-[#FC8019]">Genie</span>
          </h1>
          <p className="mt-1.5 max-w-sm text-xs text-slate-400">
            MCP-native food ordering with deterministic diet, allergen, and ₹2,000 confirmation guardrails.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/[0.05] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          {/* Tabs */}
          <div className="mb-5 grid grid-cols-2 rounded-2xl border border-white/10 bg-black/30 p-1">
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); }}
              className={`rounded-xl py-2 text-xs font-bold transition ${
                mode === "login"
                  ? "bg-[#FC8019] text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => { setMode("signup"); setError(null); }}
              className={`rounded-xl py-2 text-xs font-bold transition ${
                mode === "signup"
                  ? "bg-[#FC8019] text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Sign Up
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 text-xs">
            {mode === "signup" && (
              <label className="block space-y-1">
                <span className="font-medium text-slate-300">Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aarav"
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/25"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="font-medium text-slate-300">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/25"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-slate-300">
                Password {mode === "signup" && <span className="text-slate-500">(min 8 chars)</span>}
              </span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 pr-10 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#FC8019] focus:ring-2 focus:ring-[#FC8019]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {mode === "signup" && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#FC8019]" /> Safety Preferences (optional)
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-slate-400">City</span>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#141720] px-2.5 py-2 text-xs text-white outline-none focus:border-[#FC8019]"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Diet</span>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as Diet)}
                      className="w-full rounded-lg border border-white/10 bg-[#141720] px-2.5 py-2 text-xs capitalize text-white outline-none focus:border-[#FC8019]"
                    >
                      {DIETS.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-[1fr_100px] gap-2.5">
                  <label className="space-y-1">
                    <span className="text-slate-400">Delivery Address</span>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Indiranagar, Bengaluru"
                      className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 outline-none focus:border-[#FC8019]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Budget (₹)</span>
                    <input
                      type="number"
                      min={50}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs tabular-nums text-white outline-none focus:border-[#FC8019]"
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <span className="text-slate-400">Blocked Allergens</span>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                          allergens.includes(a)
                            ? "border-rose-400/60 bg-rose-500/20 text-rose-200"
                            : "border-white/10 bg-white/5 text-slate-400 hover:border-white/25 hover:text-slate-200"
                        }`}
                      >
                        {formatAllergen(a)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || demoBusy}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#FC8019] py-2.5 text-sm font-bold text-white shadow-lg shadow-[#FC8019]/20 transition hover:bg-[#E56F0E] disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {mode === "login" ? "Log In" : "Create Account"}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-[11px] text-slate-500">
            <span className="h-px flex-1 bg-white/10" />
            <span>or quick access for judges</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            disabled={busy || demoBusy}
            onClick={() => void handleDemo()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] py-2.5 text-xs font-bold text-white transition hover:border-[#FC8019]/60 hover:bg-white/[0.1] disabled:opacity-50"
          >
            {demoBusy ? <Loader2 className="h-4 w-4 animate-spin text-[#FC8019]" /> : <Zap className="h-4 w-4 text-[#FC8019]" />}
            Continue with 1-Click Demo Account
          </button>
          <p className="mt-2.5 text-center text-[10px] text-slate-500">
            Demo starts as Bengaluru · Veg · No Peanut · ₹500 (editable inside Profile).
          </p>
        </div>
      </div>
    </div>
  );
}
