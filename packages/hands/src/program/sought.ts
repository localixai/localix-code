/**
 * What a program asks for by a pattern or by what it is, `{ role: 'button', name: 'Send' }`, found as the one thing that is meant: looked for again while there is none, as one that is named is.
 */
import type { Found, Target } from '../acting.ts'
import type { Purpose } from '../control.ts'
import { likelier, named } from '../controls.ts'
import type { PagePort } from '../page.ts'
import { isWanted, placeOf } from './things.ts'
import type { Part, Tree } from './tree.ts'
import { controlsOf, outermost, shortOf } from './tree.ts'
import type { Watch } from './watch.ts'

/** So long what was read of a window is what it shows, with nothing done meanwhile. */
export const FRESH_MS = 250
/** So often at most what is waited for is looked at. */
export const SOON_MS = 30

/** A window as something is looked for in it. */
interface Window {
  readonly watch: Watch
  readonly page: PagePort
  readonly tree: (part?: unknown, all?: boolean) => Promise<Tree>
  readonly parts: (
    what: unknown,
    wants: 'all' | 'any',
  ) => Promise<{ readonly epoch: string; readonly found: readonly Part[] }>
  readonly forget: () => void
}

export const quoted = (words: string): string => `“${words}”`

/** So many of several are told of. */
const TOLD_OF = 8

const several = (all: readonly Part[], said: string): string => {
  const told = all
    .slice(0, TOLD_OF)
    .map((part, at) => `[${at}] ${part.role} ${quoted(shortOf(part))}`)
  const more = all.length > TOLD_OF ? `, and ${all.length - TOLD_OF} more` : ''
  return `${all.length} are ${said}: ${told.join(', ')}${more}. Name one of them, or act on each of \`all(…)\``
}

/** What a program has named, in the words of one line. */
export function saidOf(what: unknown): string {
  if (typeof what === 'string') return quoted(what)
  if (what instanceof RegExp) return String(what)
  if (placeOf(what) !== null || !isWanted(what)) return 'it'
  const { role, name, text } = what
  const said = name ?? text
  const words = typeof said === 'string' ? quoted(said) : said instanceof RegExp ? String(said) : ''
  return [typeof role === 'string' ? role : '', words].filter(Boolean).join(' ')
}

/** Of what is so the one that is called that: its words are taken as those of `click('…')` are, and “Delete” is not Delete All, whatever is said beside of what it is. */
async function calledSo(
  window: Window,
  what: Readonly<Record<string, unknown>>,
  words: string,
  op: Purpose,
): Promise<Found> {
  const { name: _name, text: _text, ...is } = what
  const { epoch, found } = await window.parts(is, 'any')
  const refs = new Set(found.map(({ ref }) => ref))
  const { parts } = await window.tree(what['in'])
  const all = controlsOf(parts).filter(({ ref }) => refs.has(ref))
  return { ...named(all, words, op), epoch }
}

/** Of what is so the one that is meant by a pattern, or by no name at all. */
async function meantBy(window: Window, what: RegExp | object, op: Purpose): Promise<Found> {
  const { epoch, found } = await window.parts(what, 'any')
  const isActed = found.filter(({ ref }) => ref !== null)
  const meant = outermost(likelier(isActed, op))
  const [one, ...others] = meant
  if (one !== undefined)
    return others.length === 0
      ? { ref: one.ref ?? '', epoch }
      : { why: several(meant, saidOf(what)), epoch }
  const isRead = found.length > 0 ? ' to act on, only words that are read' : ''
  return { why: `there is no ${saidOf(what)}${isRead}`, none: true, epoch }
}

/** The one thing that is so; it throws where there is none, or several. */
export async function lookedFor(
  window: Window,
  what: RegExp | object,
  op: Purpose,
): Promise<Target> {
  const { watch, page } = window
  const end = watch.now() + watch.late()
  const words = isWanted(what) ? (what['name'] ?? what['text']) : null
  for (;;) {
    const one =
      isWanted(what) && typeof words === 'string' && op !== 'in'
        ? await calledSo(window, what, words, op)
        : await meantBy(window, what, op)
    if ('ref' in one) {
      if (one.near !== undefined && typeof words === 'string') watch.took(words, one.near)
      return one
    }
    const left = end - watch.now()
    if (one.none !== true || left <= 0) throw new Error(one.why)
    window.forget()
    await page.changed?.(Math.min(left, FRESH_MS))
    await watch.rest(SOON_MS)
  }
}
