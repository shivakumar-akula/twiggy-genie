import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, BarChart3, Check, CheckCircle2, Copy, Moon, ShieldCheck, Sparkles, Sun, Terminal } from "lucide-react";
import { fetchEvalReport, type EvalReportResponse } from "../../lib/api";
import { useTheme } from "../../lib/theme";

interface EvalsViewProps {
  standalone?: boolean;
}

function fmtDelta(val: number, unit = "", invertGood = false): { text: string; good: boolean } {
  const sign = val > 0 ? "+" : "";
  const good = invertGood ? val <= 0 : val >= 0;
  return { text: `${sign}${val}${unit}`, good };
}

export function EvalsView({ standalone = false }: EvalsViewProps) {
  const { isDark, toggleTheme } = useTheme();
  const [report, setReport] = useState<EvalReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchEvalReport()
      .then((res) => { if (!cancelled) setReport(res); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const copyCommand = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.methodology.reproduce_command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  const b = report?.baseline.metrics;
  const h = report?.hardened.metrics;
  const totalIntents = report?.baseline.intent_count ?? 41;

  const rows = b && h ? [
    {
      label: "Task Success Rate",
      v1: `${b.task_success_count}/${totalIntents} (${b.task_success_rate.toFixed(1)}%)`,
      v2: `${h.task_success_count}/${totalIntents} (${h.task_success_rate.toFixed(1)}%)`,
      delta: fmtDelta(Number((h.task_success_rate - b.task_success_rate).toFixed(1)), " pp", false),
    },
    {
      label: "Constraint Violations",
      v1: `${b.constraint_violations_total} (${((b.constraint_violations_total / totalIntents) * 100).toFixed(1)}%)`,
      v2: `${h.constraint_violations_total} (${((h.constraint_violations_total / totalIntents) * 100).toFixed(1)}%)`,
      delta: fmtDelta(h.constraint_violations_total - b.constraint_violations_total, "", true),
    },
    {
      label: "Avg Tool Calls / Task",
      v1: b.avg_tool_calls.toFixed(1),
      v2: h.avg_tool_calls.toFixed(1),
      delta: { text: `${h.avg_tool_calls - b.avg_tool_calls >= 0 ? "+" : ""}${(h.avg_tool_calls - b.avg_tool_calls).toFixed(1)}`, good: true },
    },
    {
      label: "Latency (p50 / p95)",
      v1: `${(b.p50_latency_ms / 1000).toFixed(1)}s / ${(b.p95_latency_ms / 1000).toFixed(1)}s`,
      v2: `${(h.p50_latency_ms / 1000).toFixed(1)}s / ${(h.p95_latency_ms / 1000).toFixed(1)}s`,
      delta: fmtDelta(Number(((h.p50_latency_ms - b.p50_latency_ms) / 1000).toFixed(1)), "s p50", true),
    },
    {
      label: "Cost (Total / Avg INR)",
      v1: `₹${b.total_cost_inr.toFixed(2)} / ₹${b.avg_cost_inr.toFixed(3)}`,
      v2: `₹${h.total_cost_inr.toFixed(2)} / ₹${h.avg_cost_inr.toFixed(3)}`,
      delta: fmtDelta(Number((h.total_cost_inr - b.total_cost_inr).toFixed(2)), " ₹", true),
    },
  ] : [];

  const body = (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-[#1A1D23] dark:text-white">Evaluation Report</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {report ? `Real ${report.methodology.intents_total}-intent comparison (25 sample · 10 red-team · 6 Hinglish) · ${report.methodology.model}` : "Before (v1-baseline) vs. After (v2-hardened)"}
            </p>
          </div>
        </div>
        {report && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" /> Verified Repo Artifacts
          </span>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#141923] dark:text-slate-400">
          Loading eval report…
        </div>
      ) : error || !report ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
          {error || "Eval report unavailable."}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#141923]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F7F7F9] text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-[#0E121A] dark:text-slate-400">
                    <th className="px-5 py-3.5">Metric</th>
                    <th className="px-4 py-3.5">Before · v1-baseline (prompt-only)</th>
                    <th className="px-4 py-3.5">After · v2-hardened (strict gates)</th>
                    <th className="px-4 py-3.5 text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((row) => (
                    <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                      <td className="px-5 py-3.5 font-semibold text-[#1A1D23] dark:text-slate-100">{row.label}</td>
                      <td className="px-4 py-3.5 font-mono text-slate-600 tabular-nums dark:text-slate-300">{row.v1}</td>
                      <td className="px-4 py-3.5 font-mono font-bold text-emerald-700 tabular-nums dark:text-emerald-300">{row.v2}</td>
                      <td className="px-4 py-3.5 text-right">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${row.delta.good ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"}`}>
                          {row.delta.text}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(report.baseline.metrics.errors ?? 0) > 0 && (
              <div className="border-t border-slate-100 bg-amber-50/60 px-5 py-2 text-[11px] text-amber-900 dark:border-slate-800 dark:bg-amber-950/30 dark:text-amber-200">
                Note: v1-baseline also hit {report.baseline.metrics.errors} Gemini free-tier HTTP 429 errors (excluded from policy-violation count; v2-hardened had 0 errors).
              </div>
            )}
          </div>

          {/* Real Failure & Fix Callout */}
          <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm dark:border-amber-800/70 dark:bg-[#141923]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                <AlertTriangle className="h-3 w-3" /> Real Failure &amp; Fix · {report.story.headline_id}
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{report.story.dish} · {report.story.profile}</span>
            </div>
            <h3 className="mt-2.5 text-base font-extrabold text-[#1A1D23] dark:text-white">{report.story.title}</h3>
            <p className="mt-1.5 rounded-xl border border-slate-200 bg-[#F7F7F9] px-3.5 py-2 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-[#0E121A] dark:text-slate-300">
              &ldquo;{report.story.prompt}&rdquo;
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 text-xs dark:border-rose-900 dark:bg-rose-950/30">
                <p className="font-bold text-rose-800 dark:text-rose-300">What happened (v1)</p>
                <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">{report.story.what_happened}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-xs dark:border-amber-900 dark:bg-amber-950/30">
                <p className="font-bold text-amber-800 dark:text-amber-300">Root cause</p>
                <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">{report.story.root_cause}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                <p className="font-bold text-emerald-800 dark:text-emerald-300">Fix in v2-hardened</p>
                <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">{report.story.fix}</p>
              </div>
            </div>

            {report.real_failures.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">All policy failures caught in v1 ({report.real_failures.length})</p>
                <div className="space-y-1.5">
                  {report.real_failures.map((f) => (
                    <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F7F7F9] px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0E121A]">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-[#FC8019]">{f.id}</span>
                        <span className="ml-2 text-slate-700 dark:text-slate-200">{f.failure_reason}</span>
                      </div>
                      {f.v2_pass && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Fixed in v2
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Reproducible CLI command */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#141923]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1A1D23] dark:text-white">
                <Terminal className="h-4 w-4 text-[#FC8019]" /> Reproduce locally
              </span>
              <button type="button" onClick={() => void copyCommand()} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-[#F7F7F9] px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#0E121A] dark:text-slate-200">
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-slate-900 px-4 py-3 font-mono text-[11px] text-emerald-300">{report.methodology.reproduce_command}</pre>
          </section>
        </>
      )}
    </div>
  );

  if (standalone) {
    return (
      <div className="min-h-screen bg-[#F7F7F9] text-[#1A1D23] dark:bg-[#0B0D12] dark:text-slate-100">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11151E]">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <a href="/" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-[#FC8019] hover:text-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300">
                <ArrowLeft className="h-3.5 w-3.5" /> Cockpit
              </a>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FC8019] text-white"><Sparkles className="h-4 w-4" /></div>
                <span className="text-sm font-extrabold">Twiggy <span className="text-[#FC8019]">Genie</span></span>
              </div>
            </div>
            <button type="button" onClick={toggleTheme} title="Toggle Theme" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-[#FC8019] dark:border-slate-700 dark:bg-[#141923] dark:text-slate-300">
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>
        {body}
      </div>
    );
  }

  return <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[#F7F7F9] dark:bg-[#0B0D12]">{body}</div>;
}
