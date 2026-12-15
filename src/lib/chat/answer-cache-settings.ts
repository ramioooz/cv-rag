import "server-only";
import { supabaseRequest } from "../supabase/server";

export async function readAnswerCacheEnabled(): Promise<boolean> {
  const response = await supabaseRequest("/rest/v1/answer_cache_settings?id=eq.true&select=enabled", {
    signal: AbortSignal.timeout(1000),
  });
  if (!response.ok) throw new Error("Could not load answer cache settings.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0]?.enabled !== "boolean") {
    throw new Error("Invalid answer cache settings.");
  }
  return rows[0].enabled;
}
