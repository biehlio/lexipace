"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useTheme } from "next-themes"
import { BookOpen, Ellipsis, Volume2, VolumeX, SunMoon } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Label } from "@/components/ui/label"
import { PracticeSession } from "@/lib/practice/practice-session"
import { PreparedAudioPlayer } from "@/lib/practice/prepared-audio-player"
import {
  defaultTypeThrough,
  defaultReadbackWords,
  maxReadbackWords,
} from "@/lib/practice/readback"
import { excerpts } from "@/lib/practice/excerpt"

export function NarratedPractice({
  aliceAudioUrl,
}: {
  aliceAudioUrl?: string
}) {
  const [session] = useState(
    () => new PracticeSession({ now: () => performance.now() })
  )
  const s = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot
  )
  const [book, setBook] = useState(excerpts[0]),
    [pack, setPack] = useState<File | null>(null)
  const [hosted, setHosted] = useState(false)
  const [panel, setPanel] = useState(""),
    [focused, setFocused] = useState(false)
  const [through, setThrough] = useState(defaultTypeThrough),
    [minimum, setMinimum] = useState(defaultReadbackWords)
  const { resolvedTheme, setTheme } = useTheme()
  const input = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null),
    summary = useRef<HTMLHeadingElement>(null),
    startButton = useRef<HTMLButtonElement>(null),
    picker = useRef<HTMLSelectElement>(null)
  const chooser = s.phase === "chooser",
    results = s.phase === "results" && !s.reading,
    practicing = !chooser && !results,
    loading = s.audioStatus === "loading",
    failed = s.audioStatus === "failed"
  const letters = Array.from(s.typed),
    elapsed = Math.floor((s.results?.elapsedMs ?? 0) / 1000)
  const resume = () => input.current?.focus({ preventScroll: true })
  useEffect(() => () => session.exit(), [session])
  useEffect(() => {
    if (practicing) input.current?.focus({ preventScroll: true })
    if (results) summary.current?.focus({ preventScroll: true })
  }, [practicing, results])
  useEffect(() => {
    if (panel === "books") picker.current?.focus()
  }, [panel])
  useEffect(() => {
    if (!s.reading) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        session.skipReadback()
        input.current?.focus()
      }
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [s.reading, session])
  const skipRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (!node) return
      return () => {
        if (
          document.activeElement === node &&
          session.state.phase === "practice"
        )
          input.current?.focus()
      }
    },
    [session]
  )
  function begin(f: File | null) {
    setPanel("")
    void session.start(
      book.text,
      f ? new PreparedAudioPlayer(f, book.text) : undefined
    )
  }
  function openAlice() {
    if (!aliceAudioUrl) return
    const alice = excerpts.find((b) => b.id === "alice")!
    setHosted(true)
    setPack(null)
    setBook(alice)
    setPanel("")
    void session.start(
      alice.text,
      new PreparedAudioPlayer({ url: aliceAudioUrl }, alice.text)
    )
  }
  function change() {
    if (hosted) {
      exit()
      return
    }
    session.exit()
    setPanel("books")
  }
  function exit() {
    session.exit()
    if (hosted) setBook(excerpts[0])
    setHosted(false)
    setPanel("")
    requestAnimationFrame(() => startButton.current?.focus())
  }
  function restart() {
    void session.restart()
    requestAnimationFrame(resume)
  }
  return (
    <main
      data-lexipace="practice"
      className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-5 sm:px-12"
    >
      <header className="flex items-center justify-between border-b py-4">
        <div className="flex items-center gap-2">
          <BookOpen size={18} aria-hidden="true" />
          <span>Lexipace</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle light or dark theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <SunMoon />
        </Button>
      </header>
      <article
        className="mx-auto my-auto grid w-full max-w-[68ch] gap-7 py-12 sm:py-20"
        aria-labelledby="book-title"
      >
        {chooser && !hosted && aliceAudioUrl && (
          <section className="grid gap-2" aria-label="Hosted book preview">
            <p className="text-sm text-muted-foreground">
              One prepared passage · preview, not the complete book
            </p>
            <Button onClick={openAlice}>
              Alice&apos;s Adventures in Wonderland
            </Button>
          </section>
        )}
        {hosted && !results && (
          <div className="grid gap-2">
            <Button variant="ghost" onClick={exit}>
              Back to books
            </Button>
            {loading && <p role="status">Preparing narration…</p>}
          </div>
        )}
        <header className="grid gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 id="book-title" className="text-xl font-medium tracking-tight">
              {book.title}
            </h1>
            {chooser && !hosted && (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={panel === "books"}
                disabled={loading}
                onClick={() => setPanel(panel === "books" ? "" : "books")}
              >
                Change excerpt
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {book.author}
            <span aria-hidden="true">·</span>
            <a
              className={buttonVariants({ variant: "link", size: "sm" })}
              href={book.source}
              target="_blank"
              rel="noreferrer"
            >
              Source<span className="sr-only">: {book.sourceLabel}</span>
            </a>
          </div>
        </header>
        {chooser && !hosted && panel === "books" && (
          <div className="grid gap-2">
            <Label htmlFor="books">Choose an excerpt</Label>
            <NativeSelect
              ref={picker}
              id="books"
              value={book.id}
              onChange={(e) => {
                session.exit()
                setBook(excerpts[e.target.selectedIndex])
                setPack(null)
                setPanel("")
                startButton.current?.focus()
              }}
            >
              {excerpts.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  {b.title}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
        <div className="relative">
          <p
            id="passage"
            className="font-serif text-[clamp(1.3rem,2.5vw,1.75rem)] leading-relaxed whitespace-pre-wrap"
            aria-label="Typing target"
          >
            {Array.from(book.text, (ch, i) => (
              <span
                key={i}
                className={
                  i < letters.length
                    ? letters[i] !== ch
                      ? "text-destructive underline decoration-wavy underline-offset-4"
                      : "text-muted-foreground"
                    : practicing && i === letters.length
                      ? "relative before:absolute before:inset-y-0 before:left-0 before:border-l-2 before:border-primary"
                      : undefined
                }
              >
                {ch}
              </span>
            ))}
          </p>
          {practicing && (
            <input
              className="absolute inset-0 size-full cursor-text opacity-0"
              ref={input}
              aria-label="Type the passage"
              aria-describedby="passage typing-help"
              value={s.typed}
              readOnly={s.phase === "results" || (s.reading && !through)}
              autoComplete="off"
              spellCheck={false}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onClick={(e) =>
                e.currentTarget.setSelectionRange(
                  s.typed.length,
                  s.typed.length
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Backspace") {
                  e.preventDefault()
                  session.backspace()
                }
              }}
              onInput={(e) => {
                const v = e.nativeEvent as InputEvent
                if (v.inputType === "insertText" && v.data)
                  session.attempt(v.data)
              }}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
            />
          )}
        </div>
        <span className="sr-only" id="typing-help">
          Type the passage in order. Mistakes are underlined. Use Backspace to
          correct, or keep typing. Tab to reach practice controls.
        </span>
        {failed && (
          <section className="grid gap-2">
            <Alert variant="destructive">
              <AlertTitle>
                {chooser ? "Audio couldn’t start" : "Audio stopped"}
              </AlertTitle>
              <AlertDescription>
                {!chooser && "Your current attempt is kept. "}
                {s.audioError}
              </AlertDescription>
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  void session.retryAudio()
                  resume()
                }}
              >
                Retry audio
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  session.continueSilently()
                  resume()
                }}
              >
                Continue silently
              </Button>
              {chooser && !hosted && (
                <Button variant="ghost" onClick={() => file.current?.click()}>
                  Choose another pack
                </Button>
              )}
            </div>
          </section>
        )}
        {chooser && !hosted && (
          <section className="grid gap-3">
            <input
              ref={file}
              key={book.id}
              type="file"
              aria-label="Private audio pack"
              hidden
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  setPack(f)
                  begin(f)
                }
                e.target.value = ""
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              {!failed && (
                <Button
                  ref={startButton}
                  disabled={loading}
                  onClick={() => (pack ? begin(pack) : setPanel("audio"))}
                >
                  {loading ? "Preparing audio…" : "Start practice"}
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={loading}
                aria-expanded={panel === "settings"}
                onClick={() => setPanel(panel === "settings" ? "" : "settings")}
              >
                Practice settings
              </Button>
            </div>
            {panel === "audio" && !failed && (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">
                  Choose {book.id}.lexipace-audio.json to hear the narrator.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => file.current?.click()}>
                    Choose audio pack
                  </Button>
                  <Button variant="outline" onClick={() => begin(null)}>
                    Practice silently
                  </Button>
                </div>
              </div>
            )}
            {panel === "settings" && (
              <div className="grid gap-2">
                <Label htmlFor="timing">During readback</Label>
                <NativeSelect
                  id="timing"
                  disabled={loading}
                  value={through ? "keep" : "pause"}
                  onChange={(e) => {
                    const v = e.target.value === "keep"
                    setThrough(v)
                    session.setTypeThrough(v)
                  }}
                >
                  <NativeSelectOption value="keep">
                    Keep typing
                  </NativeSelectOption>
                  <NativeSelectOption value="pause">
                    Pause typing
                  </NativeSelectOption>
                </NativeSelect>
                <Label htmlFor="minimum">Minimum words per readback</Label>
                <NativeSelect
                  id="minimum"
                  disabled={loading}
                  value={minimum}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    setMinimum(n)
                    session.setReadbackThreshold(n)
                  }}
                >
                  {Array.from({ length: maxReadbackWords }, (_, i) => (
                    <NativeSelectOption key={i} value={i + 1}>
                      {i + 1}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            )}
          </section>
        )}
        {practicing && (
          <section className="flex flex-wrap items-center gap-2">
            {s.audioStatus !== "silent" && !failed && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void session.setMuted(s.audioStatus !== "muted")
                  resume()
                }}
              >
                {s.audioStatus === "muted" ? <VolumeX /> : <Volume2 />}
                {s.audioStatus === "muted" ? "Unmute" : "Mute"}
              </Button>
            )}
            {s.reading && (
              <>
                <span role="status" className="text-sm text-muted-foreground">
                  {s.phase === "results"
                    ? "Finishing readback"
                    : through
                      ? "Reading aloud"
                      : "Typing paused"}
                </span>
                <Button
                  ref={skipRef}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    session.skipReadback()
                    resume()
                  }}
                >
                  Skip
                </Button>
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="sm" />}
              >
                <Ellipsis />
                Practice menu
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={restart}>Restart</DropdownMenuItem>
                <DropdownMenuItem onClick={exit}>Exit</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {!focused && s.phase === "practice" && (
              <Button variant="link" size="sm" onClick={resume}>
                Resume typing
              </Button>
            )}
          </section>
        )}
        {results && s.results && (
          <section className="grid gap-3 border-t pt-4">
            <h2 ref={summary} tabIndex={-1} className="text-sm">
              {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}{" "}
              · {Number((s.results.accuracy * 100).toFixed(1))}% accuracy ·{" "}
              {s.mistakes} {s.mistakes === 1 ? "mistake" : "mistakes"}
            </h2>
            <div className="flex gap-2">
              <Button onClick={restart}>Read again</Button>
              <Button variant="ghost" onClick={change}>
                {hosted ? "Back to books" : "Change excerpt"}
              </Button>
            </div>
          </section>
        )}
      </article>
    </main>
  )
}
