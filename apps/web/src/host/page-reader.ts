/**
 * The window's pages as a message reads them (TERM-136): what the runtime asks of a page a chip
 * names (`ReadPage`), answered from the state the platform last told (its address, title and
 * load), the person's selection on it read as the message goes (through the page's probe, never
 * kept in the page's state), and whether the agent may act on it: where the window's agents have
 * hands in its pages, while Agent access is on, so the handle names the tools. A selection that
 * fails, or does not come within a short while, is none: it never holds the message back. A page
 * the window no longer has is null, so its chip says it closed; a Chrome tab is the Chrome
 * extension's to tell, never this window's. The open pages are listed for the `@` list
 * (`@ › Pages`) as the page in front is offered, so a page attached from either is one chip.
 */
import type { PageRef, PageTarget } from '@localix-code/contracts'
import type { PageLive, ReadPage } from '@localix-code/runtime'
import type { PageState, WebPages } from '@localix-code/ui'
import { pageSight } from '@localix-code/ui'

/** How long a message waits for the person's selection on a page. */
const SELECTION_MS = 1500

/** What the window's hands add to a page as a message reads it. */
export interface PageReading {
  /** The person's selection on page `id`, through its probe. */
  readonly selection: (id: string) => Promise<string>
  /** Whether the agent may act on the window's pages now (Agent access). */
  readonly agent: () => boolean
  /** How long the selection is waited for; `SELECTION_MS` unless a test says. */
  readonly selectionMs?: number
}

/** Page `id`'s state now, the one its follower hears at once; null when it is not live. */
function stateNow(pages: WebPages, id: string): PageState | null {
  const heard: PageState[] = []
  pages.follow(id, (state) => void heard.push(state))()
  return heard[0] ?? null
}

/** `work`'s text, or '' when it fails or takes longer than `ms`. */
function within(work: Promise<string>, ms: number): Promise<string> {
  return new Promise((done) => {
    const timer = setTimeout(() => done(''), ms)
    work.then(
      (text) => {
        clearTimeout(timer)
        done(text)
      },
      () => {
        clearTimeout(timer)
        done('')
      },
    )
  })
}

const READS: {
  readonly [K in PageTarget['kind']]: (
    target: Extract<PageTarget, { kind: K }>,
    pages: WebPages,
    reading: PageReading | null,
  ) => Promise<PageLive | null>
} = {
  internal: async (target, pages, reading) => {
    const state = stateNow(pages, target.id)
    if (state === null) return null
    const selection =
      reading === null
        ? ''
        : await within(reading.selection(target.id), reading.selectionMs ?? SELECTION_MS)
    return {
      url: state.url,
      title: state.title,
      epoch: state.epoch,
      selection,
      agent: reading?.agent() ?? false,
    }
  },
  chrome: async () => null,
}

/** The reader of the window's `pages`, with what its hands add where it has them. */
export const pageReader =
  (pages: WebPages, reading: PageReading | null = null): ReadPage =>
  (target) => {
    const read = READS[target.kind] as (
      target: PageTarget,
      pages: WebPages,
      reading: PageReading | null,
    ) => Promise<PageLive | null>
    return read(target, pages, reading)
  }

/** The window's open pages as chips name them, for the `@` list. */
export const pageList =
  (pages: WebPages): (() => readonly PageRef[]) =>
  () =>
    pages.live().flatMap((id) => {
      const state = stateNow(pages, id)
      return state === null ? [] : [pageSight(id, state)]
    })
