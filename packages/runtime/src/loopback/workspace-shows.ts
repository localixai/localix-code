/**
 * A chat inside a page's workspace (the web): what the chat shows outside itself becomes the
 * workspace's asks (`WorkspaceAsk`), which the ui's workspace carries out. A file or a chip's file
 * opens as a tab at its lines, a folder shows in the Files tree, a terminal chip brings its
 * terminal forward, a changes, commit or branch chip shows Git (the composer's branch chip, Git
 * with its branch menu open), a page chip opens its address; a path written in a reply is a link
 * when localixd lists it (`links.ts`); a turn's diff and its Review all open as one tab of changes
 * (the `diff` and `changes` ports, made from each file's two texts). A path the chat names in full
 * is turned into the project's; one outside the project is told to the log, since the workspace
 * reads its project alone.
 */
import type { ContextRef, HostMessage, WorkspaceAsk } from '@localix-code/contracts'
import { diffOfTexts } from '@localix-code/core'

import type { Request } from '../daemon-files.ts'
import type { EffectPorts } from '../handlers.ts'
import type { HostIntents } from '../intent-router.ts'
import type { Log } from '../log.ts'
import { logFailure } from '../log.ts'
import { insideRoot } from '../workspace.ts'
import { fullPath, linkHits } from './links.ts'

type Asks = (ask: WorkspaceAsk) => void

/** The path the project names `path` by: its own ('' for the project), or null outside it. */
export function projectPath(root: string, path: string): string | null {
  const full = fullPath(root, path)
  if (full === null) return null
  if (full === root || `${full}/` === root) return ''
  return insideRoot(root, full)
}

type RefShows = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => WorkspaceAsk | null
}

/** What each chip shows, one entry per kind so a new kind is given one; null shows nothing. */
const REF_SHOWS: RefShows = {
  file: (ref) => ({ kind: 'file', path: ref.path, lines: ref.lines }),
  folder: (ref) => ({ kind: 'reveal', path: ref.path }),
  selection: (ref) => ({ kind: 'file', path: ref.path, lines: ref.lines }),
  symbol: (ref) => ({ kind: 'file', path: ref.path, lines: ref.lines }),
  problems: (ref) => (ref.path === null ? null : { kind: 'file', path: ref.path, lines: null }),
  terminal: (ref) => ({ kind: 'terminal', terminal: ref.terminal }),
  changes: () => ({ kind: 'git' }),
  commit: () => ({ kind: 'git' }),
  branch: () => ({ kind: 'git' }),
  session: () => null,
  issue: () => null,
  pull: () => null,
  page: (ref) => ({ kind: 'link', url: ref.url }),
  element: (ref) => ({ kind: 'link', url: ref.page.url }),
  card: () => null,
  view: () => null,
}

const refAsk = (ref: ContextRef): WorkspaceAsk | null =>
  (REF_SHOWS[ref.kind] as (ref: ContextRef) => WorkspaceAsk | null)(ref)

/**
 * The answers of a chat in a workspace: what it shows of the project goes to the workspace. Each
 * is given, the optional ones too, since a workspace does every one.
 */
export type WorkspaceAnswers = Required<
  Pick<
    HostIntents,
    | 'links'
    | 'file.open'
    | 'file.reveal'
    | 'ref.show'
    | 'image.open'
    | 'changes.show'
    | 'changes.review'
    | 'branch.pick'
  >
>

/** What the answers are made with: the chat's requests and messages, the project, the asks. */
export interface ShowsDeps {
  readonly request: Request
  readonly post: (message: HostMessage) => void
  readonly root: string | (() => string | null)
  readonly ask: Asks
  readonly log: Log
}

const resolveRoot = (root: string | (() => string | null)): string =>
  typeof root === 'function' ? (root() ?? '') : root

/** The answers of a chat in the workspace of the project at `root`. */
export function workspaceAnswers(deps: ShowsDeps): WorkspaceAnswers {
  const { root, ask, log } = deps
  const pathed = (next: WorkspaceAsk): void => {
    const currentRoot = resolveRoot(root)
    if ('lines' in next) {
      // Files inside the project use project-relative paths; outside files keep their absolute path.
      const inside = projectPath(currentRoot, next.path)
      const path = inside ?? fullPath(currentRoot, next.path) ?? next.path
      ask({ ...next, path })
      return
    }
    if ('path' in next) {
      const inside = projectPath(currentRoot, next.path)
      if (inside === null) log.warn(`${next.path} is outside the project, so it is not shown here`)
      else ask({ ...next, path: inside })
      return
    }
    ask(next)
  }
  return {
    links: (_view, intent) =>
      void linkHits(deps.request, intent.base ?? resolveRoot(root), intent.candidates)
        .then((hits) => deps.post({ type: 'links', base: intent.base, hits }))
        .catch(logFailure(log, 'linking written paths')),
    'file.open': (_view, intent) =>
      pathed({ kind: 'file', path: intent.path, lines: intent.lines }),
    'file.reveal': (_view, intent) => pathed({ kind: 'reveal', path: intent.path }),
    'ref.show': (_view, intent) => {
      const next = refAsk(intent.ref)
      if (next !== null) pathed(next)
    },
    'image.open': (_view, intent) =>
      ask({ kind: 'image', mime: intent.mime, data: intent.data, name: intent.name }),
    'changes.show': () => ask({ kind: 'git' }),
    // The branch chip opens the Git view with its branch row's menu open, to pick or make one;
    // the new chat's Review opens the view, its changes listed there to open one by one.
    'branch.pick': () => ask({ kind: 'branches' }),
    'changes.review': () => ask({ kind: 'git' }),
  }
}

/** The ports that show a turn's change in the workspace of `root`: one tab of its files. */
export function workspacePorts(
  root: string | (() => string | null),
  ask: Asks,
): Required<Pick<EffectPorts, 'diff' | 'changes'>> {
  /** A file of a turn's changes, at its path in the project when it is in it. */
  const changed = (path: string, before: string, after: string) =>
    diffOfTexts(projectPath(resolveRoot(root), path) ?? path, before, after)
  return {
    // One file's diff is named by the file, as the Git panel's is; its tab's mark says it is a diff.
    diff: async (path, _title, before, after) =>
      ask({
        kind: 'compare',
        title: path.split('/').at(-1) ?? path,
        files: [changed(path, before, after)],
      }),
    changes: async (title, files) =>
      ask({
        kind: 'compare',
        title,
        files: files.map((file) => changed(file.path, file.before, file.after)),
      }),
  }
}
