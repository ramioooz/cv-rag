import { passwordMatches } from "../../../lib/admin/session";
import { prepareStoredResume, PreviewError, previewResponse, readLimitedBody } from "../../../lib/resume/prepare";
import { enforceRateLimit } from "../../../lib/security/rate-limit";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!passwordMatches(request.headers.get("x-admin-secret") ?? "", process.env.ADMIN_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const limited = await enforceRateLimit(request, "pdfPrepare");
  if (limited) return limited;
  return previewResponse(async () => {
    const bytes = await readLimitedBody(request, 4096);
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new PreviewError("Provide a JSON object with a PDF path.", 400);
    }
    if (!input || typeof input !== "object" || !("path" in input) || typeof input.path !== "string") {
      throw new PreviewError("Provide a JSON object with a PDF path.", 400);
    }
    return prepareStoredResume(input.path);
  });
}
