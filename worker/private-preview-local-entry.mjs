import app from "../.open-next/worker.js"
import { privatePreview } from "./private-preview.mjs"

export default privatePreview(app, { loopbackOnly: true })
