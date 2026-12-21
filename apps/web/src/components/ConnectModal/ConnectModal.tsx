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
  const [token, setToken] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    mintEvalToken({
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      budget: profile.default_budget,
    })
      .then((res) => {
        if (!cancelled) setToken(res.token);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, profile]);

  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
  const mcpUrl = `${origin}/mcp`;

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          command: "npx",
          args: [
            "-y",
            "mcp-remote",
            mcpUrl,
            "--header",
            `Authorization: Bearer ${token || "<TOKEN>"}`,
          ],
        },
      },
    },
    null,
    2,
  );

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || "<TOKEN>"}`,
          },
        },
      },
    },
    null,
    2,
  );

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Plug className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Connect to Claude / Cursor / Inspector
              </h2>
              <p className="text-xs text-slate-400">
                Fresh Bearer token minted for your current profile ({profile?.city} · {profile?.diet})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading && (
          <p className="py-6 text-center text-xs text-slate-400">Minting scoped MCP token…</p>
        )}
        {error && (
          <p className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </p>
        )}

        {!loading && (
          <div className="space-y-4">
            {snippets.map((s) => (
              <div key={s.key} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">{s.title}</span>
                  <button
                    type="button"
                    onClick={() => void copy(s.key, s.code)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 transition hover:text-white"
                  >
                    {copiedKey === s.key ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-emerald-200">
                  {s.code}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
