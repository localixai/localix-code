//! The intents the app's host answers itself, the rest going to the core (`HOST_HANDLED` of the
//! runtime). A message's chips are read as it goes (`resolveDraft` over the window's sources and
//! the editor's selection); the `@` list is the window's sources and localixd's search of the
//! project; written paths are linked through the window; a file opens in the project; a review
//! puts the uncommitted changes in the field. What the
//! app has no place for yet (a second panel, a folder picker, the editor's commands) is answered
//! with nothing, so the page never waits on it.
import type { CoreIntent, HostMessage, LinkHit, Suggestion, ViewId } from '@localix-code/contracts'
import type { ContextReaders, HostIntents, Log } from '@localix-code/runtime'
import { logFailure, parseLink, promptChain, resolveDraft } from '@localix-code/runtime'
import type { ChatWindow } from './window'

/** A path localixd found in the project, from its root. */
export interface FoundFile {
  readonly path: string
  readonly kind: 'file' | 'dir'
}

export interface AppIntentDeps {
  readonly window: ChatWindow
  /** An ask of the window's own (`llx`). */
  readonly send: (ask: { readonly llx: string } & Readonly<Record<string, unknown>>) => void
  /** A message for the page. */
  readonly post: (message: HostMessage) => void
  readonly toCore: (view: ViewId, intent: CoreIntent) => void
  /** localixd's search of the project for `query`. */
  readonly search: (query: string) => Promise<readonly FoundFile[]>
  /** The tab's project folder. */
  readonly folder: () => string
  readonly copy: (text: string) => void
  readonly log: Log
}

const COMMITS = 'commits'
const name = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path
const parent = (path: string) => path.split('/').slice(0, -1).join('/')
const joined = (root: string, path: string) => (path.startsWith('/') ? path : `${root.replace(/\/$/, '')}/${path}`)

function sourceRows(deps: AppIntentDeps): Suggestion[] {
  const sources = deps.window.sources()
  const folder = sources.folder || deps.folder()
  const rows: Suggestion[] = []
  if (sources.changes > 0) {
    rows.push({ ref: { kind: 'changes', folder, scope: 'working' }, label: 'Changes',
      detail: `${sources.changes} ${sources.changes === 1 ? 'file' : 'files'}`, group: 'context', scope: null, icon: 'changes' })
  }
  if (sources.terminal !== null) {
    rows.push({ ref: { kind: 'terminal', terminal: sources.terminal }, label: 'Terminal', detail: sources.terminal,
      group: 'context', scope: null, icon: 'terminal' })
  }
  if (sources.commits.length > 0) {
    rows.push({ ref: null, label: 'Commits', detail: '', group: 'git', scope: COMMITS, icon: 'commit' })
  }
  return rows
}

function commitRows(deps: AppIntentDeps, text: string): Suggestion[] {
  const sources = deps.window.sources()
  const folder = sources.folder || deps.folder()
  const wanted = text.toLowerCase()
  return sources.commits
    .filter((commit) => !wanted || commit.subject.toLowerCase().includes(wanted) || commit.sha.startsWith(wanted))
    .map((commit) => {
      const label = `${commit.sha.slice(0, 7)} ${commit.subject}`
      return { ref: { kind: 'commit', folder, hash: commit.sha, label }, label: commit.subject || commit.sha.slice(0, 7),
        detail: commit.sha.slice(0, 7), group: 'git', scope: null, icon: 'commit' }
    })
}

function fileRow(root: string, found: FoundFile): Suggestion {
  const path = joined(root, found.path)
  const folder = found.kind === 'dir'
  return { ref: folder ? { kind: 'folder', path } : { kind: 'file', path, lines: null }, label: name(found.path),
    detail: parent(found.path), group: folder ? 'folders' : 'files', scope: null, icon: folder ? 'folder' : 'file' }
}

async function mentionRows(deps: AppIntentDeps, text: string, scope: string | null) {
  if (scope === COMMITS) return { results: commitRows(deps, text), crumbs: [{ scope: COMMITS, label: 'Commits' }] }
  const wanted = text.toLowerCase()
  const sources = sourceRows(deps).filter((row) => !wanted || row.label.toLowerCase().includes(wanted))
  const files = text ? (await deps.search(text)).map((found) => fileRow(deps.folder(), found)) : []
  return { results: [...sources, ...files], crumbs: [] }
}

