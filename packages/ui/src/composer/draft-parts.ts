/**
 * The composer's draft as data: its chips (refs and images) kept once each, the host's inserts
 * folded in, and what a prompt sends, `DraftPart[]` with the text first, then the refs, then the
 * images. The implicit editor chip joins the refs only when the person kept it. Pure, so the
 * whole model is tested without a page.
 */
import type { ContextRef, DraftPart, Lines, PageTarget } from '@localix-code/contracts'

import type { Draft, Signal } from '../host.tsx'

/** What of an insert is kept in a draft. */
export type Insert = Pick<Extract<Signal, { type: 'insert' }>, 'parts' | 'back'>
type RefPart = Extract<DraftPart, { kind: 'ref' }>
type ImagePart = Extract<DraftPart, { kind: 'image' }>

const range = (lines: Lines | null): string => (lines ? `:${lines.start}-${lines.end}` : '')

/** A live page as a key: the window's page by its id, a Chrome tab by its number. */
const TARGET_KEYS: {
  readonly [K in PageTarget['kind']]: (target: Extract<PageTarget, { kind: K }>) => string
} = {
  internal: (target) => `internal:${target.id}`,
  chrome: (target) => `chrome:${target.tab}`,
}

const targetKey = (target: PageTarget | null): string =>
  target === null ? 'none' : (TARGET_KEYS[target.kind] as (target: PageTarget) => string)(target)

const REF_KEYS: {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => string
} = {
  file: (ref) => `file:${ref.path}${range(ref.lines)}`,
  folder: (ref) => `folder:${ref.path}`,
  selection: (ref) => `file:${ref.path}${range(ref.lines)}`,
  symbol: (ref) => `symbol:${ref.path}:${ref.name}${range(ref.lines)}`,
  problems: (ref) => `problems:${ref.path ?? ''}`,
  terminal: (ref) => `terminal:${ref.terminal}`,
  changes: (ref) => `changes:${ref.folder}:${ref.scope}`,
  commit: (ref) => `commit:${ref.folder}:${ref.hash}`,
  branch: (ref) => `branch:${ref.folder}:${ref.base}:${ref.label}`,
  session: (ref) => `session:${ref.session}`,
  issue: (ref) => `issue:${ref.repo}#${ref.number}`,
  pull: (ref) => `pull:${ref.repo}#${ref.number}`,
  page: (ref) => `page:${targetKey(ref.target)}:${ref.url}`,
  element: (ref) => `element:${ref.id}`,
  card: (ref) => `card:${ref.card}`,
  view: (ref) => `view:${ref.at}`,
}

/** What tells two refs apart: a selection and a file range over the same lines are one. */
export function refKey(ref: ContextRef): string {
  const key = REF_KEYS[ref.kind] as (ref: ContextRef) => string
  return key(ref)
}

const PART_KEYS: {
  readonly [K in DraftPart['kind']]: (part: Extract<DraftPart, { kind: K }>) => string
} = {
  text: (part) => `text:${part.text}`,
  ref: (part) => refKey(part.ref),
  image: (part) => `image:${part.name ?? ''}:${part.data.length}:${part.data.slice(0, 32)}`,
}

function partKey(part: DraftPart): string {
  const key = PART_KEYS[part.kind] as (part: DraftPart) => string
  return key(part)
}

/** `parts` with `more` added, each kept once, in the order first seen; text parts are dropped. */
export function addParts(
  parts: readonly DraftPart[],
  more: readonly DraftPart[],
): readonly DraftPart[] {
  const seen = new Set(parts.map(partKey))
  const added = more.filter((part) => {
    const key = partKey(part)
    if ('text' in part || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return added.length === 0 ? parts : [...parts, ...added]
}

/** The host's insert: text joins the typed text on a line of its own, the rest become chips. */
export function insertParts(draft: Draft, parts: readonly DraftPart[]): Draft {
  const words = parts.flatMap((part) => ('text' in part ? [part.text] : []))
  const text =
    words.length === 0 ? draft.text : [draft.text.trimEnd(), ...words].filter(Boolean).join('\n')
  return { ...draft, text, parts: addParts(draft.parts, parts) }
}

/** The insert `signal` in the draft, with why its words came back when they say it. */
export function inserted(draft: Draft, { parts, back }: Insert): Draft {
  const next = insertParts(draft, parts)
  return back && back.said !== null ? { ...next, said: back.said } : next
}

/** Whether the editor's chip names what an attached chip already does: then only that one shows. */
export function attachedAlready(implicit: ContextRef | null, parts: readonly DraftPart[]): boolean {
  if (implicit === null) return false
  const key = refKey(implicit)
  return parts.some((part) => 'ref' in part && refKey(part.ref) === key)
}

/** The draft without its last chip (Backspace at the start of the field). */
export function dropLast(draft: Draft): Draft {
  return draft.parts.length === 0 ? draft : { ...draft, parts: draft.parts.slice(0, -1) }
}

/**
 * What a prompt sends: the trimmed text (when there is any), then the refs (the implicit one
 * first when kept and not attached already), then the images. Empty when there is nothing.
 */
export function draftParts(draft: Draft, implicit: ContextRef | null): DraftPart[] {
  const words = draft.text.trim()
  const text: DraftPart[] = words === '' ? [] : [{ kind: 'text', text: words }]
  const refs = draft.parts.filter((part): part is RefPart => 'ref' in part)
  const images = draft.parts.filter((part): part is ImagePart => 'data' in part)
  const extra: RefPart[] = implicit ? [{ kind: 'ref', ref: implicit }] : []
  const all = addParts(extra, refs)
  return text.length === 0 && images.length === 0 && refs.length === 0
    ? []
    : [...text, ...all, ...images]
}

/** Whether `part` is a comment on an element of a page. */
export const isComment = (
  part: DraftPart,
): part is Extract<DraftPart, { kind: 'ref' }> & {
  readonly ref: Extract<ContextRef, { kind: 'element' }>
} => 'ref' in part && 'element' in part.ref

/** The number the comment at `index` has on its page, as the page shows it; null for any other. */
export function commentNumber(parts: readonly DraftPart[], index: number): number | null {
  const own = parts[index]
  if (own === undefined || !isComment(own)) return null
  const page = targetKey(own.ref.page.target)
  return parts
    .slice(0, index + 1)
    .filter((part) => isComment(part) && targetKey(part.ref.page.target) === page).length
}
