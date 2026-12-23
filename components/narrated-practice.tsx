"use client"

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import Link from "next/link"
import { BookOpen, Ellipsis, Volume2, VolumeX } from "lucide-react"
import { PreviewThemeToggle } from "@/components/preview-theme-toggle"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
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
import { focusReturn, freshReturn } from "@/lib/practice/focus-return"
import {
  CueBankStore,
  PreparedAudioPlayer,
} from "@/lib/practice/prepared-audio-player"
import {
  defaultTypeThrough,
  defaultReadbackWords,
  maxReadbackWords,
} from "@/lib/practice/readback"
import {
  loadHostedEdition,
  type HostedEdition,
  type HostedPassage,
} from "@/lib/practice/hosted-edition"
import {
  voices,
  defaultVoice,
  loadVoice,
  saveVoice,
  subscribeVoice,
  type Voice,
  type VoiceProfile,
} from "@/lib/practice/voice"
import { excerpts } from "@/lib/practice/excerpt"
import {
  loadReadingPlace,
  saveReadingPlace,
} from "@/lib/practice/reading-place"

function createHostedPlayer(
  url: string,
  target: string,
  banks: CueBankStore,
  privatePreview: boolean,
  profile?: VoiceProfile
) {
  return new PreparedAudioPlayer(
    {
      url,
      ...(profile
        ? { identity: profile, bank: () => banks.load(profile) }
        : {}),
    },
    target,
    privatePreview
  )
}

