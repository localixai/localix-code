/**
 * A transcript's items read into the rows the conversation draws. A run of tool calls becomes
 * one chain (a line that names the call at work, then settles to a summary), and the thoughts
 * between its calls become its steps. A thought before the run's first call stays on its own, so
 * no row ever moves into another as more arrives. A subagent's calls (`parent`) sit under the call
 * that started them instead of in the run, and that call stands on a row of its own, drawn as the
 * subagent's card, so a subagent is seen without opening a run.
 *
 * Each item kind is placed by its entry in a registry typed over the union (LS-TYPE-3). The rows
 * are placed left to right, and a row is never changed by what comes after its last item, so a
 * build can start again at any row's first item (`placeRows`, which `rows-memo.ts` uses to build
 * a streaming chat's rows again only from where its items changed).
 */
import type {
  CompactionItem,
  Item,
  ItemId,
  NoticeItem,
  TextItem,
  ThoughtItem,
  ToolItem,
  UserItem,
} from '@localix-code/contracts'

export type Step =
  | { readonly kind: 'tool'; readonly tool: ToolItem; readonly children: readonly ToolItem[] }
  | { readonly kind: 'thought'; readonly thought: ThoughtItem }

/** An item drawn on its own row: everything but a tool call, which lives in a chain. */
export type LoneItem = UserItem | TextItem | ThoughtItem | NoticeItem | CompactionItem

export type Row =
  | { readonly kind: 'item'; readonly id: ItemId; readonly item: LoneItem }
  | { readonly kind: 'chain'; readonly id: ItemId; readonly steps: readonly Step[] }
  /** A subagent that runs as its own session, drawn as its card where its first item is. */
  | { readonly kind: 'subagent'; readonly id: ItemId; readonly subagent: string }

/** What placing a transcript's items reads besides the items themselves, the same for one build. */
export interface RowsContext {
  /** The subagents' calls by the call they run under. */
  readonly children: ReadonlyMap<ItemId, readonly ToolItem[]>
  /** The calls that sit under another, and so get no step of their own. */
  readonly nested: ReadonlySet<ItemId>
  /** The parents named by calls whose parent is not in the transcript (yet). */
  readonly awaited: ReadonlySet<ItemId>
  /** The calls that launched a subagent: each stands on a row of its own. */
  readonly launches: ReadonlySet<string>
  /** The items subagent sessions' cards stand on. */
  readonly anchors: ReadonlyMap<ItemId, string>
}

interface Builder {
  readonly rows: Row[]
  /** The index of each row's first item. */
  readonly starts: number[]
  /** The index of the item being placed. */
  at: number
  /** The chain being built, while tool calls keep coming. */
  chain: Step[] | null
  readonly children: ReadonlyMap<ItemId, readonly ToolItem[]>
  readonly launches: ReadonlySet<string>
}

function close(builder: Builder): void {
  builder.chain = null
}

function push(builder: Builder, row: Row): void {
  builder.rows.push(row)
  builder.starts.push(builder.at)
}

function own(builder: Builder, item: LoneItem): void {
  close(builder)
  push(builder, { kind: 'item', id: item.id, item })
}

/** Text with nothing in it yet is no row: an empty reply between calls keeps the chain whole. */
const hasWords = (markdown: string): boolean => markdown.trim().length > 0

const EMPTY_TOOLS: readonly ToolItem[] = []

type Placers = {
  readonly [K in Item['kind']]: (b: Builder, item: Extract<Item, { kind: K }>) => void
}

const PLACE: Placers = {
  user: own,
  notice: own,
  compaction: own,
  text: (builder, item) => {
    if (hasWords(item.markdown)) own(builder, item)
  },
  thought: (builder, item) => {
    if (!hasWords(item.markdown) && !item.streaming) return
    if (builder.chain) builder.chain.push({ kind: 'thought', thought: item })
    else push(builder, { kind: 'item', id: item.id, item })
  },
  tool: (builder, item) => {
    const step: Step = {
      kind: 'tool',
      tool: item,
      children: builder.children.get(item.id) ?? EMPTY_TOOLS,
    }
    if (builder.launches.has(item.id)) {
      close(builder)
      push(builder, { kind: 'chain', id: item.id, steps: [step] })
      return
    }
    if (builder.chain) {
      builder.chain.push(step)
      return
    }
    const chain: Step[] = [step]
    builder.chain = chain
    push(builder, { kind: 'chain', id: item.id, steps: chain })
  },
}

