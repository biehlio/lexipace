type SessionDependencies = {
  now: () => number
  audio: { play: (clip: string) => void }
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
  state = emptyState

  constructor(dependencies: SessionDependencies) {
    this.dependencies = dependencies
  }

  start(target: string) {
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
  }

  backspace() {
    const { phase, typed } = this.state
    if (phase !== "practice" || !typed) return
    this.state = {
      ...this.state,
      typed: Array.from(typed).slice(0, -1).join(""),
    }
  }

  restart() {
    if (this.state.phase !== "chooser") this.start(this.state.target)
  }

  exit() {
    this.startedAt = null
    this.state = emptyState
  }
}
