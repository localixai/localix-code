/**
 * The letters a harness is drawn with when the daemon sends no mark for it: the first letter of
 * its name, or the first of each of two words (`Gemini CLI` → `GC`). Pure.
 */
const first = (word: string | undefined): string => word?.charAt(0) ?? ''

export function monogram(name: string): string {
  const words = name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
  const letters = words.length >= 2 ? first(words[0]) + first(words[1]) : first(words[0])
  return letters.toUpperCase() || '?'
}
