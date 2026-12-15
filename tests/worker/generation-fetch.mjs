// Existing HTTP scenarios explicitly issue/rebind a real bounded anonymous cursor.
let cookie, current
let cursor = Promise.resolve()
export async function generationFetch(url, options = {}) {
  if (
    ["/api/generation/prepare", "/api/generation/operator/quality"].includes(
      new URL(url).pathname
    ) &&
    options.body
  ) {
    const input = JSON.parse(options.body)
    if (
      /^(synthetic-repeat|alice-excerpt|quality-(first|second|sample-\d+)|partial-(opening|next|jump|ending))$/.test(
        input.passageId
      )
    ) {
      cursor = cursor
        .catch(() => {})
        .then(async () => {
          if (current === input.passageId && cookie) return
          const response = await globalThis.fetch(
            new URL("/api/generation/session", url),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(cookie ? { Cookie: cookie } : {}),
              },
              body: JSON.stringify({ passageId: input.passageId }),
            }
          )
          if (!response.ok) throw new Error(`Session HTTP ${response.status}`)
          cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie
          current = input.passageId
        })
      await cursor
      options = { ...options, headers: { ...options.headers, Cookie: cookie } }
    }
  }
  return globalThis.fetch(url, options)
}
