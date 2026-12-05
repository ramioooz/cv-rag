import { createHmac } from "node:crypto";
import { chatClientId } from "../chat/client-id";
import { supabaseRequest } from "../supabase/server";
import { adminErrorDetail, adminResponseError } from "../admin/error-detail";

const policies = {
  publicChat: { max: 10, windowSeconds: 60 },
  adminSignIn: { max: 10, windowSeconds: 300 },
  adminTestChat: { max: 10, windowSeconds: 60 },
  profileDraft: { max: 10, windowSeconds: 600 },
  pdfPrepare: { max: 20, windowSeconds: 600 },
  portraitUpload: { max: 30, windowSeconds: 600 },
  resumePublish: { max: 3, windowSeconds: 600 },
  profilePublish: { max: 60, windowSeconds: 60 },
  portraitRead: { max: 300, windowSeconds: 60 },
  portraitPreview: { max: 300, windowSeconds: 60 },
  resumeDownload: { max: 60, windowSeconds: 60 },
  consentRead: { max: 60, windowSeconds: 60 },
  consentUpdate: { max: 60, windowSeconds: 60 },
  maintenance: { max: 10, windowSeconds: 60 },
} as const;

export type RateLimitedOperation = keyof typeof policies;

export async function enforceRateLimit(request: Request, operation: RateLimitedOperation, signal?: AbortSignal, includeAdminDetails = false): Promise<Response | undefined> {
  const headers = { "Cache-Control": "no-store" };
  const unavailable = (error = "") => Response.json({
    error: includeAdminDetails ? error || "Rate-limit check failed." : "This operation is temporarily unavailable. Try again.",
  }, { status: 503, headers });
  try {
    const client = chatClientId(request.headers);
    const key = createHmac("sha256", process.env.IP_HASH_SALT!)
      .update(`operation-rate-limit:v1:${operation}:${client}`).digest("hex");
    const policy = policies[operation];
    const response = await supabaseRequest("/rest/v1/rpc/check_rate_limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_ip_hash: key, p_max: policy.max, p_window: `${policy.windowSeconds} seconds` }),
      signal: AbortSignal.any([request.signal, ...(signal ? [signal] : []), AbortSignal.timeout(5000)]),
    });
    if (!response.ok) return unavailable(includeAdminDetails ? await adminResponseError(response, "Rate-limit database request failed.") : "");
    const allowed: unknown = await response.json();
    if (allowed === true) return undefined;
    if (allowed !== false) return unavailable();
    return Response.json({ error: "Too many requests. Try again later." }, {
      status: 429, headers: { ...headers, "Retry-After": String(policy.windowSeconds) },
    });
  } catch (error) {
    return unavailable(includeAdminDetails ? adminErrorDetail(error, "Rate-limit check failed.") : "");
  }
}
