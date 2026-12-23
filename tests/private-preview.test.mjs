import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import {
  bankPath,
  credential,
  epoch,
  manifestPath,
} from "./fixtures/private-preview.mjs"
import { privatePreview } from "../worker/private-preview.mjs"

const origin = "https://localhost"
const host = "https://preview.invalid"
const secret = randomBytes(32).toString("hex")
const localEnv = { PRIVATE_REVIEW_SECRET: secret }
const liveEnv = {
  ...localEnv,
  PRIVATE_REVIEW_HOST: new URL(host).hostname,
  PRIVATE_REVIEW_EXPIRES_AT: new Date(
    Date.now() + 3 * 86_400_000
  ).toISOString(),
}
const noAccess = () => assert.fail("Unauthorized request reached a dependency")
const env = {
  PRIVATE_REVIEW_AUDIO: { get: noAccess },
  ASSETS: { fetch: noAccess },
}
const app = { fetch: noAccess }

function cookie(expires = epoch() + 60, key = secret) {
  return `__Host-lexipace-preview=${credential("cookie", origin, key, epoch(), expires)}`
}
function signedRequest(path, value = cookie(), method = "GET") {
  return new Request(origin + path, { method, headers: { Cookie: value } })
}

test("private preview denies pages, assets and data before routing", async () => {
  const worker = privatePreview(app, { loopbackOnly: true })
  for (const path of [
    "/",
    "/practice?book=alice",
    "/practice/settings?book=alice",
    "/favicon.ico",
    "/_next/static/chunks/app.js",
    manifestPath,
    bankPath("af_bella"),
    "/api/generation/prepare",
  ]) {
    for (const method of ["GET", "HEAD", "POST"]) {
      const response = await worker.fetch(
        new Request(origin + path, { method }),
        { ...env, ...localEnv }
      )
      assert.equal(response.status, 401, `${method} ${path}`)
      assert.match(response.headers.get("cache-control"), /no-store/)
    }
  }
})

test("the loopback reader requires a current HMAC cookie and cannot enable the deployment reader", async () => {
  const reader = {
    fetch: async () =>
      new Response("Reader", {
        headers: {
          "Cache-Control": "public, max-age=31536000",
          "CDN-Cache-Control": "public",
        },
      }),
  }
  const worker = privatePreview(reader, { loopbackOnly: true })
  const response = await worker.fetch(signedRequest("/"), localEnv)
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "Reader")
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  assert.equal(response.headers.get("cdn-cache-control"), null)
  const trusted = cookie()
  for (const value of [
    cookie(epoch() - 1),
    cookie(epoch() + 172801),
    cookie(undefined, randomBytes(32).toString("hex")),
    `${trusted.slice(0, -1)}z`,
    `${trusted}; ${trusted}`,
    trusted.replace("__Host-", ""),
  ])
    assert.equal(
      (await worker.fetch(signedRequest("/", value), localEnv)).status,
      401
    )
  assert.equal(
    (await privatePreview(reader).fetch(signedRequest("/"), localEnv)).status,
    401
  )
  assert.equal((await worker.fetch(signedRequest("/"), env)).status, 401)
  assert.equal((await worker.fetch(signedRequest("/"), liveEnv)).status, 401)
  assert.equal(
    (
      await worker.fetch(
        new Request(host, { headers: { Cookie: trusted } }),
        localEnv
      )
    ).status,
    401
  )
})

