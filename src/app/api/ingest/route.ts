import { passwordMatches } from "../../../lib/admin/session";
import { prepareStoredResume, PreviewError, previewResponse, readLimitedBody } from "../../../lib/resume/prepare";

export const maxDuration = 60;

export function POST(request: Request) {
  return previewResponse(async () => {
    if (!passwordMatches(request.headers.get("x-admin-secret") ?? "", process.env.ADMIN_SECRET ?? "")) {
      throw new PreviewError("Unauthorized", 401);
    }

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
