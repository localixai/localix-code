/**
 * The texts the diff view shows, pure: each `diff` effect stores a before and an after under a
 * fresh number, and the oldest are forgotten past a bound, so long sessions do not grow memory.
 * A side is addressed by its number and `before`/`after`, which the URI's query carries.
 */
const DIFF_SIDES = ['before', 'after'] as const
export type DiffSide = (typeof DIFF_SIDES)[number]

const MAX_DIFFS = 128

export class DiffStore {
  private readonly diffs = new Map<number, Readonly<Record<DiffSide, string>>>()
  private next = 1

  constructor(private readonly limit: number = MAX_DIFFS) {}

  /** Stores both sides; returns their number. */
  put(before: string, after: string): number {
    const id = this.next
    this.next += 1
    this.diffs.set(id, { before, after })
    for (const oldest of this.diffs.keys()) {
      if (this.diffs.size <= this.limit) break
      this.diffs.delete(oldest)
    }
    return id
  }

  /** The side's text, or null once forgotten. */
  get(id: number, side: DiffSide): string | null {
    return this.diffs.get(id)?.[side] ?? null
  }
}

/** `3:after` → its number and side; null for anything else. */
export function parseSideQuery(
  query: string,
): { readonly id: number; readonly side: DiffSide } | null {
  const match = /^(\d+):(before|after)$/.exec(query)
  if (match === null) return null
  const side = DIFF_SIDES.find((name) => name === match[2])
  return side === undefined ? null : { id: Number(match[1]), side }
}
