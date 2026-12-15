"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import TypographySettings from "./typography-settings";
import PiiRedactionSettings from "./pii-redaction-settings";
import AnswerCacheSettings from "./answer-cache-settings";

const confirmationPhrase = "Confirm";
const providerKeysConfirmationPhrase = "Confirm";
const analyticsConfirmationPhrase = "confirm";
function DangerIcon({ name }: { name: "reset" | "analytics" | "keys" }) {
  const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.7 };
  return <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
    <svg viewBox="0 0 24 24" className="size-5" {...common}>
      {name === "reset" && <><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 10v6M14 10v6" /></>}
      {name === "analytics" && <><path d="M4 20h16M6.5 16v-4M12 16V7M17.5 16V4" /><circle cx="6.5" cy="10" r="1" /><circle cx="12" cy="5" r="1" /><circle cx="17.5" cy="2.5" r="1" /></>}
      {name === "keys" && <><circle cx="8" cy="15" r="5" /><path d="m11.5 11.5 8-8 2 2-2 2 1.5 1.5-2.5 2.5L17 10l-2 2" /></>}
    </svg>
  </span>;
}
type BudgetValues = { chatRpm: string; chatRpd: string; embeddingRpm: string; embeddingRpd: string };
const emptyBudgets: BudgetValues = { chatRpm: "", chatRpd: "", embeddingRpm: "", embeddingRpd: "" };

