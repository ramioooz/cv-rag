"use client";

import Image from "next/image";
import { useState, type ChangeEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActivePortfolioProfile } from "../../lib/portfolio/profile";
import type { ResumeDownloadState } from "../../lib/resume/download";
import ResumeDownload from "./resume-download";

function SettingSwitch({ id, checked, disabled, label, onChange }: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return <label htmlFor={id} className="flex shrink-0 cursor-pointer items-center gap-3">
    <span className="sr-only">{label}</span>
    <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
      className="peer sr-only" />
    <span aria-hidden="true" className="relative h-7 w-12 rounded-full border border-stone-600 bg-stone-800 transition-colors after:absolute after:left-1 after:top-1 after:size-[18px] after:rounded-full after:bg-stone-300 after:transition-transform peer-checked:border-amber-200 peer-checked:bg-amber-300 peer-checked:after:translate-x-5 peer-checked:after:bg-stone-950 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-200 peer-disabled:cursor-not-allowed peer-disabled:opacity-50" />
  </label>;
}

function SettingIcon({ name }: { name: "cv" | "contact" | "photo" | "repository" }) {
  const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.7 };
  return <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
    <svg viewBox="0 0 24 24" className="size-5" {...common}>
      {name === "cv" && <><path d="M7 3.75h7l4 4v12.5H7z" /><path d="M14 3.75v4h4M9.5 12h6M9.5 15h6" /></>}
      {name === "contact" && <><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.5-3.1 2.4-4.7 5.5-4.7 1.3 0 2.4.3 3.2.9M16 8h4M18 6v4M15.2 15.2l1.6 1.6 3.2-3.4" /></>}
      {name === "photo" && <><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m5 17 4.3-4 2.7 2.3 2.2-2 4.8 4" /></>}
      {name === "repository" && <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" /></>}
    </svg>
  </span>;
}

function ControlRow({ title, description, icon, children, className = "" }: {
  title: string;
  description: string;
  icon: "cv" | "contact" | "photo" | "repository";
  children: ReactNode;
  className?: string;
}) {
  return <section className={`grid gap-x-6 gap-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5 ${className}`}>
    <div className="flex min-w-0 items-start gap-3.5">
      <SettingIcon name={icon} />
      <div className="min-w-0 pt-0.5">
        <h3 className="font-semibold text-amber-200">{title}</h3>
        <p className="mt-1 text-sm leading-6 text-stone-400">{description}</p>
      </div>
    </div>
    {children}
  </section>;
}

function Status({ pending, error, message, fallback }: {
  pending?: boolean;
  error?: string;
  message?: string;
  fallback?: string;
}) {
  if (error) return <p role="alert" className="text-sm text-red-300">{error}</p>;
  if (pending || message || fallback) return <p role="status" className={`text-sm ${pending ? "text-amber-200" : "text-stone-400"}`}>
    {pending ? "Saving…" : message ?? fallback}
  </p>;
  return null;
}

function PublicContactSettings({ active, piiRedactionEnabled, profileError }: {
  active: ActivePortfolioProfile | null;
  piiRedactionEnabled: boolean;
  profileError?: string;
}) {
  const router = useRouter();
  const published = active?.status === "published" ? active : null;
  const contact = published?.profile.contact ?? {};
  const [visible, setVisible] = useState(active?.contactVisible !== false);
  const [savedVisible, setSavedVisible] = useState(active?.contactVisible !== false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save(nextVisible: boolean) {
    if (!published || piiRedactionEnabled || pending) return;
    const previous = savedVisible;
    setVisible(nextVisible);
    setPending(true);
    setError("");
    const normalized = Object.fromEntries(Object.entries(contact)
      .flatMap(([key, value]) => typeof value === "string" && value.trim() ? [[key, value.trim()]] : []));
    try {
      const response = await fetch("/api/admin/profile/contact-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: published.activeResumeId, contact: normalized, visible: nextVisible }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.visible !== nextVisible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save public contact settings."));
      }
      setSavedVisible(nextVisible);
      router.refresh();
    } catch (cause) {
      setVisible(previous);
      setError(cause instanceof Error ? cause.message : "Could not save public contact settings.");
    } finally {
      setPending(false);
    }
  }

  return <ControlRow icon="contact" title="Public contact details"
    description={piiRedactionEnabled
      ? "Personal contact details are hidden while PII redaction is enabled."
      : "Edit contact details in the profile wizard. Choose whether your email, phone, website, and location appear on your portfolio."}>
    <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-5">
      <div className="text-right">
        <p className="text-sm text-stone-300">{piiRedactionEnabled ? "Unavailable" : visible ? "Visible" : "Hidden"}</p>
        <Status pending={pending} error={error} />
        {!published && active !== null && <p className="text-sm text-orange-300">Publish a profile before managing public contact details.</p>}
        {active === null && <p role="alert" className="text-sm text-red-300">{profileError ?? "Could not load the active profile."}</p>}
      </div>
      <SettingSwitch id="public-contact-visible" label="Include contact details in the public profile" checked={!piiRedactionEnabled && visible}
        disabled={!published || piiRedactionEnabled || pending} onChange={(next) => void save(next)} />
    </div>
  </ControlRow>;
}

async function savePublishedProfile(ingestionId: string, portrait: string | undefined, active: Extract<ActivePortfolioProfile, { status: "published" }>, publicPdfApproved: boolean) {
  const profile = { ...active.profile };
  if (portrait) profile.portrait = portrait;
  else delete profile.portrait;
  const response = await fetch("/api/admin/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "publish", ingestionId, profile, publicPdfApproved }),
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

  async function saveVisibility(nextVisible: boolean) {
    if (!ingestionId || !hasPortrait || pending) return;
    const previous = savedVisible;
    setVisible(nextVisible);
    setPending("visibility");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/profile/portrait-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId, visible: nextVisible }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409) setStale(true);
      if (!response.ok || result?.visible !== nextVisible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save photo visibility."));
      }
      setSavedVisible(nextVisible);
      setMessage("Saved");
      router.refresh();
    } catch (cause) {
      setVisible(previous);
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
        method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file,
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
      setMessage("Photo saved and hidden until enabled.");
      router.refresh();
    } catch (cause) {
      if (cause instanceof Error && /active resume changed/i.test(cause.message)) setStale(true);
      setError(cause instanceof Error ? cause.message : "Could not upload the profile photo.");
    } finally {
      setPending(null);
    }
  }

  async function removePhoto() {
    if (!published || !ingestionId || !canSaveProfile || !download || !portraitPath || pending) return;
    setPending("remove");
    setError("");
    setMessage("");
    try {
      await savePublishedProfile(ingestionId, undefined, published, download.approved);
      setPortraitPath(undefined);
      setVisible(false);
      setSavedVisible(false);
      setMessage("Photo removed.");
      router.refresh();
    } catch (cause) {
      if (cause instanceof Error && /active resume changed/i.test(cause.message)) setStale(true);
      setError(cause instanceof Error ? cause.message : "Could not remove the profile photo.");
    } finally {
      setPending(null);
    }
  }

  return <ControlRow icon="photo" title="Profile photo"
    description="Upload a portrait, then choose whether it appears on your public portfolio. New photos start hidden.">
    <div className="space-y-3 sm:w-[26rem]">
      {active === null && <p role="alert" className="text-sm text-red-300">{profileError ?? "Could not load the active profile."}</p>}
      {!published && active !== null && <p className="text-sm text-orange-300">Publish a profile before managing its photo.</p>}
      {published && <>
        <div className="flex items-center gap-3">
          {portraitPath && <Image src={`/api/admin/profile/image?path=${encodeURIComponent(portraitPath)}`}
            alt="Current profile photo" width={64} height={64} unoptimized
            className="size-16 shrink-0 rounded-lg border border-stone-700 object-cover" />}
          <label className="min-w-0 flex-1 space-y-1 text-sm text-stone-300">
            <span className="block">{hasPortrait ? "Replace photo" : "Upload photo"}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!canSaveProfile || pending !== null || stale}
              className="block w-full text-xs text-stone-400 file:mr-2 file:rounded-md file:border file:border-stone-600 file:bg-stone-950 file:px-2 file:py-1.5 file:text-stone-100 disabled:opacity-50"
              onChange={(event) => void uploadPhoto(event)} />
          </label>
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs leading-5 text-stone-500">JPEG, PNG, or WebP · up to 4 MiB</p>
          {hasPortrait && <div className="flex items-center gap-3">
            <span className="text-sm text-stone-300">Public photo: {visible ? "Enabled" : "Disabled"}</span>
            <SettingSwitch id="public-profile-photo" label="Show the profile photo on the public portfolio" checked={visible}
              disabled={pending !== null || stale} onChange={(next) => void saveVisibility(next)} />
          </div>}
        </div>
        {hasPortrait && <button type="button" disabled={!canSaveProfile || pending !== null || stale}
          className="rounded-lg border border-stone-600 px-3 py-1.5 text-xs hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50"
          onClick={() => void removePhoto()}>Remove photo</button>}
        {!canSaveProfile && <p role={downloadError ? "alert" : undefined} className={`text-sm ${downloadError ? "text-red-300" : "text-orange-300"}`}>
          {downloadError ?? "CV access settings could not be loaded. Refresh before changing the photo."}
        </p>}
      </>}
      <Status pending={pending !== null} error={error} message={message || (stale ? "Refresh required." : "")} />
      {pending === "upload" && <p className="text-sm text-amber-200">Uploading and saving…</p>}
      {pending === "remove" && <p className="text-sm text-amber-200">Removing…</p>}
    </div>
  </ControlRow>;
}

