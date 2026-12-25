/**
 * What each finished turn changed: the files its completed tool calls edited, with the lines
 * added and removed summed per file, and every call that touched each: its diff and its undo span
 * from before the first of them to after the last, so the whole turn's change shows or goes.
 * A turn runs from one message of the person's to the next; the last counts once it has ended.
 */
import type { DiffFile, DiffOp, Item, ItemId, ToolItem, ToolStatus } from '@localix-code/contracts'

export interface FileChange {
  readonly path: string
  readonly op: DiffOp
  readonly added: number
  readonly removed: number
  /** Every call of the turn that changed it, in order. */
  readonly tools: readonly ItemId[]
  /** Every one of those calls' changes to it was put back. */
  readonly undone: boolean
}

export interface TurnChanges {
  /** The person's message that starts the next turn: the summary is drawn before it; null at the end. */
  readonly before: ItemId | null
  /** The turn's calls that changed files, in order. */
  readonly tools: readonly ItemId[]
  readonly files: readonly FileChange[]
  readonly added: number
  readonly removed: number
}

interface Building {
  path: string
  op: DiffOp
  added: number
  removed: number
  tools: ItemId[]
  undone: boolean
}

/** The statuses in which a call's change has landed on disk. */
const LANDED: { readonly [S in ToolStatus]: boolean } = {
  pending: false,
  running: false,
  paused: false,
  completed: true,
  failed: false,
  cancelled: false,
}

const isTool = (item: Item): item is ToolItem => 'status' in item && 'body' in item
const isUser = (item: Item): boolean => 'parts' in item && 'echo' in item

/** The diffs of a completed call; a call still at work or one that failed changed nothing yet. */
function filesOf(tool: ToolItem): readonly DiffFile[] {
  if (!LANDED[tool.status]) return []
  return tool.body.flatMap((body) => ('files' in body ? body.files : []))
}

function add(files: Map<string, Building>, { id: tool, undone: back }: ToolItem, file: DiffFile) {
  const undone = back?.includes(file.path) ?? false
  const was = files.get(file.path)
  if (!was) {
    const { path, op, added, removed } = file
    files.set(path, { path, op, added, removed, tools: [tool], undone })
    return
  }
  was.added += file.added
  was.removed += file.removed
  was.undone &&= undone
  // A file made in the turn stays new, unless the turn then deleted it.
  if (file.op === 'delete') was.op = 'delete'
  else if (was.op !== 'add') was.op = file.op
  if (!was.tools.includes(tool)) was.tools.push(tool)
}

function summarise(tools: readonly ToolItem[], before: ItemId | null): TurnChanges | null {
  const files = new Map<string, Building>()
  const changed: ItemId[] = []
  for (const tool of tools) {
    const diffs = filesOf(tool)
    if (diffs.length > 0) changed.push(tool.id)
    for (const file of diffs) add(files, tool, file)
  }
  if (files.size === 0) return null
  const list = [...files.values()]
  return {
    before,
    tools: changed,
    files: list,
    added: list.reduce((sum, file) => sum + file.added, 0),
    removed: list.reduce((sum, file) => sum + file.removed, 0),
  }
}

/** The changes of every finished turn that changed files, in the transcript's order. */
export function turnChanges(items: readonly Item[], running: boolean): TurnChanges[] {
  const turns: TurnChanges[] = []
  let tools: ToolItem[] = []
  for (const item of items) {
    if (isUser(item)) {
      const done = summarise(tools, item.id)
      if (done) turns.push(done)
      tools = []
    } else if (isTool(item)) {
      tools.push(item)
    }
  }
  const last = running ? null : summarise(tools, null)
  if (last) turns.push(last)
  return turns
}
