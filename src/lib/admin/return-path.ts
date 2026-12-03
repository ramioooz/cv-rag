const allowedAdminPaths = new Set([
  "/admin/provider-settings",
  "/admin/rag-wizard",
  "/admin/public-profile-settings",
  "/admin/system-settings",
]);

export function safeAdminReturnPath(value: unknown): string {
  return typeof value === "string" && allowedAdminPaths.has(value)
    ? value
    : "/admin/provider-settings";
}
