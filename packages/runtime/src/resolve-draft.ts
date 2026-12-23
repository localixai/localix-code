/**
 * A prompt's draft turned into what the agent gets, pure over injected readers: each chip
 * (`ContextRef`) becomes a `PromptPart` read as things are at send. A file or folder stays a path
 * the agent reads; a selection or a symbol becomes a snippet with the document's current text; the
 * problems, a terminal's last command, a repository's changes, a commit, a branch against its
 * base, an issue, a pull request, a page (as a small handle), the notes on a page's elements or a card of the board become context text; a chat is named for the core to read. A chip that
 * cannot be read becomes a short note in the prompt and a log line, never silently dropped.
 */
import type {
  ChangeScope,
  ContextKind,
  ContextSource,
  ContextRef,
  DraftPart,
  Lines,
  PageRef,
  PromptPart,
} from '@localix-code/contracts'
import { CONTEXT_KINDS } from '@localix-code/contracts'

import { describeError } from './log.ts'
import type { PageView, ReadPage } from './resolve-page.ts'
import { pageView, resolveElement, resolvePage } from './resolve-page.ts'

/** A path's last part, with `/` or `\\` between parts: the page and the host both run this. */
const basename = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

/**
 * Where each kind of chip is read from, by the host's own means. A host gives the readers it has;
 * a kind whose reader it lacks is not offered (`readableContext`), and one that comes anyway
 * becomes a note, like any chip that cannot be read.
 */
export interface ContextReaders {
  /** The open document's (or the file's) text of these lines. */
  readonly lines?: (path: string, lines: Lines) => Promise<string | null>
  /** The diagnostics of one file, or of the workspace for null, as text. */
  readonly problems?: (path: string | null) => Promise<string | null>
  /** The named terminal's last command and its output. */
  readonly terminal?: (name: string) => Promise<string | null>
  /** One repository's diff. */
  readonly changes?: (folder: string, scope: ChangeScope) => Promise<string | null>
  /** A commit's header and patch. */
  readonly commit?: (folder: string, hash: string) => Promise<string | null>
  /** The current branch's commits and diff since its merge base with `base`. */
  readonly branch?: (folder: string, base: string) => Promise<string | null>
  /** An issue's or a pull request's text. */
  readonly github?: (
    kind: 'issues' | 'pulls',
    repo: string,
    number: number,
  ) => Promise<string | null>
  /** A page as it is now (its address, title, load, selection, agent access); null once gone. */
  readonly page?: ReadPage
  /** The window's open pages as their chips name them, for the `@` list's Pages level; a host
   *  gives it with `page`, so a page the list offers is one a message reads. */
  readonly pages?: () => readonly PageRef[]
  /** A card of the chat's project's board: its column, note and what happened to it. */
  readonly card?: (card: string) => Promise<string | null>
  /** A screen of the app the chat is part of, in that app's words for an agent. */
  readonly view?: (at: string) => Promise<string | null>
  readonly log: (text: string) => void
}

type ReaderName = Exclude<keyof ContextReaders, 'log'>

/** The reader each kind of chip needs; null for a kind the agent reads itself or the core fills. */
const NEEDS: { readonly [K in ContextKind]: ReaderName | null } = {
  file: null,
  folder: null,
  selection: 'lines',
  symbol: 'lines',
  problems: 'problems',
  terminal: 'terminal',
  changes: 'changes',
  commit: 'commit',
  branch: 'branch',
  session: null,
  issue: 'github',
  pull: 'github',
  page: 'page',
  element: 'page',
  card: 'card',
  view: 'view',
}

/** The kinds of chip a host with these readers can put into a prompt. */
export function readableContext(read: ContextReaders): readonly ContextKind[] {
  return CONTEXT_KINDS.filter((kind) => {
    const reader = NEEDS[kind]
    return reader === null || read[reader] !== undefined
  })
}

type RefResolvers = {
  readonly [K in ContextRef['kind']]: (
    ref: Extract<ContextRef, { readonly kind: K }>,
    read: ContextReaders,
    view: PageView,
  ) => Promise<PromptPart | null>
}

export function linesLabel(path: string, lines: Lines): string {
  const span = lines.start === lines.end ? `${lines.start}` : `${lines.start}-${lines.end}`
  return `${basename(path)}:${span}`
}

function note(read: ContextReaders, what: string): PromptPart {
  read.log(`a chip could not be read: ${what}`)
  return { kind: 'text', text: `[${what}]` }
}

async function snippet(
  read: ContextReaders,
  path: string,
  lines: Lines,
  label: string,
): Promise<PromptPart> {
  const text = (await read.lines?.(path, lines)) ?? null
  if (text === null) return note(read, `${label}: the file could not be read`)
  return { kind: 'snippet', path, lines, text, label }
}

