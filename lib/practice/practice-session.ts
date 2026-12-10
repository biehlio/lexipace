import { wordIndex } from "./word-index.ts"

export type PracticeAudio = {
  activate: () => Promise<void> | void
  play: (clip: string, ended: () => void) => void
  stop: () => void
}

type SessionDependencies = {
  now: () => number
}

type PracticeState = {
  phase: "chooser" | "practice" | "results"
  target: string
  typed: string
  mistakes: number
  attempts: number
  results: { elapsedMs: number; accuracy: number } | null
}

const emptyState: PracticeState = {
  phase: "chooser",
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
  private playing = false
  private playbackVersion = 0
  private pendingWord?: string
  private words: ReturnType<typeof wordIndex> = []
  state = emptyState

  constructor(dependencies: SessionDependencies) {
    this.dependencies = dependencies
  }

  async start(target: string, audio?: PracticeAudio) {
    this.exit()
    const version = this.playbackVersion
    if (audio) await audio.activate()
    if (version !== this.playbackVersion) return
    this.audio = audio
    this.begin(target)
  }

  private begin(target: string) {
    this.words = wordIndex(target)
    this.startedAt = null
    this.state = { ...emptyState, phase: "practice", target }
  }

  attempt(key: string) {
    if (this.state.phase !== "practice" || Array.from(key).length !== 1) return
    const now = this.dependencies.now()
    this.startedAt ??= now
    const { target, typed } = this.state
    const cursor = Array.from(typed).length
    const attempts = this.state.attempts + 1
    const mistakes = this.state.mistakes + Number(key !== target[cursor])
    const complete = cursor + 1 === target.length
    this.state = {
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
      if (this.playing) this.pendingWord = `word:${word.text}`
      else this.play(`word:${word.text}`)
    }
  }

  private play(clip: string) {
    if (!this.audio) return
    this.playing = true
    const version = ++this.playbackVersion
    this.audio.play(clip, () => {
      if (version !== this.playbackVersion) return
      this.playing = false
      const word = this.pendingWord
      this.pendingWord = undefined
      if (word) this.play(word)
    })
  }

  private stop() {
    this.playbackVersion++
    this.pendingWord = undefined
    if (this.playing) this.audio?.stop()
    this.playing = false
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
  }

  restart() {
    this.stop()
    if (this.state.phase !== "chooser") this.begin(this.state.target)
  }

  exit() {
    this.stop()
    this.audio = undefined
    this.startedAt = null
    this.state = emptyState
  }
}
