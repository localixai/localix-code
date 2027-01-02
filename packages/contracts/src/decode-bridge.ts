/**
 * The parsers of what crosses the bridge (LS-TS-3): the host's of what a page sends (an `Intent`)
 * here, and the page's of what the host posts (a `HostMessage`, `decode-host.ts`, with the
 * references, parts and routes it shares from here); `null` for anything else, which the receiver
 * drops and logs. Nothing is acted on unparsed.
 */
import type { Answer, Intent } from './bridge.ts'
import { ATTACH_KINDS } from './bridge.ts'
import type { ContextRef, DraftPart } from './context.ts'
import { CHANGE_SCOPES, CONTEXT_SOURCES, ELEMENT_LIMITS, SYMBOL_KINDS } from './context.ts'
import { askId, harnessId, itemId, promptKey, sessionId } from './brand.ts'
import type { Decoder } from './decode.ts'
import {
  anyOf,
  array,
  boolean,
  branded,
  fields,
  literal,
  number,
  oneOf,
  orNull,
  record,
  string,
  tagged,
} from './decode.ts'
import { ACCOUNT_INTENTS } from './decode-account.ts'
import { VOICE_INTENTS } from './decode-voice.ts'
import { evidence, pageSeen, within } from './decode-page.ts'
import { TASK_INTENTS } from './decode-tasks.ts'
import { cells, TERMINAL_INTENTS, terminalKey } from './decode-terminal.ts'
import type { FieldValue } from './session.ts'
import { ACCESS_ANSWERS, DEVICE_ROLES, SHELL_RULES } from './machine.ts'
import { asCommand } from './own-agent.ts'
import { SETTING_FIELDS, isFlagName } from './prefs.ts'
import type { Route } from './state.ts'
import { ACTIONS } from './state.ts'

/** A page flag's name: only one the daemon could keep as a key. */
const flagName: Decoder<string> = (input) => {
  const name = string(input)
  return name !== null && isFlagName(name) ? name : null
}

/** A value that is there at all; what it must be is the setting's to say. */
const present: Decoder<unknown> = (input) => (input === undefined || input === null ? null : input)

const session = branded(sessionId)
const harness = branded(harnessId)
const range = fields({ start: number, end: number })
export const lines = orNull(range)

export const ref = tagged<'kind', ContextRef>('kind', {
  file: fields({ kind: literal('file'), path: string, lines }),
  folder: fields({ kind: literal('folder'), path: string }),
  selection: fields({ kind: literal('selection'), path: string, lines: range }),
  symbol: fields({
    kind: literal('symbol'),
    path: string,
    lines: range,
    name: string,
    symbol: oneOf(SYMBOL_KINDS),
  }),
  problems: fields({ kind: literal('problems'), path: orNull(string) }),
  terminal: fields({ kind: literal('terminal'), terminal: string }),
  changes: fields({ kind: literal('changes'), folder: string, scope: oneOf(CHANGE_SCOPES) }),
  commit: fields({ kind: literal('commit'), folder: string, hash: string, label: string }),
  branch: fields({ kind: literal('branch'), folder: string, base: string, label: string }),
  session: fields({ kind: literal('session'), session: string, label: string }),
  issue: fields({ kind: literal('issue'), repo: string, number, label: string }),
  pull: fields({ kind: literal('pull'), repo: string, number, label: string }),
  page: fields({ kind: literal('page'), ...pageSeen }),
  element: fields({
    kind: literal('element'),
    id: string,
    page: fields(pageSeen),
    note: within(ELEMENT_LIMITS.note),
    element: evidence,
    label: string,
  }),
  card: fields({ kind: literal('card'), card: string, label: string }),
  view: fields({ kind: literal('view'), at: string, label: string }),
  kept: fields({
    kind: literal('kept'),
    source: oneOf(CONTEXT_SOURCES),
    label: string,
    text: string,
    ref: orNull(string),
  }),
})

export const part = tagged<'kind', DraftPart>('kind', {
  text: fields({ kind: literal('text'), text: string }),
  ref: fields({ kind: literal('ref'), ref }),
  image: fields({ kind: literal('image'), mime: string, data: string, name: orNull(string) }),
})

