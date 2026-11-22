"use client";

import { useState, type FormEvent } from "react";

type Result = {
  activeResumeId: string | null;
  answer: string;
  chunks: {
    id: string;
    content: string;
    similarity: number;
    metadata: { section?: string; page?: number };
  }[];
};

const fieldClass = "mt-1 block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200";

export default function TestChat({ previewId, onGoBack, onApprove, transitionPending = false }: {
  previewId?: string;
  onGoBack?: () => void;
  onApprove?: () => void;
  transitionPending?: boolean;
} = {}) {
  const [question, setQuestion] = useState("");
  const [threshold, setThreshold] = useState(0.65);
  const [limit, setLimit] = useState(5);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function test(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const asked = String(fields.get("question") ?? "").trim();
    if (!asked) return;
    const settings = new URLSearchParams();
    for (const key of ["threshold", "limit"]) {
      const value = String(fields.get(key) ?? "").trim();
      if (value) settings.set(key, value);
    }
    setQuestion(asked);
    setResult(null);
    setError("");
    setPending(true);
    try {
      if (previewId) settings.set("previewId", previewId);
      const response = await fetch(`/api/admin/test-chat?${settings}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "user", content: asked }] }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data) {
        setResult(data);
      } else {
        setError(data?.error ?? (response.status === 401
          ? "Your session expired. Sign in again."
          : "Test chat is temporarily unavailable. Try again."));
      }
    } catch {
      setError("Test chat is temporarily unavailable. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="test-chat-title" className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6">
      <h2 id="test-chat-title" className="text-xl font-semibold text-amber-200">Test chat</h2>
      <p className="text-sm text-stone-300">Defaults are 0.65 similarity and 5 chunks. These settings apply only to this test.</p>
      <form onSubmit={test}>
        <fieldset disabled={pending || transitionPending} className="space-y-3 disabled:opacity-60">
          <label className="block">
            Question
            <textarea name="question" required maxLength={500} rows={3} className={fieldClass} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="flex items-center justify-between gap-3">
                <span>Minimum vector similarity</span>
                <output htmlFor="test-threshold" className="font-mono text-stone-300">{threshold.toFixed(2)}</output>
              </span>
              <input id="test-threshold" name="threshold" type="range" min="0" max="1" step="0.01"
                value={threshold} onChange={(event) => setThreshold(event.currentTarget.valueAsNumber)}
                className="mt-3 block w-full cursor-pointer accent-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200" />
            </label>
            <label className="block">
              <span className="flex items-center justify-between gap-3">
                <span>Maximum chunks</span>
                <output htmlFor="test-limit" className="font-mono text-stone-300">{limit}</output>
              </span>
              <input id="test-limit" name="limit" type="range" min="1" max="5" step="1"
                value={limit} onChange={(event) => setLimit(event.currentTarget.valueAsNumber)}
                className="mt-3 block w-full cursor-pointer accent-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200" />
            </label>
          </div>
          <button className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Run test</button>
        </fieldset>
      </form>
      {pending && <p role="status">{previewId ? "Testing the approved chunks…" : "Checking the active resume…"}</p>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {result?.activeResumeId === null && (
        <p role="status">Approve and publish a résumé before running Test chat.</p>
      )}
      {result?.activeResumeId && (
        <div className="space-y-3" aria-live="polite">
          <p className="wrap-anywhere text-sm">{previewId ? "Prepared résumé under test:" : "Active resume:"} {result.activeResumeId}</p>
          <p className="whitespace-pre-wrap wrap-anywhere"><strong>Question</strong> {question}</p>
          <p className="whitespace-pre-wrap wrap-anywhere"><strong>Answer</strong> {result.answer}</p>
          <h3 className="font-semibold">Retrieved chunks ({result.chunks.length})</h3>
          {result.chunks.length ? (
            <ol className="space-y-3">
              {result.chunks.map(({ id, content, similarity, metadata }, index) => (
                <li key={id} className="rounded-lg border border-stone-700 bg-stone-950 p-3">
                  <h4 className="font-medium">
                    Chunk {index + 1} · {metadata.section ?? "Resume"}
                    {metadata.page !== undefined && ` · Page ${metadata.page}`}
                    { ` · Similarity ${similarity.toFixed(3)}`}
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm">{content}</p>
                </li>
              ))}
            </ol>
          ) : <p>No chunks matched these settings.</p>}
        </div>
      )}
      {previewId && (
        <div className="flex flex-wrap gap-3 border-t border-stone-700 pt-4">
          <button type="button" className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 disabled:opacity-50"
            disabled={pending || transitionPending} onClick={onGoBack}>Go back to edit chunks</button>
          <button type="button" className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 disabled:opacity-50"
            disabled={pending || transitionPending} onClick={onApprove}>Approve chunks and continue to profile</button>
        </div>
      )}
    </section>
  );
}