async function linkHits(deps: AppIntentDeps, base: string | null, candidates: readonly string[]): Promise<LinkHit[]> {
  const parsed = candidates.map((text) => ({ text, link: parseLink(text) }))
  const paths = [...new Set(parsed.flatMap(({ link }) => (link ? [link.path] : [])))]
  const found = paths.length ? await deps.window.exists(paths, base) : {}
  return parsed.map(({ text, link }) => {
    const hit = link ? found[link.path] : null
    return hit ? { text, path: hit.path, lines: link?.lines ?? null, folder: hit.folder } : { text, path: null, lines: null, folder: false }
  })
}

function readers(deps: AppIntentDeps): ContextReaders {
  return {
    lines: async (path, lines) => {
      const editor = deps.window.editor()
      const same = editor?.path === path && editor.lines?.start === lines.start && editor.lines.end === lines.end
      return same ? editor.text : null
    },
    problems: async () => '',
    terminal: (_name) => deps.window.context('terminal'),
    changes: (_folder, _scope) => deps.window.context('changes'),
    commit: (_folder, hash) => deps.window.context('commit', hash),
    branch: async () => null,
    github: async () => null,
    log: (text) => deps.log.warn(text),
  }
}

export function appIntents(deps: AppIntentDeps): HostIntents {
  const { log, post, send } = deps
  const chain = promptChain({ resolve: (parts) => resolveDraft(parts, readers(deps)), toCore: deps.toCore, log })
  const open = (path: string, line?: number) => send({ llx: 'open', path, ...(line ? { line } : {}) })
  const nothing = () => {}
  return {
    ready: nothing,
    mentions: (_view, intent) =>
      void mentionRows(deps, intent.text, intent.scope)
        .then(({ results, crumbs }) => post({ type: 'mentions', query: intent.query, results, crumbs, partial: false }))
        .catch(logFailure(log, 'listing what to attach')),
    links: (_view, intent) =>
      void linkHits(deps, intent.base, intent.candidates)
        .then((hits) => post({ type: 'links', base: intent.base, hits }))
        .catch(logFailure(log, 'linking written paths')),
    attach: nothing,
    'attach.file': nothing,
    'context.pick': nothing,
    prompt: (view, intent) => chain.prompt(view, intent),
    'session.new': (view, intent) => chain.sessionNew(view, intent),
    'file.open': (_view, intent) => open(intent.path, intent.lines?.start),
    'file.reveal': (_view, intent) => open(intent.path),
    'ref.show': (_view, { ref }) => {
      if (ref.kind === 'file' || ref.kind === 'selection' || ref.kind === 'symbol') open(ref.path, ref.lines?.start)
      else if (ref.kind === 'folder') open(ref.path)
      else if (ref.kind === 'terminal' || ref.kind === 'changes' || ref.kind === 'commit') {
        send({ llx: 'show', what: ref.kind === 'terminal' ? 'terminal' : 'git' })
      }
    },
    'image.open': nothing,
    'text.show': nothing,
    'code.insert': (_view, intent) => deps.copy(intent.text),
    'code.file': (_view, intent) => deps.copy(intent.text),
    'code.terminal': (_view, intent) => deps.copy(intent.text),
    copy: (_view, intent) => deps.copy(intent.text),
    'session.pop': nothing,
    'chat.pop': nothing,
    pick: (_view, intent) => post({ type: 'picked', request: intent.request, value: null }),
    daemon: nothing,
    'model.favorite': nothing,
    'problems.fix': nothing,
    'folder.open': nothing,
    'changes.review': () => {
      const sources = deps.window.sources()
      if (sources.changes === 0) return
      const folder = sources.folder || deps.folder()
      post({ type: 'insert', parts: [
        { kind: 'ref', ref: { kind: 'changes', folder, scope: 'working' } },
        { kind: 'text', text: ' Review these changes.' },
      ] })
      post({ type: 'focus' })
    },
  }
}
