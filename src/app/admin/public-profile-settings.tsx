"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ActivePortfolioProfile } from "../../lib/portfolio/profile";
import type { ResumeDownloadState } from "../../lib/resume/download";
import ResumeDownload from "./resume-download";

function PortraitVisibility({ active }: { active: ActivePortfolioProfile | null }) {
  const router = useRouter();
  const ingestionId = active?.activeResumeId;
  const hasPortrait = active?.status === "published" && Boolean(active.profile.portrait);
  const [visible, setVisible] = useState(active?.portraitVisible === true);
  const [savedVisible, setSavedVisible] = useState(active?.portraitVisible === true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ingestionId || !hasPortrait) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/profile/portrait-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId, visible }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409) setStale(true);
      if (!response.ok || result?.visible !== visible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save photo visibility."));
      }
      setSavedVisible(visible);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save photo visibility.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="portrait-visibility-title">
      <h2 id="portrait-visibility-title" className="text-xl font-semibold text-amber-200">Profile photo</h2>
      {active === null && <p role="alert" className="text-red-300">Could not load the active profile. Refresh the page and try again.</p>}
      {active?.status !== "published" && active !== null && <p className="text-orange-300">Publish a profile with a photo before changing public photo visibility.</p>}
      {active?.status === "published" && !hasPortrait && <p className="text-orange-300">Upload and publish a profile photo in Setup before enabling public visibility.</p>}
      {hasPortrait && <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-stone-300">Choose whether the published profile photo appears on the public portfolio. New photos stay hidden until you enable them here.</p>
        <label className="flex items-start gap-2 text-sm" htmlFor="public-profile-photo">
          <input id="public-profile-photo" type="checkbox" className="mt-1 shrink-0" checked={visible}
            disabled={pending || stale} onChange={(event) => { setVisible(event.target.checked); setError(""); }} />
          Show the profile photo on the public portfolio
        </label>
        <button type="submit" disabled={pending || stale || visible === savedVisible}
          className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
          Save photo visibility
        </button>
        <p role="status" className={`text-sm ${pending ? "text-orange-300" : "text-emerald-300"}`}>
          {pending ? "Saving photo visibility…" : visible === savedVisible && !error
            ? `Public photo: ${savedVisible ? "Enabled" : "Disabled"}` : null}
        </p>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      </form>}
    </section>
  );
}

export default function PublicProfileSettings({ active, download }: {
  active: ActivePortfolioProfile | null;
  download: ResumeDownloadState | null | undefined;
}) {
  return <div className="space-y-6">
    <ResumeDownload key={`${download?.activeResumeId ?? "none"}:${download?.approved ?? false}`} active={download} />
    <PortraitVisibility key={`${active?.activeResumeId ?? "none"}:${active?.portraitVisible ?? false}:${active?.profile?.portrait ?? "none"}`} active={active} />
  </div>;
}
