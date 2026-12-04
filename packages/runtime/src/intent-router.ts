/**
 * Where each page intent goes, as one table typed over the `Intent` union (S5): the ones the host
 * answers itself with the editor (`HOST_HANDLED`: the page's greeting, the `@` list, links,
 * pickers, files, code blocks, the clipboard, a new tab (a chat's or the new chat's), the daemon's install, and a prompt or a
 * new session's first prompt, whose chips the host reads before the core gets it) and the rest, which go to the core as `intent`
 * events. A new intent does not compile until this table says where it goes.
 */
import type { CoreIntent, Intent, SessionId, ViewId } from '@localix-code/contracts'

export type IntentHandlers = {
  readonly [K in Intent['type']]: (
    view: ViewId,
    intent: Extract<Intent, { readonly type: K }>,
  ) => void
}

export const HOST_HANDLED = [
  'ready',
  'mentions',
  'links',
  'attach',
  'attach.file',
  'context.pick',
  'prompt',
  'session.new',
  'file.open',
  'file.reveal',
  'ref.show',
  'image.open',
  'text.show',
  'code.insert',
  'code.file',
  'code.terminal',
  'copy',
  'session.pop',
  'chat.pop',
  'pick',
  'daemon',
  'model.favorite',
  'problems.fix',
  'changes.review',
  'folder.open',
] as const
type HostHandled = (typeof HOST_HANDLED)[number]

/** What the host does itself. */
export type HostIntents = Pick<IntentHandlers, HostHandled>

export function intentHandlers(
  host: HostIntents,
  toCore: (view: ViewId, intent: CoreIntent) => void,
  optionSet: (session: SessionId | null, option: string, value: string | boolean) => void = () =>
    undefined,
): IntentHandlers {
  return {
    ...host,
    route: toCore,
    'session.open': toCore,
    'session.delete': toCore,
    'session.rename': toCore,
    cancel: toCore,
    'queue.remove': toCore,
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
    'subagent.stop': toCore,
    'terminal.cancel': toCore,
    'diff.open': toCore,
    'changes.open': toCore,
    'change.undo': toCore,
    'history.older': toCore,
    'usage.refresh': toCore,
    'agents.catalog': toCore,
    'agent.add': toCore,
    'agent.define': toCore,
    'agent.remove': toCore,
    'agent.signin': toCore,
    'agent.signout': toCore,
    'draft.option': (view, intent) => {
      optionSet(null, intent.option, intent.value)
      toCore(view, intent)
    },
    'draft.folder': toCore,
  }
}

/** Calls the handler of the intent's type; the one assertion is the table's own proof. */
export function routeIntent(handlers: IntentHandlers, view: ViewId, intent: Intent): void {
  const handle = handlers[intent.type] as (view: ViewId, intent: Intent) => void
  handle(view, intent)
}
