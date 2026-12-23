// The catalog determines which canonical paths exist; this only bounds the
// namespace shape accepted by the Worker and the credentialed browser fetch.
export function isPrivateReviewPath(path: string): boolean {
  return (
    /^\/[a-zA-Z0-9_][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.json$/.test(
      path
    ) &&
    !path.startsWith("/api/") &&
    !path.startsWith("/_next/") &&
    !path.endsWith("/index.json")
  )
}
