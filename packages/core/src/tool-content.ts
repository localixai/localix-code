/**
 * What a tool call shows: ACP tool call content (text, a diff, a terminal) as the view model's
 * tool bodies. A diff's patch text is parsed by `@localix-code/patch` and each file of it is
 * matched to the change it belongs to; the parsed patch is kept for the editor's diff view.
 */
import type { KnownToolCallContent } from '@localix-ai/localixd-sdk'
import { isKnownToolCallContent } from '@localix-ai/localixd-sdk'
import type { DiffFile, DiffOp, ToolBody } from '@localix-code/contracts'
import { DIFF_OPS } from '@localix-code/contracts'
import type { PatchFile } from '@localix-code/patch'
import { parsePatch } from '@localix-code/patch'

import { diffFileOf } from './diff-file.ts'

import { imageOf, markdownOf } from './content.ts'
import type { TerminalBody } from './state.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, list, str, within } from './wire.ts'

/** A terminal's output is kept to its last 256 KiB. */
export const MAX_TERMINAL = 256 * 1024

export const bounded = (text: string): string =>
  text.length > MAX_TERMINAL ? text.slice(-MAX_TERMINAL) : text

export function blankTerminal(terminal: string): TerminalBody {
  return { kind: 'terminal', terminal, command: null, cwd: null, output: '', exit: null }
}

/** The body of terminal `id` among a call's. */
export const terminalIn = (body: readonly ToolBody[], id: string): TerminalBody | undefined =>
  body.find((entry): entry is TerminalBody => 'terminal' in entry && entry.terminal === id)

/** The patch file that is the change at `path`: the same path, or one it ends with. */
function patchFor(files: readonly PatchFile[], path: string, deleted: boolean): PatchFile | null {
  const same = (candidate: string | null) =>
    candidate !== null && (candidate === path || path.endsWith(`/${candidate}`))
  return files.find((file) => same(deleted ? file.oldPath : file.newPath)) ?? null
}

function diffFile(change: Obj, patches: readonly PatchFile[]): [DiffFile, PatchFile | null] | null {
  const path = str(change, 'path')
  if (path === null) return null
  const op: DiffOp = within(DIFF_OPS, str(change, 'operation'), 'modify')
  const patch = patchFor(patches, path, ['delete'].includes(op))
  const file = diffFileOf({ path, from: str(change, 'oldPath'), op }, patch)
  return [file, patch]
}

interface DiffBody {
  readonly body: Extract<ToolBody, { kind: 'diff' }>
  /** Each file's parsed patch by its path. */
  readonly patches: Readonly<Record<string, PatchFile>>
}

function diffBodyOf(diff: Obj): DiffBody {
  const text = str(child(diff, 'patch'), 'text')
  const parsed = text === null ? [] : parsePatch(text)
  const files: DiffFile[] = []
  const patches: Record<string, PatchFile> = {}
  for (const change of list(diff, 'changes')) {
    const made = diffFile(change, parsed)
    if (!made) continue
    files.push(made[0])
    if (made[1]) patches[made[0].path] = made[1]
  }
  return { body: { kind: 'diff', files }, patches }
}

export interface Shown {
  readonly body: ToolBody
  readonly patches: Readonly<Record<string, PatchFile>>
}

const CONTENT: {
  readonly [K in KnownToolCallContent['type']]: (content: Obj) => Shown | null
} = {
  content: (content) => {
    const inner = content['content']
    const image = imageOf(inner)
    if (image !== null) return { body: { kind: 'image', ...image }, patches: {} }
    return { body: { kind: 'text', markdown: markdownOf(inner) }, patches: {} }
  },
  diff: (content) => diffBodyOf(content),
  terminal: (content) => {
    const id = str(content, 'terminalId')
    return id === null ? null : { body: blankTerminal(id), patches: {} }
  },
  // The session a tool runs in (a subagent's) is no body of the tool's.
  session: () => null,
}

/** One content entry as a body, or null for a kind the ui does not show. */
export function shownOf(content: Obj): Shown | null {
  const type = knownTag(content, isKnownToolCallContent, (known) => known.type)
  return type ? CONTENT[type](content) : null
}
