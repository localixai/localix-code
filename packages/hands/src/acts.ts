/**
 * The window tool's actions in a browser, each one `Done` (a report, the page, a picture): `open`
 * an address in a tab (Chrome's beside the chat, one of the agent's own, a page of the window),
 * `interact` in it, `screenshot`, `guide`, and `steps` of them. A tab is its key here; what the
 * host knows it by (Chrome's number, the window's page id) stays the host's. A page's snapshot
 * after an act is told as its changes against what the agent last read whole (`changes.ts`), and
 * the refs the agent gives are acted in the snapshot it last read of that tab (`interact.ts`). A
 * tab the page opened itself is the agent's too, and is told with its page.
 */
import { webAddress } from './address.ts'
import { Seen } from './changes.ts'
import type { Where } from './guide.ts'
import { guide } from './guide.ts'
import { message, runInteract, unread } from './interact.ts'
import type { KeyPrefix } from './keys.ts'
import { tabKey } from './keys.ts'
import type { Done, Interacted, PagePort } from './page.ts'
import type { Known } from './known.ts'
import { NOTHING_READ, Reads } from './known.ts'
import type { Step } from './steps.ts'
import { planSteps, runSteps, STEP_ACTIONS, stopped } from './steps.ts'
import type { KeyedTab, Shot } from './tab.ts'
import type { Made } from './tabs.ts'

/** Where a tab opens when no address is given. */
const SEARCH_PAGE = 'https://duckduckgo.com/'

type Input = Readonly<Record<string, unknown>>

/** The tabs the agent acts in (Chrome's: `tabs.ts`). */
interface TabsPort<T extends KeyedTab> {
  readonly get: (key: unknown) => T
  readonly forOpen: (key: unknown, beside: boolean, url?: string) => Promise<{ tab: T; made: Made }>
  readonly close: (keys: readonly string[]) => Promise<string[]>
  /** The tabs the page of `tab` opened during the call, the agent's from now; absent where a
   *  page's new window opens in its own tab. */
  readonly opened?: (tab: T) => Promise<readonly T[]>
  /** What Chrome's tab keys start with (`keys.ts`), which every answer and the guide say; none
   *  where the tabs are not Chrome's `w` keys (the window's own pages). */
  readonly prefix?: KeyPrefix
}

/** What `open` adds when it made a tab, the chat's tab named by its key `beside`. */
const MADE: Readonly<Record<Exclude<Made, null>, (beside: string) => string>> = {
  split: (beside) => ` It is side by side with ${beside}, so the person sees both.`,
  behind: (beside) =>
    ` It is a tab behind ${beside} (this Chrome has no split view): the person sees ${beside}.`,
  own: () => ' It is a tab of yours, in your own window, in the tab group Localix.',
  page: (beside) => ` It is a tab the page opened, behind ${beside}.`,
}

/** What a picture is of: the page in view, all of it, or one element (a ref, or a CSS selector). */
export interface Subject {
  readonly selector: string | null
  readonly full: boolean
  /** The snapshot a ref is of. */
  readonly epoch: string | null
}

/** What the actions reach the browser through: a host's tabs, pages and pictures. */
export interface HandsPorts<T extends KeyedTab> {
  /** Where the hands act, which is what the guide's overview says. */
  readonly where: Where
  readonly tabs: TabsPort<T>
  readonly page: (tab: T) => PagePort
  /** `url` loaded in `tab`, followed until it is: false when it is still loading. */
  readonly go: (tab: T, url: string) => Promise<boolean>
  /** A tab a page opened, followed until it has something to show. */
  readonly come?: (tab: T) => Promise<void>
  readonly shoot: (tab: T, subject: Subject) => Promise<Shot>
  /** A call begins. The answer throws, with why, once the person has stopped it: it is asked before
   *  each further thing the call would begin. Absent where nobody can. */
  readonly begins?: () => () => void
}

/** The name of each action a step or a call may be. */
export type HandAction = (typeof STEP_ACTIONS)[number] | 'steps' | 'close'

