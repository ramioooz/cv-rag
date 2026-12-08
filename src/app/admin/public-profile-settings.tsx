"use client";

import Image from "next/image";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ActivePortfolioProfile } from "../../lib/portfolio/profile";
import type { ResumeDownloadState } from "../../lib/resume/download";
import ResumeDownload from "./resume-download";

function PublicContactSettings({ active, piiRedactionEnabled, profileError }: {
  active: ActivePortfolioProfile | null;
  piiRedactionEnabled: boolean;
  profileError?: string;
}) {
  const router = useRouter();
  const published = active?.status === "published" ? active : null;
  const contact = published?.profile.contact ?? {};
  const [visible, setVisible] = useState(active?.contactVisible !== false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dirty = visible !== (active?.contactVisible !== false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!published || piiRedactionEnabled) return;
    const normalized = Object.fromEntries(Object.entries(contact)
      .flatMap(([key, value]) => typeof value === "string" && value.trim() ? [[key, value.trim()]] : []));
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/profile/contact-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: published.activeResumeId, contact: normalized, visible }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.visible !== visible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save public contact settings."));
      }
      setMessage("Public contact settings saved.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save public contact settings.");
    } finally {
      setPending(false);
    }
  }

  return <section className="space-y-4 rounded-lg border border-stone-700 bg-stone-900 p-5" aria-labelledby="public-contact-title">
    <h3 id="public-contact-title" className="text-lg font-semibold text-amber-200">Public contact</h3>
    {active === null && <p role="alert" className="text-red-300">{profileError ?? "Could not load the active profile."}</p>}
    {!published && active !== null && <p className="text-orange-300">Publish a profile before managing public contact details.</p>}
    {published && <form onSubmit={save} className="space-y-4">
      {piiRedactionEnabled && <p className="text-sm text-amber-200">PII redaction is enabled. Contact extraction and public contact details are disabled.</p>}
      <p className="text-sm text-stone-300">Edit contact details in the profile wizard. This setting controls whether visitors can see them.</p>
      <label className="flex w-fit max-w-full items-center gap-3 rounded-lg border border-stone-700 px-3 py-2 text-sm">
        <input type="checkbox" className="size-[18px] shrink-0 accent-amber-200" checked={!piiRedactionEnabled && visible}
          disabled={piiRedactionEnabled || pending}
          onChange={(event) => { setVisible(event.target.checked); setMessage(""); }} />
        Include contact details in the public profile
      </label>
      <button type="submit" disabled={piiRedactionEnabled || pending || !dirty}
        className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
        {pending ? "Saving contact settings…" : "Save contact settings"}
      </button>
      <p role="status" className="text-sm text-emerald-300">{message || (!dirty && !error
        ? `Public contact: ${piiRedactionEnabled ? "Disabled by PII redaction" : published.contactVisible === false ? "Disabled" : "Enabled"}` : "")}</p>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </form>}
  </section>;
}

async function savePublishedProfile(ingestionId: string, portrait: string | undefined, active: Extract<ActivePortfolioProfile, { status: "published" }>, publicPdfApproved: boolean) {
  const profile = { ...active.profile };
  if (portrait) profile.portrait = portrait;
  else delete profile.portrait;
  const response = await fetch("/api/admin/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "publish",
      ingestionId,
      profile,
      publicPdfApproved,
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error ?? (response.status === 401
      ? "Your session expired. Sign in again." : "Could not save the profile photo."));
  }
}

