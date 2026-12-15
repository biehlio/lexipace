import { readFileSync, readdirSync, existsSync } from "node:fs"
import { resolve, join } from "node:path"
import ts from "typescript"

const root = resolve(process.argv[2] ?? ".")
const configPath = join(root, "wrangler.jsonc")
const parsed = ts.parseConfigFileTextToJson(
  configPath,
  readFileSync(configPath, "utf8")
)
if (
  parsed.error ||
  parsed.config.main !== "worker/entry.mjs" ||
  parsed.config.vars?.LOCAL_GENERATION_FIXTURES !== undefined
)
  throw new Error(
    "Release must use the closed production entry, never fixture configuration/grants"
  )
const forbidden =
  /synthetic-shared-generation-v1|deterministic-tone-not-speech|Synthetic shared preparation|LOCAL_GENERATION_FIXTURES|tests\/fixtures\/generation-worker/
function inspect(dir) {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) inspect(path)
    else if (forbidden.test(readFileSync(path, "utf8")))
      throw new Error(
        `Generation fixture or synthetic approval in release input/output: ${path}`
      )
  }
}
for (const dir of ["worker", "public", ".open-next"]) inspect(join(root, dir))
console.log(
  "Generation release entry is closed; no synthetic fixture grants in production inputs/output."
)