const text = (input: Input, key: string): string | null => {
  const value = input[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

const joinedText = (parts: readonly (string | null)[]): string =>
  parts.filter((part) => part !== null && part !== '').join('\n\n')

/** Whether a call is there to tell the page, a part of it or its whole text: nothing else is asked. */
const asksToRead = (input: Input): boolean =>
  input['read'] === true ||
  Object.keys(input).every(
    (key) => input[key] === undefined || ['action', 'tab', 'within', 'offset'].includes(key),
  )

/** Every action, each answering `Done`. */
export class HandActs<T extends KeyedTab> {
  constructor(
    private readonly ports: HandsPorts<T>,
    private readonly reads = new Reads(),
  ) {}

  /** What was read last is in the answer to the call: the steps after are told against it. */
  private toldOf: () => void = () => undefined

  private get prefix(): KeyPrefix {
    return this.ports.tabs.prefix ?? ''
  }

  readonly doers: Readonly<Record<HandAction, (input: Input) => Promise<Done>>> = {
    open: (input) => this.open(input),
    interact: (input) => this.interact(input),
    screenshot: (input) => this.screenshot(input),
    close: (input) => this.close(input),
    guide: async (input) => ({
      report: guide(input['topic'], this.ports.where, this.prefix),
      state: null,
      missed: false,
    }),
    steps: (input) => this.steps(input),
  }

  private of(tab: T): Known {
    return this.reads.known.get(tab.key) ?? NOTHING_READ
  }

  /** The page of `tab` read whole: what later changes are told against. */
  private async read(tab: T): Promise<Interacted> {
    const read = await runInteract(this.ports.page(tab), {}, null, NOTHING_READ)
    if (read.state !== null)
      this.reads.known.set(tab.key, { seen: Seen.read(read.state), issued: read.epoch, lies: null })
    return read
  }

  private async open(input: Input): Promise<Done> {
    const url = webAddress(text(input, 'url') ?? SEARCH_PAGE)
    const { tab, made } = await this.ports.tabs.forOpen(input['tab'], input['beside'] === true, url)
    const ready = await this.ports.go(tab, url)
    const read = await this.read(tab)
    const opened =
      (ready
        ? `Opened ${url}.`
        : `Opening ${url} did not finish cleanly (the page is still loading).`) +
      (made === null ? '' : MADE[made](tabKey(this.prefix, 1)))
    const report = joinedText([opened, read.report])
    return { report: `${tab.key} (browser): ${report}`, state: read.state, missed: false }
  }

  /** `last`: nothing follows it in its call. */
  private async interact(input: Input, last = true): Promise<Done> {
    unread(input)
    const goesOn = this.ports.begins?.()
    const tab = this.ports.tabs.get(input['tab'])
    const url = text(input, 'url')
    const done = await runInteract(
      this.ports.page(tab),
      input,
      url === null ? null : webAddress(url),
      this.of(tab),
    )
    const shown = await this.shown(tab, input, done, goesOn)
    if (last || done.missed || !asksToRead(input)) return shown
    // What it was to tell is told with it: only the last step's page stands under them all.
    this.toldOf()
    return { ...shown, report: joinedText([shown.report, shown.state]), state: null }
  }

  /** A call's answer: what it did, and its page as the agent is to be told it. */
  private async shown(
    tab: T,
    input: Input,
    done: Interacted,
    goesOn: (() => void) | undefined,
  ): Promise<Done> {
    const report = done.report === '' ? `${tab.key}:` : `${tab.key}: ${done.report}`
    const outline = text(input, 'within') === null ? this.told(tab, done) : this.partly(tab, done)
    const state = joinedText([outline, done.text])
    // After a stop the tabs a page opened stay where Chrome put them, and the person where they are.
    const opened = stopped(goesOn) === null ? ((await this.ports.tabs.opened?.(tab)) ?? []) : []
    if (opened.length === 0) return { report, state, missed: done.missed }
    return this.withOpened({ report, state, missed: done.missed }, opened)
  }

  /** An answer with the tabs the page opened: the last one's page, which the act was for. */
  private async withOpened(done: Done, opened: readonly T[]): Promise<Done> {
    const last = opened.at(-1)
    if (last === undefined) return done
    await this.ports.come?.(last)
    const read = await this.read(last)
    const keys = opened.map((tab) => tab.key).join(', ')
    const said = `It opened ${keys}, ${opened.length === 1 ? 'a tab' : 'tabs'} of yours now: pass \`tab: "${last.key}"\` to act there.`
    return {
      report: joinedText([done.report, said]),
      state: joinedText([done.state, `## ${last.key}`, read.state]),
      missed: done.missed,
    }
  }

  /** Closes tabs of the agent's own: `tab`, or several `tabs`. */
  private async close(input: Input): Promise<Done> {
    const many = input['tabs']
    const keys = Array.isArray(many)
      ? many.filter((key): key is string => typeof key === 'string')
      : [this.ports.tabs.get(input['tab']).key]
    const closed = await this.ports.tabs.close(keys)
    for (const key of closed) this.reads.known.delete(key)
    return { report: `Closed ${closed.join(', ')}.`, state: null, missed: false }
  }

  /** The page after an act: its changes since the agent read it whole, or whole again. Either
   *  way the agent reads that snapshot's refs from now. */
  private told(tab: T, done: Interacted): string | null {
    const page = done.state
    if (page === null) return null
    const known = this.reads.known.get(tab.key)
    if (done.epoch === null) {
      // Why it could not be read is no change of the page's: what was read whole stays.
      this.reads.known.set(tab.key, { ...this.of(tab), issued: null })
      return page
    }
    const { said, seen } = known?.seen?.after(page) ?? { said: page, seen: Seen.read(page) }
    this.reads.known.set(tab.key, { seen, issued: done.epoch, lies: known?.lies ?? null })
    return said
  }

  /** One part of the page, as asked: the refs in it are the agent's, what it read whole stays. */
  private partly(tab: T, done: Interacted): string | null {
    this.reads.known.set(tab.key, { ...this.of(tab), issued: done.epoch })
    return done.state
  }

  private async screenshot(input: Input): Promise<Done> {
    const tab = this.ports.tabs.get(input['tab'])
    const selector = text(input, 'selector')
    const full = input['full'] === true
    const of = selector === null ? (full ? 'the whole page' : 'the page') : `\`${selector}\``
    const known = this.of(tab)
    try {
      const shot = await this.ports.shoot(tab, { selector, full, epoch: known.issued })
      const lies = shot.lies ?? null
      this.reads.known.set(tab.key, { ...known, lies })
      const place = lies === null ? '' : ' A place in it is one to act on: `click` "at X,Y".'
      return {
        report: `${tab.key}: Screenshot of ${of} (${shot.width}x${shot.height}).${place}`,
        state: null,
        missed: false,
        shot: shot.picture,
      }
    } catch (error) {
      const report = `${tab.key}: No screenshot of ${of}: ${message(error)}`
      return { report, state: null, missed: true }
    }
  }

  /** The call's steps, run in order; what the caller read of its pages is theirs again before
   *  each step, since a step's own reads are not the caller's, but for those they are told of. */
  private async steps(input: Input): Promise<Done> {
    const steps = planSteps(input['steps'], this.prefix, text(input, 'tab'))
    const goesOn = this.ports.begins?.()
    let caller = this.reads.known
    this.toldOf = () => {
      caller = this.reads.known
    }
    const giveBack = () => {
      this.reads.known = new Map(caller)
    }
    giveBack()
    return runSteps(
      steps,
      (step, last) => this.step(step, last),
      () => {
        goesOn?.()
        giveBack()
      },
    )
  }

  private step(step: Step, last: boolean): Promise<Done> {
    const action = STEP_ACTIONS.find((name) => name === step['action'])
    if (action === undefined) throw new Error('a step has no action')
    if (action === 'interact') return this.interact(step, last)
    return this.doers[action](step)
  }
}