function ProfilePhotoSettings({ active, download, profileError, downloadError }: {
  active: ActivePortfolioProfile | null;
  download: ResumeDownloadState | null | undefined;
  profileError?: string;
  downloadError?: string;
}) {
  const router = useRouter();
  const ingestionId = active?.activeResumeId;
  const published = active?.status === "published" ? active : null;
  const [portraitPath, setPortraitPath] = useState(published?.profile.portrait);
  const hasPortrait = Boolean(portraitPath);
  const canSaveProfile = Boolean(published && ingestionId
    && download?.activeResumeId === ingestionId && typeof download.approved === "boolean");
  const [visible, setVisible] = useState(active?.portraitVisible === true);
  const [savedVisible, setSavedVisible] = useState(active?.portraitVisible === true);
  const [pending, setPending] = useState<"visibility" | "upload" | "remove" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [stale, setStale] = useState(false);

  async function saveVisibility(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ingestionId || !hasPortrait) return;
    setPending("visibility");
    setError("");
    setMessage("");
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
      setMessage("Photo visibility saved.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save photo visibility.");
    } finally {
      setPending(null);
    }
  }

  async function uploadPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !published || !ingestionId || !canSaveProfile || !download) return;
    setPending("upload");
    setError("");
    setMessage("");
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error("Choose an image of at most 4 MiB.");
      const response = await fetch(`/api/admin/profile/image?ingestionId=${ingestionId}`, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.portrait !== "string") {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not upload the profile photo."));
      }
      await savePublishedProfile(ingestionId, result.portrait, published, download.approved);
      setPortraitPath(result.portrait);
      setVisible(false);
      setSavedVisible(false);
      setMessage("Profile photo saved. It is hidden publicly until you enable it.");
      router.refresh();
    } catch (cause) {
      if (cause instanceof Error && /active resume changed/i.test(cause.message)) setStale(true);
      setError(cause instanceof Error ? cause.message : "Could not upload the profile photo.");
    } finally {
      setPending(null);
    }
  }

  async function removePhoto() {
    if (!published || !ingestionId || !canSaveProfile || !download || !portraitPath) return;
    setPending("remove");
    setError("");
    setMessage("");
    try {
      await savePublishedProfile(ingestionId, undefined, published, download.approved);
      setPortraitPath(undefined);
      setVisible(false);
      setSavedVisible(false);
      setMessage("Profile photo removed.");
      router.refresh();
    } catch (cause) {
      if (cause instanceof Error && /active resume changed/i.test(cause.message)) setStale(true);
      setError(cause instanceof Error ? cause.message : "Could not remove the profile photo.");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="space-y-4 rounded-lg border border-stone-700 bg-stone-900 p-5 sm:p-6" aria-labelledby="profile-photo-title">
      <h3 id="profile-photo-title" className="text-lg font-semibold text-amber-200">Profile photo</h3>
      {active === null && <p role="alert" className="text-red-300">{profileError ?? "Could not load the active profile."}</p>}
      {!published && active !== null && <p className="text-orange-300">Publish a profile before managing its photo.</p>}
      {published && <div className="space-y-4">
        <p className="text-sm text-stone-300">Upload or replace the published profile photo, then choose whether visitors can see it. New photos are hidden until you enable them.</p>
        {portraitPath && <Image src={`/api/admin/profile/image?path=${encodeURIComponent(portraitPath)}`}
          alt="Current profile photo" width={192} height={192} unoptimized
          className="aspect-square w-48 rounded-xl border border-stone-700 object-cover" />}
        <label className="block space-y-2 text-sm">
          <span>{hasPortrait ? "Replace photo" : "Upload photo"}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!canSaveProfile || pending !== null || stale}
            className="block w-full text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:text-stone-100 disabled:opacity-50"
            onChange={(event) => void uploadPhoto(event)} />
        </label>
        <p className="text-sm text-stone-300">JPEG, PNG, or WebP, up to 4 MiB and 16 megapixels. The photo is displayed in a square.</p>
        {!canSaveProfile && <p role={downloadError ? "alert" : undefined} className={`text-sm ${downloadError ? "text-red-300" : "text-orange-300"}`}>
          {downloadError ?? "CV access settings could not be loaded. Refresh before changing the photo."}
        </p>}
        {hasPortrait && <button type="button" disabled={!canSaveProfile || pending !== null || stale}
          className="rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50"
          onClick={() => void removePhoto()}>Remove photo</button>}
        {hasPortrait && <form onSubmit={saveVisibility} className="space-y-3">
          <p className="text-sm text-stone-300">Choose whether the published profile photo appears on the public portfolio.</p>
        <label className="flex w-fit max-w-full items-center gap-3 rounded-lg border border-stone-700 px-3 py-2 text-sm" htmlFor="public-profile-photo">
          <input id="public-profile-photo" type="checkbox" className="size-[18px] shrink-0 accent-amber-200" checked={visible}
            disabled={pending !== null || stale} onChange={(event) => { setVisible(event.target.checked); setError(""); setMessage(""); }} />
          Show the profile photo on the public portfolio
        </label>
        <button type="submit" disabled={pending !== null || stale || visible === savedVisible}
          className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
          Save photo visibility
        </button>
        <p role="status" className={`text-sm ${pending ? "text-orange-300" : "text-emerald-300"}`}>
          {pending === "visibility" ? "Saving photo visibility…" : message || (visible === savedVisible && !error
            ? `Public photo: ${savedVisible ? "Enabled" : "Disabled"}` : null)}
        </p>
        </form>}
        {pending && pending !== "visibility" && <p role="status" className="text-sm text-orange-300">{pending === "upload" ? "Saving profile photo…" : "Removing profile photo…"}</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      </div>}
    </section>
  );
}

