export const defaultAdminPath = "/admin/rag-wizard";

const allowedAdminPaths = new Set([
  "/admin/provider-settings",
  defaultAdminPath,
  "/admin/public-profile-settings",
  "/admin/system-settings",
]);

export function safeAdminReturnPath(value: unknown): string {
  return typeof value === "string" && allowedAdminPaths.has(value)
    ? value
    : defaultAdminPath;
}