/** What placing `items` reads besides them: the calls under others, the launches, the cards. */
export function rowsContext(
  items: readonly Item[],
  launches: ReadonlySet<string>,
  anchors: ReadonlyMap<ItemId, string>,
): RowsContext {
  const tools = new Map<ItemId, ToolItem>()
  for (const item of items) if ('tool' in item && 'status' in item) tools.set(item.id, item)
  const children = new Map<ItemId, ToolItem[]>()
  const nested = new Set<ItemId>()
  const awaited = new Set<ItemId>()
  for (const tool of tools.values()) {
    if (tool.parent === null) continue
    if (!tools.has(tool.parent)) {
      awaited.add(tool.parent)
      continue
    }
    nested.add(tool.id)
    const list = children.get(tool.parent)
    if (list) list.push(tool)
    else children.set(tool.parent, [tool])
  }
  return { children, nested, awaited, launches, anchors }
}

/**
 * The rows of `items` from the item at `from` on, which must be a row's first item (or 0), and
 * the index of each one's first item.
 */
export function placeRows(
  items: readonly Item[],
  from: number,
  context: RowsContext,
): { readonly rows: Row[]; readonly starts: number[] } {
  const { children, nested, launches, anchors } = context
  const builder: Builder = { rows: [], starts: [], at: from, chain: null, children, launches }
  for (; builder.at < items.length; builder.at += 1) {
    const item = items[builder.at]
    if (item === undefined || nested.has(item.id)) continue
    const subagent = anchors.get(item.id)
    if (subagent !== undefined) {
      close(builder)
      push(builder, { kind: 'subagent', id: item.id, subagent })
      continue
    }
    const place = PLACE[item.kind] as (b: Builder, item: Item) => void
    place(builder, item)
  }
  return builder
}

/**
 * The rows of a transcript, in its order; `launches`: the calls that started a subagent;
 * `anchors`: the items subagent sessions' cards stand on.
 */
export function toRows(
  items: readonly Item[],
  launches: ReadonlySet<string> = new Set(),
  anchors: ReadonlyMap<ItemId, string> = new Map(),
): Row[] {
  return placeRows(items, 0, rowsContext(items, launches, anchors)).rows
}

/** Two steps draw the same: the same call with the same calls under it, or the same thought. */
export function sameStep(a: Step, b: Step): boolean {
  if (a === b) return true
  if ('thought' in a && 'thought' in b) return a.thought === b.thought
  if ('tool' in a && 'tool' in b) {
    return (
      a.tool === b.tool &&
      a.children.length === b.children.length &&
      a.children.every((child, at) => child === b.children[at])
    )
  }
  return false
}

/** Two rows draw the same: one id, and the same items in the same places. */
export function sameRow(a: Row, b: Row): boolean {
  if (a === b) return true
  if (a.id !== b.id) return false
  if ('item' in a && 'item' in b) return a.item === b.item
  if ('subagent' in a && 'subagent' in b) return a.subagent === b.subagent
  if ('steps' in a && 'steps' in b) {
    const other = b.steps
    return (
      a.steps.length === other.length &&
      a.steps.every((step, at) => {
        const twin = other[at]
        return twin !== undefined && sameStep(step, twin)
      })
    )
  }
  return false
}

/** The tool calls of a chain's steps, in order (a subagent's own calls left out). */
export function chainTools(steps: readonly Step[]): ToolItem[] {
  return steps.flatMap((step) => ('tool' in step ? [step.tool] : []))
}

/**
 * The row of the agent's last settled words: the answer whose actions stay in sight at the end
 * of the transcript. A chain of calls or a turn's changes after them does not take their place.
 */
export function lastAnswer(rows: readonly Row[]): ItemId | null {
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const row = rows[at]
    if (
      row &&
      'item' in row &&
      ANSWERS[row.item.kind] &&
      !('streaming' in row.item && row.item.streaming)
    )
      return row.id
  }
  return null
}

/** The row the answer to the last message begins at; undefined, nothing has come to it yet. */
export function answerStart(rows: readonly Row[]): ItemId | undefined {
  const asked = rows.findLastIndex((row) => 'item' in row && 'echo' in row.item)
  return rows[asked + 1]?.id
}

/** Which lone items are the agent's words, the ones an answer's actions belong to. */
const ANSWERS: Readonly<Record<LoneItem['kind'], boolean>> = {
  user: false,
  text: true,
  thought: false,
  notice: false,
  compaction: false,
}
