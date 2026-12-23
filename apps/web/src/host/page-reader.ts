/**
 * The window's pages as a message reads them (TERM-136): what the runtime asks of a page a chip
 * names (`ReadPage`), answered from the state the platform last told (its address, title and
 * load), the person's selection on it read as the message goes (through the page's probe, never
 * kept in the page's state), and whether the agent may act on it: where the window's agents have
 * hands in its pages, while Agent access is on, so the handle names the tools. A selection that
 * fails, is no text, or does not come within a short while, is none (said in the debug log): it
 * never holds the message back. A page tab not loaded yet (a restored tab opens as it first
 * shows) is open all the same: its document's address, no load and no selection; only a page with
 * no tab in the window is closed (null). A Chrome tab is the Chrome extension's to tell, never this
 * window's. Every page tab of the window, loaded or not, is listed once for the `@` list
 * (`@ › Pages`), as the page in front is offered, so a page attached from either is one chip.
 */
import type { PageRef, PageTarget } from '@localix-code/contracts'
import { readSelection } from '@localix-code/hands'
import type { PageLive, ReadPage } from '@localix-code/runtime'
import type { DocsStore, PageState, WebPages } from '@localix-code/ui'
import { pageOf, pageSight, pageTitles } from '@localix-code/ui'

/** What the reader needs of the window's documents: every work session's. */
type WindowDocs = Pick<DocsStore, 'every'>

/** Every page tab of the window, once each by id, with the address it was last at. */
function pageDocs(docs: WindowDocs): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  for (const work of docs.every())
    for (const doc of work.docs) {
      const page = pageOf(doc)
      if (page !== null && !found.has(page.id)) found.set(page.id, page.url)
    }
  return found
}

/** `url`'s host, or the address itself when it has none. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/** How long a message waits for the person's selection on a page. */
const SELECTION_MS = 1500

/** What the window's hands add to a page as a message reads it. */
export interface PageReading {
  /** The probe's answer to `selection` in page `id`, given at most `ms`. */
  readonly selection: (id: string, ms: number) => Promise<unknown>
  /** Whether the agent may act on the window's pages now (Agent access). */
  readonly agent: () => boolean
  /** Why a selection was none, for the debug log. */
  readonly log: (text: string) => void
  /** How long the selection is waited for; `SELECTION_MS` unless a test says. */
  readonly selectionMs?: number
}

/** Page `id`'s state now, the one its follower hears at once; null when it is not live. */
export function stateNow(pages: WebPages, id: string): PageState | null {
  const heard: PageState[] = []
  pages.follow(id, (state) => void heard.push(state))()
  return heard[0] ?? null
}

/** The person's selection on page `id`, read as `reading` gives it: '' when it fails, is no text
 *  or takes longer than its bound, each said to the debug log. */
function selectionOf(reading: PageReading, id: string): Promise<string> {
  const ms = reading.selectionMs ?? SELECTION_MS
  const none = (why: string): string => {
    reading.log(`page ${id}: no selection read (${why})`)
    return ''
  }
  return new Promise((done) => {
    const timer = setTimeout(() => done(none(`no answer within ${ms} ms`)), ms)
    reading.selection(id, ms).then(
      (answer) => {
        clearTimeout(timer)
        try {
          done(readSelection(answer))
        } catch (error) {
          done(none(error instanceof Error ? error.message : String(error)))
        }
      },
      (error: unknown) => {
        clearTimeout(timer)
        done(none(error instanceof Error ? error.message : String(error)))
      },
    )
  })
}

/** Where a reader looks: the window's pages, their tabs, and what the hands add. */
interface Reading {
  readonly pages: WebPages
  readonly docs: WindowDocs
  readonly reading: PageReading | null
}

const READS: {
  readonly [K in PageTarget['kind']]: (
    target: Extract<PageTarget, { kind: K }>,
    from: Reading,
  ) => Promise<PageLive | null>
} = {
  internal: async (target, { pages, docs, reading }) => {
    const agent = reading?.agent() ?? false
    const state = stateNow(pages, target.id)
    if (state === null) {
      const url = pageDocs(docs).get(target.id)
      if (url === undefined) return null
      return { url, title: '', epoch: null, selection: '', agent }
    }
    const selection = reading === null ? '' : await selectionOf(reading, target.id)
    return { url: state.url, title: state.title, epoch: state.epoch, selection, agent }
  },
  chrome: async () => null,
}

/** The reader of the window's `pages` and their tabs (`docs`), with what its hands add where it
 *  has them. */
export const pageReader =
  (pages: WebPages, docs: WindowDocs, reading: PageReading | null = null): ReadPage =>
  (target) => {
    const read = READS[target.kind] as (
      target: PageTarget,
      from: Reading,
    ) => Promise<PageLive | null>
    return read(target, { pages, docs, reading })
  }

/** Every page tab of the window as chips name them, for the `@` list: a live page as it is now,
 *  one not loaded yet by its address and the title the window knows of it (else its host). */
export const pageList =
  (
    pages: WebPages,
    docs: WindowDocs,
    titles: () => ReadonlyMap<string, string> = pageTitles,
  ): (() => readonly PageRef[]) =>
  () =>
    [...pageDocs(docs)].map(([id, url]) => {
      const state = stateNow(pages, id)
      if (state !== null) return pageSight(id, state)
      return {
        kind: 'page',
        target: { kind: 'internal', id },
        url,
        label: titles().get(id) ?? hostOf(url),
        epoch: null,
      }
    })