export default function SystemControls() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const providerKeysDialogRef = useRef<HTMLDialogElement>(null);
  const analyticsDialogRef = useRef<HTMLDialogElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [providerKeysDialogOpen, setProviderKeysDialogOpen] = useState(false);
  const [analyticsDialogOpen, setAnalyticsDialogOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [providerKeysConfirmation, setProviderKeysConfirmation] = useState("");
  const [analyticsConfirmation, setAnalyticsConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [providerKeysPending, setProviderKeysPending] = useState(false);
  const [analyticsPending, setAnalyticsPending] = useState(false);
  const [error, setError] = useState("");
  const [providerKeysError, setProviderKeysError] = useState("");
  const [analyticsError, setAnalyticsError] = useState("");
  const [completed, setCompleted] = useState(false);
  const [providerKeysDeleted, setProviderKeysDeleted] = useState(false);
  const [analyticsDeletedCount, setAnalyticsDeletedCount] = useState<number | null>(null);
  const [budgets, setBudgets] = useState<BudgetValues>(emptyBudgets);
  const [budgetSource, setBudgetSource] = useState({ chat: "environment", embedding: "environment" });
  const [budgetsLoading, setBudgetsLoading] = useState(true);
  const [budgetsPending, setBudgetsPending] = useState(false);
  const [budgetsError, setBudgetsError] = useState("");
  const [budgetsSaved, setBudgetsSaved] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadBudgets() {
      setBudgetsLoading(true);
      try {
        const response = await fetch("/api/admin/system-settings", { cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || typeof data !== "object") {
          throw new Error(typeof data?.error === "string" ? data.error : "Could not load provider request budgets.");
        }
        if (!active) return;
        setBudgets({
          chatRpm: data.chat?.requestsPerMinute == null ? "" : String(data.chat.requestsPerMinute),
          chatRpd: data.chat?.requestsPerDay == null ? "" : String(data.chat.requestsPerDay),
          embeddingRpm: data.embedding?.requestsPerMinute == null ? "" : String(data.embedding.requestsPerMinute),
          embeddingRpd: data.embedding?.requestsPerDay == null ? "" : String(data.embedding.requestsPerDay),
        });
        setBudgetSource({ chat: data.chat?.source ?? "environment", embedding: data.embedding?.source ?? "environment" });
        setBudgetsError("");
      } catch (cause) {
        if (active) setBudgetsError(cause instanceof Error ? cause.message : "Could not load provider request budgets.");
      } finally { if (active) setBudgetsLoading(false); }
    }
    void loadBudgets();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialogOpen && !dialog.open) dialog.showModal();
    if (!dialogOpen && dialog.open) dialog.close();
  }, [dialogOpen]);

  useEffect(() => {
    const dialog = providerKeysDialogRef.current;
    if (!dialog) return;
    if (providerKeysDialogOpen && !dialog.open) dialog.showModal();
    if (!providerKeysDialogOpen && dialog.open) dialog.close();
  }, [providerKeysDialogOpen]);

  useEffect(() => {
    const dialog = analyticsDialogRef.current;
    if (!dialog) return;
    if (analyticsDialogOpen && !dialog.open) dialog.showModal();
    if (!analyticsDialogOpen && dialog.open) dialog.close();
  }, [analyticsDialogOpen]);

  async function resetPortfolio() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      });
      const body = await response.text().catch(() => "");
      let data: unknown = null;
      try {
        data = body ? JSON.parse(body) : null;
      } catch {
        // The endpoint may fail before it can return its normal JSON error payload.
      }
      if (!response.ok || !data || typeof data !== "object" || Array.isArray(data)) {
        const error = data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : `Reset request failed with HTTP ${response.status}${body ? "; the server returned a non-JSON error" : "; the server returned an empty response"}. Check the application logs for details.`;
        throw new Error(error);
      }
      setDialogOpen(false);
      setConfirmation("");
      setCompleted(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset the portfolio data. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function deleteProviderKeys() {
    setProviderKeysPending(true);
    setProviderKeysError("");
    try {
      const response = await fetch("/api/admin/provider-settings/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: providerKeysConfirmation }),
      });
      const body = await response.text().catch(() => "");
      let data: unknown = null;
      try {
        data = body ? JSON.parse(body) : null;
      } catch {
        // Preserve plain-text authorization errors while hiding upstream HTML pages.
      }
      const deleted = data && typeof data === "object" && !Array.isArray(data) && "deleted" in data && data.deleted === true;
      if (!response.ok || !deleted) {
        const apiError = data && typeof data === "object" && !Array.isArray(data)
          && "error" in data && typeof data.error === "string" ? data.error : "";
        const plainTextError = !data && body.trim() && !/^\s*(?:<!doctype\s+html|<html)/i.test(body)
          ? body.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 500) : "";
        throw new Error(apiError || plainTextError || "Could not delete the saved provider API keys.");
      }
      setProviderKeysDialogOpen(false);
      setProviderKeysConfirmation("");
      setProviderKeysDeleted(true);
      router.refresh();
    } catch (cause) {
      setProviderKeysError(cause instanceof Error ? cause.message : "Could not delete the saved provider API keys.");
    } finally {
      setProviderKeysPending(false);
    }
  }

  async function resetAnalytics() {
    setAnalyticsPending(true);
    setAnalyticsError("");
    try {
      const response = await fetch("/api/admin/analytics/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: analyticsConfirmation }),
      });
      const data: unknown = await response.json().catch(() => null);
      const deletedCount = data && typeof data === "object" && !Array.isArray(data)
        && "deletedCount" in data && typeof data.deletedCount === "number" && Number.isSafeInteger(data.deletedCount)
        ? data.deletedCount : null;
      if (!response.ok || deletedCount === null) {
        const message = data && typeof data === "object" && !Array.isArray(data)
          && "error" in data && typeof data.error === "string" ? data.error : "Could not reset analytics data.";
        throw new Error(message);
      }
      setAnalyticsDialogOpen(false);
      setAnalyticsConfirmation("");
      setAnalyticsDeletedCount(deletedCount);
      router.refresh();
    } catch (cause) {
      setAnalyticsError(cause instanceof Error ? cause.message : "Could not reset analytics data.");
    } finally {
      setAnalyticsPending(false);
    }
  }

  async function saveBudgets(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBudgetsPending(true);
    setBudgetsError("");
    setBudgetsSaved(false);
    try {
      const response = await fetch("/api/admin/system-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatRpm: Number(budgets.chatRpm), chatRpd: Number(budgets.chatRpd),
          embeddingRpm: Number(budgets.embeddingRpm), embeddingRpd: Number(budgets.embeddingRpd),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || typeof data !== "object") {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not save provider request budgets.");
      }
      setBudgetSource({ chat: "saved", embedding: "saved" });
      setBudgetsSaved(true);
    } catch (cause) {
      setBudgetsError(cause instanceof Error ? cause.message : "Could not save provider request budgets.");
    } finally {
      setBudgetsPending(false);
    }
  }

  return (
    <section aria-labelledby="system-controls-title" className="space-y-4 rounded-lg border border-stone-700 bg-stone-950 p-4 sm:p-5">
      <h2 id="system-controls-title" className="text-xl font-semibold text-amber-200">System-wide controls</h2>
      <TypographySettings />
      <PiiRedactionSettings />
      <AnswerCacheSettings />
      <section aria-labelledby="provider-budgets-title" className="space-y-5 rounded-xl border border-stone-700/90 bg-stone-900/80 p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <BudgetIcon name="provider" />
          <div className="min-w-0 space-y-1">
            <h3 id="provider-budgets-title" className="font-semibold text-amber-200">Provider request budgets</h3>
            <p className="max-w-3xl text-sm leading-6 text-stone-400">
              Shared request ceilings for visitors and app instances. Suggested free-tier starting values are 15 chat requests/minute and 500/day for Gemini 3.1 Flash-Lite, plus 100 embedding requests/minute and 1,000/day for Gemini Embedding.
              Google assigns project-specific quotas that can change, so check the active limits in AI Studio. The app does not check billing or switch to a paid fallback.
            </p>
          </div>
        </div>
        <form onSubmit={saveBudgets} className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <BudgetGroup icon="chat" title="Chat requests" description="Limits for answers generated from the portfolio knowledge base.">
              <BudgetInput id="chat-rpm" icon="minute" label="Per minute" description="Maximum chat calls in one minute." value={budgets.chatRpm} max={1_000_000} disabled={budgetsLoading || budgetsPending}
                onChange={value => { setBudgets(current => ({ ...current, chatRpm: value })); setBudgetsSaved(false); }} />
              <BudgetInput id="chat-rpd" icon="day" label="Per day" description="Daily chat ceiling; resets at midnight Pacific." value={budgets.chatRpd} max={10_000_000} disabled={budgetsLoading || budgetsPending}
                onChange={value => { setBudgets(current => ({ ...current, chatRpd: value })); setBudgetsSaved(false); }} />
            </BudgetGroup>
            <BudgetGroup icon="embedding" title="Résumé embeddings" description="Limits for document embedding calls used during résumé processing.">
              <BudgetInput id="embedding-rpm" icon="minute" label="Per minute" description="Maximum embedding calls in one minute." value={budgets.embeddingRpm} max={1_000_000} disabled={budgetsLoading || budgetsPending}
                onChange={value => { setBudgets(current => ({ ...current, embeddingRpm: value })); setBudgetsSaved(false); }} />
              <BudgetInput id="embedding-rpd" icon="day" label="Per day" description="Daily embedding ceiling; resets at midnight Pacific." value={budgets.embeddingRpd} max={10_000_000} disabled={budgetsLoading || budgetsPending}
                onChange={value => { setBudgets(current => ({ ...current, embeddingRpd: value })); setBudgetsSaved(false); }} />
            </BudgetGroup>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-stone-400">
              {budgetsLoading ? "Loading current setting source…" : budgetsError ? "Current source unavailable" : <>Chat: {budgetSource.chat === "saved" ? "saved setting" : "environment fallback"} · Embeddings: {budgetSource.embedding === "saved" ? "saved setting" : "environment fallback"}</>}
            </p>
            <button type="submit" disabled={budgetsLoading || budgetsPending}
              className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
              {budgetsPending ? "Saving…" : "Save request budgets"}
            </button>
          </div>
          {budgetsLoading && <p role="status" className="text-sm text-stone-300">Loading current request budgets…</p>}
          {budgetsSaved && <p role="status" className="text-sm text-emerald-300">Provider request budgets saved and active across app instances.</p>}
          {budgetsError && <p role="alert" className="text-sm text-red-300">{budgetsError}</p>}
        </form>
      </section>
      <section aria-labelledby="danger-zone-title" className="space-y-4 rounded-xl border border-stone-700/90 bg-stone-900/70 p-4 sm:p-5">
        <h3 id="danger-zone-title" className="font-semibold text-red-300">Danger zone</h3>
        <div className="space-y-3">
          <div className="grid gap-x-6 gap-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
            <div className="flex min-w-0 items-start gap-3.5">
              <DangerIcon name="reset" />
              <div className="min-w-0 pt-0.5">
                <h4 className="font-semibold text-amber-200">Reset portfolio data</h4>
                <p className="mt-1 text-sm leading-6 text-stone-400">
                  Permanently remove the uploaded résumé PDF, prepared chunks and embeddings, profile drafts, published profile, and ingestion history.
                </p>
                <p className="mt-1 text-sm font-medium text-red-300">This cannot be undone. Shared rate limits and provider usage protections stay in place.</p>
              </div>
            </div>
            <button type="button" disabled={pending || providerKeysPending || analyticsPending} onClick={() => { setError(""); setDialogOpen(true); }}
              className="w-full rounded-lg border border-red-400 px-4 py-2 font-semibold text-red-300 hover:bg-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50 sm:w-auto">
              Reset portfolio data…
            </button>
          </div>
          <div className="grid gap-x-6 gap-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
            <div className="flex min-w-0 items-start gap-3.5">
              <DangerIcon name="analytics" />
              <div className="min-w-0 pt-0.5">
                <h4 className="font-semibold text-amber-200">Analytics history</h4>
                <p className="mt-1 text-sm leading-6 text-stone-400">
                  Delete recorded page requests, provider usage, and estimated cost history. This does not change portfolio content or settings.
                </p>
                <p className="mt-1 text-sm font-medium text-red-300">This cannot be undone. New analytics records continue after the reset.</p>
              </div>
            </div>
            <button type="button" disabled={pending || providerKeysPending || analyticsPending}
              onClick={() => { setAnalyticsError(""); setAnalyticsDeletedCount(null); setAnalyticsDialogOpen(true); }}
              className="w-full rounded-lg border border-red-400 px-4 py-2 font-semibold text-red-300 hover:bg-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50 sm:w-auto">
              Reset analytics…
            </button>
          </div>
          <div className="grid gap-x-6 gap-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
            <div className="flex min-w-0 items-start gap-3.5">
              <DangerIcon name="keys" />
              <div className="min-w-0 pt-0.5">
                <h4 className="font-semibold text-amber-200">Saved provider API keys</h4>
                <p className="mt-1 text-sm leading-6 text-stone-400">
                  Remove the saved chat and embedding API keys. You can enter and test new keys in Provider Settings.
                </p>
                <p className="mt-1 text-sm font-medium text-red-300">Chat and the RAG Wizard stay unavailable until new keys are entered and tested.</p>
              </div>
            </div>
            <button type="button" disabled={pending || providerKeysPending || analyticsPending} onClick={() => { setProviderKeysError(""); setProviderKeysDialogOpen(true); }}
              className="w-full rounded-lg border border-red-400 px-4 py-2 font-semibold text-red-300 hover:bg-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50 sm:w-auto">
              Delete provider keys…
            </button>
          </div>
        </div>
      </section>

      {completed && <p role="status" className="text-emerald-300">All résumé and profile data has been reset. You can start again by uploading a résumé.</p>}
      {error && !dialogOpen && <p role="alert" className="text-red-300">{error}</p>}
      {analyticsDeletedCount !== null && <p role="status" className="text-emerald-300">Analytics history cleared ({analyticsDeletedCount} records). New requests will be recorded normally.</p>}
      {analyticsError && !analyticsDialogOpen && <p role="alert" className="text-red-300">{analyticsError}</p>}
      {providerKeysDeleted && <p role="status" className="text-emerald-300">Saved provider API keys were deleted.</p>}
      {providerKeysError && !providerKeysDialogOpen && <p role="alert" className="text-red-300">{providerKeysError}</p>}

      {dialogOpen && (
        <dialog ref={dialogRef} aria-labelledby="reset-confirm-title" onCancel={(event) => {
          event.preventDefault();
          if (!pending) setDialogOpen(false);
        }}
          className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border border-stone-600 bg-stone-900 p-0 text-stone-100 shadow-2xl backdrop:bg-stone-950/80">
          <div className="space-y-4 p-5 sm:p-6">
            <h3 id="reset-confirm-title" className="text-xl font-semibold text-amber-200">Reset all portfolio data?</h3>
            <p>This permanently deletes the résumé PDF files, prepared chunks and embeddings, profile drafts, the published profile, and ingestion history.</p>
            <p className="font-semibold text-red-300">This cannot be undone.</p>
            <label htmlFor="reset-confirmation" className="block">
              <span className="mb-1 block">Type <strong>{confirmationPhrase}</strong> to confirm.</span>
              <input id="reset-confirmation" autoFocus value={confirmation} disabled={pending}
                onChange={(event) => setConfirmation(event.target.value)}
                className="w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 font-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
            </label>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" disabled={pending} onClick={() => { setDialogOpen(false); setConfirmation(""); setError(""); }}
                className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
                Cancel
              </button>
              <button type="button" disabled={pending || confirmation.trim().toLowerCase() !== confirmationPhrase.toLowerCase()} onClick={() => void resetPortfolio()}
                className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50">
                {pending ? "Resetting…" : "Delete all data"}
              </button>
            </div>
          </div>
        </dialog>
      )}

      {analyticsDialogOpen && (
        <dialog ref={analyticsDialogRef} aria-labelledby="analytics-reset-confirm-title" onCancel={(event) => {
          event.preventDefault();
          if (!analyticsPending) setAnalyticsDialogOpen(false);
        }}
          className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border border-stone-600 bg-stone-900 p-0 text-stone-100 shadow-2xl backdrop:bg-stone-950/80">
          <div className="space-y-4 p-5 sm:p-6">
            <h3 id="analytics-reset-confirm-title" className="text-xl font-semibold text-amber-200">Reset analytics history?</h3>
            <p>This permanently deletes all recorded page requests, provider usage, and estimated cost history. Portfolio content, provider settings, and rate limits are not changed.</p>
            <p className="font-semibold text-red-300">This cannot be undone.</p>
            <label htmlFor="analytics-reset-confirmation" className="block">
              <span className="mb-1 block">Type <strong>{analyticsConfirmationPhrase}</strong> to confirm.</span>
              <input id="analytics-reset-confirmation" autoFocus value={analyticsConfirmation} disabled={analyticsPending}
                onChange={(event) => setAnalyticsConfirmation(event.target.value)}
                className="w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 font-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
            </label>
            {analyticsError && <p role="alert" className="text-sm text-red-300">{analyticsError}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" disabled={analyticsPending} onClick={() => { setAnalyticsDialogOpen(false); setAnalyticsConfirmation(""); setAnalyticsError(""); }}
                className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
                Cancel
              </button>
              <button type="button" disabled={analyticsPending || analyticsConfirmation.trim().toLowerCase() !== analyticsConfirmationPhrase} onClick={() => void resetAnalytics()}
                className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50">
                {analyticsPending ? "Resetting…" : "Delete analytics history"}
              </button>
            </div>
          </div>
        </dialog>
      )}

      {providerKeysDialogOpen && (
        <dialog ref={providerKeysDialogRef} aria-labelledby="provider-keys-confirm-title" onCancel={(event) => {
          event.preventDefault();
          if (!providerKeysPending) setProviderKeysDialogOpen(false);
        }}
          className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border border-stone-600 bg-stone-900 p-0 text-stone-100 shadow-2xl backdrop:bg-stone-950/80">
          <div className="space-y-4 p-5 sm:p-6">
            <h3 id="provider-keys-confirm-title" className="text-xl font-semibold text-amber-200">Delete saved provider API keys?</h3>
            <p>This permanently removes the saved chat and embedding API keys. Your provider and model selections will remain. You’ll need to enter and test keys again before using chat or the RAG Wizard.</p>
            <p className="font-semibold text-red-300">This cannot be undone.</p>
            <label htmlFor="provider-keys-confirmation" className="block">
              <span className="mb-1 block">Type <strong>confirm</strong> to confirm.</span>
              <input id="provider-keys-confirmation" autoFocus value={providerKeysConfirmation} disabled={providerKeysPending}
                onChange={(event) => setProviderKeysConfirmation(event.target.value)}
                className="w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 font-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
            </label>
            {providerKeysError && <p role="alert" className="text-sm text-red-300">{providerKeysError}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" disabled={providerKeysPending} onClick={() => { setProviderKeysDialogOpen(false); setProviderKeysConfirmation(""); setProviderKeysError(""); }}
                className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
                Cancel
              </button>
              <button type="button" disabled={providerKeysPending || providerKeysConfirmation.trim().toLowerCase() !== providerKeysConfirmationPhrase.toLowerCase()} onClick={() => void deleteProviderKeys()}
                className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50">
                {providerKeysPending ? "Deleting…" : "Delete provider keys"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </section>
  );
}

function BudgetGroup({ icon, title, description, children }: {
  icon: "chat" | "embedding"; title: string; description: string; children: ReactNode;
}) {
  return <section className="space-y-3 rounded-xl border border-stone-700 bg-stone-950/70 p-3.5 sm:p-4">
    <div className="flex items-start gap-3">
      <BudgetIcon name={icon} />
      <div>
        <h4 className="font-semibold text-amber-200">{title}</h4>
        <p className="mt-1 text-sm leading-5 text-stone-400">{description}</p>
      </div>
    </div>
    <div className="space-y-2">{children}</div>
  </section>;
}

function BudgetIcon({ name }: { name: "provider" | "chat" | "embedding" | "minute" | "day" }) {
  return <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {name === "provider" && <><path d="M4 7h16M4 12h16M4 17h16" /><circle cx="8" cy="7" r="1.5" fill="currentColor" /><circle cx="15" cy="12" r="1.5" fill="currentColor" /><circle cx="10" cy="17" r="1.5" fill="currentColor" /></>}
      {name === "chat" && <><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 3v-3H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" /><path d="M7 10h10M7 13h7" /></>}
      {name === "embedding" && <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>}
      {name === "minute" && <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>}
      {name === "day" && <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9h17M8 12.5h.01M12 12.5h.01M16 12.5h.01M8 16h.01M12 16h.01" /></>}
    </svg>
  </span>;
}

function BudgetInput({ id, icon, label, description, value, max, disabled, onChange }: {
  id: string; icon: "minute" | "day"; label: string; description: string; value: string; max: number; disabled: boolean; onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="grid gap-3 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-3.5 sm:grid-cols-[minmax(0,1fr)_8rem] sm:items-center">
      <span className="flex min-w-0 items-center gap-3">
        <BudgetIcon name={icon} />
        <span className="min-w-0">
          <span className="block font-medium text-amber-100">{label}</span>
          <span className="mt-0.5 block text-sm leading-5 text-stone-400">{description}</span>
        </span>
      </span>
      <input id={id} type="number" min={1} max={max} step={1} required value={value} disabled={disabled}
        onChange={event => onChange(event.target.value)}
        className="w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
    </label>
  );
}
