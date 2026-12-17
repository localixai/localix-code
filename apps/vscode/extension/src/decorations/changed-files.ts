/**
 * The files the agents changed in the open sessions, pure, from the view state the core posts:
 * each diff of a tool call that did not fail marks its path, with a badge for how (added, deleted,
 * changed) and who did it. `changedPaths` says which paths' marks differ between two states, so
 * the explorer is told only about those.
 */
import type { DiffOp, Item, ToolItem, ToolStatus, ViewOp, ViewState } from '@localix-code/contracts'

export interface Mark {
  readonly badge: string
  readonly tooltip: string
}

const BADGE: Readonly<Record<DiffOp, string>> = {
  add: 'A',
  delete: 'D',
  modify: 'M',
  move: 'M',
  copy: 'A',
}

const SKIPPED: ReadonlySet<ToolStatus> = new Set(['failed', 'cancelled'])

/** The ops after which the marks can differ; streamed text and the list cannot change them. */
const RELEVANT: ReadonlySet<ViewOp['op']> = new Set([
  'snapshot',
  'session.open',
  'session.close',
  'session.meta',
  'item.put',
  'items.prepend',
])

export function marksMayChange(ops: readonly ViewOp[]): boolean {
  return ops.some((op) => RELEVANT.has(op.op))
}

type ToolOf = {
  readonly [K in Item['kind']]: (item: Extract<Item, { readonly kind: K }>) => ToolItem | null
}

const none = (): null => null
const TOOL_OF: ToolOf = {
  tool: (item) => item,
  user: none,
  text: none,
  thought: none,
  notice: none,
  compaction: none,
}

function toolOf(item: Item): ToolItem | null {
  const pick = TOOL_OF[item.kind] as (item: Item) => ToolItem | null
  return pick(item)
}

type DiffsOf = {
  readonly [K in ToolItem['body'][number]['kind']]: (
    body: Extract<ToolItem['body'][number], { readonly kind: K }>,
  ) => readonly { readonly path: string; readonly op: DiffOp }[]
}

const DIFFS_OF: DiffsOf = {
  diff: (body) => body.files,
  text: () => [],
  terminal: () => [],
  image: () => [],
}

function diffsOf(tool: ToolItem): readonly { readonly path: string; readonly op: DiffOp }[] {
  return tool.body.flatMap((body) => {
    const pick = DIFFS_OF[body.kind] as (body: ToolItem['body'][number]) => readonly {
      readonly path: string
      readonly op: DiffOp
    }[]
    return pick(body)
  })
}

/** Every changed path with its mark; a later change to a path replaces an earlier one's badge. */
export function changedFiles(state: ViewState): ReadonlyMap<string, Mark> {
  const marks = new Map<string, Mark>()
  for (const session of Object.values(state.open)) {
    const who = session.harness?.name ?? 'an agent'
    const title = session.title.length > 0 ? session.title : 'a session'
    for (const item of session.items) {
      const tool = toolOf(item)
      if (tool === null || SKIPPED.has(tool.status)) continue
      for (const file of diffsOf(tool)) {
        const earlier = marks.get(file.path)
        const badge = earlier?.badge === 'A' && file.op === 'modify' ? 'A' : BADGE[file.op]
        marks.set(file.path, { badge, tooltip: `Changed by ${who} in ${title}` })
      }
    }
  }
  return marks
}

/** The paths whose mark is new, gone or different. */
export function changedPaths(
  before: ReadonlyMap<string, Mark>,
  after: ReadonlyMap<string, Mark>,
): readonly string[] {
  const paths = new Set<string>()
  for (const [path, mark] of after) {
    const old = before.get(path)
    if (old?.badge !== mark.badge || old.tooltip !== mark.tooltip) paths.add(path)
  }
  for (const path of before.keys()) if (!after.has(path)) paths.add(path)
  return [...paths]
}
