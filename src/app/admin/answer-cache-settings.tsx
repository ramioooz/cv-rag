"use client";

import { useEffect, useState } from "react";

export default function AnswerCacheSettings() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/answer-cache", { cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || typeof data?.enabled !== "boolean") throw new Error("Could not load answer cache settings.");
        if (active) setEnabled(data.enabled);
      })
      .catch(() => { if (active) setError("Could not load answer cache settings."); });
    return () => { active = false; };
  }, []);

  async function save(next: boolean) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/answer-cache", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }),
      });
      const data = await response.json();
      if (!response.ok || data?.enabled !== next) throw new Error();
      setEnabled(next);
    } catch { setError("Could not save answer cache settings."); }
    finally { setSaving(false); }
  }

  return <section aria-labelledby="answer-cache-title" className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3.5">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7">
            <path d="M20 7v5h-5M4 17v-5h5" />
            <path d="M5.6 9A7 7 0 0 1 18 7l2 5M4 12l2 5a7 7 0 0 0 12.4-2" />
          </svg>
        </span>
        <div className="min-w-0 pt-0.5">
          <h3 id="answer-cache-title" className="font-semibold text-amber-200">Answer caching</h3>
          <p className="mt-1 text-sm leading-6 text-stone-400">Reuse answers to supported questions to reduce response time and model usage.</p>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        </div>
      </div>
      <label className="flex items-center gap-3 text-sm text-stone-300">
        {enabled === null ? "Unavailable" : enabled ? "Enabled" : "Disabled"}
        <input type="checkbox" role="switch" aria-label="Enable answer caching" checked={enabled === true} disabled={enabled === null || saving} onChange={event => void save(event.target.checked)} className="peer sr-only" />
        <span aria-hidden="true" className="relative h-7 w-12 rounded-full border border-stone-600 bg-stone-800 transition-colors after:absolute after:left-1 after:top-1 after:size-[18px] after:rounded-full after:bg-stone-300 after:transition-transform peer-checked:border-amber-200 peer-checked:bg-amber-300 peer-checked:after:translate-x-5 peer-checked:after:bg-stone-950 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-200 peer-disabled:opacity-50" />
      </label>
    </div>
  </section>;
}
