/**
 * What the small window's tools know of the app under it: which one it is, and what its agent has
 * read of it from one call to the next, which is what a press is asked about.
 */
import { boolean, fields, string } from '@localix-code/contracts'
import type { Control, ProbeAct, Snapshot } from '@localix-code/hands'
import { isSettings } from '@localix-code/ui'

/** The app an agent may reach: the shell's hold on its window, its name, and whether what changes
 *  something there is asked as it is in the system's settings. */
export interface AppUnder {
  readonly desk: number
  readonly name: string
  readonly settings: boolean
  /** It is a place of the system's own, which no app that comes in front takes the place of. */
  readonly stays?: true
  /** Shows again what its controls stand in, where that may have shut; false, nothing is known to. */
  readonly reopen?: () => Promise<boolean>
}

/** A control as it was read: what a press on it is of. */
export type Read = Pick<Control, 'role' | 'name' | 'of' | 'says' | 'leads'> & {
  /** Where several have its role and name, or it has no name: which of them it was, and of how many. */
  readonly nth?: Nth
}

export interface Nth {
  readonly at: number
  readonly among: number
}

/** Which each control in sight is of those that are called the same. */
export function counted(elements: readonly Control[]): ReadonlyMap<string, Nth> {
  const alike = new Map<string, string[]>()
  for (const { ref, role, name, away } of elements) {
    if (away === true) continue
    const key = `${role} ${name}`
    const same = alike.get(key)
    if (same === undefined) alike.set(key, [ref])
    else same.push(ref)
  }
  return new Map(
    [...alike.values()].flatMap((refs) =>
      refs.map((ref, at) => [ref, { at, among: refs.length }] as const),
    ),
  )
}

/** So many of the desk's looks are remembered: a ref of an older one is nobody's. */
const BOOKS = 4

/** What of an epoch every outline of one look at an app shares, whose refs are of one count. */
export const bookOf = (epoch: string): string => epoch.replace(/\.?[^.]*$/, '')

/** The controls that were read, by their refs. Where the person opened the window anew the refs begin
 *  anew too, and one of before is still known as what it was. */
class Controls {
  private readonly books = new Map<string, Map<string, Read>>()

  add({ epoch, elements }: Snapshot): void {
    const book = bookOf(epoch)
    const refs = this.books.get(book) ?? new Map<string, Read>()
    this.books.set(book, refs)
    const nths = counted(elements)
    for (const control of elements) {
      const nth = nths.get(control.ref) ?? refs.get(control.ref)?.nth
      refs.set(control.ref, { ...control, ...(nth === undefined ? {} : { nth }) })
    }
    const [oldest] = this.books.keys()
    if (this.books.size > BOOKS && oldest !== undefined) this.books.delete(oldest)
  }

  get({ ref, epoch }: Pick<ProbeAct, 'ref' | 'epoch'>): Read | undefined {
    return this.books.get(bookOf(epoch))?.get(ref)
  }
}

/** The app that is worked in by now, on the desk's hold of the one the person opened the window over: what
 *  is done in that one may bring another in front, and the work goes on there. */
interface Over {
  readonly desk: number
  readonly name: string
  readonly settings: boolean
}

export interface Known {
  /** null, the one the window was opened over. */
  over: Over | null
  readonly controls: Controls
  /** The control that opened the menu which is open now, and how it did; null, none is. */
  menu: { readonly of: Read; readonly by: ProbeAct } | null
  /** The size of the last picture it was shown, whose places it names; null, none yet. */
  picture: { readonly width: number; readonly height: number } | null
  /** The icon of the menu bar it pressed last, which opened what is acted in after; null, none yet. */
  opener: Opener | null
  /** The edge of the screen the pointer was rested at last. */
  edge: string | null
}

interface Opener {
  readonly control: Read
  readonly op: ProbeAct['op']
}

export const nothingKnown = (): Known => ({
  over: null,
  controls: new Controls(),
  menu: null,
  picture: null,
  opener: null,
  edge: null,
})

const opens = fields({ menu: boolean })
const answer = fields({ app: fields({ id: string, name: string }) })

/** Whether an answer of the desk's says that a menu is open in the app; null, it says nothing of it. */
export const menuIn = (reply: unknown): boolean | null => opens(reply)?.menu ?? null

/** Takes from an answer of the desk's which app it is of, and that no menu is open there. */
export function follow({ desk, stays }: AppUnder, known: Known, reply: unknown): void {
  if (menuIn(reply) === false) known.menu = null
  const app = stays === true ? null : (answer(reply)?.app ?? null)
  if (app === null) return
  const was = known.over
  known.over = { desk, name: app.name, settings: isSettings(app) }
  if (was === null || (was.desk === desk && was.name === app.name)) return
  // The menu that was open was in the other one.
  known.menu = null
}

/** The app that is worked in now, by its name and its rules. */
export const appNow = (under: AppUnder, { over }: Known): Pick<AppUnder, 'name' | 'settings'> =>
  over !== null && over.desk === under.desk && under.stays !== true ? over : under

/** What a question of the desk's is asked with. */
export type Args = Readonly<Record<string, unknown>>

export type Outline = (args?: Args) => Promise<Snapshot>
