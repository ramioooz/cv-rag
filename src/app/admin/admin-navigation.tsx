"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const sections = [
  { href: "/admin/provider-settings", label: "Provider Settings", icon: "provider" },
  { href: "/admin/rag-wizard", label: "RAG Wizard", icon: "wizard" },
  { href: "/admin/analytics", label: "Analytics", icon: "analytics" },
  { href: "/admin/public-profile-settings", label: "Public profile settings", icon: "profile" },
  { href: "/admin/system-settings", label: "System Settings", icon: "settings" },
] as const;

function SectionIcon({ name }: { name: (typeof sections)[number]["icon"] }) {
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

  return <nav aria-label="Administration pages" className="rounded-xl border border-stone-800 bg-stone-900 p-3 lg:sticky lg:top-6">
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
      {sections.map(({ href, label, icon }) => {
        const active = pathname === href;
        const locked = href === "/admin/rag-wizard" && !ragWizardEnabled;
        if (locked) return <span key={href} className="group relative block">
          <button type="button" aria-disabled="true" aria-describedby="rag-wizard-requirements"
            className="flex min-h-11 w-full cursor-not-allowed items-center gap-3 rounded-lg border border-transparent px-3 py-2 text-left font-medium text-stone-500 opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
            <SectionIcon name={icon} />
            <span className="flex-1">{label}</span>
            <LockIcon />
          </button>
          <span id="rag-wizard-requirements" role="tooltip"
            className="pointer-events-none absolute left-0 top-full z-20 mt-2 w-max max-w-64 rounded-lg border border-stone-700 bg-stone-800 px-3 py-2 text-sm font-normal text-stone-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 lg:left-full lg:top-1/2 lg:ml-2 lg:mt-0 lg:-translate-y-1/2">
            Go to Provider Settings to test and save your API keys before using the RAG Wizard.
          </span>
        </span>;
        return <Link key={href} href={href} aria-current={active ? "page" : undefined}
          className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${active
            ? "border-amber-200 bg-stone-800 text-amber-200"
            : "border-transparent text-stone-300 hover:border-stone-700 hover:text-stone-100"}`}>
          <SectionIcon name={icon} />
          <span>{label}</span>
        </Link>;
      })}
    </div>
  </nav>;
}
