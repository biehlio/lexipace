// Synthetic text/tone scenarios only; not the pinned Alice or rights approval.
export const partialPassages = [
  { id: "partial-opening", text: "Old words. New words. Last words." },
  { id: "partial-next", text: "Rest here." },
  { id: "partial-jump", text: "Jump ahead. Stay here." },
  { id: "partial-ending", text: "End now." },
]
export function partialEdition(profiles) {
  const passage = (p) => ({
    ...p,
    preparation: Object.fromEntries(
      profiles.map((p) => [p.voice, "/api/generation/prepare"])
    ),
  })
  return {
    version: 2,
    id: "synthetic-partial-edition",
    title: "Synthetic partial edition",
    author: "Local test fixture",
    source: "https://example.org/synthetic",
    sourceLabel: "Synthetic only, no real rights or fidelity approval",
    voices: profiles,
    chapters: [
      {
        id: "opening",
        title: "Opening",
        passages: partialPassages.slice(0, 2).map(passage),
      },
      {
        id: "ending",
        title: "Ending",
        passages: partialPassages.slice(2).map(passage),
      },
    ],
  }
}
