/**
 * A long text cut to a size a chip carries, at a line, with a line saying where it was cut.
 */
/** The most of a diff, a commit or a branch a chip carries. */
export const MAX_HISTORY_BYTES = 64 * 1024

/** Cuts `text` to `max` bytes at a line end, saying what was cut. */
export function capText(text: string, max: number, what: string): string {
  if (Buffer.byteLength(text, 'utf8') <= max) return text
  const cut = Buffer.from(text, 'utf8').subarray(0, max).toString('utf8')
  const end = cut.lastIndexOf('\n')
  return `${end > 0 ? cut.slice(0, end) : cut}\n(the ${what} is longer; cut at ${Math.round(max / 1024)} KiB)`
}
