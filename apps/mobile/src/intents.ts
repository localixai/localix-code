/**
 * The intents the phone answers itself, the rest going to the core (`HOST_HANDLED` of the
 * runtime). A message's chips are read as it goes (`resolveDraft`, with no reader: a phone has no
 * editor, terminal or Git of its own, so the composer offers none of those); the `@` list is the
 * chat's folder as localixd lists and searches it (the runtime's `mentionLevel`). What only an editor
 * does (open a file, show a diff, pick a file of this device) has no answer here, so the pages do
 * not draw it (`hostAbilities`), and a written path is never a link. Files of the phone are
 * attached through localixd (`attach.ts`): picked with the system's chooser, or dropped.
 */
import type { Action, CoreIntent, DraftPart, HostMessage, ViewId } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import type { ContextReaders, HostIntents, Log } from '@localix-code/runtime'

import { bytesOf, missedText, partsOf, pickFiles } from './attach.ts'
import { tell } from './toast.tsx'
import { feel } from './haptics.ts'
import { logFailure, mentionLevel, promptChain, resolveDraft } from '@localix-code/runtime'

export interface PhoneIntentDeps {
  /** A message for the page. */
  readonly post: (message: HostMessage) => void
  readonly feed: (event: HostEvent) => void
  /** A request of the app's own to localixd. */
  readonly request: (method: string, params: unknown) => Promise<unknown>
  /** The folder new chats start in. */
  readonly folder: () => string
  readonly copy: (text: string) => Promise<void>
  /** Back to the connection's settings. */
  readonly settings: () => void
  readonly log: Log
}

/** A phone reads nothing of its own into a prompt: only text and images go. */
export const phoneReaders = (log: Log): ContextReaders => ({ log: (text) => log.warn(text) })

const none = (): void => undefined

/**
 * What a phone does about a problem with localixd: try again, or change where it is. It has no
 * install of its own (a server of the phone takes localixd through its updates) and no log to
 * show, so those buttons are not drawn (`HostView.daemon`).
 */
export const PHONE_DAEMON_ACTIONS = ['retry', 'settings'] as const satisfies readonly Action[]

/** What a problem's buttons do on a phone; the ones it does not do are never drawn. */
function daemonActions(deps: PhoneIntentDeps): Readonly<Record<Action, () => void>> {
  const retry = (): void => deps.feed({ kind: 'retry' })
  return {
    retry,
    settings: () => deps.settings(),
    // localixd is installed and started by the person on a phone for now; nothing to install.
    install: none,
    'install-terminal': none,
    logs: none,
    'update-extension': none,
    'show-extension': none,
  }
}

export function phoneIntents(deps: PhoneIntentDeps, view: ViewId): HostIntents {
  const { log, post } = deps
  const toCore = (from: ViewId, intent: CoreIntent): void =>
    deps.feed({ kind: 'intent', view: from, intent })
  const chain = promptChain({
    resolve: (parts) => resolveDraft(parts, phoneReaders(log)),
    toCore,
    log,
  })
  const actions = daemonActions(deps)
  const attachDeps = {
    request: deps.request,
    log,
    stamp: () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  }
  const insert = (parts: readonly DraftPart[]): void => {
    if (parts.length > 0) post({ type: 'insert', parts })
  }
  /** Files that did not go are told to the person and kept in the log. */
  const said = (text: string): void => {
    log.warn(text)
    tell(text)
    feel('error')
  }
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
    attach: () =>
      void pickFiles()
        .then((files) => partsOf(attachDeps, files))
        .then(({ parts, missed }) => {
          insert(parts)
          if (missed.length > 0) said(missedText(missed))
        })
        .catch(logFailure(log, 'attaching files')),
    'attach.file': (_view, intent) =>
      void partsOf(attachDeps, [{ name: intent.name, bytes: bytesOf(intent.data) }])
        .then(({ parts, missed }) => {
          insert(parts)
          if (missed.length > 0) said(missedText(missed))
        })
        .catch(logFailure(log, `attaching ${intent.name}`)),
    prompt: (from, intent) => {
      feel('send')
      return chain.prompt(from, intent)
    },
    'session.new': (from, intent) => chain.sessionNew(from, intent),
    'file.open': () => undefined,
    'file.reveal': () => undefined,
    'ref.show': () => undefined,
    copy: (_view, intent) => void deps.copy(intent.text).catch(logFailure(log, 'copying')),
    pick: (_view, intent) => post({ type: 'picked', request: intent.request, value: null }),
    daemon: (_view, intent) => actions[intent.action](),
  }
}
