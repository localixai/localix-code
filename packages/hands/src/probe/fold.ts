/**
 * An outline held to what is read of it. A page's menus, footers and long lists are told by their
 * first lines and how many more there are, under a ref that opens them, before anything of what
 * the page is about is cut: what stands around the page's matter first, then its longest lists,
 * each only by as much as it takes for the rest to fit.
 */
import { refOf } from './refind'
import type { Loose } from './seen'

/** One line of an outline: how deep it stands, and what it says. */
export interface Line {
  readonly depth: number
  readonly text: string
}

/** A part of the page that may be told short: its lines from `from` up to `to`. */
export interface Region {
  readonly e: Loose
  readonly role: string
  readonly from: number
  readonly to: number
}

/** What is told short, first to last, and how many of its lines are kept whatever happens. */
const ORDER: readonly { readonly roles: RegExp; readonly least: number }[] = [
  { roles: /^(navigation|contentinfo|complementary)$/, least: 6 },
  { roles: /^banner$/, least: 8 },
  { roles: /^(list|table|grid|listbox|menu|tree)$/, least: 12 },
]

const sizeOf = (line: Line): number => line.text.length + 2 * Math.min(line.depth, 12) + 3

const NOTE = 70

class Outline {
  private readonly kept: (Line | null)[]
  size: number

  constructor(private readonly lines: readonly Line[]) {
    this.kept = [...lines]
    this.size = lines.reduce((sum, line) => sum + sizeOf(line), 0)
  }

  /** The end of `region` left out, back to `least` lines of it, by no more than brings the whole
   *  to `most`. */
  fold({ e, role, from, to }: Region, least: number, most: number): void {
    let gone = 0
    let first = to
    for (let at = to - 1; at > from + least && this.size + NOTE > most; at--) {
      const line = this.kept[at]
      first = at
      if (!line) continue
      this.size -= sizeOf(line)
      this.kept[at] = null
      gone++
    }
    if (gone === 0) return
    const text = `… ${gone} more lines in this ${role}: \`within\` ${refOf(e)} reads them`
    this.kept[first] = { depth: (this.lines[from]?.depth ?? 0) + 1, text }
    this.size += NOTE
  }

  left(): Line[] {
    return this.kept.filter((line) => line !== null)
  }
}

/** `lines` within `most` characters, its regions told short in their order while they do not fit.
 *  A list around the whole page is how it is laid out, and what is in it is told short instead. */
export function folded(lines: readonly Line[], regions: readonly Region[], most: number): Line[] {
  const outline = new Outline(lines)
  const long = ({ from, to }: Region): number => to - from
  const around = (one: Region): boolean =>
    regions.some(
      (other) => other !== one && other.from > one.from && other.to <= one.to && long(other) > 12,
    )
  for (const { roles, least } of ORDER) {
    const of = regions
      .filter((one) => roles.test(one.role) && long(one) > least + 3)
      .toSorted((a, b) => Number(around(a)) - Number(around(b)) || long(b) - long(a))
    for (const region of of) if (outline.size > most) outline.fold(region, least, most)
  }
  return outline.left()
}
