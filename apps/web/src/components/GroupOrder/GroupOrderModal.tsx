import { useState } from "react";
import { Check, Copy, ExternalLink, ShieldCheck, Users, X } from "lucide-react";
import type { Profile } from "@twiggy/shared";
import { createGroupOrderApi, type CreateGroupOrderResponse } from "../../lib/api";

interface GroupOrderModalProps {
  open: boolean;
  token: string | null;
  profile: Profile | null;
  onClose: () => void;
}

export function GroupOrderModal({ open, token, profile, onClose }: GroupOrderModalProps) {
  const [created, setCreated] = useState<CreateGroupOrderResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
  const shareUrl = created ? `${origin}${created.share_url}` : "";

  const handleCreate = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await createGroupOrderApi(token);
      setCreated(res);
      try {
        localStorage.setItem(`twiggy_group_member_${res.token}`, res.owner_member_id);
      } catch {
        // ignore storage errors
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group order");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1D23]/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#141923]">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF4EB] text-[#FC8019]">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1A1D23] dark:text-slate-100">Start a Group Order</h2>
              <p className="text-xs text-slate-500">
                Shared safety lock merges the strictest diet &amp; all allergens
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[#1A1D23] dark:text-slate-100"
            aria-label="Close group order modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-900">
          <div className="mb-1 flex items-center gap-1.5 font-bold">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Your starting safety lock
          </div>
          <p className="text-emerald-800">
            Diet: <strong className="uppercase">{profile?.diet ?? "veg"}</strong> · Allergens:{" "}
            <strong>
              {profile && profile.allergens.length > 0 ? profile.allergens.join(", ") : "None"}
            </strong>
          </p>
          <p className="mt-1 text-[11px] text-emerald-700">
            When friends join, the group automatically locks to the strictest diet (Jain &gt; Veg &gt; Egg &gt; Non-Veg) and blocks the union of everyone&apos;s allergens.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        {!created ? (
          <button
            type="button"
            disabled={loading || !token}
            onClick={() => void handleCreate()}
            className="w-full rounded-xl bg-[#FC8019] py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#E56F0E] disabled:opacity-50"
          >
            {loading ? "Creating share link…" : "Create Group Order Link"}
          </button>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Share this link with your group (valid 24h)
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F7F7F9] dark:bg-[#0E121A] px-3 py-2 text-xs font-mono text-[#1A1D23] dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white px-3 py-2 text-xs font-bold text-[#1A1D23] dark:text-slate-100 transition hover:border-[#FC8019] hover:text-[#FC8019]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <a
                href={created.share_url}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FC8019] py-2.5 text-xs font-bold text-white transition hover:bg-[#E56F0E]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Group Page
              </a>
              <button
                type="button"
                onClick={() => setCreated(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                New Link
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
