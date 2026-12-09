/**
 * The intents the browser's panel answers itself, the rest going to the core (`HOST_HANDLED` of
 * the runtime). A message's chips are read as it goes: the tab beside the chat is read in the tab
 * (`readTab`); the `@` list is the chat's folder as localixd lists and searches it (the runtime's
 * `mentionLevel`). What only an editor does (open a file, show a diff, pick a file of this
 * device) has no answer here, so the pages do not draw it (`hostAbilities`). A page chip's click
 * brings its tab to the front, or the page back in a new tab once its tab is gone
 * (`page-target.ts`).
 */
import type { Action, ContextRef, CoreIntent, HostMessage, ViewId } from '@localix-code/contracts'
import type { ContextReaders, HostIntents, Log, PageParts } from '@localix-code/runtime'
import { logFailure, mentionLevel, promptChain, resolveDraft } from '@localix-code/runtime'

import { readTab, showPage } from './tab.ts'

export interface PanelIntentDeps extends PageParts {
  /** A message for the page. */
  readonly post: (message: HostMessage) => void
  readonly copy: (text: string) => Promise<void>
  readonly log: Log
}

/** The panel reads the tabs of this browser into a prompt, and nothing of a file system. */
export const panelReaders = (log: Log): ContextReaders => ({
  log: (text) => log.warn(text),
  page: (tab) => readTab(tab),
})

/** What a problem with localixd offers here: try again; Chrome starts it, so nothing is set. */
export const PANEL_DAEMON_ACTIONS = ['retry'] as const satisfies readonly Action[]

const none = (): void => undefined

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
  page: (ref) => showPage(ref),
}

const showRef = (ref: ContextRef): Promise<void> =>
  (SHOWS[ref.kind] as (ref: ContextRef) => Promise<void>)(ref)

function daemonActions(deps: PanelIntentDeps): Readonly<Record<Action, () => void>> {
  return {
    retry: () => deps.feed({ kind: 'retry' }),
    // Chrome starts localixd and the panel's setup screen installs it: nothing else to offer.
    settings: none,
    install: none,
    'install-terminal': none,
    logs: none,
    'update-extension': none,
    'show-extension': none,
  }
}

export function panelIntents(deps: PanelIntentDeps, view: ViewId): HostIntents {
  const { log, post } = deps
  const toCore = (from: ViewId, intent: CoreIntent): void =>
    deps.feed({ kind: 'intent', view: from, intent })
  const chain = promptChain({
    resolve: (parts) => resolveDraft(parts, panelReaders(log)),
    toCore,
    log,
  })
  const actions = daemonActions(deps)
  return {
    ready: () => deps.feed({ kind: 'view.opened', view, route: null }),
    mentions: (_view, intent) =>
      void mentionLevel(deps.request, deps.folder(), intent.text, intent.scope)
        .then(({ results, crumbs }) =>
          post({ type: 'mentions', query: intent.query, results, crumbs, partial: false }),
        )
        .catch(logFailure(log, 'listing what to attach')),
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
    'ref.show': (_view, intent) => void showRef(intent.ref).catch(logFailure(log, 'showing it')),
    copy: (_view, intent) => void deps.copy(intent.text).catch(logFailure(log, 'copying')),
    pick: (_view, intent) => post({ type: 'picked', request: intent.request, value: null }),
    daemon: (_view, intent) => actions[intent.action](),
  }
}
