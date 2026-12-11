import type { HostedEdition, HostedPassage } from "./hosted-edition.ts"

type ReadingPlaceStorage = Pick<Storage, "getItem" | "setItem">
type StorageSource = () => ReadingPlaceStorage
const browserStorage: StorageSource = () => window.localStorage
const storageKey = (edition: HostedEdition) =>
  `lexipace:reading-place:${edition.id}`

export function loadReadingPlace(
  edition: HostedEdition,
  storage: StorageSource = browserStorage
): { passage: HostedPassage; note?: string } {
  const first = edition.chapters[0].passages[0]
  try {
    const saved = JSON.parse(storage().getItem(storageKey(edition)) ?? "null")
    if (
      saved?.version === 1 &&
      typeof saved.chapterId === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(saved.chapterId) &&
      typeof saved.passageId === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(saved.passageId)
    ) {
      const passage = edition.chapters
        .flatMap((chapter) => chapter.passages)
        .find((p) => p.id === saved.passageId)
      if (passage) return { passage }
      const chapter = edition.chapters.find((c) => c.id === saved.chapterId)
      return chapter
        ? {
            passage: chapter.passages[0],
            note: "This edition was updated. Your saved passage could not be identified, so you’re at the start of your last chapter.",
          }
        : {
            passage: first,
            note: "This edition was updated. Your saved chapter is no longer available, so you’re at the start of this edition.",
          }
    }
  } catch {
    // Storage can be blocked, full, or contain data from outside this app.
  }
  return { passage: first }
}

export function saveReadingPlace(
  edition: HostedEdition,
  passageId: string,
  storage: StorageSource = browserStorage
) {
  const chapter = edition.chapters.find((c) =>
    c.passages.some((p) => p.id === passageId)
  )
  if (!chapter) return
  try {
    storage().setItem(
      storageKey(edition),
      JSON.stringify({ version: 1, chapterId: chapter.id, passageId })
    )
  } catch {
    // Persistence is optional; a storage failure must not interrupt practice.
  }
}
