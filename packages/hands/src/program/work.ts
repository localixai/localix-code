/**
 * An app as a program works in it: what the program names is found there, what it does is done and heard of by the run, and what was
 * read is kept for as long as nothing may have changed it, so that a program may ask as many questions of a window as it likes.
 */
import { actOn, byName } from '../acting.ts'
import type { Acting, Found, Target } from '../acting.ts'
import { controlRef, isPoint, likelier, named } from '../controls.ts'
import type { Purpose } from '../control.ts'
import type { ControlAct } from '../controls.ts'
import type { Known } from '../known.ts'
import { inTheView } from '../known.ts'
import type { PagePort, Picture } from '../page.ts'
import type { Look } from './going.ts'
import { commandsBy, pathIn } from './menus.ts'
import { foundIn, isWanted, placeOf } from './things.ts'
import type { Part, Tree } from './tree.ts'
import { controlsOf, flat, inReach, namesakes, outermost, shortOf } from './tree.ts'

/** The app a program works in, as its functions reach it. */
export interface Place {
  /** What it is called now. */
  readonly name: () => string
  readonly page: () => PagePort
  readonly known: () => Known
  readonly shoot: () => Promise<Picture>
}

/** What a program has tried in a window. */
interface Deed {
  readonly page: PagePort
  /** It was done. */
  readonly isDone: boolean
  /** The control it was done on; null, it was none. */
  readonly ref: string | null
  /** The person has said yes to it. */
  readonly isAgreed: boolean
}

/** What a run is told of what its program does. */
export interface Watch {
  /** Throws once nothing more may be begun. */
  readonly goesOn: () => void
  /** What is being done now, in a few words. */
  readonly does: (what: string) => void
  /** Something was tried. */
  readonly did: (deed: Deed) => Promise<void>
  /** What there is to know beside that something was done: another app has come in front by it, a field shows it its own way. */
  readonly adds: (words: string) => void
  /** A list there holds more than anybody goes through at once: what was asked for may not be all. */
  readonly cuts: () => void
  /** Before `page` is read: a press nothing has come of yet may still bring something. */
  readonly lands: (page: PagePort) => Promise<void>
  /** A control was taken for the words it was named by, though it is called otherwise. */
  readonly took: (words: string, control: string) => void
  /** A window was read whole, as the program was told it. */
  readonly looked: (look: Look) => void
  /** A picture that goes with the answer. */
  readonly pictured: (picture: Picture) => void
  /** So long a thing is waited for that is not there: what the program has done may still bring it. */
  readonly late: () => number
  readonly now: () => number
  readonly rest: (ms: number) => Promise<unknown>
}

/** So long what was read of a window is what it shows, with nothing done meanwhile. */
const FRESH_MS = 250
/** So often at most what is waited for is looked at. */
const SOON_MS = 30

/** An act with what goes with it: what is written or picked, where a drag lets go. */
export type More = Pick<ControlAct, 'value'> & { readonly to?: unknown }

const isRef = (words: string): boolean => {
  const ref = controlRef(words)
  return ref !== null && (isPoint(ref) || /\d/.test(ref))
}

const quoted = (words: string): string => `“${words}”`

/** What was read of an app's window, which all its functions share. */
export class Kept {
  read: {
    readonly of: string
    readonly all: boolean
    readonly tree: Tree
    readonly at: number
  } | null = null
}

/** One function of a program's as it is carried out. It is of the run that called it, and stays of that one: another may have begun before this is over. */
export class Work {
  /** `run`: null where the functions are only counted, before there is one. */
  constructor(
    readonly place: Place,
    private readonly run: Watch | null,
    private readonly kept: Kept,
  ) {}

  get watch(): Watch {
    if (this.run === null) throw new Error('no program runs')
    return this.run
  }

  get page(): PagePort {
    return this.place.page()
  }

  /** Something was done, or may have been: what was read is read anew. */
  readonly forget = (): void => void (this.kept.read = null)

  /** The window, or a part of it; `all`: with what is scrolled away in its lists. */
  readonly tree = async (part?: unknown, all = false): Promise<Tree> => {
    this.watch.goesOn()
    const ref = part === undefined ? undefined : await this.within(part)
    const of = ref ?? ''
    await this.watch.lands(this.page)
    const kept = this.kept.read
    const isKept = kept?.of === of && this.watch.now() - kept.at < FRESH_MS
    if (isKept && (kept.all || !all || !kept.tree.cut)) return kept.tree
    const read = this.page.tree
    if (read === undefined) throw new Error('nothing is read by a program here')
    const tree = await read({ ...(ref === undefined ? {} : { within: ref }), all })
    this.kept.read = { of, all, tree, at: this.watch.now() }
    if (all && tree.cut) this.watch.cuts()
    return tree
  }

