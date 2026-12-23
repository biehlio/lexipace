import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "node:test"
import { privatePreview } from "../worker/private-preview.mjs"
import {
  assetNamespace,
  bankPath,
  credential,
  epoch,
  indexKey,
  manifestPath,
  packPath,
  privateEdition,
  reviewFixture,
  storagePrefix,
} from "./fixtures/private-preview.mjs"

const origin = "https://reader.invalid"
const secret = randomBytes(32).toString("hex")
function harness(fixture = reviewFixture()) {
  const worker = privatePreview({ fetch: () => new Response("Reader") })
  const env = {
    PRIVATE_REVIEW_SECRET: secret,
    PRIVATE_REVIEW_HOST: new URL(origin).hostname,
    PRIVATE_REVIEW_EXPIRES_AT: new Date(Date.now() + 120_000).toISOString(),
    PRIVATE_REVIEW_AUDIO: fixture.bucket,
    ASSETS: { fetch: () => new Response("Asset") },
    ...fixture.vars,
  }
  const cookie = `__Host-lexipace-preview=${credential("cookie", origin, secret)}`
  function send(
    path,
    { method = "GET", url = origin, authenticated = true, vars, headers } = {}
  ) {
    return worker.fetch(
      new Request(url + path, {
        method,
        headers: { ...(authenticated && { Cookie: cookie }), ...headers },
      }),
      { ...env, ...vars }
    )
  }
  return { send, fixture }
}

test("a signed visitor gets the pinned partial edition and only its real root-relative narration routes", async () => {
  const { send, fixture } = harness()
  const token = credential("link", origin, secret)
  const exchange = await send(`/preview-access?ticket=${token}`, {
    authenticated: false,
  })
  assert.equal(exchange.status, 303)
  const pair = exchange.headers.get("set-cookie").split(";")[0]
  const response = await send(manifestPath, {
    authenticated: false,
    headers: { Cookie: pair },
  })
  assert.equal(response.status, 200)
  const edition = await response.json()
  assert.equal(edition.voices[0].cueBankUrl, bankPath("af_bella"))
  assert.equal(
    edition.chapters[0].passages[0].audio.af_bella,
    packPath("af_bella", "go")
  )
  assert.deepEqual(edition.chapters[1].passages[1].audio, {})
  assert.equal(edition.chapters[1].passages[1].preparation, undefined)
  const bank = await send(bankPath("af_bella"))
  assert.equal(bank.status, 200)
  assert.equal((await bank.json()).voice, "af_bella")
  const pack = await send(packPath("af_bella", "go"))
  assert.equal(pack.status, 200)
  assert.equal((await pack.json()).target, "Go now.")
  const head = await send(packPath("af_bella", "go"), { method: "HEAD" })
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  assert.equal(pack.headers.get("cache-control"), "private, no-store")
  for (const path of [
    `${assetNamespace}index.json`,
    `/${indexKey}`,
    `${assetNamespace}missing.json`,
    packPath("af_bella", "unprepared"),
    `${packPath("af_bella", "go")}?query=1`,
    packPath("af_bella", "go").replace("narration", "%6earration"),
    `/private-review/${packPath("af_bella", "go").split("/").at(-1)}`,
  ])
    assert.equal((await send(path)).status, 404)
  assert.equal(
    (await send(packPath("af_bella", "go"), { method: "POST" })).status,
    405
  )
  assert.equal(
    (await send("/api/generation/prepare", { method: "POST" })).status,
    423
  )
  assert.ok(!fixture.reads.some((key) => /missing|unprepared/.test(key)))
})

test("eight pinned packs must cover exactly two passages, with all four voices on each", async (t) => {
  for (const [distribution, moves] of [
    ["4/3/1", [["rest", "bm_george"]]],
    ["3/3/2", [["rest", "bm_george"], ["go", "af_bella"]]],
  ]) {
    await t.test(distribution, async () => {
      const edition = structuredClone(privateEdition)
      const passages = edition.chapters.flatMap(({ passages }) => passages)
      const unprepared = passages.find(({ id }) => id === "unprepared")
      for (const [id, voice] of moves) {
        delete passages.find((passage) => passage.id === id).audio[voice]
        unprepared.audio[voice] = packPath(voice, unprepared.id)
      }
      assert.equal(
        passages.map(({ audio }) => Object.keys(audio).length).join("/"),
        distribution
      )
      const { send } = harness(reviewFixture({ edition }))
      for (const path of [
        manifestPath,
        packPath("bm_george", unprepared.id),
        bankPath("af_bella"),
      ]) {
        const response = await send(path)
        assert.equal(response.status, 503, path)
        assert.equal(await response.text(), "")
      }
    })
  }
})

