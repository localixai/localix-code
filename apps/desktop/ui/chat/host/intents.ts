//! The intents the app's host answers itself, the rest going to the core (`HOST_HANDLED` of the
//! runtime). A message's chips are read as it goes (`resolveDraft` over the window's sources and
//! the editor's selection); the `@` list is the window's sources and localixd's search of the
//! project, as every host builds it (`mentions.ts`); written paths are linked through the window;
//! a file opens in the project; a review puts the uncommitted changes in the field; a problem's
//! Install asks the window to update the localixd it keeps. What the app does not do (a second panel, a folder
//! picker, the editor's commands, problems, a branch's or GitHub's text) it has no answer or
//! reader for, so the pages do not draw it (`hostAbilities`).
import type { CoreIntent, HostMessage, LinkHit, ViewId } from '@localix-code/contracts'
import type { ContextReaders, HostIntents, Log } from '@localix-code/runtime'
import { logFailure, parseLink, promptChain, resolveDraft } from '@localix-code/runtime'
import { branchMenu, type MenuEntry } from './branches'
import { type FoundFile, mentionRows } from './mentions'
import type { ChatWindow } from './window'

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
  /** The window's own menu, its foot at the page's point `x`, `y`. */
  readonly menu: (x: number, y: number, entries: readonly MenuEntry[]) => void
  /** Asks the window to bring the localixd it keeps up to date now, then link again. */
  readonly update: () => void
  readonly log: Log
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

/** What the window reads into a prompt; the kinds it has no reader for are not offered. */
export function appReaders(deps: AppIntentDeps): ContextReaders {
  return {
    lines: async (path, lines) => {
      const editor = deps.window.editor()
      const same = editor?.path === path && editor.lines?.start === lines.start && editor.lines.end === lines.end
      return same ? editor.text : null
    },
    terminal: (terminal) => deps.window.context({ kind: 'terminal', terminal }),
    changes: (folder, scope) => deps.window.context({ kind: 'changes', folder, scope }),
    commit: (folder, hash) => deps.window.context({ kind: 'commit', folder, hash, label: hash }),
    log: (text) => deps.log.warn(text),
  }
}

export function appIntents(deps: AppIntentDeps): HostIntents {
  const { log, post, send } = deps
  const chain = promptChain({ resolve: (parts) => resolveDraft(parts, appReaders(deps)), toCore: deps.toCore, log })
  const open = (path: string, line?: number) => send({ llx: 'open', path, ...(line ? { line } : {}) })
  return {
    // The window answers a page's greeting by its frames; nothing is owed here.
    ready: () => undefined,
    mentions: (_view, intent) =>
      void mentionRows(deps, intent.text, intent.scope)
        .then(({ results, crumbs }) => post({ type: 'mentions', query: intent.query, results, crumbs, partial: false }))
        .catch(logFailure(log, 'listing what to attach')),
    links: (_view, intent) =>
      void linkHits(deps, intent.base, intent.candidates)
        .then((hits) => post({ type: 'links', base: intent.base, hits }))
        .catch(logFailure(log, 'linking written paths')),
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
    copy: (_view, intent) => deps.copy(intent.text),
    pick: (_view, intent) => post({ type: 'picked', request: intent.request, value: null }),
    // The branch chip: the window's menu of branches over it; the changes chip: the side's Git.
    'branch.pick': (_view, intent) => {
      const git = deps.window.sources().git
      if (git) deps.menu(intent.at.x, intent.at.y, branchMenu(git, (op) => deps.send({ llx: 'git', op })))
    },
    'changes.show': () => deps.send({ llx: 'show', what: 'git' }),
    // The one action of a problem the window does (`own.daemon` in the client): Install.
    daemon: (_view, intent) => {
      if (intent.action === 'install') deps.update()
    },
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