  /** What of the window, or of the part it is said to be in, is `what`: of what is in sight, and of all there is where that has none,
   *  or where every one is asked for. */
  readonly parts = async (
    what: unknown,
    wants: 'all' | 'any',
  ): Promise<{ readonly epoch: string; readonly found: readonly Part[] }> => {
    const part = isWanted(what) ? what['in'] : undefined
    const isAny = wants === 'any'
    const near = await this.tree(part, !isAny)
    const found = foundIn(flat(near.parts), what, isAny ? inReach : undefined)
    if (!isAny || !near.cut || found.length > 0) return { epoch: near.epoch, found }
    const whole = await this.tree(part, true)
    return { epoch: whole.epoch, found: foundIn(flat(whole.parts), what, inReach) }
  }

  /** The ref of a part that is to be looked in. */
  readonly within = async (what: unknown): Promise<string> => (await this.meant(what, 'in')).ref

  /** Does something there, for which the person is asked first where the program says so. */
  readonly doing = async <T>(
    what: string,
    asks: string | null,
    work: (at: Acting) => Promise<T>,
  ): Promise<T> => {
    const { watch, place } = this
    watch.goesOn()
    watch.does(what)
    const page = this.page
    page.asks?.(asks)
    this.forget()
    let isDone = false
    let ref: string | null = null
    try {
      const came = await work({ page, known: place.known() })
      isDone = true
      if (typeof came === 'string') ref = came
      return came
    } finally {
      this.forget()
      await watch.did({ page, isDone, ref, isAgreed: isDone && asks !== null })
    }
  }

  /** One act on one thing. */
  readonly act = async (
    op: ControlAct['op'],
    what: unknown,
    asks: string | null,
    more: More = {},
  ) => {
    const into = more.value === undefined ? '' : `${quoted(more.value.slice(0, 40))} into `
    await this.doing(`${SAID[op]} ${into}${saidOf(what)}`, asks, async ({ page }) => {
      const at = await this.meant(what, op)
      const to = more.to === undefined ? undefined : (await this.meant(more.to, op)).ref
      // It may have been ended while the thing was looked for.
      this.watch.goesOn()
      const { adds } = await actOn(page, op, at, to ?? more.value)
      if (adds !== undefined) this.watch.adds(adds)
      return at.ref
    })
  }

  /** Several fields of a form, each by its words: all of them are found in one look at it, and one that is not is looked for as any other. */
  readonly fills = async (
    all: readonly (readonly [string, string])[],
    asks: string | null,
  ): Promise<void> => {
    const { epoch, parts } = await this.tree()
    const controls = controlsOf(parts)
    const seen = all.map(([words]) => named(controls, words, 'type'))
    for (const [at, [words, value]] of all.entries()) {
      const field = seen[at]
      const said = `fill ${quoted(value.slice(0, 40))} into ${quoted(words)}`
      // They are asked once, before the first.
      await this.doing(said, at === 0 ? asks : null, async ({ page }) => {
        const isSeen = field !== undefined && 'ref' in field
        if (isSeen && field.near !== undefined) this.watch.took(words, field.near)
        const to = isSeen ? { ref: field.ref, epoch } : await this.meant(words, 'type')
        this.watch.goesOn()
        const { adds } = await actOn(page, 'type', to, value)
        if (adds !== undefined) this.watch.adds(adds)
        return to.ref
      })
    }
  }

  /** The one thing that is meant by a thing, a ref, words, a pattern or what `all` takes. */
  readonly meant = async (what: unknown, op: Purpose): Promise<Target> => {
    const at = placeOf(what)
    if (at !== null) return at
    if (typeof what === 'string' && what.trim() !== '')
      return isRef(what) ? this.byRef(controlRef(what) ?? what) : this.byWords(what.trim(), op)
    if (what instanceof RegExp || isWanted(what)) return this.byLooks(what, op)
    throw new Error(
      `\`${op === 'in' ? 'in' : SAID[op]}\` is told what it is of: its words, a ref, /a pattern/, { role, name } or one of \`all()\``,
    )
  }

  /** A ref as it was told, or a place of the last picture. */
  private readonly byRef = (ref: string): Target => {
    const { issued, lies } = this.place.known()
    if (isPoint(ref)) return { ref: inTheView(ref, lies), epoch: issued ?? '' }
    if (issued === null) throw new Error(`nothing here was told as ${ref}: look() tells the refs`)
    return { ref, epoch: issued }
  }

