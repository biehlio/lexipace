import app from "../.open-next/worker.js"
import { closedCatalog } from "./jobs.mjs"
import { generationHttp } from "./http.mjs"
export { GenerationLedger, PassageGeneration } from "./jobs.mjs"

const worker = {
  async fetch(request, env, ctx) {
    return (
      (await generationHttp(request, env, closedCatalog)) ??
      app.fetch(request, env, ctx)
    )
  },
}
export default worker
