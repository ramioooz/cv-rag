"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const groups = [
  { label: "Workspace", sections: [
    { href: "/admin/rag-wizard", label: "RAG Wizard", icon: "wizard" },
    { href: "/admin/analytics", label: "Analytics", icon: "analytics" },
  ] },
  { label: "Portfolio", sections: [
    { href: "/admin/public-profile-settings", label: "Public profile settings", icon: "profile" },
  ] },
  { label: "Configuration", sections: [
    { href: "/admin/provider-settings", label: "Provider Settings", icon: "provider" },
    { href: "/admin/system-settings", label: "System Settings", icon: "settings" },
  ] },
] as const;
type SectionIconName = (typeof groups)[number]["sections"][number]["icon"];

function SectionIcon({ name }: { name: SectionIconName }) {
  if (name === "provider") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h8m4 0h4M4 17h3m4 0h9" />
    <circle cx="14" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </svg>;
  if (name === "wizard") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
  </svg>;
  if (name === "profile") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
    <circle cx="12" cy="8" r="3.25" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 20c.7-3.3 3.1-5 7-5s6.3 1.7 7 5" />
  </svg>;
  if (name === "analytics") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 19.5h16M6.5 16V10m5 6V5m5 11v-4" />
    <circle cx="6.5" cy="8" r="1" fill="currentColor" stroke="none" />
    <circle cx="11.5" cy="3" r="1" fill="currentColor" stroke="none" />
    <circle cx="16.5" cy="10" r="1" fill="currentColor" stroke="none" />
  </svg>;
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 shrink-0">
    <circle cx="12" cy="12" r="3" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a1.7 1.7 0 1 1-2.4 2.4l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56v.17a1.7 1.7 0 1 1-3.4 0v-.09A1.7 1.7 0 0 0 10 19a1.7 1.7 0 0 0-1.88.34l-.06.06a1.7 1.7 0 1 1-2.4-2.4l.06-.06A1.7 1.7 0 0 0 6.06 15 1.7 1.7 0 0 0 4.5 14h-.17a1.7 1.7 0 1 1 0-3.4h.09A1.7 1.7 0 0 0 6 9a1.7 1.7 0 0 0-.34-1.88L5.6 7.06a1.7 1.7 0 1 1 2.4-2.4l.06.06A1.7 1.7 0 0 0 10 5.06 1.7 1.7 0 0 0 11 3.5v-.17a1.7 1.7 0 1 1 3.4 0v.09A1.7 1.7 0 0 0 16 5a1.7 1.7 0 0 0 1.88-.34l.06-.06a1.7 1.7 0 1 1 2.4 2.4l-.06.06A1.7 1.7 0 0 0 20 9a1.7 1.7 0 0 0 1.56 1.03h.17a1.7 1.7 0 1 1 0 3.4h-.09A1.7 1.7 0 0 0 19.4 15Z" />
  </svg>;
}

function LockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4 shrink-0">
    <rect x="5" y="10" width="14" height="11" rx="2" />
    <path strokeLinecap="round" d="M8 10V7a4 4 0 1 1 8 0v3" />
  </svg>;
}

export default function AdminNavigation({ ragWizardEnabled }: { ragWizardEnabled: boolean }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return <nav aria-label="Administration pages" className={`rounded-2xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-3 shadow-sm shadow-black/20 lg:sticky lg:top-6 ${collapsed ? "lg:w-[4.5rem]" : "lg:w-60"}`}>
    <div className={`mb-4 flex min-h-10 items-center ${collapsed ? "justify-center" : "justify-between gap-2"}`}>
      <h2 className={`min-w-0 font-semibold text-amber-200 ${collapsed ? "lg:sr-only" : ""}`}>Resume administration</h2>
      <button type="button" aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} aria-expanded={!collapsed}
        aria-controls="admin-navigation-links" onClick={() => setCollapsed(value => !value)}
        className="hidden size-9 shrink-0 place-items-center rounded-lg border border-stone-700 text-stone-300 hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 lg:grid">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          {collapsed ? <path d="m9 5 7 7-7 7" /> : <path d="m15 5-7 7 7 7" />}
        </svg>
      </button>
    </div>
    <div id="admin-navigation-links" className="space-y-2">
      {groups.map((group, groupIndex) => <section key={group.label} className={groupIndex ? "border-t border-stone-700/80 pt-3" : ""}>
        <h3 className={`mb-1 px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200/90 ${collapsed ? "lg:sr-only" : ""}`}>{group.label}</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {group.sections.map(({ href, label, icon }) => {
            const active = pathname === href;
            const locked = href === "/admin/rag-wizard" && !ragWizardEnabled;
            const collapsedClasses = collapsed ? "lg:justify-center lg:px-2" : "px-3";
            if (locked) return <span key={href} className="group relative block">
              <button type="button" aria-disabled="true" aria-label={`${label}: configure and test provider keys first`}
                aria-describedby="rag-wizard-requirements" title={collapsed ? label : undefined}
                className={`flex min-h-11 w-full cursor-not-allowed items-center gap-3 rounded-lg border border-transparent py-2 text-left font-medium text-stone-500 opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${collapsedClasses}`}>
                <SectionIcon name={icon} />
                <span className={`flex-1 ${collapsed ? "lg:sr-only" : ""}`}>{label}</span>
                <span className={collapsed ? "lg:sr-only" : ""}><LockIcon /></span>
              </button>
              <span id="rag-wizard-requirements" role="tooltip"
                className="pointer-events-none absolute left-0 top-full z-20 mt-2 w-max max-w-64 rounded-lg border border-stone-700 bg-stone-800 px-3 py-2 text-sm font-normal text-stone-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 lg:left-full lg:top-1/2 lg:ml-2 lg:mt-0 lg:-translate-y-1/2">
                Go to Provider Settings to test and save your API keys before using the RAG Wizard.
              </span>
            </span>;
            return <Link key={href} href={href} aria-current={active ? "page" : undefined} aria-label={collapsed ? label : undefined}
              title={collapsed ? label : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-lg border py-2 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${collapsedClasses} ${active
                ? "border-amber-200 bg-amber-200/[0.08] text-amber-200"
                : "border-transparent text-stone-300 hover:border-stone-700 hover:text-stone-100"}`}>
              <SectionIcon name={icon} />
              <span className={collapsed ? "lg:sr-only" : ""}>{label}</span>
            </Link>;
          })}
        </div>
      </section>)}
    </div>
  </nav>;
}