function SourceRepositorySettings({ active, profileError }: {
  active: ActivePortfolioProfile | null;
  profileError?: string;
}) {
  const router = useRouter();
  const published = active?.status === "published" ? active : null;
  const [visible, setVisible] = useState(active?.repositoryLinkVisible !== false);
  const [savedVisible, setSavedVisible] = useState(active?.repositoryLinkVisible !== false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save(nextVisible: boolean) {
    if (!published || pending) return;
    const previous = savedVisible;
    setVisible(nextVisible);
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/profile/repository-link", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: published.activeResumeId, visible: nextVisible }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.visible !== nextVisible) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save the source repository link setting."));
      }
      setSavedVisible(nextVisible);
      router.refresh();
    } catch (cause) {
      setVisible(previous);
      setError(cause instanceof Error ? cause.message : "Could not save the source repository link setting.");
    } finally {
      setPending(false);
    }
  }

  return <ControlRow icon="repository" title="Starter repository link"
    description="Show a link to the original starter repository and its star count beside View CV in the navigation.">
    <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-5">
      <div className="text-right">
        <p className="text-sm text-stone-300">{visible ? "Visible" : "Hidden"}</p>
        <Status pending={pending} error={error} fallback={!published && active !== null ? "Publish a profile before managing this setting." : undefined} />
        {active === null && <p role="alert" className="text-sm text-red-300">{profileError ?? "Could not load the active profile."}</p>}
      </div>
      <SettingSwitch id="starter-repository-visible" label="Show starter repository link" checked={visible}
        disabled={!published || pending} onChange={(next) => void save(next)} />
    </div>
  </ControlRow>;
}

