/**
 * The parsers of what crosses the bridge (LS-TS-3): the host's of what a page sends (an `Intent`)
 * and the page's of what the host posts (a `HostMessage`); `null` for anything else, which the
 * receiver drops and logs. Nothing is acted on unparsed.
 */
import type { Answer, HostMessage, HostTip, Intent } from './bridge.ts'
import { PICK_WHATS, SCREENS } from './bridge.ts'
import type {
  ActiveEditor,
  ContextRef,
  Crumb,
  DraftPart,
  FileIconDef,
  FileIconTheme,
  LinkHit,
  Suggestion,
} from './context.ts'
import { CHANGE_SCOPES, SUGGESTION_GROUPS, SUGGESTION_ICONS, SYMBOL_KINDS } from './context.ts'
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
import type { ViewOp } from './ops.ts'
import { ACCOUNT_INTENTS } from './decode-account.ts'
import { TERMINAL_INTENTS, terminalKey } from './decode-terminal.ts'
import type { FieldValue } from './session.ts'
import { OP_NAMES } from './ops.ts'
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
const lines = orNull(range)

const ref = tagged<'kind', ContextRef>('kind', {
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
  page: fields({ kind: literal('page'), tab: orNull(number), url: string, label: string }),
  card: fields({ kind: literal('card'), card: string, label: string }),
})

const part = tagged<'kind', DraftPart>('kind', {
  text: fields({ kind: literal('text'), text: string }),
  ref: fields({ kind: literal('ref'), ref }),
  image: fields({ kind: literal('image'), mime: string, data: string, name: orNull(string) }),
})

const route = tagged<'kind', Route>('kind', {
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
  }),
  'session.open': fields({ type: literal('session.open'), id: session }),
  'session.delete': fields({ type: literal('session.delete'), id: session }),
  'session.rename': fields({ type: literal('session.rename'), id: session, title: string }),
  'session.pop': fields({ type: literal('session.pop'), id: session }),
  'chat.pop': fields({ type: literal('chat.pop') }),
  prompt: fields({
    type: literal('prompt'),
    session,
    key: branded(promptKey),
    parts: array(part),
  }),
  cancel: fields({ type: literal('cancel'), session }),
  'queue.remove': fields({ type: literal('queue.remove'), session, key: branded(promptKey) }),
  'queue.now': fields({ type: literal('queue.now'), session, key: branded(promptKey) }),
  'queue.resume': fields({ type: literal('queue.resume'), session }),
  'queue.merge': fields({ type: literal('queue.merge'), session }),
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
  'text.show': fields({ type: literal('text.show'), title: string, text: string }),
  'history.older': fields({ type: literal('history.older'), session }),
  'usage.refresh': fields({ type: literal('usage.refresh') }),
  'agents.catalog': fields({ type: literal('agents.catalog') }),
  'agents.status': fields({ type: literal('agents.status') }),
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
  'agent.signin': fields({ type: literal('agent.signin'), id: harness, method: string }),
  'agent.signin.keys': fields({
    type: literal('agent.signin.keys'),
    id: harness,
    keys: array(terminalKey),
  }),
  'agent.signin.cancel': fields({ type: literal('agent.signin.cancel'), id: harness }),
  ...TERMINAL_INTENTS,
  'agent.signout': fields({ type: literal('agent.signout'), id: harness }),
  mentions: fields({
    type: literal('mentions'),
    query: number,
    text: string,
    scope: orNull(string),
  }),
  links: fields({ type: literal('links'), base: orNull(string), candidates: array(string) }),
  attach: fields({ type: literal('attach') }),
  'attach.file': fields({ type: literal('attach.file'), name: string, data: string }),
  'context.pick': fields({ type: literal('context.pick') }),
  'code.insert': fields({ type: literal('code.insert'), text: string }),
  'code.file': fields({ type: literal('code.file'), text: string, language: orNull(string) }),
  'code.terminal': fields({ type: literal('code.terminal'), text: string }),
  pick: fields({
    type: literal('pick'),
    request: number,
    what: oneOf(PICK_WHATS),
    session: orNull(session),
    option: orNull(string),
  }),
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
  ...ACCOUNT_INTENTS,
  'draft.option': fields({
    type: literal('draft.option'),
    option: string,
    value: anyOf<string | boolean>([string, boolean]),
  }),
  'draft.folder': fields({ type: literal('draft.folder'), cwd: string }),
  daemon: fields({ type: literal('daemon'), action: oneOf(ACTIONS) }),
  copy: fields({ type: literal('copy'), text: string }),
})

const isObject = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input)

/** An op by its name; its payload is the host's own view model, drawn as it comes. */
const op: Decoder<ViewOp> = (input) =>
  isObject(input) && oneOf(OP_NAMES)(input['op']) !== null ? (input as ViewOp) : null

const suggestion: Decoder<Suggestion> = fields({
  ref: orNull(ref),
  scope: orNull(string),
  label: string,
  detail: string,
  group: oneOf(SUGGESTION_GROUPS),
  icon: oneOf(SUGGESTION_ICONS),
})

const crumb: Decoder<Crumb> = fields({ scope: orNull(string), label: string })

const editor: Decoder<ActiveEditor> = fields({
  path: string,
  label: string,
  language: string,
  selection: lines,
})

const hit: Decoder<LinkHit> = fields({
  text: string,
  path: orNull(string),
  lines,
  folder: boolean,
})

const hostTip: Decoder<HostTip> = fields({ id: string, text: string, label: string, url: string })

const iconDef = tagged<'kind', FileIconDef>('kind', {
  glyph: fields({
    kind: literal('glyph'),
    font: string,
    char: string,
    color: orNull(string),
    size: orNull(string),
  }),
  image: fields({ kind: literal('image'), src: string }),
})

const iconTheme: Decoder<FileIconTheme> = fields({
  fonts: array(fields({ id: string, src: string, format: string, weight: string, style: string })),
  icons: record(iconDef),
  file: orNull(string),
  folder: orNull(string),
  folderOpen: orNull(string),
  names: record(string),
  extensions: record(string),
  languages: record(string),
  folderNames: record(string),
})

/**
 * The page's parser of what the host posts. The envelope, routes, suggestions, inserted parts,
 * the editor and link hits are decoded whole; an op is checked for a known name and taken as the
 * host made it, since the host and the page are one extension and the ops are the view model.
 */
export const decodeHostMessage: Decoder<HostMessage> = tagged<'type', HostMessage>('type', {
  ops: fields({ type: literal('ops'), ops: array(op) }),
  route: fields({ type: literal('route'), route }),
  mentions: fields({
    type: literal('mentions'),
    query: number,
    results: array(suggestion),
    crumbs: array(crumb),
    partial: boolean,
  }),
  insert: fields({ type: literal('insert'), parts: array(part) }),
  focus: fields({ type: literal('focus') }),
  editor: fields({ type: literal('editor'), editor: orNull(editor) }),
  sight: fields({ type: literal('sight'), sight: orNull(ref) }),
  links: fields({ type: literal('links'), base: orNull(string), hits: array(hit) }),
  icons: fields({ type: literal('icons'), theme: orNull(iconTheme) }),
  tips: fields({ type: literal('tips'), tips: array(hostTip) }),
  launch: fields({
    type: literal('launch'),
    key: branded(promptKey),
    error: orNull(string),
    signIn: boolean,
  }),
  picked: fields({ type: literal('picked'), request: number, value: orNull(string) }),
  show: fields({ type: literal('show'), screen: oneOf(SCREENS) }),
  setup: fields({ type: literal('setup'), step: orNull(string) }),
})
