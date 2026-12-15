"use client";

import { useEffect, useState } from "react";

type Settings = { enabled: boolean };

export default function ChatContactSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/chat-contact-settings", { cache: "no-store" }).then(async response => {
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.enabled !== "boolean") {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not load chat contact settings.");
      }
      if (active) { setSettings(data); setEnabled(data.enabled); }
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Could not load chat contact settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(nextEnabled: boolean) {
    if (!settings || saving) return;
    const previousEnabled = enabled;
    setEnabled(nextEnabled);
    setSaving(true); setError(""); setSaved(false);
    try {
      const response = await fetch("/api/admin/chat-contact-settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.enabled !== "boolean") {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not save chat contact settings.");
      }
      setSettings(data); setEnabled(data.enabled); setSaved(true);
    } catch (cause) {
      setEnabled(previousEnabled);
      setError(cause instanceof Error ? cause.message : "Could not save chat contact settings.");
    }
    finally { setSaving(false); }
  }

  return <section aria-labelledby="chat-contact-redaction-title" className="space-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-start gap-3.5">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7">
            <path d="M12 3.5 19 6v5.2c0 4.1-2.7 7.4-7 9.3-4.3-1.9-7-5.2-7-9.3V6z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        </span>
        <div className="min-w-0 pt-0.5">
          <h3 id="chat-contact-redaction-title" className="font-semibold text-amber-200">Redact contact details in chat</h3>
          <p className="mt-1 text-sm leading-6 text-stone-400">When enabled, chat withholds contact details. When disabled, chat can share the contact details published on your portfolio. Changes apply immediately.</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-5">
        <div className="text-right">
          <p className="text-sm text-stone-300">
            {loading ? "Loading…" : settings ? settings.enabled ? "Enabled" : "Disabled" : "Unavailable"}
          </p>
          {saving && <p role="status" className="text-sm text-amber-200">Saving…</p>}
          {saved && <p role="status" className="text-sm text-emerald-300">Saved</p>}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        </div>
        <label htmlFor="chat-contact-redaction-enabled" className="flex shrink-0 cursor-pointer items-center">
          <span className="sr-only">Redact contact details in chat</span>
          <input id="chat-contact-redaction-enabled" type="checkbox" role="switch" checked={enabled} disabled={loading || saving || !settings}
            onChange={event => void save(event.target.checked)} className="peer sr-only" />
          <span aria-hidden="true" className="relative h-7 w-12 rounded-full border border-stone-600 bg-stone-800 transition-colors after:absolute after:left-1 after:top-1 after:size-[18px] after:rounded-full after:bg-stone-300 after:transition-transform peer-checked:border-amber-200 peer-checked:bg-amber-300 peer-checked:after:translate-x-5 peer-checked:after:bg-stone-950 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-200 peer-disabled:cursor-not-allowed peer-disabled:opacity-50" />
        </label>
      </div>
    </div>
  </section>;
}
