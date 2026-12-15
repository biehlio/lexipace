import { readFileSync } from "node:fs"
import ts from "typescript"

export function readWorkerConfig(path) {
  const parsed = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"))
  if (parsed.error) throw new Error(`Invalid Worker configuration: ${path}`)
  return parsed.config
}
