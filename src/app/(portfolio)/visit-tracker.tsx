"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const choiceKey = "portfolio_visit_choice";
const recentKey = "portfolio_recent_visit";
const publicPages = new Set(["experience", "projects", "education", "skills", "contact"]);

export function pageKeyForPath(path: string) {
  if (path === "/") return "home";
  const match = /^\/([^/]+)\/?$/.exec(path);
  return match && publicPages.has(match[1]) ? match[1] : null;
}

export default function VisitTracker() {
  const pathname = usePathname();
  const localTesting = process.env.NODE_ENV === "development"
    && process.env.NEXT_PUBLIC_ANALYTICS_ENABLE_LOCAL === "true"
    && typeof window !== "undefined"
    && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  const [choice, setChoice] = useState<"accepted" | "declined" | null>(null);
  const [ready, setReady] = useState(false);
  const [showChoices, setShowChoices] = useState(false);
  const [privacySignal, setPrivacySignal] = useState(false);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (localTesting) {
        setChoice("accepted");
        setReady(true);
        return;
      }
      const privacy = navigator.doNotTrack === "1"
        || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
      setPrivacySignal(privacy);
      let stored: string | null = null;
      try { stored = localStorage.getItem(choiceKey); } catch { /* Browser storage may be unavailable. */ }
      setChoice(privacy ? "declined" : stored === "declined" ? "declined" : "accepted");
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [localTesting]);

  useEffect(() => {
    if (!ready || choice !== "accepted") return;
    const pageKey = pageKeyForPath(pathname);
    if (!pageKey) return;
    const now = Date.now();
    try {
      const recent = JSON.parse(sessionStorage.getItem(recentKey) ?? "null") as { path?: string; time?: number } | null;
      if (recent?.path === pathname && typeof recent.time === "number" && now - recent.time < 2_000) return;
      sessionStorage.setItem(recentKey, JSON.stringify({ path: pathname, time: now }));
    } catch { /* Storage may be unavailable; recording stays optional. */ }
    void fetch("/api/analytics/visit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageKey }), credentials: "same-origin", keepalive: true,
    }).catch(() => {});
  }, [choice, pathname, ready]);

  if (!ready) return null;
  if (localTesting) return null;

  function choose(value: "accepted" | "declined") {
    try { localStorage.setItem(choiceKey, value); } catch { /* Keep the choice for this page session. */ }
    setChoice(value);
    setShowChoices(false);
    if (value === "declined") void fetch("/api/analytics/visit", { method: "DELETE", credentials: "same-origin" }).catch(() => {});
  }

  return (
    <div className={choice === null || showChoices
      ? "fixed inset-x-0 bottom-0 z-30 mx-auto max-w-5xl px-5 pb-5 text-xs text-stone-400 sm:px-8"
      : "mx-auto max-w-5xl px-5 pb-6 text-xs text-stone-400 sm:px-8"}>
      {choice === null || showChoices ? (
        <div className="rounded-lg border border-stone-700 bg-stone-900 p-4 text-sm text-stone-200">
          <p>{privacySignal
            ? "Your browser has Do Not Track or Global Privacy Control enabled, so visit statistics are disabled. No raw IP address or page text is stored."
            : choice === "accepted"
              ? "Anonymous visit statistics are enabled by default. A visitor ID is stored for up to 90 days and a session ID for 30 minutes. No raw IP address or page text is stored. You can disable tracking here."
              : "Anonymous visit statistics are disabled for this browser. You can enable them here. A visitor ID is stored for up to 90 days and a session ID for 30 minutes. No raw IP address or page text is stored."}</p>
          <div className="mt-3 flex gap-3">
            {privacySignal ? (
              <button type="button" onClick={() => setShowChoices(false)} className="rounded border border-stone-600 px-3 py-2">Close</button>
            ) : choice === "accepted" ? (
              <>
                <button type="button" onClick={() => setShowChoices(false)} className="rounded border border-amber-200 px-3 py-2 text-amber-200">Keep enabled</button>
                <button type="button" onClick={() => choose("declined")} className="rounded border border-stone-600 px-3 py-2">Disable statistics</button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => choose("accepted")} className="rounded border border-amber-200 px-3 py-2 text-amber-200">Enable statistics</button>
                <button type="button" onClick={() => setShowChoices(false)} className="rounded border border-stone-600 px-3 py-2">Keep disabled</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setShowChoices(true)} className="underline hover:text-stone-200">Visit privacy choices</button>
      )}
    </div>
  );
}
