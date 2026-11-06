import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { prepareUploadedResume, previewResponse } from "../../../../../lib/resume/prepare";

export const maxDuration = 60;

export function POST(request: NextRequest) {
  return requireAdmin(request) ?? previewResponse(() => prepareUploadedResume(request));
}
