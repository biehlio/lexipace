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

export function properPrefixes(word: string) {
  return Array.from({ length: word.length - 1 }, (_, i) => word.slice(0, i + 1))
}

export function prefixClipKey(prefix: string) {
  return `prefix:${prefix}`
}
