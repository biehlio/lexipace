export function authorizeOperator(request, env) {
  const token = env.GENERATION_OPERATOR_TOKEN
  return (
    typeof token === "string" &&
    token.length >= 24 &&
    request.headers.get("Authorization") === `Bearer ${token}`
  )
}
