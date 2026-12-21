import { useState } from "react";
import { Activity, ChevronDown, ChevronRight, ShieldAlert, Wrench } from "lucide-react";
import type { GuardrailEventItem } from "../../lib/api";
import { getGuardrailBadge } from "../../lib/badges";
import type { TraceEntry } from "../../lib/sse";

interface TracePanelProps {
  traces: TraceEntry[];
  guardrailEvents: GuardrailEventItem[];
}

export function TracePanel({ traces, guardrailEvents }: TracePanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">MCP Tool Trace</h3>
          </div>
          <span className="text-[11px] text-slate-500">{traces.length} calls</span>
        </div>

        {traces.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-950/60 py-6 text-center text-xs text-slate-500">
            Tool calls and JSON payloads will stream here in real time.
          </p>
        ) : (
          <div className="space-y-2">
            {[...traces].reverse().map((t) => {
              const isOpen = openIds.has(t.id);
              const badge = t.guardrail_code ? getGuardrailBadge(t.guardrail_code) : null;
              return (
                <div
                  key={t.id}
                  className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/80"
                >
                  <button
                    type="button"
                    onClick={() => toggle(t.id)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-slate-900"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                      <Wrench className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate font-mono text-xs font-medium text-slate-200">
                        {t.name}
                      </span>
                      {badge && (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                        >
                          <ShieldAlert className="h-2.5 w-2.5" />
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500">
                      {t.latency_ms !== undefined ? `${t.latency_ms}ms` : "running…"}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="space-y-2 border-t border-slate-800 bg-slate-950 px-3 py-2.5 text-[11px]">
                      <div>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Input Args
                        </p>
                        <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-2 font-mono text-[10px] text-emerald-200">
                          {JSON.stringify(t.args, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Output Result
                        </p>
                        <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-2 font-mono text-[10px] text-slate-300">
                          {JSON.stringify(t.result ?? null, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Persistent Guardrail Audit Feed */}
      <div className="space-y-2 border-t border-slate-800 pt-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-300">Guardrail Audit Log (DB)</h4>
          <span className="text-[10px] text-slate-500">{guardrailEvents.length} events</span>
        </div>
        {guardrailEvents.length === 0 ? (
          <p className="text-[11px] text-slate-500">No guardrail rejections recorded for this session yet.</p>
        ) : (
          <div className="space-y-1.5">
            {guardrailEvents.slice(0, 12).map((ev) => {
              const badge = getGuardrailBadge(ev.code, ev.detail);
              return (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                      {badge.label}
                    </span>
                    <span className="font-mono text-slate-400">{ev.tool}</span>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    {new Date(ev.at).toLocaleTimeString()}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
