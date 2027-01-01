/**
 * An app as a program works in it: what the program names is found there, what it does is done and heard of by the run, and what was
 * read is kept for as long as nothing may have changed it, so that a program may ask as many questions of a window as it likes.
 */
import { actOn, byName } from '../acting.ts'
import type { Acting, Found, Target } from '../acting.ts'
import { controlRef, isPoint, named } from '../controls.ts'
import type { Purpose } from '../control.ts'
import type { ControlAct } from '../controls.ts'
import { inTheView } from '../known.ts'
import type { PagePort } from '../page.ts'
import { commandsBy, pathIn } from './menus.ts'
import { FRESH_MS, lookedFor, quoted, saidOf, SOON_MS } from './sought.ts'
import { foundIn, isKindWord, isWanted, placeOf } from './things.ts'
import type { Part, Tree } from './tree.ts'
import { flat, inReach, namesakes } from './tree.ts'
import type { Place, Watch } from './watch.ts'

/** An act with what goes with it: what is written or picked, where a drag lets go. */
export type More = Pick<ControlAct, 'value'> & { readonly to?: unknown }

/** Whether words are a ref, or a place of the last picture, and no name. */
export const isRef = (words: string): boolean => {
  const ref = controlRef(words)
  return ref !== null && (isPoint(ref) || /\d/.test(ref))
}

/** What was read of a window, which the functions of an app share. */
export class Kept {
  read: {
    /** The app, the run, and how much of it was done by then. */
    readonly at: string
    readonly of: string
    readonly all: boolean
    readonly tree: Tree
    readonly since: number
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
    const at = `${this.place.name()} ${this.watch.stands()}`
    const isKept = kept?.at === at && kept.of === of && this.watch.now() - kept.since < FRESH_MS
    if (isKept && (kept.all || !all || !kept.tree.cut)) return kept.tree
    const read = this.page.tree
    if (read === undefined) throw new Error('nothing is read by a program here')
    const tree = await read({ ...(ref === undefined ? {} : { within: ref }), all })
    this.kept.read = { at, of, all, tree, since: this.watch.now() }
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

  /** The ref of a part that is to be looked in: a word may be what it is, as it is for `all`, `look('form')`. */
  readonly within = async (what: unknown): Promise<string> => {
    const kind = isKindWord(what) ? { role: what } : null
    const isThere = kind !== null && (await this.parts(kind, 'any')).found.length > 0
    return (await this.meant(isThere ? kind : what, 'in')).ref
  }

  /** Does something there, for which the person is asked first where the program says so. `all`: what they are asked about, where it is more than this one thing. */
  readonly doing = async <T>(
    what: string,
    asks: string | null,
    work: (at: Acting) => Promise<T>,
    all?: string,
  ): Promise<T> => {
    const { watch, place } = this
    watch.goesOn()
    watch.does(what)
    const page = this.page
    page.asks?.(asks, all)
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
      const { adds } = await actOn(page, op, at, { value: to ?? more.value })
      if (adds !== undefined) this.watch.adds(adds)
      return at.ref
    })
  }

  /** The one thing that is meant by a thing, a ref, words, a pattern or what `all` takes. `late`: so long one is waited for that is not there. */
  readonly meant = async (
    what: unknown,
    op: Purpose,
    late = this.watch.late(),
  ): Promise<Target> => {
    const at = placeOf(what)
    if (at !== null) return at
    if (typeof what === 'string' && what.trim() !== '')
      return isRef(what)
        ? this.byRef(controlRef(what) ?? what)
        : this.byWords(what.trim(), op, late)
    if (what instanceof RegExp || isWanted(what)) return lookedFor(this, what, op)
    if (what === undefined)
      throw new Error(
        `\`${op === 'in' ? 'in' : SAID[op]}\` is told nothing: what was looked for before it has come to none`,
      )
    throw new Error(
      `\`${op === 'in' ? 'in' : SAID[op]}\` is told what it is of: its words, a ref, /a pattern/, { role, name } or one of \`all()\``,
    )
  }

  /** A ref as it was told, by this program itself or by what the agent has read before, or a place of the last picture. */
  private readonly byRef = (ref: string): Target => {
    const { issued: before, lies } = this.place.known()
    if (isPoint(ref)) return { ref: inTheView(ref, lies), epoch: before ?? '' }
    const issued = this.watch.epochOf(this.place.name(), ref) ?? before
    if (issued === null) throw new Error(`nothing here was told as ${ref}: look() tells the refs`)
    return { ref, epoch: issued }
  }

  private readonly byWords = async (words: string, op: Purpose, late: number): Promise<Target> => {
    const path = op === 'click' ? pathIn(words) : null
    const command = path === null ? null : await this.byPath(path)
    if (command !== null && 'ref' in command) return command
    let found = await byName(this.page, words, op, late)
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
