/**
 * The window tool's actions in a browser, each one `Done` (a report, the page, a picture): `open`
 * an address in a page of the window, `interact` in it, `screenshot`, `guide`, and `steps` of
 * them. A tab is its key here; what the host knows it by stays the host's. A page's snapshot
 * after an act is told as its changes against what the agent last read whole (`changes.ts`), and
 * the refs the agent gives are acted in the snapshot it last read of that tab (`interact.ts`).
 */
import { webAddress } from './address.ts'
import { Seen } from './changes.ts'
import { guide } from './guide.ts'
import { message, runInteract, unread } from './interact.ts'
import type { Done, Interacted, PagePort, Picture } from './page.ts'
import type { Known } from './known.ts'
import { NOTHING_READ } from './known.ts'
import type { Step } from './steps.ts'
import { planSteps, runSteps, STEP_ACTIONS } from './steps.ts'

/** Where a tab opens when no address is given. */
const SEARCH_PAGE = 'https://duckduckgo.com/'

type Input = Readonly<Record<string, unknown>>

/** A tab as the actions know it: its key, as the listing says it. */
export interface KeyedTab {
  readonly key: string
}

/** The tabs the agent acts in. */
interface TabsPort<T extends KeyedTab> {
  readonly get: (key: unknown) => T
  /** The tab an `open` of `url` loads in: the one named, else a new one. */
  readonly forOpen: (key: unknown, url: string) => Promise<T>
  readonly close: (keys: readonly string[]) => Promise<string[]>
}

/** What a picture is of: the page in view, or one element (a ref, or a CSS selector). */
export interface Subject {
  readonly selector: string | null
  /** The snapshot a ref is of. */
  readonly epoch: string | null
}

/** A picture of a tab, or of an element in it, and its size in pixels. */
export interface Shot {
  readonly picture: Picture
  readonly width: number
  readonly height: number
}

/** What the actions reach the browser through: a host's tabs, pages and pictures. */
export interface HandsPorts<T extends KeyedTab> {
  readonly tabs: TabsPort<T>
  readonly page: (tab: T) => PagePort
  /** `url` loaded in `tab`, followed until it is: false when it is still loading. */
  readonly go: (tab: T, url: string) => Promise<boolean>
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

/** What an agent last read of each tab, by its key: kept by a host whose every call has ports of its
 *  own. */
export class Reads {
  known = new Map<string, Known>()
}

/** Every action, each answering `Done`. */
export class HandActs<T extends KeyedTab> {
  constructor(
    private readonly ports: HandsPorts<T>,
    private readonly reads = new Reads(),
  ) {}

  readonly doers: Readonly<Record<HandAction, (input: Input) => Promise<Done>>> = {
    open: (input) => this.open(input),
    interact: (input) => this.interact(input),
    screenshot: (input) => this.screenshot(input),
    close: (input) => this.close(input),
    guide: async (input) => ({
      report: guide(input['topic']),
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
      this.reads.known.set(tab.key, { seen: Seen.read(read.state), issued: read.epoch })
    return read
  }

  private async open(input: Input): Promise<Done> {
    const url = webAddress(text(input, 'url') ?? SEARCH_PAGE)
    const tab = await this.ports.tabs.forOpen(input['tab'], url)
    const ready = await this.ports.go(tab, url)
    const read = await this.read(tab)
    const opened = ready
      ? `Opened ${url}.`
      : `Opening ${url} did not finish cleanly (the page is still loading).`
    const report = joinedText([opened, read.report])
    return { report: `${tab.key} (browser): ${report}`, state: read.state, missed: false }
  }

  private async interact(input: Input): Promise<Done> {
    unread(input)
    const tab = this.ports.tabs.get(input['tab'])
    const url = text(input, 'url')
    const done = await runInteract(
      this.ports.page(tab),
      input,
      url === null ? null : webAddress(url),
      this.of(tab),
    )
    const report = done.report === '' ? `${tab.key}:` : `${tab.key}: ${done.report}`
    const outline = text(input, 'within') === null ? this.told(tab, done) : this.partly(tab, done)
    const state = joinedText([outline, done.text])
    return { report, state, missed: done.missed }
  }

  /** Closes the tab named, or the one last used. */
  private async close(input: Input): Promise<Done> {
    const { key: named } = this.ports.tabs.get(input['tab'])
    const closed = await this.ports.tabs.close([named])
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
    const { said, seen } = known?.seen?.after(page) ?? { said: null, seen: Seen.read(page) }
    this.reads.known.set(tab.key, { seen, issued: done.epoch })
    return said ?? page
  }

  /** One part of the page, as asked: the refs in it are the agent's, what it read whole stays. */
  private partly(tab: T, done: Interacted): string | null {
    this.reads.known.set(tab.key, { ...this.of(tab), issued: done.epoch })
    return done.state
  }

  private async screenshot(input: Input): Promise<Done> {
    const tab = this.ports.tabs.get(input['tab'])
    const selector = text(input, 'selector')
    const of = selector === null ? 'the page' : `\`${selector}\``
    const known = this.of(tab)
    try {
      const shot = await this.ports.shoot(tab, { selector, epoch: known.issued })
      return {
        report: `${tab.key}: Screenshot of ${of} (${shot.width}x${shot.height}).`,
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
   *  each step, since a step's own reads are not the caller's. */
  private async steps(input: Input): Promise<Done> {
    const steps = planSteps(input['steps'])
    const goesOn = this.ports.begins?.()
    const caller = this.reads.known
    const giveBack = () => {
      this.reads.known = new Map(caller)
    }
    giveBack()
    return runSteps(
      steps,
      (step) => this.step(step),
      () => {
        goesOn?.()
        giveBack()
      },
    )
  }

  private step(step: Step): Promise<Done> {
    const action = STEP_ACTIONS.find((name) => name === step['action'])
    if (action === undefined) throw new Error('a step has no action')
    return this.doers[action](step)
  }
}
