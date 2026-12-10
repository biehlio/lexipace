import { prefixClipKey, wordIndex } from "./word-index.ts"

export type PracticeAudio = {
  activate: (onFailure: (error: Error) => void) => Promise<void> | void
  play: (clip: string, ended: () => void) => void | Promise<void>
  dispose?: () => void
  stop: () => void
}

type Schedule = (delayMs: number, callback: () => void) => () => void

type SessionDependencies = {
  now: () => number
  schedule?: Schedule
}

const schedulePause: Schedule = (delayMs, callback) => {
  const timer = setTimeout(callback, delayMs)
  return () => clearTimeout(timer)
}

type PracticeState = {
  phase: "chooser" | "practice" | "results"
  audioStatus: "silent" | "loading" | "muted" | "ready" | "failed"
  audioError: string | null
  target: string
  typed: string
  mistakes: number
  attempts: number
  results: { elapsedMs: number; accuracy: number } | null
}

const emptyState: PracticeState = {
  phase: "chooser",
  audioStatus: "silent",
  audioError: null,
  target: "",
  typed: "",
  mistakes: 0,
  attempts: 0,
  results: null,
}

export class PracticeSession {
  private dependencies: SessionDependencies
  private startedAt: number | null = null
  private audio?: PracticeAudio
  private activationVersion = 0
  private playing?: string
  private playbackVersion = 0
  private pendingWord?: string
  private pendingPrefix?: string
  private cancelPause?: () => void
  private words: ReturnType<typeof wordIndex> = []
  private snapshot = emptyState
  private listeners = new Set<() => void>()

  get state() {
    return this.snapshot
  }

  private set state(next: PracticeState) {
    this.snapshot = next
    this.listeners.forEach((listener) => listener())
  }

  getSnapshot = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  constructor(dependencies: SessionDependencies) {
    this.dependencies = dependencies
  }

  async start(target: string, audio?: PracticeAudio) {
    this.exit()
    this.audio = audio
    this.state = { ...emptyState, target }
    if (audio) await this.activateAudio()
    else this.begin(target)
  }

  private async activateAudio() {
    if (!this.audio) return
    const version = ++this.activationVersion
    this.state = { ...this.state, audioStatus: "loading", audioError: null }
    try {
      await this.audio.activate((error) => {
        if (version === this.activationVersion) this.failAudio(error)
      })
      if (version !== this.activationVersion) return
      this.state = { ...this.state, audioStatus: "ready" }
      if (this.state.phase === "chooser") this.begin(this.state.target)
    } catch (error) {
      if (version !== this.activationVersion) return
      this.failAudio(error)
    }
  }

  private failAudio(error: unknown) {
    this.activationVersion++
    this.stop()
    this.audio?.dispose?.()
    this.state = {
      ...this.state,
      audioStatus: "failed",
      audioError: error instanceof Error ? error.message : "Audio unavailable.",
    }
  }

  retryAudio() {
    if (this.state.audioStatus === "failed") return this.activateAudio()
  }

  setMuted(muted: boolean) {
    if (!this.audio || this.state.phase === "chooser") return
    if (muted) {
      this.activationVersion++
      this.stop()
      if (this.state.audioStatus === "loading") this.audio.dispose?.()
      this.state = { ...this.state, audioStatus: "muted", audioError: null }
    } else if (this.state.audioStatus === "muted") {
      return this.activateAudio()
    }
  }

  continueSilently() {
    if (!this.state.target) return
    this.activationVersion++
    this.stop()
    this.audio?.dispose?.()
    this.audio = undefined
    this.state = { ...this.state, audioStatus: "silent", audioError: null }
    if (this.state.phase === "chooser") this.begin(this.state.target)
  }

  private begin(target: string) {
    this.words = wordIndex(target)
    this.startedAt = null
    this.state = {
      ...emptyState,
      phase: "practice",
      target,
      audioStatus: this.state.audioStatus,
      audioError: this.state.audioError,
    }
  }

  attempt(key: string) {
    if (this.state.phase !== "practice" || Array.from(key).length !== 1) return
    this.dropPrefix()
    const now = this.dependencies.now()
    this.startedAt ??= now
    const { target, typed } = this.state
    const cursor = Array.from(typed).length
    const attempts = this.state.attempts + 1
    const mistakes = this.state.mistakes + Number(key !== target[cursor])
    const complete = cursor + 1 === target.length
    this.state = {
      ...this.state,
      phase: complete ? "results" : "practice",
      target,
      typed: typed + key,
      mistakes,
      attempts,
      results: complete
        ? {
            elapsedMs: now - this.startedAt,
            accuracy: (attempts - mistakes) / attempts,
          }
        : null,
    }
    if (key !== target[cursor]) {
      this.cue("cue:doh")
      return
    }
    const word = this.words.find((word) => word.end === cursor + 1)
    if (
      word &&
      Array.from(this.state.typed).slice(word.start).join("") === word.text
    ) {
      if (this.playing?.startsWith("prefix:")) this.stop()
      if (this.playing) this.pendingWord = `word:${word.text}`
      else this.play(`word:${word.text}`)
    } else {
      this.schedulePrefix()
    }
  }

  private dropPrefix() {
    this.cancelPause?.()
    this.cancelPause = undefined
    this.pendingPrefix = undefined
  }

  private schedulePrefix() {
    if (this.state.audioStatus !== "ready") return
    const state = this.state
    const typed = Array.from(state.typed)
    const word = this.words.find(
      ({ start, end }) => start < typed.length && typed.length < end
    )
    if (!word) return
    const prefix = typed.slice(word.start).join("")
    if (!word.text.startsWith(prefix)) return
    const schedule = this.dependencies.schedule ?? schedulePause
    this.cancelPause = schedule(350, () => {
      if (this.state !== state) return
      this.cancelPause = undefined
      if (this.playing) this.pendingPrefix = prefixClipKey(prefix)
      else this.play(prefixClipKey(prefix))
    })
  }

  private play(clip: string) {
    if (!this.audio || this.state.audioStatus !== "ready") return
    this.playing = clip
    const version = ++this.playbackVersion
    try {
      const playback = this.audio.play(clip, () => {
        if (version !== this.playbackVersion) return
        this.playing = undefined
        const word = this.pendingWord
        this.pendingWord = undefined
        if (word) this.play(word)
        else if (this.pendingPrefix) {
          const prefix = this.pendingPrefix
          this.pendingPrefix = undefined
          this.play(prefix)
        }
      })
      playback?.catch((error: unknown) => {
        if (version === this.playbackVersion) this.failAudio(error)
      })
    } catch (error) {
      this.failAudio(error)
    }
  }

  private stop() {
    this.dropPrefix()
    this.playbackVersion++
    this.pendingWord = undefined
    if (this.playing) this.audio?.stop()
    this.playing = undefined
  }

  private cue(clip: string) {
    this.stop()
    this.play(clip)
  }

  backspace() {
    const { phase, typed } = this.state
    if (phase !== "practice" || !typed) return
    this.state = {
      ...this.state,
      typed: Array.from(typed).slice(0, -1).join(""),
    }
    this.cue("cue:oops")
    this.schedulePrefix()
  }

  restart() {
    this.stop()
    if (this.state.phase === "chooser") return
    this.begin(this.state.target)
    if (
      this.state.audioStatus === "loading" ||
      this.state.audioStatus === "ready"
    )
      return this.activateAudio()
  }

  exit() {
    this.activationVersion++
    this.stop()
    this.audio?.dispose?.()
    this.audio = undefined
    this.startedAt = null
    this.state = emptyState
  }
}
