import "server-only";
import { adminResponseError } from "../admin/error-detail";
import { supabaseRequest } from "../supabase/server";

/** Read the privacy mode captured when this résumé was prepared. */
export async function getPreparedPiiRedactionEnabled(ingestionId: string, signal: AbortSignal) {
  const response = await supabaseRequest(
    `/rest/v1/ingestion_attempts?id=eq.${encodeURIComponent(ingestionId)}&select=pii_redaction_enabled`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(await adminResponseError(response, "Could not read the prepared résumé privacy setting."));
  }

  const attempts: unknown = await response.json();
  if (!Array.isArray(attempts) || attempts.length !== 1) {
    throw new Error("The prepared résumé privacy setting is unavailable.");
  }
  const attempt: unknown = attempts[0];
  if (typeof attempt !== "object" || attempt === null || !("pii_redaction_enabled" in attempt)
    || typeof attempt.pii_redaction_enabled !== "boolean") {
    throw new Error("The prepared résumé privacy setting is unavailable.");
  }
  return attempt.pii_redaction_enabled;
}