export default function PublicProfileSettings({ active, download, profileError, downloadError, piiRedactionEnabled = false }: {
  active: ActivePortfolioProfile | null;
  download: ResumeDownloadState | null | undefined;
  profileError?: string;
  downloadError?: string;
  piiRedactionEnabled?: boolean;
}) {
  return <section aria-labelledby="public-profile-settings-title" className="space-y-5 rounded-xl border border-stone-700 bg-stone-950 p-4 sm:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="public-profile-settings-title" className="text-xl font-semibold text-amber-200">Public profile controls</h2>
        <p className="mt-1 text-sm text-stone-400">Choose what visitors can see.</p>
      </div>
      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-1.5 text-xs font-medium text-emerald-200">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 10.2 8.4 13l6.2-6.1" /><circle cx="10" cy="10" r="8" />
        </svg>
        Changes save automatically
      </span>
    </header>
    <div className="space-y-3">
      <ResumeDownload key={`resume:${download?.activeResumeId ?? "none"}:${download?.approved ?? false}`} active={download} loadError={downloadError} />
      <PublicContactSettings key={`contact:${active?.activeResumeId ?? "none"}`} active={active} piiRedactionEnabled={piiRedactionEnabled} profileError={profileError} />
      <ProfilePhotoSettings key={`photo:${active?.activeResumeId ?? "none"}`} active={active} download={download} profileError={profileError} downloadError={downloadError} />
      <SourceRepositorySettings key={`repository:${active?.activeResumeId ?? "none"}`} active={active} profileError={profileError} />
    </div>
  </section>;
}
