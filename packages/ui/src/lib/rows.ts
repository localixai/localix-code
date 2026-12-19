/**
 * A transcript's items read into the rows the conversation draws. A run of tool calls becomes
 * one chain (a line that names the call at work, then settles to a summary), and the thoughts
 * between its calls become its steps. A thought before the run's first call stays on its own, so
 * no row ever moves into another as more arrives. A subagent's calls (`parent`) sit under the call
 * that started them instead of in the run, and that call stands on a row of its own, drawn as the
 * subagent's card, so a subagent is seen without opening a run.
 *
 * Each item kind is placed by its entry in a registry typed over the union (LS-TYPE-3).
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

interface Builder {
  readonly rows: Row[]
  /** The chain being built, while tool calls keep coming. */
  chain: Step[] | null
  readonly children: ReadonlyMap<ItemId, readonly ToolItem[]>
  /** The calls that launched a subagent: each stands on a row of its own. */
  readonly launches: ReadonlySet<string>
}

function close(builder: Builder): void {
  builder.chain = null
}

function own(builder: Builder, item: LoneItem): void {
  close(builder)
  builder.rows.push({ kind: 'item', id: item.id, item })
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
    else builder.rows.push({ kind: 'item', id: item.id, item })
  },
  tool: (builder, item) => {
    const step: Step = {
      kind: 'tool',
      tool: item,
      children: builder.children.get(item.id) ?? EMPTY_TOOLS,
    }
    if (builder.launches.has(item.id)) {
      close(builder)
      builder.rows.push({ kind: 'chain', id: item.id, steps: [step] })
      return
    }
    if (builder.chain) {
      builder.chain.push(step)
      return
    }
    const chain: Step[] = [step]
    builder.chain = chain
    builder.rows.push({ kind: 'chain', id: item.id, steps: chain })
  },
}

/** The subagents' calls by the call they run under, for parents present in the transcript. */
function childrenOf(items: readonly Item[]): Map<ItemId, ToolItem[]> {
  const tools = new Map<ItemId, ToolItem>()
  for (const item of items) if ('tool' in item && 'status' in item) tools.set(item.id, item)
  const children = new Map<ItemId, ToolItem[]>()
  for (const tool of tools.values()) {
    if (tool.parent === null || !tools.has(tool.parent)) continue
    const list = children.get(tool.parent)
    if (list) list.push(tool)
    else children.set(tool.parent, [tool])
  }
  return children
}

/** The ids of calls that sit under another call, and so get no step of their own. */
function nestedIds(children: ReadonlyMap<ItemId, readonly ToolItem[]>): Set<ItemId> {
  return new Set([...children.values()].flat().map((tool) => tool.id))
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
  const children = childrenOf(items)
  const nested = nestedIds(children)
  const builder: Builder = { rows: [], chain: null, children, launches }
  for (const item of items) {
    if (nested.has(item.id)) continue
    const subagent = anchors.get(item.id)
    if (subagent !== undefined) {
      close(builder)
      builder.rows.push({ kind: 'subagent', id: item.id, subagent })
      continue
    }
    const place = PLACE[item.kind] as (b: Builder, item: Item) => void
    place(builder, item)
  }
  return builder.rows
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

/** Which lone items are the agent's words, the ones an answer's actions belong to. */
const ANSWERS: Readonly<Record<LoneItem['kind'], boolean>> = {
  user: false,
  text: true,
  thought: false,
  notice: false,
  compaction: false,
}
