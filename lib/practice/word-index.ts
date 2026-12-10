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
