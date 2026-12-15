import { approved, ledger } from "./jobs.mjs"
import { bounds, hash } from "./content.mjs"
import { safetyHttp, generationContext } from "./safety-http.mjs"
import { boundedJson, RequestBodyError } from "./bounded-json.mjs"
import { launchGeneration } from "./launch-generation.mjs"

export function json(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  })
}
export async function generationHttp(request, env, catalog) {
  const path = new URL(request.url).pathname
  if (!path.startsWith("/api/generation/")) return
  try {
    const safety = await safetyHttp(request, env)
    if (safety) return safety
    if (path === "/api/generation/prepare" && request.method === "POST") {
      let input
      try {
        input = await boundedJson(request, 256)
      } catch (error) {
        if (error instanceof RequestBodyError)
          return json({ error: error.message }, 400)
        throw error
      }
      if (
        !input ||
        Array.isArray(input) ||
        !["passageId,voice", "passageId,purpose,voice"].includes(
          Object.keys(input).sort().join(",")
        ) ||
        (input.purpose !== undefined && input.purpose !== "lookahead") ||
        !approved(catalog, input.passageId, input.voice)
      )
        return json({ error: "Unapproved passage or voice" }, 400)
      const shared = ledger(env)
      const result = await shared.reserve(input.passageId, input.voice, {
        ...generationContext(request),
        purpose: input.purpose,
      })
      if (result.error)
        return json({ error: result.error }, result.status ?? 400)
      if (result.launch) {
        await launchGeneration(env, result.launch, shared)
      }
      const status = (await shared.status(result.job.id)) ?? result.job
      return json(status, status.state === "ready" ? 200 : 202)
    }
    if (request.method !== "GET")
      return json({ error: "Method not allowed" }, 405)
    const job = path.match(/^\/api\/generation\/jobs\/([a-f0-9]{64})$/)
    if (job) {
      const status = await ledger(env).status(job[1])
      return status ? json(status) : json({ error: "Unknown job" }, 404)
    }
    const asset = path.match(/^\/api\/generation\/assets\/([a-f0-9]{64})$/)
    if (asset) {
      const body = await ledger(env).delivery(asset[1])
      return body
        ? new Response(body, {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store",
            },
          })
        : json({ error: "No ready audio" }, 404)
    }
    const bankId = path.match(/^\/api\/generation\/banks\/([\w.-]+)$/)?.[1]
    const bank = catalog.banks.find(
      (b) =>
        b.id === bankId &&
        b.qualified &&
        !b.held &&
        catalog.publicApprovals.banks.includes(b.id) &&
        catalog.profileApprovals.includes(b.profileId)
    )
    if (bank) {
      const stored = await env.GENERATION_AUDIO.get(`banks/${bank.id}.json`)
      if (stored && stored.size < bounds.clipBytes * 12) {
        const body = await stored.text()
        if ((await hash(body)) === bank.sha256)
          return new Response(body, {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store",
            },
          })
      }
    }
    return json({ error: "No ready asset" }, 404)
  } catch {
    return json({ error: "Generation unavailable" }, 400)
  }
}
