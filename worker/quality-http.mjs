import { authorizeOperator } from "./operator-auth.mjs"
import { ledger } from "./jobs.mjs"

const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  })
async function readCommand(request) {
  if (!request.body) throw new Error("Missing command")
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 16384) {
        await reader.cancel()
        throw new Error("Command exceeds 16384 bytes")
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8"))
}
export async function qualityHttp(request, env) {
  if (new URL(request.url).pathname !== "/api/generation/operator/quality")
    return
  if (!authorizeOperator(request, env))
    return json({ error: "Unauthorized" }, 401)
  if (request.method !== "POST")
    return json({ error: "Method not allowed" }, 405)
  try {
    const input = await readCommand(request)
    const shared = ledger(env)
    if (input?.action === "prepare") {
      if (Object.keys(input).sort().join(",") !== "action,passageId,voice")
        return json({ error: "Invalid qualification preparation" }, 400)
      // Same reservation/admission path as readers; authentication is not a quota grant.
      const result = await shared.reserve(input.passageId, input.voice, {
        qualification: true,
      })
      if (result.error) return json(result, 400)
      if (result.launch) {
        try {
          await env.PASSAGE_GENERATION.create({
            id: result.job.id,
            params: { id: result.job.id },
          })
        } catch {
          await shared.fail(
            result.job.id,
            "Workflow launch outcome requires reconciliation"
          )
        }
      }
      return json((await shared.status(result.job.id)) ?? result.job, 202)
    }
    const result = await shared.qualityCommand(input)
    return json(result, result?.error ? result.status : 200)
  } catch {
    return json({ error: "Invalid quality command" }, 400)
  }
}
