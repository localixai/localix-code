/**
 * The page's parser of what the host posts (a `HostMessage`, LS-TS-3): the envelope, routes,
 * suggestions, inserted parts, the editor, link hits and what the host says are decoded whole; an
 * op is checked for a known name and taken as the host made it. `null` for anything else.
 */
import type { Attaching, HostMessage, HostTip } from './bridge.ts'
import { SCREENS } from './bridge.ts'
import type {
  ActiveEditor,
  Crumb,
  FileIconDef,
  FileIconTheme,
  LinkHit,
  Suggestion,
} from './context.ts'
import { SUGGESTION_GROUPS, SUGGESTION_ICONS } from './context.ts'
import { promptKey, sessionId } from './brand.ts'
import type { Decoder } from './decode.ts'
import {
  anyOf,
  array,
  boolean,
  branded,
  fields,
  isRecord,
  literal,
  number,
  oneOf,
  orNull,
  record,
  string,
  tagged,
} from './decode.ts'
import type { ViewOp } from './ops.ts'
import { OP_NAMES } from './ops.ts'

import { lines, part, ref, route } from './decode-bridge.ts'

/** An op by its name; its payload is the host's own view model, drawn as it comes. */
const op: Decoder<ViewOp> = (input) =>
  isRecord(input) && oneOf(OP_NAMES)(input['op']) !== null ? (input as ViewOp) : null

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

const attaching: Decoder<Attaching> = fields({
  id: string,
  name: string,
  size: number,
  preview: orNull(fields({ kind: oneOf(['image', 'video'] as const), url: string })),
  sent: number,
  path: orNull(string),
})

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
  insert: anyOf<Extract<HostMessage, { type: 'insert' }>>([
    fields({
      type: literal('insert'),
      parts: array(part),
      into: string,
      back: fields({ said: orNull(string) }),
    }),
    fields({ type: literal('insert'), parts: array(part), into: string }),
    fields({ type: literal('insert'), parts: array(part) }),
  ]),
  focus: fields({ type: literal('focus') }),
  editor: fields({ type: literal('editor'), editor: orNull(editor) }),
  sight: fields({ type: literal('sight'), sight: orNull(ref) }),
  links: fields({ type: literal('links'), base: orNull(string), hits: array(hit) }),
  icons: fields({ type: literal('icons'), theme: orNull(iconTheme) }),
  attaching: fields({ type: literal('attaching'), files: array(attaching) }),
  tips: fields({ type: literal('tips'), tips: array(hostTip) }),
  said: fields({ type: literal('said'), text: string }),
  launch: fields({
    type: literal('launch'),
    key: branded(promptKey),
    session: orNull(branded(sessionId)),
    error: orNull(string),
    signIn: boolean,
  }),
  picked: fields({ type: literal('picked'), request: number, value: orNull(string) }),
  show: fields({ type: literal('show'), screen: oneOf(SCREENS) }),
  setup: fields({ type: literal('setup'), step: orNull(string) }),
})
