"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { defaultTypography, isTypographyPreset, typographyPresets, type TypographyPreset } from "../../lib/typography/presets";

export default function TypographySettings() {
  const router = useRouter();
  const dropdown = useRef<HTMLDetailsElement>(null);
  const [selected, setSelected] = useState<TypographyPreset>(defaultTypography);
  const [saved, setSaved] = useState<TypographyPreset | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/typography", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !isTypographyPreset(data?.preset)) throw new Error("Could not load typography settings.");
        setSelected(data.preset);
        setSaved(data.preset);
      } catch {
        if (!controller.signal.aborted) setError("Could not load typography settings. Try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    function close(event: PointerEvent) {
      if (dropdown.current && !dropdown.current.contains(event.target as Node)) dropdown.current.open = false;
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  async function save() {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/typography", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preset: selected }),
      });
      const data = await response.json();
      if (!response.ok || data?.preset !== selected) throw new Error("Could not save typography settings. Try again.");
      setSaved(selected);
      document.documentElement.dataset.typography = selected;
      setNotice("Typography saved across your portfolio and administration pages.");
      router.refresh();
    } catch {
      setError("Could not save typography settings. Try again.");
    } finally {
      setPending(false);
    }
  }

  const current = typographyPresets.find(preset => preset.id === selected)!;
  return (
    <section aria-labelledby="typography-title" className="space-y-5 rounded-xl border border-stone-700/90 bg-stone-900/80 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-xl font-semibold text-amber-200">Aa</span>
        <div className="space-y-1">
          <h3 id="typography-title" className="font-semibold text-amber-200">Typography</h3>
          <p className="text-sm leading-6 text-stone-400">Choose the fonts used across your portfolio and administration pages.</p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-stone-700 bg-stone-950/60 p-4">
          <p id="font-style-label" className="mb-3 text-sm font-semibold text-amber-200">Font style</p>
          <details ref={dropdown} className="group" onKeyDown={event => {
            if (event.key === "Escape" && dropdown.current?.open) {
              dropdown.current.open = false;
              dropdown.current.querySelector("summary")?.focus();
              event.preventDefault();
            }
          }} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false;
          }}>
            <summary aria-labelledby="font-style-label selected-font-label" className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-stone-600 bg-stone-900 px-4 py-3 text-sm text-stone-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 [&::-webkit-details-marker]:hidden">
              <span id="selected-font-label">{current.name} · {selected === "modern" ? "Manrope" : selected === "technical" ? "Space Grotesk + Inter" : "Lora + Source Sans 3"}</span>
              <span className="flex shrink-0 items-center gap-3">{selected === defaultTypography && <span className="rounded-full bg-amber-200/10 px-2 py-0.5 text-xs text-amber-200">Default</span>}<span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span></span>
            </summary>
            <fieldset disabled={loading || pending || saved === null} className="mt-2 overflow-hidden rounded-lg border border-stone-600 disabled:opacity-50">
              <legend className="sr-only">Typography styles</legend>
              {typographyPresets.map(preset => (
                <button key={preset.id} type="button" data-typography={preset.id} aria-pressed={selected === preset.id} className={`flex w-full cursor-pointer items-center justify-between gap-3 border-b border-stone-700 px-4 py-3 text-left last:border-0 hover:bg-amber-200/5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-amber-200 ${selected === preset.id ? "bg-amber-200/10" : "bg-stone-900"}`} onClick={() => {
                  setSelected(preset.id); setNotice(""); setError("");
                }}>
                  <span className="min-w-0"><span className="font-heading block text-lg font-semibold text-stone-100">{preset.name}</span><span className="font-body block text-sm text-stone-400">{preset.description}</span></span>
                  <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center rounded-full border ${selected === preset.id ? "border-amber-200" : "border-stone-400"}`}>{selected === preset.id && <span className="size-2 rounded-full bg-amber-200" />}</span>
                </button>
              ))}
            </fieldset>
          </details>
          <p className="mt-3 text-xs leading-5 text-stone-400">Preview a style, then save to apply it everywhere.</p>
        </div>
        <div data-typography={selected} className="font-body min-w-0 space-y-4 rounded-xl border border-stone-700 bg-stone-950/60 p-4 sm:p-5">
          <p className="text-xs font-semibold tracking-widest text-amber-200">LIVE PREVIEW</p>
          <h4 className="text-2xl font-semibold text-stone-200">Your portfolio, your style</h4>
          <p className="text-sm leading-6 text-stone-400">Clear typography for every page, heading, button and form.</p>
          <p className="break-words text-xl text-stone-200">Aa Bb Cc 0123456789</p>
          <span className="inline-flex rounded-lg bg-amber-200 px-4 py-2 text-sm font-semibold text-stone-950">Sample button</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="flex items-center gap-2 text-sm text-stone-400"><span aria-hidden="true">ⓘ</span> Applies site-wide, including the admin area.</p>
        <button type="button" disabled={loading || pending || saved === null || selected === saved} onClick={() => void save()} className="rounded-lg bg-amber-200 px-4 py-3 font-semibold text-stone-950 disabled:cursor-not-allowed disabled:opacity-50">{loading ? "Loading typography…" : pending ? "Saving…" : "Save typography"}</button>
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-300">{error}{saved === null && <button type="button" className="underline" onClick={() => { setError(""); setLoading(true); setAttempt(value => value + 1); }}>Try again</button>}</div>}
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
    </section>
  );
}
