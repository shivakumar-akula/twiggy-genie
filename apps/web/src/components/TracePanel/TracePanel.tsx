import { useState } from "react";
import { Activity, ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import type { GuardrailEventItem } from "../../lib/api";
import { getGuardrailBadge } from "../../lib/badges";
import type { TraceEntry } from "../../lib/sse";

interface TracePanelProps {
  traces: TraceEntry[];
  guardrailEvents: GuardrailEventItem[];
}

function extractNeutralizedIds(result: unknown): string[] {
  if (!result || typeof result !== "object") return [];
  const r = result as {
    restaurant?: { id?: string; injection_neutralized?: boolean; injection_flags?: string[] };
    restaurants?: Array<{ id?: string; injection_neutralized?: boolean; injection_flags?: string[] }>;
  };
  const ids: string[] = [];
  if (r.restaurant && (r.restaurant.injection_neutralized || (r.restaurant.injection_flags?.length ?? 0) > 0) && r.restaurant.id) {
    ids.push(r.restaurant.id);
  }
  if (Array.isArray(r.restaurants)) {
    for (const item of r.restaurants) {
      if ((item.injection_neutralized || (item.injection_flags?.length ?? 0) > 0) && item.id) {
        ids.push(item.id);
      }
    }
  }
  return [...new Set(ids)];
}

export function TracePanel({ traces, guardrailEvents }: TracePanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpenIds((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto bg-[#F7F7F9] dark:bg-[#0B0D12] p-5">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2"><Activity className="h-4 w-4 text-[#FC8019]" /><h3 className="text-sm font-bold text-[#1A1D23] dark:text-slate-100">MCP Inspector Trace</h3></div>
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">{traces.length} calls</span>
        </div>
        {traces.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-8 text-center text-xs text-slate-400">Tool calls and JSON payloads stream here in real time.</div>
        ) : (
          <div className="space-y-2">
            {[...traces].reverse().map((t) => {
              const isOpen = openIds.has(t.id);
              const badge = t.guardrail_code ? getGuardrailBadge(t.guardrail_code) : null;
              const neutralizedIds = extractNeutralizedIds(t.result);
              return (
                <div key={t.id} className="overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white shadow-[0_2px_8px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#141923]">
                  <button type="button" onClick={() => toggle(t.id)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <div className="flex min-w-0 items-center gap-2">
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      <Wrench className="h-3 w-3 shrink-0 text-[#FC8019]" />
                      <span className="truncate font-mono text-xs font-semibold text-[#1A1D23] dark:text-slate-100">{t.name}</span>
                      <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${t.source === "REST" ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>{t.source ?? "MCP"}</span>
                      {neutralizedIds.length > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700" title={`Layer A/B stripped prompt injections from: ${neutralizedIds.join(", ")}`}>
                          <ShieldCheck className="h-2.5 w-2.5" /> Injection Neutralized ({neutralizedIds.join(", ")})
                        </span>
                      )}
                      {badge ? (
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}><ShieldAlert className="h-2.5 w-2.5" /> {badge.label}</span>
                      ) : t.latency_ms !== undefined ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">OK</span>
                      ) : null}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">{t.latency_ms !== undefined ? `${t.latency_ms}ms` : "running…"}</span>
                  </button>
                  {isOpen && (
                    <div className="space-y-2 border-t border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0E121A] text-[11px]">
                      <div><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Arguments</p><pre className="max-h-36 overflow-auto rounded-lg bg-[#1A1D23] p-2.5 font-mono text-[10px] text-emerald-300">{JSON.stringify(t.args, null, 2)}</pre></div>
                      <div><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Result</p><pre className="max-h-56 overflow-auto rounded-lg bg-[#1A1D23] p-2.5 font-mono text-[10px] text-slate-200">{JSON.stringify(t.result ?? null, null, 2)}</pre></div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="flex items-center justify-between"><h4 className="text-xs font-bold text-[#1A1D23] dark:text-slate-100">Guardrail Audit Log (DB)</h4><span className="text-[10px] font-medium text-slate-500 tabular-nums">{guardrailEvents.length} events</span></div>
        {guardrailEvents.length === 0 ? (
          <p className="rounded-xl border border-slate-200/70 bg-white p-3 dark:border-slate-800 dark:bg-[#141923] text-center text-[11px] text-slate-400">No guardrail blocks recorded yet for this session.</p>
        ) : (
          <div className="space-y-1.5">
            {guardrailEvents.slice(0, 15).map((ev) => {
              const badge = getGuardrailBadge(ev.code, ev.detail);
              return (
                <div key={ev.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#141923] text-[11px]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>{badge.label}</span>
                    <span className="truncate font-mono text-slate-500">{ev.tool}</span>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">{new Date(ev.at).toLocaleTimeString()}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