  private readonly byWords = async (words: string, op: Purpose): Promise<Target> => {
    const path = op === 'click' ? pathIn(words) : null
    const command = path === null ? null : await this.byPath(path)
    if (command !== null && 'ref' in command) return command
    let found = await byName(this.page, words, op, this.watch.late())
    // A list may draw only what is near: it is gone through as a person would, and what that has brought is there.
    if ('why' in found && found.none === true && op !== 'in' && (await this.isBrought(words)))
      found = await byName(this.page, words, op, 0)
    if ('ref' in found) {
      if (found.near !== undefined) this.watch.took(words, found.near)
      return found
    }
    if (command !== null) throw new Error(command.why)
    if (op === 'click' && found.none === true) return this.byCommand(words, found.why)
    throw await this.whichOf(found.why, words)
  }

  /** The command of a menu that a path leads to; null, there are no menus here. */
  readonly byPath = async (path: string): Promise<Found | null> => {
    if (this.page.commands === undefined) return null
    const { elements, epoch } = await this.page.snapshot({ named: path, op: 'click' })
    return { ...named(elements, path, 'click'), epoch }
  }

  /** What the window has no control for may be a command of the app's menus, which few know apart. */
  private readonly byCommand = async (words: string, why: string): Promise<Target> => {
    const { opens, told } = commandsBy((await this.page.commands?.()) ?? [], words)
    const found = opens === null ? null : await this.byPath(opens)
    if (found !== null && 'ref' in found) {
      this.watch.took(words, `command ${opens}`)
      return found
    }
    throw new Error(told.length === 0 ? why : `${why}; its menus have ${told.join(', ')}`)
  }

  private readonly isBrought = async (words: string): Promise<boolean> =>
    (await this.page.seek({ text: words })).found === 'here'

  /** By a pattern or by what it is: looked for again while there is none, as one that is named is. */
  private readonly byLooks = async (what: RegExp | object, op: Purpose): Promise<Target> => {
    const end = this.watch.now() + this.watch.late()
    for (;;) {
      const { epoch, found } = await this.parts(what, 'any')
      const meant = outermost(
        likelier(
          found.filter(({ ref }) => ref !== null),
          op,
        ),
      )
      const [one, ...others] = meant
      if (one !== undefined && others.length === 0) return { ref: one.ref ?? '', epoch }
      if (one !== undefined) throw new Error(several(meant, saidOf(what)))
      const left = end - this.watch.now()
      if (left <= 0)
        throw new Error(
          `there is no ${saidOf(what)}${found.length > 0 ? ' to act on, only words that are read' : ''}`,
        )
      this.forget()
      await this.page.changed?.(Math.min(left, FRESH_MS))
      await this.watch.rest(SOON_MS)
    }
  }

  /** Of several that are called the same, each by what stands before it, so that the next program can name one. */
  private readonly whichOf = async (why: string, name: string): Promise<Error> => {
    if (!/^\d+ controls are named/.test(why)) return new Error(why)
    const { parts } = await this.tree()
    const all = namesakes(parts, name)
    if (all.length < 2) return new Error(why)
    const told = all.map(
      ({ part, after }, at) => `[${at}] ${part.role}${after === '' ? '' : ` after “${after}”`}`,
    )
    return new Error(`${all.length} are called “${name}”: all('${name}')${told.join(', ')}`)
  }

  /** Until `is` says so, looked at again each time the app has changed. */
  readonly until = async (is: () => unknown, ms: number): Promise<boolean> => {
    const { watch } = this
    const end = watch.now() + ms
    for (;;) {
      this.forget()
      // What it asks after may not be there yet, which is no more than a no.
      const answer = await Promise.resolve(is()).catch(() => false)
      if (answer) return true
      watch.goesOn()
      const left = end - watch.now()
      if (left <= 0) return false
      const from = watch.now()
      await this.page.changed?.(Math.min(left, FRESH_MS))
      // An app that changes all the time, or tells of nothing, is looked at now and then all the same.
      if (watch.now() - from < SOON_MS) await watch.rest(SOON_MS)
    }
  }
}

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
function saidOf(what: unknown): string {
  if (typeof what === 'string') return quoted(what)
  if (what instanceof RegExp) return String(what)
  if (placeOf(what) !== null || !isWanted(what)) return 'it'
  const { role, name, text } = what
  const said = name ?? text
  const words = typeof said === 'string' ? quoted(said) : said instanceof RegExp ? String(said) : ''
  return [typeof role === 'string' ? role : '', words].filter(Boolean).join(' ')
}

/** What each act is called in a program. */
export const SAID: Readonly<Record<ControlAct['op'], string>> = {
  click: 'click',
  double: 'double',
  context: 'right',
  hover: 'hover',
  type: 'fill',
  select: 'select',
  upload: 'upload',
  drag: 'drag',
}
