import Link from "next/link";
import { supabaseRequest } from "../../lib/supabase/server";

type ActivePublication = {
  id: string;
  filename: string;
  chunk_count: number;
  published_at: string | null;
};

type Attempt = ActivePublication & {
  status: "processing" | "prepared" | "published" | "failed";
  created_at: string;
  finished_at: string | null;
  publication_failed_at: string | null;
  error_summary: string | null;
};

const dateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const labels = { processing: "Processing", prepared: "Prepared", published: "Published", failed: "Preparation failed" };

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))} UTC</time>;
}

async function readHistory(): Promise<{ active: ActivePublication | null; attempts: Attempt[] } | null> {
  try {
    const response = await supabaseRequest("/rest/v1/rpc/read_resume_ingestion_history", {
      method: "POST",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export default async function IngestionHistory() {
  const history = await readHistory();

  return (
    <section aria-labelledby="ingestion-history-title" className="space-y-3 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6">
      <h2 id="ingestion-history-title" className="text-xl font-semibold text-amber-200">Ingestion history</h2>
      <p className="text-sm text-stone-300">Resume review reopens a prepared CV that has not been published yet. To restore an older CV, upload its PDF again and publish it as a replacement.</p>
      {history ? (
        <>
          <p className="break-words">
            <strong>Active resume</strong>{" "}
            {history.active ? (
              <>
                {history.active.filename} · {history.active.chunk_count} chunks
                {history.active.published_at && <> · Published <Timestamp value={history.active.published_at} /></>}
              </>
            ) : "None published"}
          </p>
          {history.attempts.length ? (
            <>
              <h3 className="font-medium">Recent attempts, newest first</h3>
              <ol className="space-y-2">
                {history.attempts.map((attempt, index) => (
                  <li key={attempt.id} className="space-y-1 break-words rounded-lg border border-stone-700 bg-stone-950 p-3 text-sm">
                    <p className="font-medium">{attempt.filename}{index === 0 && " · Latest attempt"}</p>
                    <p>
                      {attempt.publication_failed_at ? "Publication failed" : labels[attempt.status]}
                      {attempt.id === history.active?.id && " · Active"}
                      {" · "}{attempt.chunk_count} chunks
                    </p>
                    <p>Started <Timestamp value={attempt.created_at} /></p>
                    {attempt.finished_at && <p>Preparation finished <Timestamp value={attempt.finished_at} /></p>}
                    {attempt.published_at && <p>Published <Timestamp value={attempt.published_at} /></p>}
                    {attempt.publication_failed_at && <p>Publication failed <Timestamp value={attempt.publication_failed_at} /></p>}
                    {attempt.status === "prepared" && <Link className="inline-block text-amber-200 underline underline-offset-4" href={`/admin?replacementId=${encodeURIComponent(attempt.id)}`}>Resume review</Link>}
                    {attempt.error_summary && <p>{attempt.error_summary}</p>}
                  </li>
                ))}
              </ol>
            </>
          ) : <p>No attempts yet.</p>}
        </>
      ) : <p role="status">Ingestion history is temporarily unavailable.</p>}
    </section>
  );
}
