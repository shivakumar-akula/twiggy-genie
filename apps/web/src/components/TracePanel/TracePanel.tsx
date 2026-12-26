import { useState } from "react";
import { Activity, ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import type { GuardrailEventItem } from "../../lib/api";
import { getGuardrailBadge, getGuardrailCategory } from "../../lib/badges";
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
  const [auditFilter, setAuditFilter] = useState<"all" | "safety" | "rule">("all");
  const toggle = (id: string) => setOpenIds((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const safetyCount = guardrailEvents.filter((e) => getGuardrailCategory(e.code) !== "rule").length;
  const ruleCount = guardrailEvents.filter((e) => getGuardrailCategory(e.code) === "rule").length;
  const filteredEvents = guardrailEvents.filter((e) => {
    const cat = getGuardrailCategory(e.code);
    if (auditFilter === "safety") return cat === "safety" || cat === "sanitized";
    if (auditFilter === "rule") return cat === "rule";
    return true;
  });

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto bg-[#F7F7F9] p-5 text-slate-800 sm:p-6 dark:bg-[#0B0D12] dark:text-slate-100">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Live + Persisted MCP/REST Tool Traces */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#FC8019]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">MCP Inspector Trace</h3>
            </div>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              {traces.length} call{traces.length === 1 ? "" : "s"}
            </span>
          </div>

          {traces.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <Activity className="mx-auto mb-2.5 h-7 w-7 text-slate-300 dark:text-slate-600" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">No tool calls recorded yet</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Send a message in Genie Chat or add an item to see live MCP &amp; REST tool calls.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {[...traces].reverse().map((t) => {
                const isOpen = openIds.has(t.id);
                const badge = t.guardrail_code ? getGuardrailBadge(t.guardrail_code) : null;
                const cat = t.guardrail_code ? getGuardrailCategory(t.guardrail_code) : null;
                const neutralizedIds = extractNeutralizedIds(t.result);
                return (
                  <div key={t.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_8px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
                    <button type="button" onClick={() => toggle(t.id)} className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                        {t.name === "scope_gate" ? <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" /> : <Wrench className="h-3 w-3 shrink-0 text-[#FC8019]" />}
                        <span className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{t.name === "scope_gate" ? "Scope gate (0 tools)" : t.name}</span>
                        <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${t.name === "scope_gate" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200" : t.source === "REST" ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300" : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"}`}>
                          {t.name === "scope_gate" ? "GATE" : t.source ?? "MCP"}
                        </span>
                        {neutralizedIds.length > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300" title={`Layer A/B stripped prompt injections from: ${neutralizedIds.join(", ")}`}>
                            <ShieldCheck className="h-2.5 w-2.5" /> Injection Neutralized ({neutralizedIds.join(", ")})
                          </span>
                        )}
                        {badge ? (
                          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                            {cat === "safety" && <ShieldAlert className="h-2.5 w-2.5" />}
                            {badge.label}
                          </span>
                        ) : t.latency_ms !== undefined ? (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">OK</span>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                        {t.latency_ms !== undefined ? `${t.latency_ms} ms` : "running…"}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="space-y-2 border-t border-slate-100 bg-slate-50 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-950">
                        <div>
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Arguments</p>
                          <pre className="max-h-36 overflow-auto rounded-lg bg-[#0F172A] p-2.5 font-mono text-[10px] text-emerald-300">{JSON.stringify(t.args, null, 2)}</pre>
                        </div>
                        <div>
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Result</p>
                          <pre className="max-h-56 overflow-auto rounded-lg bg-[#0F172A] p-2.5 font-mono text-[10px] text-slate-200">{JSON.stringify(t.result ?? null, null, 2)}</pre>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Guardrail Audit Log (DB) with Safety vs Rules filter */}
        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Guardrail Audit Log</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Safety gates protect diet/allergens/payments; Rules enforce delivery &amp; cart policy.</p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              {([
                { key: "all", label: `All (${guardrailEvents.length})` },
                { key: "safety", label: `Safety (${safetyCount})` },
                { key: "rule", label: `Rules (${ruleCount})` },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setAuditFilter(tab.key)}
                  className={`rounded-full border px-2.5 py-0.5 font-semibold transition tabular-nums ${
                    auditFilter === tab.key
                      ? "border-[#FC8019] bg-[#FFF4EB] text-[#FC8019] dark:bg-[#FC8019]/15"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredEvents.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              {guardrailEvents.length === 0
                ? "No guardrail blocks recorded yet for this session."
                : `No ${auditFilter === "safety" ? "safety" : "business rule"} events match this filter.`}
            </p>
          ) : (
            <div className="space-y-1.5">
              {filteredEvents.slice(0, 25).map((ev) => {
                const badge = getGuardrailBadge(ev.code, ev.detail);
                const cat = getGuardrailCategory(ev.code);
                return (
                  <div key={ev.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                        cat === "rule"
                          ? "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : cat === "sanitized"
                            ? "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                            : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                      }`}>
                        {cat === "rule" ? "Rule" : cat === "sanitized" ? "Sanitized" : "Safety"}
                      </span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>{badge.label}</span>
                      <span className="truncate font-mono text-slate-600 dark:text-slate-300">{ev.tool}</span>
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-500 tabular-nums dark:text-slate-400">{new Date(ev.at).toLocaleTimeString()}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
