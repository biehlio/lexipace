import { authorizeOperator } from "./operator-auth.mjs"
import { ledger } from "./jobs.mjs"
import { boundedJson } from "./bounded-json.mjs"
import { launchGeneration } from "./launch-generation.mjs"

const json = (value, status = 200, headers = {}) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  })
export const sessionCookie = "lexipace-generation"
export function generationContext(request) {
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${sessionCookie}=`))
    ?.slice(sessionCookie.length + 1)
  return { token, ip: request.headers.get("CF-Connecting-IP") ?? "unknown" }
}
export async function safetyHttp(request, env) {
  const path = new URL(request.url).pathname
  if (path === "/api/generation/operator") {
    if (!authorizeOperator(request, env))
      return json({ error: "Unauthorized" }, 401)
    if (request.method !== "POST")
      return json({ error: "Method not allowed" }, 405)
    try {
      const input = await boundedJson(request)
      const result = await ledger(env).operate(input)
      if (result.launch) await launchGeneration(env, result.launch, ledger(env))
      return json(result)
    } catch {
      return json({ error: "Operator command rejected; inspect status" }, 409)
    }
  }
  if (["/api/generation/session", "/api/generation/advance"].includes(path)) {
    if (request.method !== "POST")
      return json({ error: "Method not allowed" }, 405)
    if (
      request.headers.get("Origin") &&
      request.headers.get("Origin") !== new URL(request.url).origin
    )
      return json({ error: "Cross-origin request rejected" }, 403)
    // Production remains closed pending separately approved bot verification integration.
    if (
      !(await ledger(env).verifyAnonymous(
        request.headers.get("CF-Connecting-IP")
      ))
    )
      return json({ error: "Anonymous verification unavailable" }, 403)
    try {
      const input = await boundedJson(request, 256)
      if (Object.keys(input).join(",") !== "passageId")
        throw new Error("Invalid cursor")
      const context = generationContext(request)
      const session = await ledger(env).issueSession(
        input.passageId,
        context,
        path.endsWith("/advance")
      )
      const { token, ...body } = session
      return json(
        body,
        200,
        context.token === token
          ? {}
          : {
              "Set-Cookie": `${sessionCookie}=${token}; Path=/api/generation; HttpOnly; SameSite=Strict; Max-Age=86400${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`,
            }
      )
    } catch {
      return json({ error: "Current passage or issuance rejected" }, 429)
    }
  }
}
