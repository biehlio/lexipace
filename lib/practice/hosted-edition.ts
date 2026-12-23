import { isVoice, type Voice, type VoiceProfile } from "./voice.ts"
import { fetchHostedAsset } from "./hosted-fetch.ts"
// IDs identify text independently of audio URLs. Schema version describes the
// manifest shape, not a text revision; reading-place persistence is separate.
export type HostedPassage = {
  id: string
  text: string
  audioUrl?: string
  audio?: Partial<Record<Voice, string>>
}
export type HostedChapter = {
  id: string
  title: string
  passages: HostedPassage[]
}
export type HostedEdition = {
  version: 1 | 2
  voices?: VoiceProfile[]
  id: string
  title: string
  author: string
  source: string
  sourceLabel: string
  chapters: HostedChapter[]
}

function invalid(): never {
  throw new Error("Invalid hosted edition manifest.")
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) invalid()
  return value
}
function id(value: unknown, seen = new Set<string>()): string {
  const key = text(value)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(key) || seen.has(key)) invalid()
  seen.add(key)
  return key
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || !value.length) invalid()
  return value
}
function assetUrl(value: unknown, base?: string): string {
  let url: URL
  try {
    url = new URL(text(value), base)
  } catch {
    return invalid()
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    invalid()
  return url.href
}

export async function loadHostedEdition(
  url: string,
  signal?: AbortSignal,
  privatePreview = false
): Promise<HostedEdition> {
  const response = await fetchHostedAsset(assetUrl(url), signal, privatePreview)
  if (!response.ok)
    throw new Error(`Book unavailable (HTTP ${response.status}).`)
  return normalizeHostedEdition(await response.json(), response.url)
}

export function normalizeHostedEdition(
  value: unknown,
  base: string
): HostedEdition {
  const edition = object(value)
  if (edition.version !== 1 && edition.version !== 2) invalid()
  let profiles: VoiceProfile[] | undefined
  if (edition.version === 2) {
    const seen = new Set<string>()
    profiles = list(edition.voices).map((value) => {
      const profile = object(value)
      if (
        profile.version !== 1 ||
        !isVoice(profile.voice) ||
        seen.has(profile.voice)
      )
        invalid()
      seen.add(profile.voice)
      const settings = object(profile.settings)
      if (
        typeof settings.speed !== "number" ||
        !Number.isFinite(settings.speed) ||
        settings.speed <= 0 ||
        settings.format !== "pcm_s16le" ||
        !Number.isInteger(settings.sampleRate) ||
        (settings.sampleRate as number) <= 0 ||
        settings.channels !== 1
      )
        invalid()
      return {
        version: 1,
        voice: profile.voice,
        profileId: id(profile.profileId),
        cueBankId: id(profile.cueBankId),
        provider: text(profile.provider),
        model: text(profile.model),
        settings: {
          speed: settings.speed,
          format: "pcm_s16le",
          sampleRate: settings.sampleRate as number,
          channels: 1,
        },
        ...(profile.cueBankUrl === undefined
          ? {}
          : { cueBankUrl: assetUrl(profile.cueBankUrl, base) }),
      }
    })
    if (seen.size !== 4) invalid()
  }
  const chapterIds = new Set<string>(),
    passageIds = new Set<string>()
  return {
    version: edition.version,
    ...(profiles ? { voices: profiles } : {}),
    id: id(edition.id),
    title: text(edition.title),
    author: text(edition.author),
    source: assetUrl(edition.source, base),
    sourceLabel: text(edition.sourceLabel),
    chapters: list(edition.chapters).map((value) => {
      const chapter = object(value)
      return {
        id: id(chapter.id, chapterIds),
        title: text(chapter.title),
        passages: list(chapter.passages).map((value) => {
          const passage = object(value)
          if (edition.version === 2 && passage.preparation !== undefined)
            invalid()
          const target = text(passage.text)
          // Preparation supplies the exact keyboard-ready target. Never silently
          // normalize here: that would break alignment with prepared audio.
          if (target !== target.trim() || !/^[\x20-\x7e\n]+$/.test(target))
            invalid()
          return {
            id: id(passage.id, passageIds),
            text: target,
            ...(edition.version === 1
              ? { audioUrl: assetUrl(passage.audioUrl, base) }
              : {
                  audio: Object.fromEntries(
                    Object.entries(
                      passage.audio === undefined ? {} : object(passage.audio)
                    ).map(([voice, url]) => {
                      if (!isVoice(voice)) invalid()
                      return [voice, assetUrl(url, base)]
                    })
                  ),
                }),
          }
        }),
      }
    }),
  }
}
