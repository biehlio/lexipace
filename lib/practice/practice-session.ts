import { connectedPair, wordIndex } from "./word-index.ts"

import {
  cueKey,
  defaultReadbackWords,
  mistakeCues,
  sentenceIndex,
} from "./readback.ts"

export type PracticeAudio = {
  supportsReadback?: () => boolean
  activate: (onFailure: (error: Error) => void) => Promise<void> | void
  play: (clip: string, ended: () => void, rate: number) => void | Promise<void>
  dispose?: () => void
  stop: () => void
}

type SessionDependencies = {
  now: () => number
  random?: () => number
}

const maxPendingWords = 3

type PracticeState = {
  phase: "chooser" | "practice" | "results"
  audioStatus: "silent" | "loading" | "muted" | "ready" | "failed"
  reading: boolean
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
  reading: false,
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
  private threshold = defaultReadbackWords
  private boundaries = sentenceIndex("")
  private consumed = 0
  private pauseStart: number | null = null
  private typeThrough = false
  private pendingSentences: string[] = []

  setTypeThrough(enabled: boolean) {
    if (this.state.phase === "chooser") this.typeThrough = enabled
  }
  private lastCue = ""

  setReadbackThreshold(words: number) {
    if (Number.isInteger(words) && words >= 1 && words <= 50)
      this.threshold = words
  }

  private mistakeClip() {
    if (!this.audio?.supportsReadback?.()) return "cue:doh"
    const choices = mistakeCues
      .map(cueKey)
      .filter((key) => key !== this.lastCue)
    this.lastCue =
      choices[
        Math.floor((this.dependencies.random ?? Math.random)() * choices.length)
      ]
    return this.lastCue
  }
  private activationVersion = 0
  private playing?: { clip: string; throughWord?: number }
  private playbackVersion = 0
  private pendingWords: number[] = []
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

  private disposeAudio() {
    this.activationVersion++
    this.stop()
    this.audio?.dispose?.()
  }

  private failAudio(error: unknown) {
    this.consumed = Math.max(this.consumed, this.state.typed.length)
    this.disposeAudio()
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
      this.consumed = Math.max(this.consumed, this.state.typed.length)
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
    this.disposeAudio()
    this.audio = undefined
    this.state = { ...this.state, audioStatus: "silent", audioError: null }
    if (this.state.phase === "chooser") this.begin(this.state.target)
  }

  private begin(target: string) {
    this.boundaries = sentenceIndex(target)
    this.consumed = 0
    this.lastCue = ""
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
    if (
      (this.state.reading && !this.typeThrough) ||
      this.state.phase !== "practice" ||
      Array.from(key).length !== 1
    )
      return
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
      this.stop()
      this.play(this.mistakeClip())
      return
    }
    if (this.state.audioStatus !== "ready") {
      this.consumed = Math.max(this.consumed, cursor + 1)
      return
    }
    if (
      this.audio?.supportsReadback?.() &&
      this.beginReadback(cursor + 1, complete)
    )
      return
    const index = this.words.findIndex((word) => word.end === cursor + 1)
    if (index !== -1 && this.eligible(index)) {
      this.queueWord(index)
    }
    if (complete && !this.state.reading) this.keepOnlyFinalWord()
    if (!this.playing) this.playPending()
  }

  private beginReadback(end: number, final: boolean) {
    if (!this.boundaries.has(end) || end <= this.consumed) return false
    const batch = [...this.boundaries.values()].filter(
      (s) =>
        s.start >= this.consumed &&
        s.start + s.text.length <= end &&
        this.state.typed.slice(s.start, s.start + s.text.length) === s.text
    )
    if (
      !batch.length ||
      (!final && batch.reduce((n, s) => n + s.count, 0) < this.threshold)
    )
      return false
    const alreadyReading = this.state.reading
    if (!alreadyReading) this.stop()
    // Sentence clips replace word clips for the same text. Keep the active
    // sentence intact when the learner crosses another boundary ahead of it.
    this.pendingWords = []
    this.pendingSentences.push(...batch.map((s) => s.key))
    this.consumed = end
    if (!alreadyReading) {
      if (!this.typeThrough) this.pauseStart = this.dependencies.now()
      this.state = { ...this.state, reading: true }
      this.readNextSentence()
    }
    return true
  }

  private readNextSentence() {
    const sentence = this.pendingSentences.shift()
    if (sentence) {
      this.play(sentence, 1, undefined, () => this.readNextSentence())
    } else {
      this.endReadback()
      this.playPending()
    }
  }

  skipReadback() {
    if (this.state.reading) this.stop()
  }

  private keepOnlyFinalWord() {
    const final = this.words.length - 1
    const waiting = this.pendingWords.filter((index) => index === final)
    if (
      !this.playing?.clip.startsWith("cue:") &&
      this.playing?.throughWord !== final
    ) {
      this.stop()
    }
    this.pendingWords = waiting
  }

  private queueWord(index: number) {
    this.pendingWords.push(index)
    if (this.pendingWords.length <= maxPendingWords) return
    const tail = this.pendingWords.slice(-2)
    const boundary = tail.findLastIndex((i) => {
      const separator = this.state.target.slice(
        this.words[i - 1].end,
        this.words[i].start
      )
      return /\S/.test(separator)
    })
    this.pendingWords = boundary === -1 ? [index] : tail.slice(boundary)
  }

  private eligible(index: number) {
    const { start, end, text } = this.words[index]
    return Array.from(this.state.typed).slice(start, end).join("") === text
  }

  private playPending() {
    this.pendingWords = this.pendingWords.filter((index) =>
      this.eligible(index)
    )
    const rate = this.pendingWords.length === maxPendingWords ? 1.1 : 1
    const first = this.pendingWords.shift()
    if (first !== undefined) {
      const pair = connectedPair(this.state.target, this.words, first)
      if (pair && this.pendingWords[0] === first + 1) {
        this.pendingWords.shift()
        this.play(pair.key, rate, first + 1)
      } else this.play(`word:${this.words[first].text}`, rate, first)
    }
  }

  private play(clip: string, rate = 1, through?: number, ended?: () => void) {
    if (!this.audio || this.state.audioStatus !== "ready") return
    this.playing = { clip, throughWord: through }
    const version = ++this.playbackVersion
    try {
      const playback = this.audio.play(
        clip,
        () => {
          if (version !== this.playbackVersion) return
          this.playing = undefined
          if (ended) ended()
          else this.playPending()
        },
        rate
      )
      playback?.catch((error: unknown) => {
        if (version === this.playbackVersion) this.failAudio(error)
      })
    } catch (error) {
      this.failAudio(error)
    }
  }

  private stop() {
    this.playbackVersion++
    this.pendingWords = []
    if (this.playing) this.audio?.stop()
    this.playing = undefined
    this.pendingSentences = []
    this.endReadback()
  }

  private endReadback() {
    if (this.pauseStart !== null) {
      if (this.startedAt !== null)
        this.startedAt += this.dependencies.now() - this.pauseStart
      this.pauseStart = null
    }
    if (this.state.reading) this.state = { ...this.state, reading: false }
  }

  backspace() {
    const { phase, typed } = this.state
    if (
      (this.state.reading && !this.typeThrough) ||
      phase !== "practice" ||
      !typed
    )
      return
    this.state = {
      ...this.state,
      typed: Array.from(typed).slice(0, -1).join(""),
    }
    this.stop()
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
    this.disposeAudio()
    this.audio = undefined
    this.startedAt = null
    this.state = emptyState
  }
}
