/**
 * The window a program ends in, as the agent is told it. After what went as it was said that is what the program has changed there, against the window as the
 * call before left it: what the agent has done itself it knows, and is not told again. After what did not go it is all the agent does not know of it yet.
 */
import { diffLines, folded as unread, Seen } from '../changes.ts'
import type { Line } from '../changes.ts'
import type { Known } from '../known.ts'
import { NOTHING_READ } from '../known.ts'
import type { PagePort } from '../page.ts'
import { outlineText } from '../reading.ts'

/** Lines of what has changed at most; past them the window is told whole. */
const CHANGES = 40
/** Of so many lines in a row that are gone the first are told. */
const GONE = 2
/** So many lines before a control and after it are told of a window nobody has read; and of one where that control is no more. */
const ABOUT = 6
const BRIEF = 16
/** So many rows of a list are told of it there: enough to see what it is of. */
const ROWS = 2
const FOCUS = ' [focused]'

const deepOf = (line: string): number => line.length - line.trimStart().length

/** A line of an outline: what is there, how it is, what it holds. */
const ONE = /^\s*- \w+(?: "(.*?)")?((?: \[[^\]]*\])*)(?:: (.*))?$/

/** What stands in a bar by its name, or by its ref where it has none; what is off, and what a field holds, beside it. */
function inBar(line: string): string {
  const [, name = '', states = '', value] = ONE.exec(line) ?? []
  const ref = /\[e\d+\]/.exec(states)?.[0] ?? ''
  const off = states.includes('[disabled]') ? ' (off)' : states.includes('[checked]') ? ' (on)' : ''
  return `${name === '' ? ref : name}${off}${value === undefined ? '' : `: ${value}`}`
}

/** Whether the line only says what the control after it is called. */
const isLabel = (line: string, next: string | undefined): boolean => {
  const said = /^\s*- text "(.*)"$/.exec(line)?.[1]
  return (
    said !== undefined &&
    next !== undefined &&
    !/- text /.test(next) &&
    ONE.exec(next)?.[1] === said
  )
}

/** The window in fewer lines: a bar on one, since it is the same whatever the window shows, and a label with what it is of. */
export function folded(whole: string): string {
  const lines = whole.split('\n')
  const state = lines.filter((line, at) => !isLabel(line, lines[at + 1])).join('\n')
  const out: string[] = []
  let bar: { readonly deep: number; readonly names: string[] } | null = null
  const end = () => {
    if (bar !== null && bar.names.length > 0)
      out.push(`${out.pop() ?? ''}: ${bar.names.join(', ')}`)
    bar = null
  }
  for (const line of state.split('\n')) {
    if (bar !== null && deepOf(line) > bar.deep) {
      bar.names.push(inBar(line))
      continue
    }
    end()
    out.push(line)
    if (/^\s*- toolbar\b/.test(line)) bar = { deep: deepOf(line), names: [] }
  }
  end()
  return out.join('\n')
}

const NOTHING = '### Page: nothing has changed by it'

/** How a program came to its end. */
export interface Ending {
  readonly missed: boolean
  /** The control something was done with last; null, none was. */
  readonly last: string | null
}

/** A line as it is compared: where the keys go is told apart, and a list that is drawn anew has other refs for the same things, which are known by their words. */
const bare = (line: string): string => line.replace(FOCUS, '').replace(/ \[e\d+\]/, '')

/** What of a window is no line of its outline: its heading, and where it is. */
function parted(state: string): { readonly head: string; readonly lines: readonly string[] } {
  const [title = '', where = '', ...lines] = state.split('\n')
  return { head: `${title}\n${where}`, lines }
}

/** Bars and lists by their first lines: what a window is of stands beside them. */
function briefly(lines: readonly string[]): readonly string[] {
  const out: string[] = []
  let within: { readonly deep: number; readonly most: number; told: number } | null = null
  for (const line of lines) {
    if (within !== null && deepOf(line) <= within.deep) within = null
    if (within === null || within.told < within.most) out.push(line)
    if (within !== null) within.told += 1
    else if (/^\s*- (?:tree|list|table|toolbar)\b/.test(line))
      within = { deep: deepOf(line), most: / toolbar\b/.test(line) ? 0 : ROWS, told: 0 }
  }
  return out
}

