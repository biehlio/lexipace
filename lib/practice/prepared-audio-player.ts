import { validateAudioPack } from "./prepared-audio-pack"
import { loadPassageAudio, loadCueBank } from "./hosted-passage"
import { hostedCues, type AudioIdentity, type VoiceProfile } from "./voice"
import { cueKey } from "./readback"
import type { PracticeAudio } from "./practice-session"
import {
  preparePassage,
  type PassagePreparation,
  type AudioLoadState,
  type GenerationAuthorization,
} from "./shared-generation"

export class PreparedAudioPlayer implements PracticeAudio {
  private context?: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private source?: AudioBufferSourceNode
  private startedAt = 0
  private startOffset = 0
  private load?: AbortController
  private loadVersion = 0
  private prepared?: Promise<Record<string, string>>
  private loadState?: AudioLoadState
  private observer?: (state: AudioLoadState) => void
  private preparationFailed = false

  // A validated lookahead transfers its bytes, not its previous cursor grant.
  claimCurrentPassage(authorize: GenerationAuthorization) {
    if ("preparation" in this.pack && this.pack.preparation)
      this.pack.preparation = {
        ...this.pack.preparation,
        authorize,
        purpose: undefined,
      }
  }

  retryPreparation() {
    if (this.preparationFailed && "preparation" in this.pack)
      this.pack.preparation?.authorize?.retry?.()
    this.preparationFailed = false
  }

  observeLoad(observer: (state: AudioLoadState) => void) {
    this.observer = observer
    if (this.loadState) observer(this.loadState)
  }

  private report = (state: AudioLoadState) => {
    this.loadState = state
    this.observer?.(state)
  }

  // Preload only one passage's validated encoded clips, without activating or
  // decoding audio. The navigation owner may transfer this player or dispose it.
  preload() {
    if ("text" in this.pack) return
    if (!this.prepared) {
      this.load = new AbortController()
      const signal = this.load.signal
      const version = ++this.loadVersion
      const report = (state: AudioLoadState) => {
        if (version === this.loadVersion && !signal.aborted) this.report(state)
      }
      const pending =
        "clips" in this.pack
          ? this.pack.clips()
          : Promise.all([
              this.pack.bank?.(),
              (this.pack.preparation
                ? preparePassage(this.pack.preparation, signal, report)
                : Promise.resolve(this.pack.url!)
              ).then((url) => {
                signal.throwIfAborted()
                report({ stage: "fetching" })
                return loadPassageAudio(
                  url,
                  this.target,
                  signal,
                  "identity" in this.pack ? this.pack.identity : undefined
                )
              }),
            ]).then(([, clips]) => clips)
      this.prepared = pending
      void pending.catch(() => {
        if (this.prepared === pending) {
          this.preparationFailed = true
          this.prepared = undefined
        }
      })
    }
    return this.prepared
  }

  position() {
    if (!this.context || !this.source?.buffer) return 0
    const elapsed =
      (this.context.currentTime - this.startedAt) *
      this.source.playbackRate.value
    return Math.min(this.source.buffer.duration, this.startOffset + elapsed)
  }

  cueKeys() {
    return "clips" in this.pack ? hostedCues.map(cueKey) : []
  }

  supportsReadback() {
    return this.buffers.has("sentence:0")
  }

  constructor(
    private pack:
      | File
      | {
          url?: string
          preparation?: PassagePreparation
          identity?: AudioIdentity
          bank?: () => Promise<Record<string, string>>
        }
      | { clips: () => Promise<Record<string, string>> },
    private target: string
  ) {}

  async activate(onFailure: (error: Error) => void) {
    // Keep decoded audio across mute and restart. A superseded decode must
    // never publish its buffers into a later activation of this player.
    if (!this.buffers.size && this.context) {
      const observer = this.observer
      this.dispose()
      this.observer = observer
    }
    const context = this.context ?? new AudioContext()
    this.context = context
    context.onstatechange = null
    await context.resume()
    if (context !== this.context) return
    if (context.state !== "running") throw new Error("Audio could not start.")
    context.onstatechange = () => {
      if (context === this.context && context.state !== "running") {
        onFailure(new Error("The audio output was interrupted."))
      }
    }
    if (this.buffers.size) return
    const buffers = new Map<string, AudioBuffer>()
    const clips =
      "text" in this.pack
        ? validateAudioPack(JSON.parse(await this.pack.text()), this.target)
        : (await this.preload())!
    if (context !== this.context) return
    this.report({ stage: "decoding" })
    for (const [key, encoded] of Object.entries(clips)) {
      if (context !== this.context) return
      const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))
      const buffer = await context.decodeAudioData(bytes.buffer)
      if (!buffer.getChannelData(0).some((sample) => sample !== 0)) {
        throw new Error(`Empty recording: ${key}`)
      }
      buffers.set(key, buffer)
    }
    if (context === this.context) {
      this.buffers = buffers
      this.prepared = undefined
      this.load = undefined
    }
  }

  play(clip: string, ended: () => void, rate: number, offset = 0) {
    const context = this.context
    const buffer = this.buffers.get(clip)
    if (!context || !buffer) throw new Error(`Audio not prepared: ${clip}`)
    if (context.state !== "running")
      throw new Error("The audio output was interrupted.")
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(context.destination)
    source.onended = () => {
      source.disconnect()
      if (this.source !== source) return
      this.source = undefined
      ended()
    }
    this.startedAt = context.currentTime
    this.startOffset = offset
    source.start(this.startedAt, offset)
    this.source = source
  }

  stop() {
    const source = this.source
    this.source = undefined
    source?.stop()
    source?.disconnect()
  }

  // Disposed players retain configuration only. A later explicit activation
  // creates a new context; pending fetch/decode callbacks own the old context.
  dispose() {
    this.loadVersion++
    this.observer = undefined
    this.loadState = undefined
    this.load?.abort()
    this.load = undefined
    this.prepared = undefined
    this.stop()
    if (this.context) {
      this.context.onstatechange = null
      if (this.context.state !== "closed") void this.context.close()
    }
    this.context = undefined
    this.buffers.clear()
  }
}

// Encoded banks are immutable and shared across passage/book players on this
// device. Failed loads are evicted; disposal never aborts another owner’s bank.
export class CueBankStore {
  private banks = new Map<string, Promise<Record<string, string>>>()

  load(profile: VoiceProfile) {
    const key = JSON.stringify([
      profile.voice,
      profile.profileId,
      profile.cueBankId,
      profile.cueBankUrl,
    ])
    let pending = this.banks.get(key)
    if (!pending) {
      pending = profile.cueBankUrl
        ? loadCueBank(profile.cueBankUrl, profile)
        : Promise.reject(new Error("Matching cue bank unavailable."))
      this.banks.set(key, pending)
      void pending.catch(() => {
        if (this.banks.get(key) === pending) this.banks.delete(key)
      })
    }
    return pending
  }

  player(profile: VoiceProfile) {
    return new PreparedAudioPlayer({ clips: () => this.load(profile) }, "")
  }
}
