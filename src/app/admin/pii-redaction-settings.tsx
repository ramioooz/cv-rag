"use client";

import { useEffect, useState, type FormEvent } from "react";

type Settings = { active: boolean; pending: boolean | null };

export default function PiiRedactionSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/pii-redaction", { cache: "no-store" }).then(async response => {
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.active !== "boolean"
        || (data.pending !== null && typeof data.pending !== "boolean")) {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not load PII redaction settings.");
      }
      if (active) { setSettings(data); setEnabled(data.pending ?? data.active); }
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Could not load PII redaction settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setSaved(false);
    try {
      const response = await fetch("/api/admin/pii-redaction", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.active !== "boolean"
        || (data.pending !== null && typeof data.pending !== "boolean")) {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not save PII redaction settings.");
      }
      setSettings(data); setEnabled(data.pending ?? data.active); setSaved(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save PII redaction settings."); }
    finally { setSaving(false); }
  }

  return <section aria-labelledby="pii-redaction-title" className="space-y-4 rounded-lg border border-stone-700 bg-stone-900 p-4">
    <div className="space-y-2">
      <h3 id="pii-redaction-title" className="text-lg font-semibold text-amber-200">PII redaction</h3>
      <p className="max-w-3xl text-sm text-stone-300">When enabled, personal contact details are removed from résumé chunks and are not extracted into the public profile. A saved change stays pending until you rebuild and publish a résumé.</p>
    </div>
    <form onSubmit={save} className="space-y-4">
      <label className="flex w-fit max-w-full items-center gap-3 rounded-lg border border-stone-700 px-3 py-2 text-sm">
        <input type="checkbox" className="size-[18px] shrink-0 accent-amber-200" checked={enabled} disabled={loading || saving || !settings}
          onChange={event => { setEnabled(event.target.checked); setSaved(false); }} />
        Redact personal information from résumé chunks
      </label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-stone-400">
          {loading ? "Loading privacy setting…" : settings ? <>Active: {settings.active ? "Enabled" : "Disabled"}{settings.pending !== null && <> · Pending: {settings.pending ? "Enabled" : "Disabled"}</>}</> : "Privacy setting unavailable"}
        </p>
        <button type="submit" disabled={loading || saving || !settings || enabled === (settings.pending ?? settings.active)}
          className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
          {saving ? "Saving…" : "Save privacy setting"}
        </button>
      </div>
      {saved && <p role="status" className="text-sm text-emerald-300">Privacy setting saved. It becomes active after the next résumé is published.</p>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </form>
  </section>;
}
