"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { excerpts } from "@/lib/practice/excerpt"
import { PracticeSession } from "@/lib/practice/practice-session"
import { PreparedAudioPlayer } from "@/lib/practice/prepared-audio-player"
import { TypingTarget } from "@/components/typing-target"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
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
  const state = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot
  )
  const typingInput = useRef<HTMLInputElement>(null)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const { phase, target, typed, mistakes, results, audioStatus, audioError } =
    state
  const [excerpt, setExcerpt] = useState(excerpts[0])
  const [file, setFile] = useState<File | null>(null)
  const loading = audioStatus === "loading"

  useEffect(() => () => session.exit(), [session])

  useEffect(() => {
    if (phase === "results") resultsHeading.current?.focus()
  }, [phase])

  function start(audioFile: File | null) {
    void session.start(
      excerpt.text,
      audioFile ? new PreparedAudioPlayer(audioFile, excerpt.text) : undefined
    )
  }

  function restart() {
    void session.restart()
    typingInput.current?.focus()
  }

  function exit() {
    session.exit()
    setFile(null)
  }

  function retryAudio() {
    void session.retryAudio()
    typingInput.current?.focus()
  }

  function continueSilently() {
    if (target) session.continueSilently()
    else start(null)
    typingInput.current?.focus()
  }

  return (
    <main className="mx-auto grid max-w-2xl gap-4 p-6">
      <h1>Narrated typing practice</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            {phase === "results" ? (
              <h2 ref={resultsHeading} tabIndex={-1}>
                Results
              </h2>
            ) : (
              <h2>{excerpt.title}</h2>
            )}
          </CardTitle>
          <CardDescription>
            {phase === "results" && `${excerpt.title} · `}
            {excerpt.author}
          </CardDescription>
        </CardHeader>
        {audioStatus === "failed" && (
          <CardContent>
            <Alert variant="destructive">
              <AlertTitle>Audio unavailable</AlertTitle>
              <AlertDescription>{audioError}</AlertDescription>
            </Alert>
          </CardContent>
        )}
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
                  session.exit()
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
                <a
                  className={buttonVariants({ variant: "link" })}
                  href={excerpt.source}
                >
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
                  session.exit()
                }}
              />
            </CardContent>
            <CardFooter className="gap-2">
              {audioStatus === "failed" ? (
                <Button onClick={retryAudio}>Retry audio</Button>
              ) : (
                <Button disabled={!file || loading} onClick={() => start(file)}>
                  {loading ? "Starting…" : "Start"}
                </Button>
              )}
              <Button variant="outline" onClick={continueSilently}>
                Continue silently
              </Button>
            </CardFooter>
          </>
        )}
        {phase === "practice" && (
          <CardContent className="grid gap-4">
            <TypingTarget target={target} typed={typed} />
            <p>
              Next character: {Array.from(typed).length + 1} of {target.length}{" "}
              · Mistakes: {mistakes}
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
              onInput={(event) => {
                const input = event.nativeEvent as InputEvent
                if (input.inputType === "insertText" && input.data) {
                  session.attempt(input.data)
                }
              }}
              onKeyDown={(event) => {
                if (event.key !== "Backspace") return
                event.preventDefault()
                session.backspace()
              }}
              onPaste={(event) => event.preventDefault()}
              onDrop={(event) => event.preventDefault()}
            />
          </CardContent>
        )}
        {phase !== "chooser" && audioStatus !== "silent" && (
          <CardContent className="flex flex-wrap items-center gap-2">
            {audioStatus === "failed" ? (
              <>
                <Button onClick={retryAudio}>Retry audio</Button>
                <Button variant="outline" onClick={continueSilently}>
                  Continue silently
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    void session.setMuted(audioStatus !== "muted")
                    typingInput.current?.focus()
                  }}
                >
                  {audioStatus === "muted" ? "Unmute" : "Mute"}
                </Button>
                {loading && <span role="status">Starting audio…</span>}
              </>
            )}
          </CardContent>
        )}
        {phase === "practice" && (
          <CardFooter className="gap-2">
            <Button variant="outline" onClick={restart}>
              Restart
            </Button>
            <Button variant="outline" onClick={exit}>
              Exit
            </Button>
          </CardFooter>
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
