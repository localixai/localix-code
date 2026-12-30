/**
 * A page's intents, each by its entry in a registry typed over the intent union. The ones the
 * host serves itself (`ready`, which it passes as `view.opened`; mentions, links, attaching and
 * picking context; opening or revealing a file; a code block's actions; the editor's own pickers;
 * copying; the new chat in a tab of its own; the daemon's actions but retry) reach the core only
 * to be logged.
 */
import {
  closeTerminal,
  hideTerminal,
  listTerminals,
  newTerminal,
  resizeTerminal,
  findInTerminal,
  scrollTerminal,
  showTerminal,
  typeIntoTerminal,
} from './person-terminals.ts'
import { onAccessAnswer } from './access-asks.ts'
import { signInKeys, signInSize } from './sign-in-terminal.ts'
import type { CoreIntent, ViewId } from '@localix-code/contracts'

import {
  onAgentAdd,
  onAgentDefine,
  onAgentRemove,
  onCatalog,
  onSignIn,
  onSignInCancel,
  onSignOut,
} from './agents.ts'
import { onAgentCheck, onAgentsRefresh } from './agent-word.ts'
import { onAnswer } from './asks.ts'
import { onSubagentStop } from './child-sessions.ts'
import { onRetry } from './ended.ts'
import { onChangesOpen } from './changes.ts'
import { onDiffOpen } from './diff.ts'
import { onDraftAgent, onDraftFolder, onDraftOption, syncDraftModel } from './draft.ts'
import { requestOlder } from './older.ts'
import { openSession } from './open.ts'
import { requestWhole } from './whole-tool.ts'
import { onOptionIntent } from './options.ts'
import { onCancel, onPrompt, onPromptRetry } from './prompts.ts'
import { onQueueEdit, onQueueMerge } from './queue-edit.ts'
import { onQueueNow, onQueueRemove, onQueueResume } from './queue-ask.ts'
import { onDelete, onNew, onRename, onTerminalCancel, onToolCancel } from './sessions.ts'
import type { Tx } from './tx.ts'
import { log } from './tx.ts'
import { onAppIntent } from './apps.ts'
import { onFavouriteIntent } from './favourites.ts'
import { onForgetIntent, onPinIntent } from './projects.ts'
import { onAccountIntent } from './localix-account.ts'
import { onVoiceIntent } from './voice.ts'
import { onTaskIntent } from './tasks/index.ts'
import { onLogIntent, onRestartIntent } from './machine.ts'
import { askDevices, onRevokeIntent, onRoleIntent, onShellIntent } from './devices.ts'
import { onFlagIntent, onSettingIntent } from './prefs.ts'
import { onChangeUndo } from './undo.ts'
import { paneOf } from './terminal-panes.ts'
import { lookingAt } from './terminal-told.ts'
import { onUsageRefresh } from './usage.ts'
import { onRoute } from './views.ts'

type Intents = {
  readonly [K in CoreIntent['type']]: (
    tx: Tx,
    view: ViewId,
    intent: Extract<CoreIntent, { type: K }>,
  ) => void
}

const hosts = (tx: Tx, _view: ViewId, intent: CoreIntent) =>
  log(tx, 'debug', `the intent '${intent.type}' is the host's to serve`)

