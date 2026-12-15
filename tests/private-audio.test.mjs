import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const audit = fileURLToPath(
  new URL("../scripts/check-private-audio.mjs", import.meta.url)
)

test("private recordings stay ignored; copied, embedded or tracked output fails the audit", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "lexipace-audit-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync("git", args, { cwd })
  const check = () =>
    spawnSync(process.execPath, [audit], { cwd, encoding: "utf8" })
  git("init", "--quiet")
  copyFileSync(
    new URL("../.gitignore", import.meta.url),
    join(cwd, ".gitignore")
  )
  mkdirSync(join(cwd, ".private-audio"))
  const pack = ".private-audio/book.lexipace-audio.json"
  writeFileSync(join(cwd, pack), "{}")
  // Synthetic browser fixtures are generated on demand, not published audio.
  // Their generator source and ordinary adapter assets must pass the audit.
  copyFileSync(
    new URL("./browser/synthetic-pack.mjs", import.meta.url),
    join(cwd, "synthetic-pack.mjs")
  )
  git("add", "synthetic-pack.mjs")
  for (const folder of [
    ".open-next/assets/_next/static",
    ".open-next/server-functions/default",
  ]) {
    mkdirSync(join(cwd, folder), { recursive: true })
    writeFileSync(
      join(cwd, folder, "clean.js"),
      "export const fixture = 'synthetic';"
    )
  }
  assert.equal(check().status, 0)
  git("add", "-f", pack)
  assert.match(check().stderr, /book\.lexipace-audio\.json/)
  git("rm", "--cached", pack)

  const wave = Buffer.from("RIFF0000WAVEfmt ")
  const staged = "sample.bin"
  writeFileSync(join(cwd, staged), wave)
  git("add", staged)
  rmSync(join(cwd, staged))
  const stagedResult = check()
  assert.notEqual(
    stagedResult.status,
    0,
    "inspect the blob even after the working copy is removed"
  )
  assert.match(
    stagedResult.stderr,
    /Private WAV or embedded recording in tracked or public files: sample\.bin/
  )
  git("rm", "--cached", staged)

  for (const [folder, name, content] of [
    ["public", "renamed.bin", wave],
    [".open-next/assets", "copied.bin", wave],
    [".open-next/assets", "book.lexipace-audio.json", "{}"],
    [".open-next/assets/.private-audio", "secret.json", "{}"],
    [
      ".open-next/server-functions/default",
      "handler.mjs",
      `const clip="${wave.toString("base64")}"`,
    ],
    [
      ".open-next/server-functions/default",
      "handler.mjs.map",
      JSON.stringify({ sourcesContent: [wave.toString("base64")] }),
    ],
    [
      ".next/static/chunks",
      "bundle.js",
      `var clip=${JSON.stringify(wave.toString("base64"))}`,
    ],
  ]) {
    mkdirSync(join(cwd, folder), { recursive: true })
    const path = join(cwd, folder, name)
    writeFileSync(path, content)
    const result = check()
    assert.notEqual(result.status, 0)
    assert.ok(result.stderr.includes(name))
    rmSync(path)
  }
})
