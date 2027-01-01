/**
 * Where each page intent goes, as one table typed over the `Intent` union (S5): the ones the host
 * answers itself with the editor (`HOST_HANDLED`: the page's greeting, the `@` list, links,
 * pickers, files, code blocks, the clipboard, the new chat in a tab, the daemon's install, and a
 * prompt or a new session's first prompt, whose chips the host reads before the core gets it) and
 * the rest, which go to the core as `intent` events. A new intent does not compile until this
 * table says where it goes.
 */
import type {
  CoreIntent,
  HostShownIntent,
  HostView,
  Intent,
  OptionalHostIntent,
  SessionId,
  ViewId,
} from '@localix-code/contracts'
import {
  ACCOUNT_INTENT_NAMES,
  VOICE_INTENT_NAMES,
  ACTIONS,
  HOST_SHOWN_INTENTS,
  OPTIONAL_HOST_INTENTS,
  TASK_INTENT_NAMES,
} from '@localix-code/contracts'

import type { EffectPorts } from './handlers.ts'
import type { ContextReaders } from './resolve-draft.ts'
import { readableContext } from './resolve-draft.ts'

export type IntentHandlers = {
  readonly [K in Intent['type']]: (
    view: ViewId,
    intent: Extract<Intent, { readonly type: K }>,
  ) => void
}

/** What every host answers itself: the chat does not work without these. */
export const HOST_REQUIRED = [
  'ready',
  'mentions',
  'links',
  'prompt',
  'session.new',
  'file.open',
  'file.reveal',
  'ref.show',
  'copy',
  'pick',
] as const
type HostRequired = (typeof HOST_REQUIRED)[number]

/** Every intent the host answers: the required ones and the optional ones it may leave out. */
export const HOST_HANDLED = [...HOST_REQUIRED, ...OPTIONAL_HOST_INTENTS] as const

/**
 * A host's own answers: every required intent, and only the optional ones it really does. One it
 * leaves out is not drawn (`hostAbilities`), so no control posts it and nothing answers "nothing".
 */
export type HostIntents = Pick<IntentHandlers, HostRequired> &
  Partial<Pick<IntentHandlers, OptionalHostIntent>>

/** What the host says of itself; `daemon` names the problem's actions it does, all by default. */
export type HostOwn = Partial<Pick<HostView, 'bindings' | 'dropHint' | 'daemon'>>

/** The port that shows each core intent's result. */
const SHOWN_BY: Readonly<Record<HostShownIntent, 'diff' | 'changes'>> = {
  'diff.open': 'diff',
  'changes.open': 'changes',
}

/** What a host is made of, as far as the pages need to know what it does. */
export interface HostParts {
  readonly answers: HostIntents
  readonly readers: ContextReaders
  readonly ports: Pick<EffectPorts, 'diff' | 'changes'>
  readonly own?: HostOwn
}

/** What the host does beyond the chat, read from its own answers, ports and readers. */
export function hostAbilities({ answers, readers, ports, own }: HostParts): HostView {
  return {
    intents: [
      ...OPTIONAL_HOST_INTENTS.filter((intent) => answers[intent] !== undefined),
      ...HOST_SHOWN_INTENTS.filter((intent) => ports[SHOWN_BY[intent]] !== undefined),
    ],
    context: readableContext(readers),
    bindings: own?.bindings ?? {},
    dropHint: own?.dropHint ?? null,
    daemon: answers.daemon === undefined ? [] : (own?.daemon ?? ACTIONS),
  }
}

/** The answer to an optional intent the host does not do: no page draws a control that posts it. */
const ignore = (): undefined => undefined

/** The optional intents with the host's answer, or `ignore` for one it leaves out. */
function optional(host: HostIntents): Pick<IntentHandlers, OptionalHostIntent> {
  const table = Object.fromEntries(
    OPTIONAL_HOST_INTENTS.map((intent) => [intent, host[intent] ?? ignore]),
  )
  return table as Pick<IntentHandlers, OptionalHostIntent>
}

/** A part's intents that are each the core's: the tasks' (TERM-118 E6), the account's and its
 *  computer's remote access (TERM-150). */
function allToCore<N extends Intent['type']>(
  names: readonly N[],
  toCore: (view: ViewId, intent: CoreIntent) => void,
): Pick<IntentHandlers, N> {
  return Object.fromEntries(names.map((name) => [name, toCore])) as Pick<IntentHandlers, N>
}

export function intentHandlers(
  host: HostIntents,
  toCore: (view: ViewId, intent: CoreIntent) => void,
  optionSet: (session: SessionId | null, option: string, value: string | boolean) => void = () =>
    undefined,
): IntentHandlers {
  return {
    ...optional(host),
    ...host,
    route: toCore,
    'session.open': toCore,
    'session.delete': toCore,
    'session.rename': toCore,
    cancel: toCore,
    'queue.remove': toCore,
    'queue.edit': toCore,
    'queue.now': toCore,
    'queue.resume': toCore,
    'queue.merge': toCore,
    'prompt.retry': toCore,
    answer: toCore,
    option: (view, intent) => {
      optionSet(intent.session, intent.option, intent.value)
      toCore(view, intent)
    },
    'tool.cancel': toCore,
    'tool.whole': toCore,
    'subagent.stop': toCore,
    'terminal.cancel': toCore,
    'diff.open': toCore,
    'changes.open': toCore,
    'change.undo': toCore,
    'history.older': toCore,
    'usage.refresh': toCore,
    'model.favorite': toCore,
    'project.pin': toCore,
    'project.forget': toCore,
    setting: toCore,
    flag: toCore,
    'daemon.restart': toCore,
    'daemon.log': toCore,
    'devices.read': toCore,
    'devices.revoke': toCore,
    'devices.role': toCore,
    'devices.shell': toCore,
    'devices.answer': toCore,
    ...allToCore(ACCOUNT_INTENT_NAMES, toCore),
    ...allToCore(VOICE_INTENT_NAMES, toCore),
    ...allToCore(TASK_INTENT_NAMES, toCore),
    'agents.catalog': toCore,
    'agent.signin.keys': toCore,
    'agent.signin.size': toCore,
    'agent.signin.cancel': toCore,
    'term.list': toCore,
    'term.new': toCore,
    'term.show': toCore,
    'term.hide': toCore,
    'term.keys': toCore,
    'term.size': toCore,
    'term.scroll': toCore,
    'term.close': toCore,
    'term.find': toCore,
    'term.looking': toCore,
    'agent.add': toCore,
    'agent.define': toCore,
    'agent.remove': toCore,
    'agent.check': toCore,
    'agents.refresh': toCore,
    'agent.signin': toCore,
    'agent.signout': toCore,
    'agent.switch': toCore,
    'draft.option': (view, intent) => {
      optionSet(null, intent.option, intent.value)
      toCore(view, intent)
    },
    'draft.folder': toCore,
    'draft.agent': toCore,
  }
}

/** Calls the handler of the intent's type; the one assertion is the table's own proof. */
export function routeIntent(handlers: IntentHandlers, view: ViewId, intent: Intent): void {
  const handle = handlers[intent.type] as (view: ViewId, intent: Intent) => void
  handle(view, intent)
}
