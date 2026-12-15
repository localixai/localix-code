/**
 * The window's pages as a message reads them (TERM-136): what the runtime asks of a page a chip
 * names (`ReadPage`), answered from the state the platform last told (its address, title and
 * load). The agent is offered no action on it: the window's `window` tool acts on terminals and
 * files, not on its pages, so the handle names none. A page the window no longer has is null, so
 * its chip says it closed; a Chrome tab is the Chrome extension's to tell, never this window's.
 * The open pages are listed for the `@` list (`@ › Pages`) as the page in front is offered, so a
 * page attached from either is one chip.
 */
import type { PageRef, PageTarget } from '@localix-code/contracts'
import type { PageLive, ReadPage } from '@localix-code/runtime'
import type { PageState, WebPages } from '@localix-code/ui'
import { pageSight } from '@localix-code/ui'

/** Page `id`'s state now, the one its follower hears at once; null when it is not live. */
function stateNow(pages: WebPages, id: string): PageState | null {
  const heard: PageState[] = []
  pages.follow(id, (state) => void heard.push(state))()
  return heard[0] ?? null
}

const READS: {
  readonly [K in PageTarget['kind']]: (
    target: Extract<PageTarget, { kind: K }>,
    pages: WebPages,
  ) => PageLive | null
} = {
  internal: (target, pages) => {
    const state = stateNow(pages, target.id)
    if (state === null) return null
    return { url: state.url, title: state.title, epoch: state.epoch, selection: '', agent: false }
  },
  chrome: () => null,
}

/** The reader of the window's `pages`. */
export const pageReader =
  (pages: WebPages): ReadPage =>
  (target) => {
    const read = READS[target.kind] as (target: PageTarget, pages: WebPages) => PageLive | null
    return Promise.resolve(read(target, pages))
  }

/** The window's open pages as chips name them, for the `@` list. */
export const pageList =
  (pages: WebPages): (() => readonly PageRef[]) =>
  () =>
    pages.live().flatMap((id) => {
      const state = stateNow(pages, id)
      return state === null ? [] : [pageSight(id, state)]
    })
