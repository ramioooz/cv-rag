const allowedAdminPaths = new Set([
  "/admin/provider-settings",
  "/admin/rag-wizard",
  "/admin/public-profile-settings",
  "/admin/system-settings",
]);

const returnPathOrigin = "https://admin-return.invalid";

export function safeAdminReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) return "/admin/provider-settings";
  try {
    const target = new URL(value, returnPathOrigin);
    if (target.origin !== returnPathOrigin || !allowedAdminPaths.has(target.pathname)) {
      return "/admin/provider-settings";
    }
    return target.pathname;
  } catch {
    return "/admin/provider-settings";
  }
}
