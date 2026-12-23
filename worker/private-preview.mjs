// This entry does not import or call generation code.
import { isPrivateReviewPath } from "../lib/practice/private-review-path.ts"
import { reviewData } from "./private-review-data.mjs"

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
}
const cookieName = "__Host-lexipace-preview"
const lifetime = 48 * 60 * 60
const exchangePath = "/preview-access"
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"])
const epoch = () => Math.floor(Date.now() / 1000)

function accessDeadline(url, env, local) {
  if (url.username || url.password) return
  if (local) {
    if (
      loopback.has(url.hostname) &&
      env.PRIVATE_REVIEW_HOST === undefined &&
      env.PRIVATE_REVIEW_EXPIRES_AT === undefined
    )
      return Infinity
    return
  }
  const host = env.PRIVATE_REVIEW_HOST
  if (
    typeof host !== "string" ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/.test(
      host
    ) ||
    loopback.has(url.hostname) ||
    url.origin !== `https://${host}`
  )
    return
  const expiry = env.PRIVATE_REVIEW_EXPIRES_AT
  if (
    typeof expiry !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(expiry)
  )
    return
  const deadline = Date.parse(expiry)
  if (!Number.isFinite(deadline)) return
  const canonical = new Date(deadline).toISOString()
  if (expiry === canonical || expiry === canonical.replace(".000Z", "Z"))
    return deadline
}

function bytes(hex) {
  return Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16))
}

async function hmacKey(secret, usage) {
  if (typeof secret !== "string" || !/^[a-f0-9]{64}$/.test(secret)) return
  return crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  )
}

function message(kind, origin, issued, expires) {
  return new TextEncoder().encode(
    `lexipace-private-preview:${kind}:v1:${origin}:${issued}:${expires}`
  )
}

async function verify(token, kind, origin, secret) {
  const match = /^(\d{10})\.(\d{10})\.([a-f0-9]{64})$/.exec(token ?? "")
  if (!match) return
  const [, issued, expires, signature] = match
  const now = epoch()
  if (
    Number(issued) > now ||
    Number(expires) <= now ||
    expires - issued > lifetime
  )
    return
  const key = await hmacKey(secret, "verify")
  if (
    key &&
    (await crypto.subtle.verify(
      "HMAC",
      key,
      bytes(signature),
      message(kind, origin, issued, expires)
    ))
  )
    return { issued, expires }
}

function requestCookie(request) {
  const cookies = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((value) => value.trim())
    .filter((value) => value.startsWith(`${cookieName}=`))
  if (cookies.length === 1) return cookies[0].slice(cookieName.length + 1)
}

function unauthorized() {
  return new Response("Unauthorized", { status: 401, headers: privateHeaders })
}

async function exchange(request, url, secret, deadline) {
  const tickets = url.searchParams.getAll("ticket")
  if (request.method !== "GET" || tickets.length !== 1) return unauthorized()
  const grant = await verify(tickets[0], "link", url.origin, secret)
  if (!grant) return unauthorized()
  const { issued } = grant
  const expires = String(
    Math.min(Number(grant.expires), Math.floor(deadline / 1000))
  )
  if (Number(expires) <= epoch()) return unauthorized()
  const key = await hmacKey(secret, "sign")
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    message("cookie", url.origin, issued, expires)
  )
  const hex = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
  const age = expires - epoch()
  if (age <= 0) return unauthorized()
  return new Response(null, {
    status: 303,
    headers: {
      ...privateHeaders,
      Location: "/",
      // Lax permits a top-level navigation from an external link to finish
      // the redirect. The cookie is never readable by script or scoped wider.
      "Set-Cookie": `${cookieName}=${issued}.${expires}.${hex}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`,
    },
  })
}

const pages = new Set(["/", "/practice", "/practice/settings"])

export function privatePreview(app, { loopbackOnly = false } = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      const deadline = accessDeadline(url, env, loopbackOnly)
      if (!(deadline > Date.now())) return unauthorized()
      const secret = env.PRIVATE_REVIEW_SECRET
      const { pathname } = url
      if (pathname === exchangePath)
        return exchange(request, url, secret, deadline)
      const session = await verify(
        requestCookie(request),
        "cookie",
        url.origin,
        secret
      )
      if (url.searchParams.has("ticket") || !session) return unauthorized()
      const activeUntil = Math.min(deadline, Number(session.expires) * 1000)
      if (activeUntil <= Date.now()) return unauthorized()
      if (
        pathname === "/api/generation" ||
        pathname.startsWith("/api/generation/")
      )
        return Response.json(
          { error: "Generation is locked in the private preview" },
          { status: 423, headers: privateHeaders }
        )
      let response
      if (pathname.startsWith("/_next/static/") || pathname === "/favicon.ico")
        response = await env.ASSETS.fetch(request)
      else if (pages.has(pathname))
        response = await app.fetch(request, env, ctx)
      else if (isPrivateReviewPath(pathname))
        response = await reviewData(request, url, env)
      else return new Response(null, { status: 404, headers: privateHeaders })
      if (activeUntil <= Date.now()) {
        await response.body?.cancel()
        return unauthorized()
      }
      const result = new Response(response.body, response)
      for (const [name, value] of Object.entries(privateHeaders))
        result.headers.set(name, value)
      result.headers.delete("CDN-Cache-Control")
      result.headers.delete("Cloudflare-CDN-Cache-Control")
      return result
    },
  }
}
