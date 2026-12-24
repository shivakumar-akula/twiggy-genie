import { useEffect, useState } from "react";
import { Check, Copy, Plug, X } from "lucide-react";
import type { Profile } from "@twiggy/shared";
import { mintEvalToken } from "../../lib/api";

interface ConnectModalProps {
  open: boolean;
  profile: Profile | null;
  onClose: () => void;
}

export function ConnectModal({ open, profile, onClose }: ConnectModalProps) {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    mintEvalToken({ diet: profile.diet, allergens: profile.allergens, city: profile.city, budget: profile.default_budget })
      .then((res) => { if (!cancelled) setToken(res.token); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, profile]);

  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
  const mcpUrl = `${origin}/mcp`;
  const claudeConfig = JSON.stringify({ mcpServers: { "twiggy-genie": { command: "npx", args: ["-y", "mcp-remote", mcpUrl, "--header", `Authorization: Bearer ${token || "<TOKEN>"}`] } } }, null, 2);
  const cursorConfig = JSON.stringify({ mcpServers: { "twiggy-genie": { url: mcpUrl, headers: { Authorization: `Bearer ${token || "<TOKEN>"}` } } } }, null, 2);
  const inspectorCmd = `npx @modelcontextprotocol/inspector --transport http --server-url ${mcpUrl} --header "Authorization: Bearer ${token || "<TOKEN>"}"`;

  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const snippets = [
    { key: "claude", title: "Claude Desktop (claude_desktop_config.json)", code: claudeConfig },
    { key: "cursor", title: "Cursor (.cursor/mcp.json)", code: cursorConfig },
    { key: "inspector", title: "MCP Inspector (CLI)", code: inspectorCmd },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#141923]">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019]"><Plug className="h-5 w-5" /></div>
            <div><h2 className="text-base font-bold text-[#1A1D23] dark:text-slate-100">Connect MCP Client</h2><p className="text-xs text-slate-500">Fresh scoped Bearer token for {profile?.city} · {profile?.diet}</p></div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[#1A1D23] dark:text-slate-100"><X className="h-5 w-5" /></button>
        </div>
        {loading && <p className="py-8 text-center text-xs font-medium text-slate-500">Minting fresh MCP Bearer token…</p>}
        {error && <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
        {!loading && (
          <div className="space-y-4">
            {snippets.map((s) => (
              <div key={s.key} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F7F7F9] dark:bg-[#0E121A] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1A1D23] dark:text-slate-100">{s.title}</span>
                  <button type="button" onClick={() => void copy(s.key, s.code)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#FC8019] hover:text-[#FC8019]">
                    {copiedKey === s.key ? <><Check className="h-3 w-3 text-emerald-600" /> Copied</> : <><Copy className="h-3 w-3" /> Copy</>}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-[#1A1D23] p-3 font-mono text-[11px] text-emerald-300">{s.code}</pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
