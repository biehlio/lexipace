import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer } from "node:http"
import { once } from "node:events"
import { loadHostedEdition } from "../lib/practice/hosted-edition.ts"

import edition from "./fixtures/hosted-edition.json" with { type: "json" }

test("hosted edition loads ordered chapter passages and resolves relative audio URLs", async () => {
  const server = createServer((_req, res) =>
    res.end(JSON.stringify(edition))
  ).listen(0, "127.0.0.1")
  await once(server, "listening")
  try {
    const url = `http://127.0.0.1:${server.address().port}/preview/edition.json`
    const loaded = await loadHostedEdition(url)
    assert.equal(loaded.id, "synthetic-preview")
    assert.equal(
      loaded.chapters[0].passages[0].audioUrl,
      `http://127.0.0.1:${server.address().port}/preview/audio/go.json`
    )
    assert.deepEqual(
      loaded.chapters.map((c) => c.id),
      ["opening", "verse", "ending"]
    )
    assert.equal(
      loaded.chapters[1].passages[0].text,
      "Stars shine.\n\nWinds sing."
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test("hosted edition rejects ambiguous IDs, empty structure, unsafe URLs and non-normalized targets", async () => {
  let body
  const server = createServer((_req, res) =>
    res.end(JSON.stringify(body))
  ).listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/edition.json`
  const invalid = [
    (e) => {
      e.version = 2
    },
    (e) => {
      e.id = ""
    },
    (e) => {
      e.author = null
    },
    (e) => {
      e.sourceLabel = ""
    },
    (e) => {
      e.chapters = []
    },
    (e) => {
      e.chapters[0].passages = []
    },
    (e) => {
      e.chapters[1].id = "opening"
    },
    (e) => {
      e.chapters[1].passages[0].id = "go"
    },
    (e) => {
      e.chapters[0].passages[0].text = ""
    },
    (e) => {
      e.chapters[0].passages[0].text = "Curly ‘quote’."
    },
    (e) => {
      e.chapters[0].passages[0].text = " Leading space."
    },
    (e) => {
      e.chapters[0].passages[0].text = "Hi\r\nthere."
    },
    (e) => {
      e.chapters[0].passages[0].audioUrl = "javascript:alert(1)"
    },
    (e) => {
      e.chapters[0].passages[0].audioUrl = "http://[bad"
    },
    (e) => {
      e.chapters[0].passages[0].audioUrl = "https://user:secret@example.org/a"
    },
    (e) => {
      e.source = "data:text/html,unsafe"
    },
  ]
  try {
    for (const change of invalid) {
      body = structuredClone(edition)
      change(body)
      await assert.rejects(
        loadHostedEdition(url),
        /Invalid hosted edition/,
        change.toString()
      )
    }
    await assert.rejects(
      loadHostedEdition("file:///tmp/edition.json"),
      /Invalid hosted edition/
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test("hosted edition reports transport/JSON failures and honors cancellation", async () => {
  let mode = "http",
    arrived
  const requested = new Promise((resolve) => {
    arrived = resolve
  })
  const server = createServer((_req, res) => {
    if (mode === "http") res.writeHead(503).end()
    if (mode === "json") res.end("not JSON")
    if (mode === "held") arrived()
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/edition.json`
  try {
    await assert.rejects(
      loadHostedEdition(url),
      /Book unavailable \(HTTP 503\)/
    )
    mode = "json"
    await assert.rejects(loadHostedEdition(url), SyntaxError)
    mode = "held"
    const controller = new AbortController()
    const loading = loadHostedEdition(url, controller.signal)
    const rejected = assert.rejects(loading, { name: "AbortError" })
    await requested
    controller.abort()
    await rejected
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