const INTENTS: Intents = {
  ready: hosts,
  route: (tx, view, intent) => onRoute(tx, view, intent.route),
  'session.new': (tx, view, intent) => onNew(tx, view, intent),
  'session.open': (tx, _view, intent) => openSession(tx, intent.id, intent.cwd ?? null),
  'session.delete': (tx, _view, intent) => onDelete(tx, intent.id),
  'session.rename': (tx, _view, intent) => onRename(tx, intent.id, intent.title),
  'chat.pop': hosts,
  prompt: (tx, view, intent) => onPrompt(tx, view, intent),
  cancel: (tx, _view, intent) => onCancel(tx, intent.session),
  'queue.remove': (tx, _view, intent) => onQueueRemove(tx, intent.session, intent.key),
  'queue.edit': (tx, view, intent) => onQueueEdit(tx, view, intent.session, intent.key),
  'queue.now': (tx, _view, intent) => onQueueNow(tx, intent.session, intent.key),
  'queue.resume': (tx, _view, intent) => onQueueResume(tx, intent.session),
  'queue.merge': (tx, _view, intent) => onQueueMerge(tx, intent.session, intent.key),
  'prompt.retry': (tx, view, intent) => onPromptRetry(tx, view, intent.session, intent.key),
  answer: (tx, _view, intent) => onAnswer(tx, intent),
  option: (tx, _view, intent) => {
    const option = tx.state.view.open[intent.session]?.options.find(
      (entry) => entry.id === intent.option,
    )
    onOptionIntent(tx, intent)
    if (option?.category === 'model' && typeof intent.value === 'string') {
      syncDraftModel(tx, intent.value)
    }
  },
  'tool.cancel': (tx, _view, intent) => onToolCancel(tx, intent.session, intent.tool),
  'tool.whole': (tx, _view, intent) => requestWhole(tx, intent.session, intent.tool),
  'subagent.stop': (tx, _view, intent) => onSubagentStop(tx, intent.session, intent.subagent),
  'terminal.cancel': (tx, _view, intent) => onTerminalCancel(tx, intent.session, intent.terminal),
  'diff.open': (tx, _view, intent) => onDiffOpen(tx, intent),
  'changes.open': (tx, _view, intent) => onChangesOpen(tx, intent),
  'change.undo': (tx, _view, intent) => onChangeUndo(tx, intent),
  'file.open': hosts,
  'file.reveal': hosts,
  'ref.show': hosts,
  'image.open': hosts,
  'history.older': (tx, _view, intent) => requestOlder(tx, intent.session),
  'usage.refresh': (tx) => onUsageRefresh(tx),
  'agents.catalog': (tx) => onCatalog(tx),
  'agent.add': (tx, _view, intent) => onAgentAdd(tx, intent.id, intent.force),
  'agent.define': (tx, _view, intent) => onAgentDefine(tx, intent.id, intent.name, intent.argv),
  'agent.remove': (tx, _view, intent) => onAgentRemove(tx, intent.id),
  'agent.check': (tx, _view, intent) => onAgentCheck(tx, intent.id),
  'agents.refresh': (tx) => onAgentsRefresh(tx),
  'agent.signin': (tx, _view, intent) => onSignIn(tx, intent.id, intent.method),
  'agent.signin.keys': (tx, _view, intent) => signInKeys(tx, intent.id, intent.keys),
  'agent.signin.size': (tx, _view, intent) => signInSize(tx, intent.id, intent),
  'agent.signin.cancel': (tx, _view, intent) => onSignInCancel(tx, intent.id),
  'term.list': (tx) => listTerminals(tx),
  'term.new': (tx, _view, intent) =>
    newTerminal(tx, paneOf(intent.pane), intent.cwd, { cols: intent.cols, rows: intent.rows }),
  'term.show': (tx, _view, intent) =>
    showTerminal(tx, paneOf(intent.pane), intent.id, { cols: intent.cols, rows: intent.rows }),
  'term.hide': (tx, _view, intent) => hideTerminal(tx, paneOf(intent.pane)),
  'term.keys': (tx, _view, intent) => typeIntoTerminal(tx, paneOf(intent.pane), intent.keys),
  'term.size': (tx, _view, intent) =>
    resizeTerminal(tx, paneOf(intent.pane), intent.cols, intent.rows),
  'term.scroll': (tx, _view, intent) => scrollTerminal(tx, paneOf(intent.pane), intent.by),
  'term.close': (tx, _view, intent) => closeTerminal(tx, intent.id),
  'term.find': (tx, _view, intent) => findInTerminal(tx, paneOf(intent.pane), intent.find),
  'term.looking': (tx, _view, intent) => lookingAt(tx, intent.looking),
  'agent.signout': (tx, _view, intent) => onSignOut(tx, intent.id),
  'agent.switch': (tx, _view, intent) => onSignOut(tx, intent.id, intent.method),
  mentions: hosts,
  links: hosts,
  attach: hosts,
  'attach.file': hosts,
  'attach.cancel': hosts,
  'context.pick': hosts,
  'code.insert': hosts,
  'code.file': hosts,
  'code.terminal': hosts,
  pick: hosts,
  'session.app': (tx, _view, intent) => onAppIntent(tx, intent),
  'model.favorite': (tx, _view, intent) => onFavouriteIntent(tx, intent),
  'project.pin': (tx, _view, intent) => onPinIntent(tx, intent),
  'project.forget': (tx, _view, intent) => onForgetIntent(tx, intent),
  setting: (tx, _view, intent) => onSettingIntent(tx, intent),
  flag: (tx, _view, intent) => onFlagIntent(tx, intent),
  'daemon.restart': (tx) => onRestartIntent(tx),
  'daemon.log': (tx, _view, intent) => onLogIntent(tx, intent),
  'devices.read': (tx) => askDevices(tx),
  'devices.revoke': (tx, _view, intent) => onRevokeIntent(tx, intent.device),
  'devices.role': (tx, _view, intent) => onRoleIntent(tx, intent),
  'devices.shell': (tx, _view, intent) => onShellIntent(tx, intent),
  'devices.answer': (tx, _view, intent) => onAccessAnswer(tx, intent),
  'account.signin': (tx, _view, intent) => onAccountIntent(tx, intent),
  'account.signout': (tx, _view, intent) => onAccountIntent(tx, intent),
  'device.approve': (tx, _view, intent) => onAccountIntent(tx, intent),
  'device.deny': (tx, _view, intent) => onAccountIntent(tx, intent),
  'device.remove': (tx, _view, intent) => onAccountIntent(tx, intent),
  'device.rename': (tx, _view, intent) => onAccountIntent(tx, intent),
  'remote.set': (tx, _view, intent) => onAccountIntent(tx, intent),
  'voice.add': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.remove': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.languages': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.start': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.audio': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.finish': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.cancel': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.speech': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.say': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'voice.hush': (tx, view, intent) => onVoiceIntent(tx, view, intent),
  'tasks.follow': (tx, _view, intent) => onTaskIntent(tx, intent),
  'tasks.unfollow': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.create': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.rename': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.move': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.note': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.comment': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.sendBack': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.unblock': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.limit': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.archive': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.chat': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.link': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.delete': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.retry': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.dismiss': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.open': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.close': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.openChat': (tx, _view, intent) => onTaskIntent(tx, intent),
  'task.openResource': (tx, _view, intent) => onTaskIntent(tx, intent),
  'problems.fix': hosts,
  'branch.pick': hosts,
  'changes.show': hosts,
  'changes.review': hosts,
  'folder.open': hosts,
  'draft.option': (tx, _view, intent) => onDraftOption(tx, intent),
  'draft.folder': (tx, _view, intent) => onDraftFolder(tx, intent),
  'draft.agent': (tx, _view, intent) => onDraftAgent(tx, intent.id),
  daemon: (tx, view, intent) => (intent.action === 'retry' ? onRetry(tx) : hosts(tx, view, intent)),
  copy: hosts,
}

export function onIntent(tx: Tx, view: ViewId, intent: CoreIntent): void {
  const handle = INTENTS[intent.type] as (tx: Tx, view: ViewId, intent: CoreIntent) => void
  handle(tx, view, intent)
}