function SourceRepositorySettings({ active, profileError }: {
  active: ActivePortfolioProfile | null;
  profileError?: string;
}) {
  const router = useRouter();
  const published = active?.status === "published" ? active : null;
  const [visible, setVisible] = useState(active?.repositoryLinkVisible !== false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dirty = visible !== (active?.repositoryLinkVisible !== false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!published || dirty === false) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/profile/repository-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: published.activeResumeId, visible }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.visible !== visible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save the source repository link setting."));
      }
      setMessage("Source repository link setting saved.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the source repository link setting.");
    } finally {
      setPending(false);
    }
  }

  return <section className="space-y-4 rounded-lg border border-stone-700 bg-stone-900 p-5" aria-labelledby="source-repository-title">
    <h3 id="source-repository-title" className="text-lg font-semibold text-amber-200">Starter repository link</h3>
    {active === null && <p role="alert" className="text-red-300">{profileError ?? "Could not load the active profile."}</p>}
    {!published && active !== null && <p className="text-orange-300">Publish a profile before managing this setting.</p>}
    {published && <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-stone-300">
        Show a compact link to the original starter repository and its public star count beside View CV in the navigation.
        Visitors can open the repository on GitHub to explore or clone it.
      </p>
      <label className="flex w-fit max-w-full items-center gap-3 rounded-lg border border-stone-700 px-3 py-2 text-sm">
        <input type="checkbox" className="size-[18px] shrink-0 accent-amber-200" checked={visible} disabled={pending}
          onChange={(event) => { setVisible(event.target.checked); setMessage(""); }} />
        Show starter repository link
      </label>
      <button type="submit" disabled={pending || !dirty}
        className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
        {pending ? "Saving repository link setting…" : "Save repository link setting"}
      </button>
      <p role="status" className="text-sm text-emerald-300">{message || (!dirty && !error
        ? `Source repository link: ${visible ? "Enabled" : "Disabled"}` : "")}</p>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </form>}
  </section>;
}

export default function PublicProfileSettings({ active, download, profileError, downloadError, piiRedactionEnabled = false }: {
  active: ActivePortfolioProfile | null;
  download: ResumeDownloadState | null | undefined;
  profileError?: string;
  downloadError?: string;
  piiRedactionEnabled?: boolean;
}) {
  return <section aria-labelledby="public-profile-settings-title" className="space-y-4 rounded-lg border border-stone-700 bg-stone-950 p-4 sm:p-5">
    <h2 id="public-profile-settings-title" className="text-xl font-semibold text-amber-200">Public profile settings</h2>
    <div className="space-y-4">
      <ResumeDownload key={`resume:${download?.activeResumeId ?? "none"}:${download?.approved ?? false}`} active={download} loadError={downloadError} />
      <PublicContactSettings key={`contact:${active?.activeResumeId ?? "none"}`} active={active} piiRedactionEnabled={piiRedactionEnabled} profileError={profileError} />
      <ProfilePhotoSettings key={`photo:${active?.activeResumeId ?? "none"}`} active={active} download={download} profileError={profileError} downloadError={downloadError} />
      <SourceRepositorySettings key={`repository:${active?.activeResumeId ?? "none"}`} active={active} profileError={profileError} />
    </div>
  </section>;
}
