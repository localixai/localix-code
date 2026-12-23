/**
 * What the extension does with a sent prompt's chips, faked for the dev page: each `DraftPart`
 * becomes the `PromptPart` the transcript shows (a selection or a symbol as a snippet, problems,
 * a terminal or changes as gathered context), with made-up text where the editor would read it.
 */
import type { ContextRef, ContextSource, DraftPart, PromptPart } from '@localix-code/contracts'

const name = (path: string): string => path.split('/').pop() ?? path

const gathered = (source: ContextSource, label: string, ref: string): PromptPart => ({
  kind: 'context',
  source,
  label,
  text: '…',
  ref,
})

type Refs = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => PromptPart
}

const REFS: Refs = {
  file: (ref) => ({ kind: 'file', path: ref.path, lines: ref.lines }),
  folder: (ref) => ({ kind: 'folder', path: ref.path }),
  selection: (ref) => ({
    kind: 'snippet',
    path: ref.path,
    lines: ref.lines,
    text: '…',
    label: `${name(ref.path)}:${ref.lines.start}-${ref.lines.end}`,
  }),
  symbol: (ref) => ({
    kind: 'snippet',
    path: ref.path,
    lines: ref.lines,
    text: '…',
    label: ref.name,
  }),
  problems: (ref) => ({
    kind: 'context',
    source: 'problems',
    label: ref.path ? `Problems in ${name(ref.path)}` : 'Problems',
    text: '…',
    ref: null,
  }),
  terminal: (ref) => ({
    kind: 'context',
    source: 'terminal',
    label: `Terminal: ${ref.terminal}`,
    text: '…',
    ref: null,
  }),
  changes: (ref) => ({
    kind: 'context',
    source: 'changes',
    label: `Changes in ${name(ref.folder)}`,
    text: '…',
    ref: null,
  }),
  commit: (ref) => gathered('commit', ref.label, ref.hash),
  branch: (ref) => gathered('branch', `Branch ${ref.label}`, ref.label),
  session: (ref) => gathered('session', ref.label, ref.session),
  issue: (ref) => gathered('issue', `#${ref.number} ${ref.label}`, `${ref.repo}#${ref.number}`),
  pull: (ref) => gathered('pull', `#${ref.number} ${ref.label}`, `${ref.repo}#${ref.number}`),
  page: (ref) => gathered('page', ref.label, ref.url),
  element: (ref) => gathered('element', `Comments on ${ref.page.label}`, ref.page.url),
  card: (ref) => gathered('card', ref.label, ref.card),
  view: (ref) => gathered('view', ref.label, ref.at),
}

type Parts = {
  readonly [K in DraftPart['kind']]: (part: Extract<DraftPart, { kind: K }>) => PromptPart
}

const PARTS: Parts = {
  text: (part) => part,
  image: (part) => part,
  ref: (part) => (REFS[part.ref.kind] as (ref: ContextRef) => PromptPart)(part.ref),
}

export function promptPartsOf(parts: readonly DraftPart[]): PromptPart[] {
  return parts.map((part) => (PARTS[part.kind] as (part: DraftPart) => PromptPart)(part))
}
