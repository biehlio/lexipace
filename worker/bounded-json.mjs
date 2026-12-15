export class RequestBodyError extends Error {}

export async function boundedJson(request, max = 2048) {
  if (!request.body) throw new RequestBodyError("Missing request")
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > max) {
        await reader.cancel()
        throw new RequestBodyError("Request too large")
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8"))
}