test("a bad window or origin denies even a current link or cookie before assets or R2", async () => {
  const { send, fixture } = harness()
  const token = credential("link", origin, secret, epoch(), epoch() + 600)
  const clock = Date.now()
  for (const path of [
    "/",
    "/_next/static/chunk.js",
    manifestPath,
    bankPath("af_bella"),
    `/preview-access?ticket=${token}`,
  ]) {
    for (const expiry of [
      undefined,
      "not-an-instant",
      new Date(clock - 1).toISOString(),
    ]) {
      assert.equal(
        (await send(path, { vars: { PRIVATE_REVIEW_EXPIRES_AT: expiry } }))
          .status,
        401
      )
    }
    for (const url of [
      "http://reader.invalid",
      "https://sub.reader.invalid",
      "https://reader.invalid:8443",
      "https://reader.invalid.",
      "https://localhost",
    ]) {
      assert.equal(
        (
          await send(path, {
            url,
            headers: { "X-Forwarded-Host": new URL(origin).host },
          })
        ).status,
        401
      )
    }
  }
  assert.deepEqual(fixture.reads, [])
  const response = await send(`/preview-access?ticket=${token}`, {
    vars: { PRIVATE_REVIEW_EXPIRES_AT: new Date(clock + 5_000).toISOString() },
  })
  assert.equal(response.status, 303)
  assert.match(response.headers.get("set-cookie"), /Max-Age=[1-5]$/)
})

test("the index must verify first and corrupted raw bytes never leave storage, including on HEAD", async () => {
  const { send, fixture } = harness()
  const route = bankPath("af_bella")
  const key = storagePrefix + route.split("/").at(-1)
  const index = fixture.bodies.get(indexKey)
  fixture.bodies.set(indexKey, index + " ")
  assert.equal((await send(route)).status, 503)
  assert.deepEqual(fixture.reads, [indexKey])
  fixture.bodies.set(indexKey, index)
  const editionKey = storagePrefix + "edition.json"
  const edition = fixture.bodies.get(editionKey)
  fixture.bodies.set(editionKey, edition + " ")
  assert.equal((await send(route)).status, 503)
  assert.ok(!fixture.reads.includes(key))
  fixture.bodies.set(editionKey, edition)
  fixture.bodies.set(key, fixture.bodies.get(key) + " ")
  for (const method of ["GET", "HEAD"]) {
    const response = await send(route, { method })
    assert.equal(response.status, 503)
    assert.equal(await response.text(), "")
  }
  fixture.bodies.delete(key)
  assert.equal((await send(route)).status, 503)
})

test("even pinned metadata cannot add generation, external aliases, duplicate references or unlisted objects", async () => {
  for (const editEdition of [
    (e) => {
      e.voices[0].cueBankUrl = "https://reader.invalid" + bankPath("af_bella")
    },
    (e) => {
      e.voices[0].cueBankUrl = assetNamespace + "unknown.json"
    },
    (e) => {
      e.voices[0].cueBankUrl = e.voices[1].cueBankUrl
    },
    (e) => {
      e.chapters[0].passages[0].preparation = {
        af_bella: "/api/generation/prepare",
      }
    },
  ]) {
    const { send, fixture } = harness(reviewFixture({ editEdition }))
    assert.equal((await send(manifestPath)).status, 503)
    assert.deepEqual(fixture.reads, [indexKey, storagePrefix + "edition.json"])
  }
  const { send, fixture } = harness(
    reviewFixture({
      editIndex: ({ files }) => {
        const name = bankPath("af_bella").split("/").at(-1)
        files["../outside.json"] = files[name]
        delete files[name]
      },
    })
  )
  assert.equal((await send(manifestPath)).status, 503)
  assert.deepEqual(fixture.reads, [indexKey])
})