/** The lines about one control: enough to see what a press on it came to; where it is no more, what the window is of. */
function round(whole: string, ref: string): string {
  const state = folded(whole)
  const { head, lines } = parted(state)
  const at = lines.findIndex((line) => line.includes(`[${ref}]`))
  const shown =
    at < 0 ? briefly(lines).slice(0, BRIEF) : lines.slice(Math.max(0, at - ABOUT), at + ABOUT + 1)
  const left = lines.length - shown.length
  if (left < ABOUT) return state
  return [head, ...shown, `… ${left} more lines: look() tells them`].join('\n')
}

/** The changed lines, each run of them after the line it stands under; what is gone is told by its first lines. */
function told(lines: readonly Line[]): readonly string[] {
  const out: string[] = []
  let gone = 0
  const endGone = () => {
    if (gone > GONE) out.push(`- … ${gone - GONE} more lines gone`)
    gone = 0
  }
  for (const [at, { mark, text }] of lines.entries()) {
    if (mark !== '-') endGone()
    if (mark === ' ') continue
    const above = lines[at - 1]
    if (above?.mark === ' ') out.push(`  ${above.text}`)
    if (mark === '-') gone += 1
    if (mark === '+' || gone <= GONE) out.push(`${mark} ${text}`)
  }
  endGone()
  return out
}

const focusOf = (lines: readonly string[]): string | undefined =>
  lines.find((line) => line.includes(FOCUS))

/** What has changed from `before` to `now`; null, it is told whole. */
export function changed(before: string, now: string): string | null {
  const [was, is] = [parted(before), parted(now)]
  if (was.head !== is.head) return null
  const lines = diffLines(was.lines.map(bare), is.lines.map(bare))
  if (lines === null) return null
  // They were compared without their refs, which the agent acts by.
  let at = 0
  const whole = lines.map((line) =>
    line.mark === '-' ? line : { ...line, text: is.lines[at++]?.replace(FOCUS, '') ?? line.text },
  )
  const said = told(whole)
  if (said.length > CHANGES) return null
  const keys = focusOf(is.lines)
  const moved =
    keys === undefined || bare(keys) === bare(focusOf(was.lines) ?? '')
      ? []
      : [`the keys go to: ${keys.trim()}`]
  if (said.length === 0) return [NOTHING, ...moved].join('\n')
  return ['### Page: what has changed (untrusted content)', ...said, ...moved].join('\n')
}

/** What the agent has been told of a window, and how the last call left it. */
export class Told {
  private readonly left = new Map<string, string>()

  constructor(private readonly known: () => Map<string, Known>) {}

  /** The window of `key` as its page has it now. */
  async now(key: string, page: PagePort, { missed, last }: Ending): Promise<string> {
    const seen = await page.snapshot()
    const now = outlineText(seen)
    const before = this.left.get(key)
    const known = this.of(key)
    const whole = known.seen?.page ?? null
    this.left.set(key, now)
    this.known().set(key, { ...known, issued: seen.epoch })
    const against = missed ? whole : (before ?? whole)
    const changes = against === null ? null : changed(against, now)
    if (changes !== null) return changes
    if (whole === null && !missed && last !== null) return round(now, last)
    this.known().set(key, { ...known, seen: Seen.read(now), issued: seen.epoch })
    return folded(whole === null ? now : unread(whole, now))
  }

  /** A program has printed the window whole. */
  read(key: string, text: string, epoch: string): void {
    this.left.set(key, text)
    this.known().set(key, { ...this.of(key), seen: Seen.read(text), issued: epoch })
  }

  /** Reads it for the next call to be told against, while nobody waits for that. */
  async keep(key: string, page: PagePort): Promise<void> {
    const seen = await page.snapshot()
    this.left.set(key, outlineText(seen))
  }

  private of(key: string): Known {
    return this.known().get(key) ?? NOTHING_READ
  }
}
