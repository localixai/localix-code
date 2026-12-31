/** Names that come near to one that is not there, so that a slip of the pen is told with what was meant. */

/** How many slips make one of the other: a letter too many, one missing, another one, two that changed places. */
function distance(a: string, b: string): number {
  let before: number[] = []
  let row = Array.from({ length: b.length + 1 }, (_, at) => at)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1
      const isTurned = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + same,
          isTurned ? (before[j - 2] ?? 0) + 1 : Infinity,
        ),
      )
    }
    before = row
    row = next
  }
  return row[b.length] ?? 0
}

/** The one of `all` that `name` was meant to be; null, none is near. */
export function near(name: string, all: readonly string[]): string | null {
  const wanted = name.toLowerCase()
  let best: { readonly one: string; readonly off: number } | null = null
  for (const one of all) {
    const is = one.toLowerCase()
    const off = is === wanted ? 0 : distance(wanted, is)
    if (
      off <= Math.max(1, Math.floor(Math.max(wanted.length, is.length) / 3)) &&
      off < (best?.off ?? Infinity)
    )
      best = { one, off }
  }
  return best?.one ?? null
}
