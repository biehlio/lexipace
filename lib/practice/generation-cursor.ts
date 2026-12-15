import {
  beginGenerationSession,
  advanceGenerationSession,
} from "./generation-session"
import type { GenerationAuthorization } from "./shared-generation"

// Cookie-changing requests are serialized across mounted owners, not aborted:
// an obsolete response must settle before newer navigation establishes a cursor.
let pendingMutation: Promise<void> = Promise.resolve()

export class GenerationCursor {
  private epoch = 0

  detach() {
    this.epoch++
  }

  bind(passageId: string, advance = false): GenerationAuthorization {
    const epoch = ++this.epoch
    let admission: Promise<void> | undefined
    let failed = false
    let invalidated = false
    const authorize: GenerationAuthorization = () => {
      if (epoch !== this.epoch)
        return Promise.reject(new Error("Obsolete passage authorization."))
      if (invalidated)
        return Promise.reject(
          new Error("Preparation access expired. Retry to check again.")
        )
      if (!admission) {
        const request = pendingMutation
          .catch(() => {})
          .then(async () => {
            if (epoch !== this.epoch)
              throw new Error("Obsolete passage authorization.")
            await (advance ? advanceGenerationSession : beginGenerationSession)(
              passageId
            )
          })
        admission = request
        pendingMutation = request
        // Current narration and lookahead share a rejection, never a retry grant.
        void request.catch(() => {
          failed = true
        })
      }
      return admission
    }
    // Rejected/expired admission can be rebound only on a subsequent explicit
    // check/Retry, never by automatically repeating a generation request.
    authorize.invalidate = () => {
      invalidated = true
    }
    authorize.retry = () => {
      if (failed || invalidated) {
        admission = undefined
        advance = false
        failed = false
        invalidated = false
      }
    }
    return authorize
  }
}
