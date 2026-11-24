"use client";

import { useState, type ReactNode } from "react";

type AdminSection = "setup" | "system-settings" | "public-profile-settings";

export default function AdminNavigation({ setup, systemSettings, publicProfileSettings }: {
  setup: ReactNode;
  systemSettings: ReactNode;
  publicProfileSettings: ReactNode;
}) {
  const [activeSection, setActiveSection] = useState<AdminSection>("setup");

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Administration pages" className="rounded-xl border border-stone-800 bg-stone-900 p-3 lg:sticky lg:top-6">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <button type="button" aria-current={activeSection === "setup" ? "page" : undefined}
            aria-controls="setup-panel" onClick={() => setActiveSection("setup")}
            className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${activeSection === "setup"
              ? "border-amber-200 bg-stone-800 text-amber-200"
              : "border-transparent text-stone-300 hover:border-stone-700 hover:text-stone-100"}`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
              <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
              <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
              <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
              <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
            </svg>
            <span>Setup</span>
          </button>
          <button type="button" aria-current={activeSection === "system-settings" ? "page" : undefined}
            aria-controls="system-settings-panel" onClick={() => setActiveSection("system-settings")}
            className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${activeSection === "system-settings"
              ? "border-amber-200 bg-stone-800 text-amber-200"
              : "border-transparent text-stone-300 hover:border-stone-700 hover:text-stone-100"}`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h8m4 0h4M4 17h3m4 0h9" />
              <circle cx="14" cy="7" r="2" />
              <circle cx="9" cy="17" r="2" />
            </svg>
            <span>System Settings</span>
          </button>
          <button type="button" aria-current={activeSection === "public-profile-settings" ? "page" : undefined}
            aria-controls="public-profile-settings-panel" onClick={() => setActiveSection("public-profile-settings")}
            className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${activeSection === "public-profile-settings"
              ? "border-amber-200 bg-stone-800 text-amber-200"
              : "border-transparent text-stone-300 hover:border-stone-700 hover:text-stone-100"}`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
              <circle cx="12" cy="8" r="3.25" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 20c.7-3.3 3.1-5 7-5s6.3 1.7 7 5" />
            </svg>
            <span>Public profile settings</span>
          </button>
        </div>
      </nav>

      <div className="min-w-0">
        <section id="setup-panel" aria-label="Setup" hidden={activeSection !== "setup"}
          className={activeSection === "setup" ? "space-y-6" : undefined}>
          {setup}
        </section>
        <section id="system-settings-panel" aria-label="System Settings" hidden={activeSection !== "system-settings"}
          className={activeSection === "system-settings" ? "space-y-6" : undefined}>
          {systemSettings}
        </section>
        <section id="public-profile-settings-panel" aria-label="Public profile settings" hidden={activeSection !== "public-profile-settings"}
          className={activeSection === "public-profile-settings" ? "space-y-6" : undefined}>
          {publicProfileSettings}
        </section>
      </div>
    </div>
  );
}