export const route = tagged<'kind', Route>('kind', {
  home: fields({ kind: literal('home') }),
  session: fields({ kind: literal('session'), session }),
})

const fieldValue: Decoder<FieldValue> = anyOf<FieldValue>([string, number, boolean, array(string)])

const answer = tagged<'kind', Answer>('kind', {
  option: fields({ kind: literal('option'), option: string }),
  form: fields({ kind: literal('form'), values: record(fieldValue) }),
  accept: fields({ kind: literal('accept') }),
  decline: fields({ kind: literal('decline') }),
  cancel: fields({ kind: literal('cancel') }),
})

export const decodeIntent: Decoder<Intent> = tagged<'type', Intent>('type', {
  ready: fields({ type: literal('ready') }),
  route: fields({ type: literal('route'), route }),
  'session.new': fields({
    type: literal('session.new'),
    harness: orNull(branded(harnessId)),
    cwd: orNull(string),
    prompt: orNull(fields({ key: branded(promptKey), parts: array(part) })),
    model: orNull(fields({ from: session, option: string, value: string })),
    start: orNull(fields({ options: array(fields({ option: string, value: string })) })),
  }),
  'session.open': fields({ type: literal('session.open'), id: session, cwd: orNull(string) }),
  'session.delete': fields({ type: literal('session.delete'), id: session }),
  'session.rename': fields({ type: literal('session.rename'), id: session, title: string }),
  'chat.pop': fields({ type: literal('chat.pop') }),
  prompt: fields({
    type: literal('prompt'),
    session,
    key: branded(promptKey),
    parts: array(part),
  }),
  cancel: fields({ type: literal('cancel'), session }),
  'queue.remove': fields({ type: literal('queue.remove'), session, key: branded(promptKey) }),
  'queue.edit': fields({ type: literal('queue.edit'), session, key: branded(promptKey) }),
  'queue.now': fields({ type: literal('queue.now'), session, key: branded(promptKey) }),
  'queue.resume': fields({ type: literal('queue.resume'), session }),
  'queue.merge': fields({ type: literal('queue.merge'), session, key: branded(promptKey) }),
  'prompt.retry': fields({ type: literal('prompt.retry'), session, key: branded(promptKey) }),
  answer: fields({
    type: literal('answer'),
    session: orNull(session),
    ask: branded(askId),
    answer,
  }),
  option: fields({
    type: literal('option'),
    session,
    option: string,
    value: anyOf<string | boolean>([string, boolean]),
  }),
  'tool.cancel': fields({ type: literal('tool.cancel'), session, tool: branded(itemId) }),
  'tool.whole': fields({ type: literal('tool.whole'), session, tool: branded(itemId) }),
  'subagent.stop': fields({ type: literal('subagent.stop'), session, subagent: string }),
  'terminal.cancel': fields({ type: literal('terminal.cancel'), session, terminal: string }),
  'diff.open': fields({
    type: literal('diff.open'),
    session,
    tools: array(branded(itemId)),
    path: string,
  }),
  'changes.open': fields({
    type: literal('changes.open'),
    session,
    tools: array(branded(itemId)),
  }),
  'change.undo': fields({
    type: literal('change.undo'),
    session,
    tools: array(branded(itemId)),
    path: string,
  }),
  'file.open': fields({ type: literal('file.open'), path: string, lines, side: boolean }),
  'file.reveal': fields({ type: literal('file.reveal'), path: string }),
  'ref.show': fields({ type: literal('ref.show'), ref }),
  'image.open': fields({
    type: literal('image.open'),
    mime: string,
    data: string,
    name: orNull(string),
  }),
  'history.older': fields({ type: literal('history.older'), session }),
  'usage.refresh': fields({ type: literal('usage.refresh') }),
  'agents.catalog': fields({ type: literal('agents.catalog') }),
  'agent.add': fields({ type: literal('agent.add'), id: harness, force: boolean }),
  'agent.define': fields({
    type: literal('agent.define'),
    id: harness,
    name: string,
    argv: (input) => {
      const words = array(string)(input)
      return words === null ? null : asCommand(words)
    },
  }),
  'agent.remove': fields({ type: literal('agent.remove'), id: harness }),
  'agent.check': fields({ type: literal('agent.check'), id: harness }),
  'agents.refresh': fields({ type: literal('agents.refresh') }),
  'agent.signin': fields({ type: literal('agent.signin'), id: harness, method: string }),
  'agent.signin.keys': fields({
    type: literal('agent.signin.keys'),
    id: harness,
    keys: array(terminalKey),
  }),
  'agent.signin.size': fields({
    type: literal('agent.signin.size'),
    id: harness,
    cols: cells,
    rows: cells,
  }),
  'agent.signin.cancel': fields({ type: literal('agent.signin.cancel'), id: harness }),
  ...TERMINAL_INTENTS,
  'agent.signout': fields({ type: literal('agent.signout'), id: harness }),
  'agent.switch': fields({ type: literal('agent.switch'), id: harness, method: string }),
  mentions: fields({
    type: literal('mentions'),
    query: number,
    text: string,
    scope: orNull(string),
  }),
  links: fields({ type: literal('links'), base: orNull(string), candidates: array(string) }),
  attach: (input) => {
    const parsed = fields({ type: literal('attach'), kind: orNull(oneOf(ATTACH_KINDS)) })(input)
    if (parsed === null) return null
    return parsed.kind === null ? { type: 'attach' } : { type: 'attach', kind: parsed.kind }
  },
  'attach.file': fields({ type: literal('attach.file'), name: string, data: string }),
  'attach.cancel': fields({ type: literal('attach.cancel'), id: string }),
  'context.pick': fields({ type: literal('context.pick') }),
  'code.insert': fields({ type: literal('code.insert'), text: string }),
  'code.file': fields({ type: literal('code.file'), text: string, language: orNull(string) }),
  'code.terminal': fields({ type: literal('code.terminal'), text: string }),
  pick: fields({ type: literal('pick'), request: number }),
  'problems.fix': fields({ type: literal('problems.fix') }),
  'changes.review': fields({ type: literal('changes.review') }),
  'branch.pick': fields({
    type: literal('branch.pick'),
    at: fields({ x: number, y: number }),
  }),
  'changes.show': fields({ type: literal('changes.show') }),
  'folder.open': fields({ type: literal('folder.open') }),
  'model.favorite': fields({ type: literal('model.favorite'), value: string, on: boolean }),
  'project.pin': fields({ type: literal('project.pin'), path: string, pinned: boolean }),
  'project.forget': fields({ type: literal('project.forget'), path: string }),
  // Any value here: the core checks it against the setting's own decoder before keeping it.
  setting: fields({ type: literal('setting'), field: oneOf(SETTING_FIELDS), value: present }),
  flag: fields({ type: literal('flag'), name: flagName, on: boolean }),
  'daemon.restart': fields({ type: literal('daemon.restart') }),
  'daemon.log': fields({ type: literal('daemon.log'), on: boolean }),
  'devices.read': fields({ type: literal('devices.read') }),
  'devices.revoke': fields({ type: literal('devices.revoke'), device: string }),
  'devices.role': fields({
    type: literal('devices.role'),
    device: string,
    role: oneOf(DEVICE_ROLES),
    self: boolean,
  }),
  'devices.shell': fields({
    type: literal('devices.shell'),
    device: string,
    rule: oneOf(SHELL_RULES),
  }),
  'devices.answer': fields({
    type: literal('devices.answer'),
    ask: string,
    answer: oneOf(ACCESS_ANSWERS),
  }),
  ...ACCOUNT_INTENTS,
  ...VOICE_INTENTS,
  ...TASK_INTENTS,
  'draft.option': fields({
    type: literal('draft.option'),
    option: string,
    value: anyOf<string | boolean>([string, boolean]),
  }),
  'draft.folder': fields({ type: literal('draft.folder'), cwd: string }),
  'draft.agent': fields({ type: literal('draft.agent'), id: harness }),
  daemon: fields({ type: literal('daemon'), action: oneOf(ACTIONS) }),
  copy: fields({ type: literal('copy'), text: string }),
})