export function NarratedPractice({
  aliceAudioUrl,
  aliceEditionUrl,
  focusRoute,
  onFocusExit,
  privatePreview = false,
}: {
  aliceAudioUrl?: string
  aliceEditionUrl?: string
  focusRoute?: "reader" | "settings"
  onFocusExit?: () => void
  privatePreview?: boolean
}) {
  const focus = focusRoute !== undefined
  const settings = focusRoute === "settings"
  const [session] = useState(
    () => new PracticeSession({ now: () => performance.now() })
  )
  const s = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot
  )
  const [book, setBook] = useState<Omit<(typeof excerpts)[number], "rights">>(
      excerpts[0]
    ),
    [pack, setPack] = useState<File | null>(null)
  const selectedVoice = useSyncExternalStore(
    subscribeVoice,
    loadVoice,
    () => defaultVoice
  )
  const [activeVoice, setActiveVoice] = useState<Voice>(defaultVoice)
  const [banks] = useState(() => new CueBankStore(privatePreview))
  const [lookahead, setLookahead] = useState(true)
  const [nextLoad, setNextLoad] = useState<{
    id: string
    voice: Voice
    ready?: boolean
    error?: string
  }>()
  const [hosted, setHosted] = useState(false)
  const [edition, setEdition] = useState<HostedEdition>()
  const [editionError, setEditionError] = useState("")
  const [editionRetry, setEditionRetry] = useState(0)
  const [passageId, setPassageId] = useState("")
  const [readingPlaceNote, setReadingPlaceNote] = useState("")
  const preloaded = useRef<
    | { id: string; voice: Voice; audio: PreparedAudioPlayer }
    | undefined
  >(undefined)
  const passages =
    edition?.chapters.flatMap((chapter) =>
      chapter.passages.map((passage) => ({ ...passage, chapter }))
    ) ?? []
  const passageIndex = passages.findIndex((passage) => passage.id === passageId)
  const active = hosted ? passages[passageIndex] : undefined
  const nextPassage = active ? passages[passageIndex + 1] : undefined
  useEffect(() => {
    if (!aliceEditionUrl) return
    const controller = new AbortController()
    void loadHostedEdition(
      new URL(aliceEditionUrl, window.location.href).href,
      controller.signal,
      privatePreview
    ).then(
      (value) => {
        if (!controller.signal.aborted) setEdition(value)
      },
      (error) => {
        if (!controller.signal.aborted)
          setEditionError(String(error.message ?? error))
      }
    )
    return () => controller.abort()
  }, [aliceEditionUrl, editionRetry, privatePreview])
  const [panel, setPanel] = useState(""),
    [focused, setFocused] = useState(false)
  const [through, setThrough] = useState(defaultTypeThrough),
    [minimum, setMinimum] = useState(defaultReadbackWords)
  const [activeThrough, setActiveThrough] = useState(defaultTypeThrough)
  const [largeText, setLargeText] = useState(false)
  const currentThrough = focus ? activeThrough : through
  const pointerInControls = useRef(false)
  const input = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null),
    summary = useRef<HTMLHeadingElement>(null),
    startButton = useRef<HTMLButtonElement>(null),
    picker = useRef<HTMLSelectElement>(null)
  const chooser = s.phase === "chooser",
    results = s.phase === "results" && (!s.reading || !!active),
    practicing = !chooser && (!results || s.reading),
    loading = s.audioStatus === "loading",
    failed = s.audioStatus === "failed"
  const modern = hosted && edition?.version === 2
  const nextId = nextPassage?.id,
    nextText = nextPassage?.text,
    nextUrl =
      edition?.version === 2
        ? nextPassage?.audio?.[selectedVoice]
        : nextPassage?.audioUrl
  const canPreload = modern
    ? s.audioStatus !== "loading"
    : s.audioStatus === "ready"
  const nextProfile = edition?.voices?.find(
    (profile) => profile.voice === selectedVoice
  )
  useEffect(() => {
    if (!lookahead || !nextId || !nextText || !nextUrl || !canPreload)
      return
    if (modern && !nextProfile?.cueBankUrl) return
    const next = {
      id: nextId,
      voice: selectedVoice,
      audio: createHostedPlayer(
        nextUrl,
        nextText,
        banks,
        privatePreview,
        nextProfile
      ),
    }
    preloaded.current = next
    next.audio.observeLoad(() => {
      if (preloaded.current === next)
        setNextLoad({ id: nextId, voice: selectedVoice })
    })
    void next.audio.preload()?.then(
      () => {
        if (preloaded.current === next)
          setNextLoad({ id: nextId, voice: selectedVoice, ready: true })
      },
      (error) => {
        if (preloaded.current === next)
          setNextLoad({
            id: nextId,
            voice: selectedVoice,
            error: String(error.message ?? error),
          })
      }
    )
    return () => {
      if (preloaded.current === next) {
        preloaded.current = undefined
        next.audio.dispose()
      }
    }
  }, [
    nextId,
    nextText,
    nextUrl,
    nextProfile,
    selectedVoice,
    banks,
    privatePreview,
    canPreload,
    lookahead,
    modern,
  ])
  const letters = Array.from(s.typed),
    elapsed = Math.floor((s.results?.elapsedMs ?? 0) / 1000)
  const resume = () => input.current?.focus({ preventScroll: true })
  useEffect(() => () => session.exit(), [session])
  useEffect(() => {
    if (settings) return
    if (practicing) input.current?.focus({ preventScroll: true })
    if (results) summary.current?.focus({ preventScroll: true })
  }, [practicing, results, settings])
  useEffect(() => {
    if (panel === "books") picker.current?.focus()
  }, [panel])
  useEffect(() => {
    if (!s.reading || settings) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        session.skipReadback()
        input.current?.focus()
      }
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [s.reading, session, settings])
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
  function startHosted(
    nextBook: typeof book,
    audio?: PreparedAudioPlayer,
    cues?: PreparedAudioPlayer
  ) {
    setHosted(true)
    setPack(null)
    setBook(nextBook)
    setPanel("")
    if (focus) setActiveThrough(through)
    void session.start(
      nextBook.text,
      audio,
      edition?.version === 2
        ? {
            cues,
            ...(focus && {
              readback: { typeThrough: through, minimumWords: minimum },
            }),
          }
        : undefined
    )
  }
  function openPassage(passage: HostedPassage, note = "") {
    if (!edition) return
    setReadingPlaceNote(note)
    setPassageId(passage.id)
    const next = preloaded.current
    preloaded.current = undefined
    const matches =
      next?.id === passage.id && next.voice === selectedVoice
    if (next && !matches) next.audio.dispose()
    setActiveVoice(selectedVoice)
    const profile = edition.voices?.find(
      (profile) => profile.voice === selectedVoice
    )
    const url =
      edition.version === 2 ? passage.audio?.[selectedVoice] : passage.audioUrl
    startHosted(
      { ...edition, text: passage.text },
      matches
        ? next.audio
        : url && (edition.version === 1 || profile?.cueBankUrl)
          ? createHostedPlayer(url, passage.text, banks, privatePreview, profile)
          : undefined,
      profile?.cueBankUrl ? banks.player(profile) : undefined
    )
    requestAnimationFrame(resume)
  }
  function openAlice() {
    if (edition) {
      const place = loadReadingPlace(edition)
      openPassage(place.passage, place.note)
      return
    }
    if (!aliceAudioUrl || aliceEditionUrl) return
    const alice = excerpts.find((b) => b.id === "alice")!
    startHosted(
      alice,
      new PreparedAudioPlayer({ url: aliceAudioUrl }, alice.text)
    )
  }
  const openFocusBook = useEffectEvent(() => {
    if (!hosted) openAlice()
  })
  useEffect(() => {
    if (focusRoute !== "reader" || !edition) return
    const frame = requestAnimationFrame(() => openFocusBook())
    return () => cancelAnimationFrame(frame)
  }, [focusRoute, edition])

  function continuePassage() {
    if (!nextPassage || session.state.phase !== "results") return
    openPassage(nextPassage)
    if (focus)
      requestAnimationFrame(() =>
        document.getElementById("passage")?.scrollIntoView({ block: "nearest" })
      )
  }
  const handleFocusReturn = useEffectEvent((event: KeyboardEvent) => {
    if (
      !focusReturn(
        {
          key: event.key,
          defaultPrevented: event.defaultPrevented,
          repeat: event.repeat,
          isComposing: event.isComposing,
          keyCode: event.keyCode,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          target: event.target instanceof Element ? event.target : null,
        },
        {
          settings,
          complete: session.state.phase === "results",
          hasNext: !!nextPassage,
        }
      )
    )
      return
    event.preventDefault()
    continuePassage()
  })
  useEffect(() => {
    if (focusRoute !== "reader") return
    const keydown = (event: KeyboardEvent) => handleFocusReturn(event)
    window.addEventListener("keydown", keydown)
    return () => window.removeEventListener("keydown", keydown)
  }, [focusRoute])

  function attempt(character: string) {
    const before = session.state.attempts
    session.attempt(character)
    if (edition && active && session.state.attempts > before) {
      if (session.state.phase === "results")
        saveReadingPlace(edition, nextPassage?.id ?? active.id)
      else if (before === 0) saveReadingPlace(edition, active.id)
    }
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
    if (onFocusExit) {
      onFocusExit()
      return
    }
    session.exit()
    if (hosted) setBook(excerpts[0])
    setHosted(false)
    setPassageId("")
    setPanel("")
    requestAnimationFrame(() => startButton.current?.focus())
  }
  function restart() {
    void session.restart()
    requestAnimationFrame(resume)
  }
  const chapterContext =
    active &&
    `${active.chapter.title} · Passage ${active.chapter.passages.findIndex((p) => p.id === active.id) + 1} of ${active.chapter.passages.length}`
  const chapterNavigation = active && edition && (
    <section className="grid gap-2" aria-label="Chapter navigation">
      <Label htmlFor="chapters">Choose a chapter</Label>
      <NativeSelect
        id="chapters"
        value=""
        onChange={(event) => {
          const chapter = edition.chapters.find(
            (chapter) => chapter.id === event.target.value
          )!
          openPassage(chapter.passages[0])
        }}
      >
        <NativeSelectOption value="" disabled>
          Jump to chapter…
        </NativeSelectOption>
        {edition.chapters.map((chapter) => (
          <NativeSelectOption key={chapter.id} value={chapter.id}>
            {chapter.title}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {!focus && (
        <p className="text-sm text-muted-foreground">{chapterContext}</p>
      )}
    </section>
  )
  return (
    <main
      data-lexipace="practice"
      className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-5 sm:px-12"
    >
      <header className="flex items-center justify-between border-b py-4">
        <div className="flex items-center gap-2">
          <BookOpen size={18} aria-hidden="true" />
          <span>Lexipace</span>
          {focus && (
            <span className="text-sm text-muted-foreground">
              Private preview · local reconstruction
            </span>
          )}
        </div>
        {!focus || settings ? (
          <PreviewThemeToggle />
        ) : (
          <Link
            prefetch={false}
            className={buttonVariants({ variant: "ghost" })}
            href="/practice/settings?book=alice"
          >
            Settings
          </Link>
        )}
      </header>
      {settings && (
        <div className="flex flex-wrap items-center justify-between gap-4 py-4">
          <h1 className="text-xl font-medium">Focus settings</h1>
          <Link
            prefetch={false}
            className={buttonVariants({ variant: "outline" })}
            href="/practice?book=alice"
          >
            Back to reading
          </Link>
        </div>
      )}
      <section
        hidden={focus && !settings}
        className="grid gap-2 py-4"
        aria-label="User configuration"
      >
        <Label htmlFor="voice">Voice for all books</Label>
        <NativeSelect
          id="voice"
          value={selectedVoice}
          onChange={(event) => {
            const voice = event.target.value as Voice
            saveVoice(voice)
          }}
        >
          {voices.map((voice) => (
            <NativeSelectOption key={voice.id} value={voice.id}>
              {voice.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {edition?.version === 2 && (
          <>
            <Label htmlFor="lookahead">Prepare next passage</Label>
            <NativeSelect
              id="lookahead"
              value={lookahead ? "1" : "0"}
              onChange={(event) => setLookahead(event.target.value === "1")}
            >
              <NativeSelectOption value="1">
                One passage ahead in selected voice
              </NativeSelectOption>
              <NativeSelectOption value="0">
                Off · current passage only
              </NativeSelectOption>
            </NativeSelect>
          </>
        )}
        {!focus && modern && <p role="status">Active voice: {activeVoice}</p>}
        {modern && selectedVoice !== activeVoice && (
          <p role="status">
            {focus
              ? "Voice changes start at the next passage."
              : `Pending voice: ${selectedVoice} · starts at the next passage.`}
          </p>
        )}
        {settings && (
          <>
            <Label htmlFor="focus-timing">During readback (next passage)</Label>
            <NativeSelect
              id="focus-timing"
              value={through ? "keep" : "pause"}
              onChange={(e) => setThrough(e.target.value === "keep")}
            >
              <NativeSelectOption value="keep">Keep typing</NativeSelectOption>
              <NativeSelectOption value="pause">
                Pause typing
              </NativeSelectOption>
            </NativeSelect>
            <Label htmlFor="focus-minimum">
              Minimum words per readback (next passage)
            </Label>
            <NativeSelect
              id="focus-minimum"
              value={minimum}
              onChange={(e) => setMinimum(Number(e.target.value))}
            >
              {Array.from({ length: maxReadbackWords }, (_, i) => (
                <NativeSelectOption key={i} value={i + 1}>
                  {i + 1}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Label htmlFor="focus-text-size">Text size</Label>
            <NativeSelect
              id="focus-text-size"
              value={largeText ? "large" : "default"}
              onChange={(e) => setLargeText(e.target.value === "large")}
            >
              <NativeSelectOption value="default">Default</NativeSelectOption>
              <NativeSelectOption value="large">Large</NativeSelectOption>
            </NativeSelect>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!active || s.audioStatus === "silent" || failed}
                onClick={() => void session.setMuted(s.audioStatus !== "muted")}
              >
                {s.audioStatus === "muted"
                  ? "Enable narration"
                  : "Turn narration off"}
              </Button>
              <Button
                variant="outline"
                onClick={() => session.setCuesMuted(!s.cuesMuted)}
              >
                {s.cuesMuted ? "Unmute cues" : "Mute cues"}
              </Button>
            </div>
          </>
        )}
        {!focus && !chooser && !modern && (
          <p className="text-sm text-muted-foreground">
            Private and legacy audio keeps its recorded voice.
          </p>
        )}
      </section>
      <article
        hidden={settings}
        className="mx-auto my-auto grid w-full max-w-[68ch] gap-7 py-12 sm:py-20"
        aria-labelledby="book-title"
      >
        {chooser && !hosted && aliceEditionUrl && !edition && (
          <section className="grid gap-2" aria-label="Hosted book preview">
            {editionError ? (
              <>
                <Alert variant="destructive">
                  <AlertTitle>Book couldn’t load</AlertTitle>
                  <AlertDescription>{editionError}</AlertDescription>
                </Alert>
                <Button
                  onClick={() => {
                    setEditionError("")
                    setEditionRetry((value) => value + 1)
                  }}
                >
                  Retry book
                </Button>
              </>
            ) : (
              <p role="status">Loading book…</p>
            )}
          </section>
        )}
        {!focus &&
          chooser &&
          !hosted &&
          (edition || (!aliceEditionUrl && aliceAudioUrl)) && (
            <section className="grid gap-2" aria-label="Hosted book preview">
              <p className="text-sm text-muted-foreground">
                {edition
                  ? edition.version === 2
                    ? "Text catalog · narration varies by passage and voice"
                    : "Prepared edition preview"
                  : "One prepared passage · preview, not the complete book"}
              </p>
              <Button onClick={openAlice}>
                {edition?.title ?? "Alice's Adventures in Wonderland"}
              </Button>
            </section>
          )}
        {hosted && !results && (
          <div className="grid gap-2">
            <Button variant="ghost" onClick={exit}>
              Back to books
            </Button>
            {loading && <p role="status">Preparing narration…</p>}
            {!focus && modern && s.audioLoad && (
              <p role="status">
                {loading
                  ? s.audioLoad.stage === "fetching"
                    ? "Narration asset ready · fetching audio…"
                    : "Narration fetched · decoding audio…"
                  : s.audioStatus === "ready" || s.narrationDeferred
                    ? "Narration decoded and ready"
                    : null}
              </p>
            )}
            {!focus && modern && lookahead && nextPassage && (
              <p role="status">
                {nextLoad &&
                nextLoad.id === nextId &&
                nextLoad.voice === selectedVoice
                  ? nextLoad.ready
                    ? "Next passage: narration asset ready"
                    : nextLoad.error
                      ? `Next passage: unavailable · ${nextLoad.error}`
                      : "Next passage: fetching narration"
                  : "Next passage: narration not prepared"}
              </p>
            )}
          </div>
        )}
        {active && readingPlaceNote && (
          <Alert role="status">
            <AlertDescription>{readingPlaceNote}</AlertDescription>
          </Alert>
        )}
        {!focus && chapterNavigation}
        <header hidden={focus && !active} className="grid gap-2">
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
        <div hidden={focus && !active} className="relative">
          <p
            id="passage"
            className={cn(
              "font-serif leading-relaxed whitespace-pre-wrap",
              largeText ? "text-3xl" : "text-[clamp(1.3rem,2.5vw,1.75rem)]"
            )}
            aria-label="Typing target"
          >
            {Array.from(book.text, (ch, i) => (
              <span
                key={i}
                className={cn(
                  i < letters.length &&
                    (letters[i] !== ch
                      ? "text-destructive underline decoration-wavy underline-offset-4"
                      : "text-muted-foreground"),
                  practicing &&
                    i === letters.length &&
                    "relative before:absolute before:inset-y-0 before:left-0 before:border-l-2 before:border-primary"
                )}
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
              readOnly={s.phase === "results" || (s.reading && !currentThrough)}
              autoComplete="off"
              spellCheck={false}
              onFocus={() => setFocused(true)}
              onBlur={(event) => {
                // Pointer focus must not reflow the centered controls between
                // pointerdown and click. Keyboard blur still offers Resume.
                if (
                  !modern ||
                  !pointerInControls.current ||
                  !(event.relatedTarget instanceof Element) ||
                  !event.relatedTarget.closest(
                    '[aria-label="Practice controls"]'
                  )
                )
                  setFocused(false)
              }}
              onClick={(e) =>
                e.currentTarget.setSelectionRange(
                  s.typed.length,
                  s.typed.length
                )
              }
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (focus
                    ? freshReturn(e.nativeEvent)
                    : !e.nativeEvent.isComposing) &&
                  s.target[letters.length] === "\n"
                ) {
                  e.preventDefault()
                  attempt("\n")
                }
                if (e.key === "Backspace") {
                  e.preventDefault()
                  session.backspace()
                }
              }}
              onInput={(e) => {
                const v = e.nativeEvent as InputEvent
                if (v.inputType === "insertText" && v.data) attempt(v.data)
              }}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
            />
          )}
        </div>
        {focus && (
          <>
            <p
              role="status"
              aria-atomic="true"
              className={cn(
                "text-sm text-muted-foreground",
                !active && "sr-only"
              )}
            >
              {chapterContext && `Chapter: ${chapterContext}`}
            </p>
            {chapterNavigation}
          </>
        )}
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
        {!focus && chooser && !hosted && (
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
          <section
            className="flex flex-wrap items-center gap-2"
            aria-label="Practice controls"
            onPointerDownCapture={() => {
              pointerInControls.current = true
            }}
            onPointerUpCapture={() => {
              pointerInControls.current = false
            }}
            onPointerCancel={() => {
              pointerInControls.current = false
            }}
            onBlur={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget) &&
                event.relatedTarget !== input.current
              )
                setFocused(false)
            }}
          >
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
                {modern
                  ? s.audioStatus === "muted"
                    ? "Enable narration"
                    : "Turn narration off"
                  : s.audioStatus === "muted"
                    ? "Unmute"
                    : "Mute"}
              </Button>
            )}
            {s.reading && (
              <>
                <span role="status" className="text-sm text-muted-foreground">
                  {s.phase === "results"
                    ? "Finishing readback"
                    : currentThrough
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
            {modern && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  session.setCuesMuted(!s.cuesMuted)
                  resume()
                }}
              >
                {s.cuesMuted ? "Unmute cues" : "Mute cues"}
              </Button>
            )}
            {modern && (!focus || s.cueStatus === "failed") && (
              <span role="status">
                {s.cueStatus === "ready"
                  ? "Matching cues ready"
                  : s.cueStatus === "loading"
                    ? "Preparing matching cues…"
                    : "Matching cues unavailable"}
              </span>
            )}
            {modern &&
              (s.audioStatus === "muted" || s.narrationActivation) &&
              s.attempts > 0 && (
                <span role="status">
                  {s.narrationActivation === "next-passage"
                    ? "Final sentence · narration will start at the next passage."
                    : s.narrationActivation === "next-sentence"
                      ? "Narration enabled · starts with the next sentence you type."
                      : s.narrationDeferred
                        ? "Narration ready · enable from the next sentence."
                        : "Narration off · enable from the next sentence."}
                </span>
              )}
            {modern && s.audioStatus === "silent" && (
              <span role="status">
                Narration unavailable for this voice. You can keep typing.
              </span>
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
            {active &&
              (nextPassage ? (
                <Button onClick={continuePassage}>
                  Continue{focus && <span aria-hidden="true"> ↵</span>}
                </Button>
              ) : (
                <p role="status">
                  You’ve reached the end of this edition. You can revisit any
                  chapter.
                </p>
              ))}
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
