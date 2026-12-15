import { authorizeOperator } from "./operator-auth.mjs"
import { ledger } from "./jobs.mjs"
import { boundedJson } from "./bounded-json.mjs"
import { generationContext } from "./safety-http.mjs"
import { launchGeneration } from "./launch-generation.mjs"

const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  })
export async function qualityHttp(request, env) {
  if (new URL(request.url).pathname !== "/api/generation/operator/quality")
    return
  if (!authorizeOperator(request, env))
    return json({ error: "Unauthorized" }, 401)
  if (request.method !== "POST")
    return json({ error: "Method not allowed" }, 405)
  try {
    const input = await boundedJson(request, 16384)
    const shared = ledger(env)
    if (input?.action === "prepare") {
      if (Object.keys(input).sort().join(",") !== "action,passageId,voice")
        return json({ error: "Invalid qualification preparation" }, 400)
      // Same reservation/admission path as readers; authentication is not a quota grant.
      const result = await shared.reserve(input.passageId, input.voice, {
        ...generationContext(request),
        qualification: true,
      })
      if (result.error) return json(result, result.status ?? 400)
      if (result.launch) await launchGeneration(env, result.launch, shared)
      return json((await shared.status(result.job.id)) ?? result.job, 202)
    }
    const result = await shared.qualityCommand(input)
    return json(result, result?.error ? result.status : 200)
  } catch {
    return json({ error: "Invalid quality command" }, 400)
  }
}
