export function wordIndex(target: string) {
  return Array.from(
    target.matchAll(/[A-Za-z]+(?:['-][A-Za-z]+)*/g),
    (match) => ({
      start: match.index,
      end: match.index + match[0].length,
      text: match[0],
    })
  )
}

export function connectedPair(
  target: string,
  words: ReturnType<typeof wordIndex>,
  first: number
) {
  const a = words[first]
  const b = words[first + 1]
  if (!a || !b || target.slice(a.end, b.start) !== " ") return null
  const text = target.slice(a.start, b.end)
  return { text, key: `pair:${text}` }
}