const SCOPE_LABEL: Readonly<Record<ChangeScope, string>> = {
  working: 'Changes',
  staged: 'Staged changes',
}

/** A context part read from `text`; a note when it could not be read. */
function context(
  read: ContextReaders,
  part: { readonly source: ContextSource; readonly label: string; readonly ref?: string },
  text: string | null,
  why: string,
): PromptPart {
  if (text === null) return note(read, `${part.label}: ${why}`)
  return { kind: 'context', source: part.source, label: part.label, text, ref: part.ref ?? null }
}

const RESOLVERS: RefResolvers = {
  file: async (ref) => ({ kind: 'file', path: ref.path, lines: ref.lines }),
  folder: async (ref) => ({ kind: 'folder', path: ref.path }),
  selection: (ref, read) => snippet(read, ref.path, ref.lines, linesLabel(ref.path, ref.lines)),
  symbol: (ref, read) => snippet(read, ref.path, ref.lines, ref.name),
  problems: async (ref, read) => {
    const label = ref.path === null ? 'Problems' : `Problems in ${basename(ref.path)}`
    return context(
      read,
      { source: 'problems', label },
      (await read.problems?.(ref.path)) ?? null,
      'they could not be read',
    )
  },
  terminal: async (ref, read) =>
    context(
      read,
      { source: 'terminal', label: `Terminal: ${ref.terminal}` },
      (await read.terminal?.(ref.terminal)) ?? null,
      'no command output was captured',
    ),
  changes: async (ref, read) => {
    const text = (await read.changes?.(ref.folder, ref.scope)) ?? null
    const label = `${SCOPE_LABEL[ref.scope]} in ${basename(ref.folder)}`
    const shown = text === null || text.length > 0 ? text : 'No changes.'
    return context(read, { source: 'changes', label }, shown, 'the repository could not be read')
  },
  commit: async (ref, read) =>
    context(
      read,
      { source: 'commit', label: ref.label },
      (await read.commit?.(ref.folder, ref.hash)) ?? null,
      'the commit could not be read',
    ),
  branch: async (ref, read) =>
    context(
      read,
      { source: 'branch', label: ref.label },
      (await read.branch?.(ref.folder, ref.base)) ?? null,
      'the branch could not be compared',
    ),
  issue: async (ref, read) =>
    context(
      read,
      { source: 'issue', label: ref.label },
      (await read.github?.('issues', ref.repo, ref.number)) ?? null,
      'GitHub did not answer',
    ),
  pull: async (ref, read) =>
    context(
      read,
      { source: 'pull', label: ref.label },
      (await read.github?.('pulls', ref.repo, ref.number)) ?? null,
      'GitHub did not answer',
    ),
  page: (ref, _read, view) => resolvePage(ref, view),
  element: (ref, _read, view) => resolveElement(ref, view),
  card: async (ref, read) =>
    context(
      read,
      { source: 'card', label: ref.label, ref: ref.card },
      (await read.card?.(ref.card)) ?? null,
      'the card is no longer on the board',
    ),
  view: async (ref, read) =>
    context(
      read,
      { source: 'view', label: ref.label, ref: ref.at },
      (await read.view?.(ref.at)) ?? null,
      'it could not be read',
    ),
  // The core fills a chat's text from its transcript; the host only names it.
  session: async (ref) => ({
    kind: 'context',
    source: 'session',
    label: ref.label,
    text: '',
    ref: ref.session,
  }),
}

async function resolveRef(
  ref: ContextRef,
  read: ContextReaders,
  view: PageView,
): Promise<PromptPart | null> {
  const resolve = RESOLVERS[ref.kind] as (
    ref: ContextRef,
    read: ContextReaders,
    view: PageView,
  ) => Promise<PromptPart | null>
  try {
    return await resolve(ref, read, view)
  } catch (error) {
    return note(read, `${ref.kind}: ${describeError(error)}`)
  }
}

type PartResolvers = {
  readonly [K in DraftPart['kind']]: (
    part: Extract<DraftPart, { readonly kind: K }>,
    read: ContextReaders,
    view: PageView,
  ) => Promise<PromptPart | null>
}

const PARTS: PartResolvers = {
  text: async (part) => part,
  image: async (part) => part,
  ref: (part, read, view) => resolveRef(part.ref, read, view),
}

/** Every part of the draft, in order; a comment another of its page's stands for is left out. */
export async function resolveDraft(
  parts: readonly DraftPart[],
  read: ContextReaders,
): Promise<readonly PromptPart[]> {
  const view = pageView(parts, read.page)
  const resolved = await Promise.all(
    parts.map((part) => {
      const resolve = PARTS[part.kind] as (
        part: DraftPart,
        read: ContextReaders,
        view: PageView,
      ) => Promise<PromptPart | null>
      return resolve(part, read, view)
    }),
  )
  return resolved.filter((part): part is PromptPart => part !== null)
}
