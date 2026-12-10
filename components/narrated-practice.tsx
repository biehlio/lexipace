"use client"

import { useEffect, useRef, useState } from "react"
import { excerpts } from "@/lib/practice/excerpt"
import { PracticeSession } from "@/lib/practice/practice-session"
import { PreparedAudioPlayer } from "@/lib/practice/prepared-audio-player"
import { TypingTarget } from "@/components/typing-target"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardHeader,
  CardContent,
  CardFooter,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function NarratedPractice() {
  const [session] = useState(
    () =>
      new PracticeSession({
        now: () => performance.now(),
      })
  )
  const [state, setState] = useState(session.state)
  const typingInput = useRef<HTMLInputElement>(null)
  const { phase, target, typed, mistakes, results } = state

  const [excerpt, setExcerpt] = useState(excerpts[0])
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const player = useRef<PreparedAudioPlayer | null>(null)

  useEffect(() => {
    return () => {
      session.exit()
      player.current?.dispose()
      player.current = null
    }
  }, [session])

  async function start(audioFile: File | null) {
    const next = audioFile
      ? new PreparedAudioPlayer(audioFile, excerpt.text)
      : null
    player.current = next
    setError("")
    setLoading(true)
    try {
      await session.start(excerpt.text, next ?? undefined)
      setState(session.state)
    } catch {
      next?.dispose()
      if (player.current === next) {
        setError(
          "Audio could not start. Check the prepared pack, try again, or continue silently."
        )
      }
    } finally {
      if (player.current === next) setLoading(false)
    }
  }

  function restart() {
    session.restart()
    setState(session.state)
    typingInput.current?.focus()
  }
  function exit() {
    session.exit()
    player.current?.dispose()
    player.current = null
    setFile(null)
    setState(session.state)
  }

  return (
    <main className="mx-auto grid max-w-2xl gap-4 p-6">
      <h1>Narrated typing practice</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{phase === "results" ? "Results" : excerpt.title}</h2>
          </CardTitle>
          <CardDescription>
            {phase === "results" && `${excerpt.title} · `}
            {excerpt.author}
          </CardDescription>
        </CardHeader>
        {phase === "chooser" && (
          <>
            <CardContent className="grid gap-2">
              <Label htmlFor="excerpt">Book excerpt</Label>
              <NativeSelect
                id="excerpt"
                value={excerpt.id}
                disabled={loading}
                onChange={(event) => {
                  setExcerpt(excerpts[event.target.selectedIndex])
                  setFile(null)
                  setError("")
                }}
              >
                {excerpts.map((choice) => (
                  <NativeSelectOption key={choice.id} value={choice.id}>
                    {choice.title} · {choice.author}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <p>
                Choose the private audio pack{" "}
                <strong>{excerpt.id}.lexipace-audio.json</strong> or continue
                silently. Timing begins with your first character.
              </p>
              <p>
                <a className="underline" href={excerpt.source}>
                  {excerpt.sourceLabel}
                </a>{" "}
                · {excerpt.rights}
              </p>
              <Label htmlFor="audio-pack">Private audio pack</Label>
              <Input
                key={excerpt.id}
                id="audio-pack"
                type="file"
                accept=".json"
                disabled={loading}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null)
                  setError("")
                }}
              />
              {error && <p role="alert">{error}</p>}
            </CardContent>
            <CardFooter className="gap-2">
              <Button disabled={!file || loading} onClick={() => start(file)}>
                {loading ? "Starting…" : "Start"}
              </Button>
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => start(null)}
              >
                Continue silently
              </Button>
            </CardFooter>
          </>
        )}
        {phase === "practice" && (
          <>
            <CardContent className="grid gap-4">
              <TypingTarget target={target} typed={typed} />
              <p>
                Next character: {Array.from(typed).length + 1} of{" "}
                {target.length} · Mistakes: {mistakes}
              </p>
              <p id="typing-help">
                Type the highlighted character. Mistakes are underlined. Keep
                going or press Backspace to correct.
              </p>
              <Label htmlFor="typing-input">Your typing</Label>
              <Input
                id="typing-input"
                ref={typingInput}
                autoFocus
                aria-describedby="typing-help"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => {
                  const input = event.nativeEvent as InputEvent
                  if (input.inputType === "insertText" && input.data) {
                    session.attempt(input.data)
                    setState(session.state)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Backspace") return
                  event.preventDefault()
                  session.backspace()
                  setState(session.state)
                }}
                onPaste={(event) => event.preventDefault()}
                onDrop={(event) => event.preventDefault()}
              />
            </CardContent>
            <CardFooter className="gap-2">
              <Button variant="outline" onClick={restart}>
                Restart
              </Button>
              <Button variant="outline" onClick={exit}>
                Exit
              </Button>
            </CardFooter>
          </>
        )}
        {results && (
          <>
            <CardContent>
              <dl>
                <dt>Elapsed time</dt>
                <dd>{(results.elapsedMs / 1000).toFixed(2)} s</dd>
                <dt>Accuracy</dt>
                <dd>
                  {(results.accuracy * 100).toFixed(1)}% (
                  {state.attempts - mistakes} of {state.attempts} attempts
                  correct)
                </dd>
                <dt>Mistakes</dt>
                <dd>{mistakes}</dd>
              </dl>
            </CardContent>
            <CardFooter className="gap-2">
              <Button onClick={restart}>Retry</Button>
              <Button variant="outline" onClick={exit}>
                Choose another excerpt
              </Button>
            </CardFooter>
          </>
        )}
      </Card>
    </main>
  )
}
