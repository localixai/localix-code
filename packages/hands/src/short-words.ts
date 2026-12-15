/**
 * A short step's words: a step written as a string split as a shell splits it (quotes, a
 * backslash outside single quotes, no substitution), and how near a mistyped command is.
 */

const unclosed = (text: string): Error => new Error(`a quote is not closed in \`${text}\``)

/** Inside single quotes all is kept; inside double quotes all but `\"` and `\\`. Returns the
 *  index after the closing quote. */
function quoted(text: string, from: number, close: string): { word: string; next: number } {
  let word = ''
  let at = from
  for (;;) {
    const c = text[at++]
    if (c === undefined) throw unclosed(text)
    if (c === close) return { word, next: at }
    const escaped = close === '"' && c === '\\'
    const after = text[at]
    if (escaped && after === undefined) throw unclosed(text)
    if (escaped && (after === '"' || after === '\\')) {
      word += after
      at++
    } else word += c
  }
}

/** `text` as a shell's words; nothing is substituted, so `$HOME` stays. */
export function words(text: string): string[] {
  const out: string[] = []
  let word = ''
  // A word was begun, even an empty one (`""`).
  let begun = false
  let at = 0
  while (at < text.length) {
    const c = text[at++] ?? ''
    if (c === "'" || c === '"') {
      const read = quoted(text, at, c)
      word += read.word
      at = read.next
      begun = true
    } else if (c === '\\') {
      word += text[at++] ?? ''
      begun = true
    } else if (/\s/.test(c)) {
      if (begun) out.push(word)
      word = ''
      begun = false
    } else {
      word += c
      begun = true
    }
  }
  if (begun) out.push(word)
  return out
}

/** How many characters must change to make `a` into `b`. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) {
      next.push(
        Math.min(
          (row[j] ?? 0) + (a[i] === b[j] ? 0 : 1),
          (row[j + 1] ?? 0) + 1,
          (next[j] ?? 0) + 1,
        ),
      )
    }
    row = next
  }
  return row[b.length] ?? 0
}
