import "server-only";
import { supabaseRequest } from "../supabase/server";

const endpoint = "/rest/v1/chat_contact_settings?singleton=eq.true&select=enabled";

async function parseSettings(response: Response) {
  if (!response.ok) throw new Error("Chat contact settings are unavailable.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0]?.enabled !== "boolean") {
    throw new Error("Chat contact settings returned an invalid result.");
  }
  const { enabled } = rows[0] as { enabled: boolean };
  return { enabled };
}

export async function readChatContactSettings(signal?: AbortSignal) {
  return parseSettings(await supabaseRequest(endpoint, { signal }));
}

export async function saveChatContactSettings(enabled: boolean) {
  return parseSettings(await supabaseRequest(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ enabled }),
  }));
}
