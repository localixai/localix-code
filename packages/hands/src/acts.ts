/**
 * The window tool's actions in Chrome, each one `Done` (a report, the page, a picture): `open` an
 * address in the tab beside the chat, `interact` in it, `screenshot`, `guide`, and `steps` of
 * them. A page's snapshot after an act is told as its changes against what the agent last read
 * whole (`changes.ts`), and the refs the agent gives are acted in the snapshot it last read of
 * that tab (`interact.ts`).
 */
import { webAddress } from './address.ts'
import { Seen } from './changes.ts'
import { guide } from './guide.ts'
import type { Done, Interacted, PagePort, Picture } from './interact.ts'
import { runInteract, unread } from './interact.ts'
import type { Step } from './steps.ts'
import { planSteps, runSteps, STEP_ACTIONS } from './steps.ts'
import type { HandTab, Made } from './tabs.ts'

/** Where a tab opens when no address is given. */
const SEARCH_PAGE = 'https://duckduckgo.com/'

type Input = Readonly<Record<string, unknown>>

/** The tabs the agent acts in (`tabs.ts`). */
interface TabsPort {
  readonly get: (key: unknown) => HandTab
  readonly forOpen: (key: unknown, beside: boolean) => Promise<{ tab: HandTab; made: Made }>
  readonly close: (keys: readonly string[]) => Promise<string[]>
}

/** What `open` adds when it made a tab. */
const MADE: Readonly<Record<Exclude<Made, null>, string>> = {
  split: ' It is side by side with w1, so the person sees both.',
  behind: ' It is a tab behind w1 (this Chrome has no split view): the person sees w1.',
  own: ' It is a tab of yours, in your own window, in the tab group Localix.',
}

/** A picture of a tab, or of an element in it, and its size in pixels. */
export interface Shot {
  readonly picture: Picture
  readonly width: number
  readonly height: number
}

/** What the actions reach the browser through: a host's tabs, pages and pictures. */
export interface HandsPorts {
  /** Whether a chat sits beside the tab `w1`, which is what the guide's overview says. */
  readonly beside: boolean
  readonly tabs: TabsPort
  readonly page: (tab: HandTab) => PagePort
  /** `url` loaded in `tab`, followed until it is: false when it is still loading. */
  readonly go: (tab: HandTab, url: string) => Promise<boolean>
  readonly shoot: (tab: HandTab, selector: string | null) => Promise<Shot>
}

/** The name of each action a step or a call may be. */
export type HandAction = (typeof STEP_ACTIONS)[number] | 'steps' | 'close'

const text = (input: Input, key: string): string | null => {
  const value = input[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** What the agent knows of a tab: the page it read whole, and the epoch of the snapshot it last
 *  read, whose refs it gives. */
interface Known {
  readonly seen: Seen
  readonly issued: string | null
}

/** Every action, each answering `Done`. */
export class HandActs {
  private known = new Map<string, Known>()

  constructor(private readonly ports: HandsPorts) {}

  readonly doers: Readonly<Record<HandAction, (input: Input) => Promise<Done>>> = {
    open: (input) => this.open(input),
    interact: (input) => this.interact(input),
    screenshot: (input) => this.screenshot(input),
    close: (input) => this.close(input),
    guide: async (input) => ({
      report: guide(input['topic'], this.ports.beside),
      state: null,
      missed: false,
    }),
    steps: (input) => this.steps(input),
  }

  private async open(input: Input): Promise<Done> {
    const url = webAddress(text(input, 'url') ?? SEARCH_PAGE)
    const { tab, made } = await this.ports.tabs.forOpen(input['tab'], input['beside'] === true)
    const ready = await this.ports.go(tab, url)
    const read = await runInteract(this.ports.page(tab), {}, null, null)
    if (read.state !== null)
      this.known.set(tab.key, { seen: Seen.read(read.state), issued: read.epoch })
    const opened =
      (ready
        ? `Opened ${url}.`
        : `Opening ${url} did not finish cleanly (the page is still loading).`) +
      (made === null ? '' : MADE[made])
    const report = [opened, read.report].filter((part) => part !== '').join('\n\n')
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
      this.known.get(tab.key)?.issued ?? null,
    )
    return {
      report: done.report === '' ? `${tab.key}:` : `${tab.key}: ${done.report}`,
      state: this.told(tab, done),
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
    for (const key of closed) this.known.delete(key)
    return { report: `Closed ${closed.join(', ')}.`, state: null, missed: false }
  }

  /** The page after an act: its changes since the agent read it whole, or whole again. Either
   *  way the agent reads that snapshot's refs from now. */
  private told(tab: HandTab, done: Interacted): string | null {
    const page = done.state
    if (page === null) return null
    const known = this.known.get(tab.key)
    const changed = known?.seen.after(page) ?? null
    const seen = changed === null || known === undefined ? Seen.read(page) : known.seen
    this.known.set(tab.key, { seen, issued: done.epoch })
    return changed ?? page
  }

  private async screenshot(input: Input): Promise<Done> {
    const tab = this.ports.tabs.get(input['tab'])
    const selector = text(input, 'selector')
    const of = selector === null ? 'the page' : `\`${selector}\``
    try {
      const shot = await this.ports.shoot(tab, selector)
      return {
        report: `${tab.key}: Screenshot of ${of} (${shot.width}x${shot.height}).`,
        state: null,
        missed: false,
        shot: shot.picture,
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      return { report: `${tab.key}: No screenshot of ${of}: ${why}`, state: null, missed: true }
    }
  }

  /** The call's steps, run in order; what the caller read of its pages is theirs again before
   *  each step, since a step's own reads are not the caller's. */
  private async steps(input: Input): Promise<Done> {
    const steps = planSteps(input['steps'])
    const caller = this.copy()
    const done = await runSteps(
      steps,
      (step) => this.step(step),
      () => (this.known = this.copyOf(caller)),
    )
    return done
  }

  private step(step: Step): Promise<Done> {
    const action = STEP_ACTIONS.find((name) => name === step['action'])
    if (action === undefined) throw new Error('a step has no action')
    return this.doers[action](step)
  }

  private copy(): Map<string, Known> {
    return this.copyOf(this.known)
  }

  private copyOf(known: ReadonlyMap<string, Known>): Map<string, Known> {
    return new Map([...known].map(([key, tab]) => [key, { ...tab, seen: tab.seen.copy() }]))
  }
}
