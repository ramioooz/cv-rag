import type { NextRequest } from "next/server";
import { requireAdmin } from "./access";
import { getProviderSetupReadiness } from "./provider-readiness";

export async function getWizardReadinessDenial(): Promise<Response | undefined> {
  if ((await getProviderSetupReadiness()).ready) return undefined;

  return Response.json(
    { error: "Complete and test both provider settings before using the RAG Wizard." },
    { status: 409, headers: { "Cache-Control": "no-store" } },
  );
}

export async function requireAdminWizardRequestAccess(request: NextRequest): Promise<Response | undefined> {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return getWizardReadinessDenial();
}
