export const voices = [
  { id: "af_bella", label: "American female · Bella" },
  { id: "am_michael", label: "American male · Michael" },
  { id: "bf_emma", label: "British female · Emma" },
  { id: "bm_george", label: "British male · George" },
] as const
export type Voice = (typeof voices)[number]["id"]
export const defaultVoice: Voice = "af_bella"
export const hostedCues = [
  "Uh!",
  "Ah!",
  "Eh!",
  "Oo!",
  "Ik!",
  "Ut!",
  "Ep!",
  "Op!",
  "Oi!",
] as const
export type AudioIdentity = {
  voice: Voice
  profileId: string
  cueBankId: string
}
export type VoiceProfile = AudioIdentity & {
  version: 1
  provider: string
  model: string
  settings: {
    speed: number
    format: "pcm_s16le"
    sampleRate: number
    channels: 1
  }
  cueBankUrl?: string
}

export function isVoice(value: unknown): value is Voice {
  return voices.some((voice) => voice.id === value)
}
let visitVoice: Voice | undefined
export function loadVoice(): Voice {
  if (visitVoice !== undefined) return visitVoice
  try {
    const saved = JSON.parse(
      window.localStorage.getItem("lexipace:voice") ?? "null"
    )
    if (saved?.version === 1 && isVoice(saved.voice)) return saved.voice
  } catch {
    /* Device storage is optional. */
  }
  return defaultVoice
}
export function subscribeVoice(listener: () => void) {
  const changed = (event: StorageEvent) => {
    // A null key is localStorage.clear(); other keys and sessionStorage are unrelated.
    if (event.key !== null && event.key !== "lexipace:voice") return
    try {
      if (event.storageArea !== window.localStorage) return
    } catch {
      // If storage is unavailable, retain this visit's preference.
      return
    }
    visitVoice = undefined
    listener()
  }
  window.addEventListener("storage", changed)
  window.addEventListener("lexipace:voice-change", listener)
  return () => {
    window.removeEventListener("storage", changed)
    window.removeEventListener("lexipace:voice-change", listener)
  }
}
export function saveVoice(voice: Voice) {
  visitVoice = voice
  try {
    window.localStorage.setItem(
      "lexipace:voice",
      JSON.stringify({ version: 1, voice })
    )
  } catch {
    /* A storage failure must not interrupt practice. */
  }
  window.dispatchEvent(new Event("lexipace:voice-change"))
}
