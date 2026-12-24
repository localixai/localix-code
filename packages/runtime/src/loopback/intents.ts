/**
 * The intents a page over the loopback port answers itself (the phone's, the browser panel's, the
 * web's), the rest going to the core (`HOST_HANDLED`). A message's chips are read as it goes
 * (`resolveDraft`, with the readers the page has); the `@` list is the chat's folder as localixd
 * lists and searches it (`mentionLevel`), with the window's open pages where it has them. What only an editor does (open a file, show a diff, pick
 * a file of this device) has no answer, so the pages do not draw it (`hostAbilities`).
 *
 * A page says only how it differs: the problem's actions it does beyond Retry (Settings goes back
 * to its connection), the readers it has beyond the log (a tab's page in the browser), and the
 * answers it gives its own way (`own`, given the shared ones to wrap: the phone attaches its files
 * and plays a haptic as a prompt goes).
 */
import type { Action, CoreIntent, HostMessage, ViewId } from '@localix-code/contracts'

import type { HostIntents } from '../intent-router.ts'
import type { Log } from '../log.ts'
import { logFailure } from '../log.ts'
import type { OwnRows } from '../mentions/daemon-level.ts'
import { mentionLevel } from '../mentions/daemon-level.ts'
import { promptChain } from '../prompt-chain.ts'
import type { ContextReaders } from '../resolve-draft.ts'
import { resolveDraft } from '../resolve-draft.ts'
import type { PageParts } from './client.ts'

/** The problem's actions a page may do beyond Retry, which every page does. */
export type PageActions = Partial<Record<Exclude<Action, 'retry'>, () => void>>

export interface PageIntentDeps extends PageParts {
  /** A message for the page. */
  readonly post: (message: HostMessage) => void
  readonly copy: (text: string) => Promise<void>
  readonly log: Log
  readonly actions?: PageActions
  /**
   * What a message's chips are read by: the same readers the client tells the core it has, so a
   * chip the composer offers is one the message can read.
   */
  readonly readers: Omit<ContextReaders, 'log'>
  /** The top of the `@` list as the host knows its folder itself. */
  readonly rows?: OwnRows
  /** The answers this page gives its own way, made from the shared ones. */
  readonly own?: (shared: HostIntents) => Partial<HostIntents>
}

/** What a page reads for a message's chips: the log, and what else it has. */
export const pageReaders = (
  log: Log,
  readers: Omit<ContextReaders, 'log'> = {},
): ContextReaders => ({
  ...readers,
  log: (text) => log.warn(text),
})

/** The problem's actions a page does, for the problem to draw only those. */
export const pageActions = (actions: PageActions = {}): readonly Action[] => [
  'retry',
  ...(Object.keys(actions) as Action[]),
]

const none = (): void => undefined

export function pageIntents(deps: PageIntentDeps, view: ViewId): HostIntents {
  const { log, post, actions = {} } = deps
  const toCore = (from: ViewId, intent: CoreIntent): void =>
    deps.feed({ kind: 'intent', view: from, intent })
  const chain = promptChain({
    resolve: (parts) => resolveDraft(parts, pageReaders(log, deps.readers)),
    toCore,
    log,
  })
  const act = (action: Action): void => {
    if (action === 'retry') deps.feed({ kind: 'retry' })
    else actions[action]?.()
  }
  const shared: HostIntents = {
    ready: () => deps.feed({ kind: 'view.opened', view, route: null }),
    mentions: (_view, intent) => {
      const folder = deps.folder()
      // No folder chosen: nothing to attach from yet.
      if (folder === null)
        return post({
          type: 'mentions',
          query: intent.query,
          results: [],
          crumbs: [],
          partial: false,
        })
      void mentionLevel(
        {
          request: deps.request,
          ...(deps.readers.pages ? { pages: deps.readers.pages } : {}),
          ...(deps.rows ? { own: deps.rows } : {}),
        },
        folder,
        intent.text,
        intent.scope,
      )
        .then(({ results, crumbs }) =>
          post({ type: 'mentions', query: intent.query, results, crumbs, partial: false }),
        )
        .catch(logFailure(log, 'listing what to attach'))
    },
    links: (_view, intent) =>
      post({
        type: 'links',
        base: intent.base,
        hits: intent.candidates.map((text) => ({ text, path: null, lines: null, folder: false })),
      }),
    prompt: (from, intent) => chain.prompt(from, intent),
    'session.new': (from, intent) => chain.sessionNew(from, intent),
    'file.open': none,
    'file.reveal': none,
    'ref.show': none,
    copy: (_view, intent) => void deps.copy(intent.text).catch(logFailure(log, 'copying')),
    pick: (_view, intent) => post({ type: 'picked', request: intent.request, value: null }),
    daemon: (_view, intent) => act(intent.action),
  }
  return { ...shared, ...deps.own?.(shared) }
}
