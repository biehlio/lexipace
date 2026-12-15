// Server-only binding. Never accept query credentials or expose the configured token.
export function authorizeOperator(request, env) {
  const token = env.GENERATION_OPERATOR_TOKEN
  if (typeof token !== "string" || token.length < 24) return false
  const supplied = request.headers.get("Authorization")
  if (!supplied || supplied.length !== token.length + 7) return false
  const expected = `Bearer ${token}`
  let difference = 0
  for (let i = 0; i < expected.length; i++)
    difference |= expected.charCodeAt(i) ^ supplied.charCodeAt(i)
  return difference === 0
}
