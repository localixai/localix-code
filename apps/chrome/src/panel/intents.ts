/**
 * What the browser's panel answers its own way over the shared page intents (the runtime's
 * `pageIntents`): the tab beside the chat is read into a message (`readTab`), and a page chip's
 * click brings its tab to the front, or the page back in a new tab once its tab is gone
 * (`page-target.ts`). Chrome starts localixd and the setup screen installs it, so a problem offers
 * Retry alone.
 */
import type { ContextRef, PageSeen, ViewId } from '@localix-code/contracts'
import type { HostIntents, Log, PageIntentDeps } from '@localix-code/runtime'
import { logFailure, pageIntents, pageReaders } from '@localix-code/runtime'

import { chromeTab } from './chrome-tab.ts'
import type { PageAt } from './page-target.ts'
import { liveTab, showPage } from './tab.ts'

export type PanelIntentDeps = Omit<PageIntentDeps, 'readers' | 'own' | 'actions'>

const READERS = { page: liveTab }

/** The panel reads the tabs of this browser into a prompt, and nothing of a file system. */
export const panelReaders = (log: Log) => pageReaders(log, READERS)

/** What a chip keeps of its page for a click: the Chrome tab it came from, when it came from one. */
const pageAt = (page: PageSeen): PageAt => ({
  tab: chromeTab(page.target),
  url: page.url,
})

type Shows = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => Promise<void>
}

const nothing = (): Promise<void> => Promise.resolve()

/** What a chip's click shows: a page, in its tab or a new one; the rest live where localixd runs, shown nowhere here. */
const SHOWS: Shows = {
  file: nothing,
  folder: nothing,
  selection: nothing,
  symbol: nothing,
  problems: nothing,
  terminal: nothing,
  changes: nothing,
  commit: nothing,
  branch: nothing,
  session: nothing,
  issue: nothing,
  pull: nothing,
  card: nothing,
  view: nothing,
  page: (ref) => showPage(pageAt(ref)),
  element: (ref) => showPage(pageAt(ref.page)),
}

const showRef = (ref: ContextRef): Promise<void> =>
  (SHOWS[ref.kind] as (ref: ContextRef) => Promise<void>)(ref)

export function panelIntents(deps: PanelIntentDeps, view: ViewId): HostIntents {
  return pageIntents(
    {
      ...deps,
      readers: READERS,
      own: () => ({
        'ref.show': (_view, intent) =>
          void showRef(intent.ref).catch(logFailure(deps.log, 'showing it')),
      }),
    },
    view,
  )
}
