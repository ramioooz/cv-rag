import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail, adminResponseError } from "../../../../lib/admin/error-detail";
import { getActiveChatConfiguration, getEmbeddingSettings } from "../../../../lib/ai/provider-settings";
import { embeddingModels, embeddingProviders } from "../../../../lib/ai/provider-registry";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const settingsPath = `/rest/v1/provider_budget_settings?on_conflict=provider,model`;
const selectPath = "/rest/v1/provider_budget_settings?select=provider,model,requests_per_minute,requests_per_day";
const fields = ["chatRpm", "chatRpd", "embeddingRpm", "embeddingRpd"] as const;
type Field = typeof fields[number];
type Values = Record<Field, number>;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

function environmentBudget(name: string, maximum: number): number | null {
  const value = process.env[name]?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validValues(value: unknown): value is Values {
  if (!record(value) || Object.keys(value).length !== fields.length || fields.some(field => !(field in value))) return false;
  return fields.every(field => {
    const maximum = field.endsWith("Rpm") ? 1_000_000 : 10_000_000;
    return typeof value[field] === "number" && Number.isSafeInteger(value[field]) && value[field] >= 1 && value[field] <= maximum;
  });
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const response = await supabaseRequest(selectPath);
    if (!response.ok) return fail(await adminResponseError(response, "Could not read provider request budgets."), 503);
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return fail("The provider budget settings response was invalid.", 503);
    const saved = new Map<string, { requestsPerMinute: number; requestsPerDay: number }>();
    for (const row of rows) {
      if (!record(row) || typeof row.provider !== "string" || typeof row.model !== "string"
        || typeof row.requests_per_minute !== "number" || !Number.isSafeInteger(row.requests_per_minute)
        || typeof row.requests_per_day !== "number" || !Number.isSafeInteger(row.requests_per_day)) {
        return fail("A saved provider budget setting is invalid.", 503);
      }
      saved.set(`${row.provider}:${row.model}`, { requestsPerMinute: Number(row.requests_per_minute), requestsPerDay: Number(row.requests_per_day) });
    }
    const chatConfiguration = await getActiveChatConfiguration();
    const embeddingSettings = await getEmbeddingSettings();
    const chat = saved.get(`${chatConfiguration.provider}:${chatConfiguration.model}`);
    const embedding = saved.get(`${embeddingSettings.active.provider}:${embeddingSettings.active.model}`);
    return Response.json({
      chat: {
        requestsPerMinute: chat?.requestsPerMinute ?? environmentBudget("PROVIDER_CHAT_RPM", 1_000_000),
        requestsPerDay: chat?.requestsPerDay ?? environmentBudget("PROVIDER_CHAT_RPD", 10_000_000),
        source: chat ? "saved" : "environment",
      },
      embedding: {
        requestsPerMinute: embedding?.requestsPerMinute ?? environmentBudget("PROVIDER_EMBEDDING_RPM", 1_000_000),
        requestsPerDay: embedding?.requestsPerDay ?? environmentBudget("PROVIDER_EMBEDDING_RPD", 10_000_000),
        source: embedding ? "saved" : "environment",
      },
    }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not read provider request budgets."), 503);
  }
}

export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 4096)));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The provider budget settings request is too large.", 413)
      : fail("Send all four provider request budgets as whole numbers.", 400);
  }
  if (!validValues(input)) return fail("Set chat and embedding request limits using whole numbers within the allowed ranges.", 400);

  try {
    const chatConfiguration = await getActiveChatConfiguration();
    const embeddingConfigurations = embeddingProviders.flatMap(provider => embeddingModels[provider].map(({ id: model }) => ({ provider, model })));
    const response = await supabaseRequest(settingsPath, {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        { provider: chatConfiguration.provider, model: chatConfiguration.model, requests_per_minute: input.chatRpm, requests_per_day: input.chatRpd },
        ...embeddingConfigurations.map(configuration => ({ provider: configuration.provider, model: configuration.model,
          requests_per_minute: input.embeddingRpm, requests_per_day: input.embeddingRpd })),
      ]),
    });
    if (!response.ok) return fail(await adminResponseError(response, "Could not save provider request budgets."), 503);
    return Response.json({ saved: true }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not save provider request budgets."), 503);
  }
}
