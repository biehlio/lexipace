import { isPrivateReviewPath } from "./private-review-path.ts"

export function fetchHostedAsset(
  url: string,
  signal?: AbortSignal,
  privatePreview = false
) {
  if (privatePreview) {
    const asset = new URL(url)
    if (
      asset.origin !== globalThis.location?.origin ||
      !isPrivateReviewPath(asset.pathname) ||
      asset.username ||
      asset.password ||
      asset.search ||
      asset.hash ||
      /[?#]$/.test(asset.href)
    )
      throw new Error("Invalid private review URL.")
  }
  const timeout = AbortSignal.timeout(30_000)
  return fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(privatePreview
      ? { credentials: "same-origin", mode: "same-origin", redirect: "error" }
      : { credentials: "omit" }),
  })
}
