import { connectedPair, wordIndex } from "./word-index.ts"

import {
  cueKey,
  defaultReadbackWords,
  defaultTypeThrough,
  maxReadbackWords,
  mistakeCues,
  sentenceIndex,
  type ReadbackSentence,
} from "./readback.ts"

export type AudioLoadState = { stage: "fetching" | "decoding" }

export type PracticeAudio = {
  observeLoad?: (observer: (state: AudioLoadState) => void) => void
  cueKeys?: () => readonly string[]
  supportsReadback?: () => boolean
  activate: (onFailure: (error: Error) => void) => Promise<void> | void
  position?: () => number
  play: (
    clip: string,
    ended: () => void,
    rate: number,
    offset?: number
  ) => void | Promise<void>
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
  cueStatus: "silent" | "loading" | "ready" | "failed"
  cuesMuted: boolean
  narrationDeferred: boolean
  narrationActivation: "next-sentence" | "next-passage" | null
  reading: boolean
  audioError: string | null
  audioLoad: AudioLoadState | null
  target: string
  typed: string
  mistakes: number
  attempts: number
  results: { elapsedMs: number; accuracy: number } | null
}

const emptyState: PracticeState = {
  phase: "chooser",
  audioStatus: "silent",
  cueStatus: "silent",
  cuesMuted: false,
  narrationDeferred: false,
  narrationActivation: null,
  reading: false,
  audioError: null,
  audioLoad: null,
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
  private cues?: PracticeAudio
  private independentCues = false
  private narrationMuted = false
  private cuesMuted = false
  private cueActivationVersion = 0
  private threshold = defaultReadbackWords
  private boundaries = sentenceIndex("")
  // Earlier sentences were already queued or bypassed while audio was unavailable.
  private readbackCutoffOffset = 0
  // Explicit late activation permanently excludes earlier text, even after edits.
  private narrationStartOffset = 0
  private pauseStart: number | null = null
  private typeThrough = defaultTypeThrough
  private pendingSentences: (ReadbackSentence & { offset?: number })[] = []

  setTypeThrough(enabled: boolean) {
    if (this.state.phase === "chooser") this.typeThrough = enabled
  }
  private lastCue = ""

  setReadbackThreshold(words: number) {
    if (Number.isInteger(words) && words >= 1 && words <= maxReadbackWords)
      this.threshold = words
  }

  private mistakeClip() {
    if (!this.independentCues && !this.audio?.supportsReadback?.())
      return "cue:doh"
    const choices = (
      this.independentCues
        ? (this.cues?.cueKeys?.() ?? [])
        : mistakeCues.map(cueKey)
    ).filter((key) => key !== this.lastCue)
    this.lastCue =
      choices[
        Math.floor((this.dependencies.random ?? Math.random)() * choices.length)
      ]
    return this.lastCue
  }
  private activationVersion = 0
  private playing?: {
    clip: string
    throughWord?: number
    sentence?: ReadbackSentence
  }
  private playbackVersion = 0
  private pendingWords: number[] = []
  private catchingUpAfterSentence = false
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

  async start(
    target: string,
    audio?: PracticeAudio,
    options?: {
      cues?: PracticeAudio
      readback?: { typeThrough: boolean; minimumWords: number }
    }
  ) {
    this.exit()
    if (options?.readback) {
      this.setTypeThrough(options.readback.typeThrough)
      this.setReadbackThreshold(options.readback.minimumWords)
    }
    this.audio = audio
    this.cues = options?.cues
    this.independentCues = options !== undefined
    this.state = { ...emptyState, target, cuesMuted: this.cuesMuted }
    if (this.independentCues) this.begin(target)
    const cueActivation = this.activateCues()
    if (audio && this.independentCues && this.narrationMuted)
      this.state = { ...this.state, audioStatus: "muted" }
    else if (audio) await this.activateAudio()
    else if (!this.independentCues) this.begin(target)
    await cueActivation
  }

  private async activateCues() {
    if (!this.cues) return
    const version = ++this.cueActivationVersion
    this.state = { ...this.state, cueStatus: "loading" }
    const fail = () => {
      if (version !== this.cueActivationVersion) return
      const interrupted = this.playing?.clip.startsWith("cue:")
      if (interrupted) this.interruptPlayback(true)
      this.cues?.dispose?.()
      this.state = { ...this.state, cueStatus: "failed" }
      if (interrupted && this.state.audioStatus === "ready") this.playPending()
    }
    try {
      await this.cues.activate(fail)
      if (
        version === this.cueActivationVersion &&
        this.state.cueStatus !== "failed"
      )
        this.state = { ...this.state, cueStatus: "ready" }
    } catch {
      fail()
    }
  }

  setCuesMuted(muted: boolean) {
    this.cuesMuted = muted
    this.state = { ...this.state, cuesMuted: muted }
    if (muted && this.playing?.clip.startsWith("cue:")) {
      this.interruptPlayback(true)
      if (this.state.audioStatus === "ready") this.playPending()
    }
  }

  private async activateAudio(explicit = false) {
    if (!this.audio) return
    const version = ++this.activationVersion
    this.state = {
      ...this.state,
      audioStatus: "loading",
      audioError: null,
      audioLoad: null,
    }
    this.audio.observeLoad?.((audioLoad) => {
      if (version === this.activationVersion)
        this.state = { ...this.state, audioLoad }
    })
    try {
      await this.audio.activate((error) => {
        if (version === this.activationVersion) this.failAudio(error)
      })
      if (version !== this.activationVersion) return
      const deferred = this.independentCues && this.state.attempts > 0
      const nextSentence =
        deferred && explicit
          ? [...this.boundaries.values()].find(
              (s) => s.start >= this.state.typed.length
            )
          : undefined
      if (deferred && explicit) {
        this.narrationStartOffset =
          nextSentence?.start ?? this.state.target.length
        this.readbackCutoffOffset = this.narrationStartOffset
      }
      this.state = {
        ...this.state,
        audioStatus:
          deferred && (!explicit || !nextSentence) ? "muted" : "ready",
        narrationDeferred: deferred && !explicit,
        narrationActivation:
          deferred && explicit
            ? nextSentence
              ? "next-sentence"
              : "next-passage"
            : null,
      }
      if (this.state.phase === "chooser") this.begin(this.state.target)
    } catch (error) {
      if (version !== this.activationVersion) return
      this.failAudio(error)
    }
  }

  private disposeAudio() {
    this.activationVersion++
    this.stopNarration()
    this.audio?.dispose?.()
  }

  private failAudio(error: unknown) {
    this.readbackCutoffOffset = Array.from(this.state.typed).length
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
    if (this.independentCues) this.narrationMuted = muted
    if (muted) {
      this.readbackCutoffOffset = Array.from(this.state.typed).length
      this.activationVersion++
      this.stopNarration()
      if (this.state.audioStatus === "loading") this.audio.dispose?.()
      this.state = {
        ...this.state,
        audioStatus: "muted",
        audioError: null,
        narrationActivation: null,
      }
    } else if (this.state.audioStatus === "muted") {
      return this.activateAudio(true)
    }
  }

  continueSilently() {
    if (!this.state.target) return
    if (this.independentCues) this.narrationMuted = true
    this.disposeAudio()
    // Modern players retain only restartable configuration after dispose;
    // explicit Enable creates a fresh browser context and rechecks readiness.
    if (!this.independentCues) this.audio = undefined
    this.state = {
      ...this.state,
      audioStatus: this.independentCues && this.audio ? "muted" : "silent",
      audioError: null,
      narrationDeferred: false,
      narrationActivation: null,
    }
    if (this.state.phase === "chooser") this.begin(this.state.target)
  }

  private begin(target: string) {
    this.boundaries = sentenceIndex(target)
    this.readbackCutoffOffset = 0
    this.narrationStartOffset = 0
    this.lastCue = ""
    this.words = wordIndex(target)
    this.startedAt = null
    this.state = {
      ...emptyState,
      phase: "practice",
      target,
      audioStatus: this.state.audioStatus,
      audioError: this.state.audioError,
      audioLoad: this.state.audioLoad,
      cueStatus: this.state.cueStatus,
      cuesMuted: this.cuesMuted,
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
    const correct = key === target[cursor]
    const mistakes = this.state.mistakes + Number(!correct)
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
    this.narrateAttempt(cursor + 1, correct, complete)
  }

  private narrateAttempt(end: number, correct: boolean, complete: boolean) {
    const narrationReady =
      this.state.audioStatus === "ready" && end > this.narrationStartOffset
    if (narrationReady && this.state.narrationActivation === "next-sentence")
      this.state = { ...this.state, narrationActivation: null }
    const cuesReady = this.independentCues
      ? !this.cuesMuted && this.state.cueStatus === "ready"
      : narrationReady
    if (!narrationReady)
      this.readbackCutoffOffset = Math.max(end, this.narrationStartOffset)
    if (!correct && cuesReady) {
      if (this.playing?.sentence) {
        this.pendingSentences.unshift({
          ...this.playing.sentence,
          offset: this.audio?.position?.() ?? 0,
        })
      }
      this.interruptPlayback(this.pendingSentences[0]?.offset !== undefined)
      this.play(this.mistakeClip())
    }
    if (!narrationReady) return
    if (correct) {
      const index = this.words.findIndex((word) => word.end === end)
      if (index !== -1 && this.eligible(index)) this.queueWord(index)
    }
    if (this.audio?.supportsReadback?.()) this.queueReadback(end, complete)
    if (this.pendingSentences.length && !this.state.reading) {
      if (!this.typeThrough) this.pauseStart = this.dependencies.now()
      this.state = { ...this.state, reading: true }
    }
    if (complete && !this.catchingUpAfterSentence) this.keepOnlyFinalWord()
    if (!this.playing) this.playPending()
  }

  private queueReadback(end: number, final: boolean) {
    if (!this.boundaries.has(end) || end <= this.readbackCutoffOffset) return
    const occupied = Array.from(this.state.typed)
    const batch = [...this.boundaries.values()].filter(
      (s) =>
        s.start >= this.readbackCutoffOffset &&
        s.end <= end &&
        occupied.slice(s.start, s.end).join("") === s.text
    )
    if (
      !batch.length ||
      (!final && batch.reduce((n, s) => n + s.count, 0) < this.threshold)
    )
      return
    this.pendingWords = this.pendingWords.filter((index) => {
      const word = this.words[index]
      return !batch.some((s) => word.start >= s.start && word.end <= s.end)
    })
    this.pendingSentences.push(...batch)
    this.readbackCutoffOffset = end
  }

  skipReadback() {
    if (this.state.reading) this.stop()
  }

  private keepOnlyFinalWord() {
    const final = this.words.length - 1
    const waiting = this.pendingWords.filter((index) => index === final)
    if (
      !this.state.reading &&
      !this.playing?.clip.startsWith("cue:") &&
      this.playing?.throughWord !== final
    ) {
      this.stop()
    }
    this.pendingWords = waiting
  }

  private queueWord(index: number) {
    this.pendingWords.push(index)
    if (this.state.reading && this.typeThrough)
      this.catchingUpAfterSentence = true
    if (
      this.catchingUpAfterSentence ||
      this.pendingWords.length <= maxPendingWords
    )
      return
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
    return (
      start >= this.narrationStartOffset &&
      Array.from(this.state.typed).slice(start, end).join("") === text
    )
  }

  private playPending() {
    if (this.state.audioStatus !== "ready") return
    const sentence = this.pendingSentences.shift()
    if (sentence) {
      this.play(sentence.key, undefined, sentence, sentence.offset)
      return
    }
    this.endReadback()
    this.pendingWords = this.pendingWords.filter((index) =>
      this.eligible(index)
    )
    const first = this.pendingWords.shift()
    if (first !== undefined) {
      const pair = connectedPair(this.state.target, this.words, first)
      if (pair && this.pendingWords[0] === first + 1) {
        this.pendingWords.shift()
        this.play(pair.key, first + 1)
      } else this.play(`word:${this.words[first].text}`, first)
    }
    if (!this.pendingWords.length) this.catchingUpAfterSentence = false
  }

  private play(
    clip: string,
    through?: number,
    sentence?: ReadbackSentence,
    offset = 0
  ) {
    const cue = clip.startsWith("cue:") && this.independentCues
    const audio = cue ? this.cues : this.audio
    if (
      !audio ||
      (cue ? this.state.cueStatus : this.state.audioStatus) !== "ready"
    )
      return
    this.playing = { clip, throughWord: through, sentence }
    const version = ++this.playbackVersion
    try {
      const playback = audio.play(
        clip,
        () => {
          if (version !== this.playbackVersion) return
          this.playbackVersion++
          this.playing = undefined
          this.playPending()
        },
        1,
        offset
      )
      playback?.catch((error: unknown) => {
        if (version === this.playbackVersion) this.failPlayback(error, cue)
      })
    } catch (error) {
      this.failPlayback(error, cue)
    }
  }

  private failPlayback(error: unknown, cue: boolean) {
    if (!cue) return this.failAudio(error)
    this.interruptPlayback(true)
    this.state = { ...this.state, cueStatus: "failed" }
    this.playPending()
  }

  private stopNarration() {
    if (!this.independentCues || !this.playing?.clip.startsWith("cue:")) {
      this.stop()
      return
    }
    // Keep the independent cue and its completion live, but discard all narration.
    this.pendingSentences = []
    this.pendingWords = []
    this.catchingUpAfterSentence = false
    this.endReadback()
  }

  private stop() {
    this.pendingSentences = []
    this.interruptPlayback()
  }

  private interruptPlayback(keepWords = false) {
    this.playbackVersion++
    if (!keepWords) {
      this.catchingUpAfterSentence = false
      this.pendingWords = []
    }
    if (this.playing) {
      const audio =
        this.independentCues && this.playing.clip.startsWith("cue:")
          ? this.cues
          : this.audio
      audio?.stop()
    }
    this.playing = undefined
    // A silent edit can stop the source while retaining an unheard batch.
    // Keep that batch skippable without starting playback on Backspace.
    if (!this.pendingSentences.length) this.endReadback()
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
    const occupied = Array.from(typed)
    const editedSentence = this.boundaries.get(occupied.length)
    occupied.pop()
    this.readbackCutoffOffset = Math.max(
      this.narrationStartOffset,
      Math.min(
        this.readbackCutoffOffset,
        editedSentence?.start ?? occupied.length
      )
    )
    this.pendingSentences = this.pendingSentences.filter(
      (s) => s.end <= occupied.length
    )
    this.state = { ...this.state, typed: occupied.join("") }
    // Editing later text leaves the active sentence's covered input intact.
    if (
      this.playing?.sentence &&
      this.playing.sentence.end <= occupied.length
    ) {
      this.pendingWords = this.pendingWords.filter((index) =>
        this.eligible(index)
      )
      return
    }
    // Correcting a later typo need not cancel the cue or the saved sentence.
    if (
      this.playing?.clip.startsWith("cue:") &&
      this.pendingSentences[0]?.offset !== undefined
    )
      return
    this.interruptPlayback()
  }

  restart() {
    this.stop()
    if (this.state.phase === "chooser") return
    const deferred =
      this.state.narrationDeferred || this.state.narrationActivation !== null
    this.begin(this.state.target)
    if (deferred && !this.narrationMuted) return this.activateAudio()
    if (
      this.state.audioStatus === "loading" ||
      this.state.audioStatus === "ready"
    )
      return this.activateAudio()
  }

  exit() {
    this.cueActivationVersion++
    this.stop()
    this.disposeAudio()
    this.cues?.dispose?.()
    this.cues = undefined
    this.audio = undefined
    this.startedAt = null
    this.state = emptyState
  }
}