test("only a current link for the exact HTTPS origin exchanges for a host-only cookie", async () => {
  const worker = privatePreview(app)
  const now = epoch()
  const valid = credential("link", host, secret, now, now + 172800)
  function exchange(origin, token, options = liveEnv, method = "GET") {
    return worker.fetch(
      new Request(`${origin}/preview-access?ticket=${token}`, {
        method,
        headers: {
          "X-Forwarded-Host": "preview.invalid",
          "X-Forwarded-Proto": "https",
        },
      }),
      options
    )
  }
  for (const invalidOrigin of [
    "http://preview.invalid",
    "https://sub.preview.invalid",
    "https://preview.invalid:8443",
    origin,
    "https://preview.invalid.",
  ]) {
    const token = credential("link", invalidOrigin, secret)
    assert.equal((await exchange(invalidOrigin, token)).status, 401)
  }
  assert.equal((await exchange(host, valid, localEnv)).status, 401)
  const local = privatePreview(app, { loopbackOnly: true })
  assert.equal(
    (
      await local.fetch(
        new Request(`${host}/preview-access?ticket=${valid}`),
        liveEnv
      )
    ).status,
    401
  )
  assert.equal(
    (
      await exchange(host, valid, {
        ...liveEnv,
        PRIVATE_REVIEW_HOST: "*.invalid",
      })
    ).status,
    401
  )
  assert.equal((await exchange(host, valid, liveEnv, "POST")).status, 401)
  for (const invalid of [
    credential("link", host, secret, now - 60, now),
    credential("link", host, secret, now - 60, now + 172741),
    credential("link", host, secret, now, now + 172801),
    credential("link", host, secret, now + 60, now + 120),
    credential("link", "https://other.invalid", secret),
    credential("cookie", host, secret),
    `${valid.slice(0, -1)}z`,
    `${valid}&ticket=${valid}`,
    "",
  ]) {
    const denied = await exchange(host, invalid)
    assert.equal(denied.status, 401)
    assert.equal(denied.headers.get("set-cookie"), null)
  }
  const response = await exchange(host, `${valid}&next=https://other.invalid/`)
  assert.equal(response.status, 303)
  assert.equal(response.headers.get("location"), "/")
  assert.equal(response.headers.get("referrer-policy"), "no-referrer")
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  const [pair, ...attributes] = response.headers.get("set-cookie").split("; ")
  assert.equal(
    pair,
    `__Host-lexipace-preview=${credential("cookie", host, secret, now, now + 172800)}`
  )
  assert.deepEqual(attributes.slice(0, -1), [
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Lax",
  ])
  assert.match(attributes.at(-1), /^Max-Age=172[0-9]+$/)

  const reader = privatePreview({ fetch: () => new Response("Reader") })
  const get = (origin, options, value = pair) =>
    reader.fetch(new Request(origin, { headers: { Cookie: value } }), options)
  assert.equal((await get(host, liveEnv)).status, 200)
  assert.equal(
    (await get(host, liveEnv, `__Host-lexipace-preview=${valid}`)).status,
    401
  )
  assert.equal(
    (
      await get("https://other.invalid", {
        ...liveEnv,
        PRIVATE_REVIEW_HOST: "other.invalid",
      })
    ).status,
    401
  )
})

test("authenticated generation endpoints are locked without consulting storage", async () => {
  const worker = privatePreview(app, { loopbackOnly: true })
  for (const path of [
    "/api/generation",
    "/api/generation/prepare",
    "/api/generation/jobs/example",
    "/api/generation/assets/example",
  ]) {
    const response = await worker.fetch(signedRequest(path, cookie(), "POST"), {
      ...env,
      ...localEnv,
    })
    assert.equal(response.status, 423)
    assert.match(response.headers.get("cache-control"), /no-store/)
  }
  assert.equal(
    (await worker.fetch(signedRequest("/arbitrary"), localEnv)).status,
    404
  )
})

async function config(filename) {
  return JSON.parse(
    await readFile(new URL(`../${filename}`, import.meta.url), "utf8")
  )
}

test("only the gated release config enables workers.dev, with no version previews or routes", async () => {
  const local = await config("wrangler.private-preview.json")
  const deploy = await config("wrangler.json")
  assert.equal(local.dev.ip, "127.0.0.1")
  assert.equal(local.main, "worker/private-preview-local-entry.mjs")
  assert.equal(deploy.dev, undefined)
  assert.equal(deploy.main, "worker/private-preview-entry.mjs")
  assert.equal(local.workers_dev, false)
  for (const entry of [local, deploy]) {
    assert.equal(entry.assets.run_worker_first, true)
    assert.equal(entry.preview_urls, false)
    assert.equal(entry.route, undefined)
    assert.equal(entry.routes, undefined)
  }
  assert.equal(deploy.workers_dev, true)
})

test("the local and release configs keep runtime bindings separate", async () => {
  const local = await config("wrangler.private-preview.json")
  const deploy = await config("wrangler.json")
  assert.equal(deploy.name, "lexipace")
  assert.equal(deploy.keep_vars, true)
  assert.deepEqual(deploy.secrets, { required: ["PRIVATE_REVIEW_SECRET"] })
  for (const entry of [local, deploy]) {
    assert.equal(entry.r2_buckets.length, 1)
    assert.equal(entry.r2_buckets[0].binding, "PRIVATE_REVIEW_AUDIO")
    assert.equal(entry.r2_buckets[0].remote, false)
    for (const field of [
      "account_id",
      "services",
      "unsafe",
      "env",
      "build",
      "durable_objects",
      "workflows",
    ])
      assert.equal(entry[field], undefined)
    assert.equal(entry.vars.PRIVATE_REVIEW_SECRET, undefined)
  }
  assert.notEqual(local.name, deploy.name)
  assert.notEqual(
    local.r2_buckets[0].bucket_name,
    deploy.r2_buckets[0].bucket_name
  )
  assert.deepEqual(local.vars, {
    LEXIPACE_PRIVATE_PREVIEW: "local-reconstruction",
  })
  assert.deepEqual(deploy.vars, local.vars)
})
