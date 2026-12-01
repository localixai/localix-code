//! The visible transcript: stable entries, coalesced chunks, and updates that retain their place.
//! The person's message keeps its refs (files, folders, pictures) as parts beside its words.
//! What it is told is typed by the SDK: content blocks, tool call updates, plan entries, usage.
import type {
  ContentBlock,
  Diff,
  HarnessUsage,
  KnownSessionUpdate,
  PlanEntry,
  ToolCallContent,
  ToolCallUpdate,
  Usage,
} from '@localix-ai/localixd-sdk'
import { refOf, uniqueRefs } from './prompt-blocks'

/** What a message or a tool's output holds: a block, a tool's content, or a list of them. */
export type Said = ContentBlock | ToolCallContent | readonly Said[] | null | undefined

/** A block read for its words, whatever its kind. */
interface Words {
  readonly type?: string
  readonly text?: unknown
  readonly content?: Said
  readonly name?: unknown
  readonly uri?: unknown
  readonly resource?: { readonly text?: unknown }
}

const words = (value: unknown): string => (typeof value === 'string' ? value : '')

export function textOf(content: Said): string {
  if (!content) return ''
  if (Array.isArray(content)) return content.map(textOf).join('')
  const block = content as Words
  switch (block.type) {
    case 'text': return words(block.text)
    case 'content': return textOf(block.content)
    case 'resource_link': return `[${words(block.name) || words(block.uri)}]`
    case 'resource': return words(block.resource?.text)
    case 'image': return '[image]'
    default: return ''
  }
}

/** A tool call as the transcript keeps it: what its updates said so far, and its time. */
export interface Tool {
  readonly id: string
  readonly started: number
  readonly took?: number
  readonly kind?: ToolCallUpdate['kind']
  readonly title?: string | null
  readonly status?: ToolCallUpdate['status']
  readonly rawInput?: unknown
  readonly rawOutput?: unknown
  readonly locations?: ToolCallUpdate['locations']
  readonly content?: readonly ToolCallContent[] | null
}

type Ref = ReturnType<typeof uniqueRefs>[number]
type Id = number | string

/** One entry of a transcript, by its kind. */
export type Entry =
  | { readonly id: Id; readonly kind: 'turn'; readonly text: string; readonly parts: readonly Ref[] }
  | { readonly id: Id; readonly kind: 'you' | 'say' | 'think'; readonly live?: boolean; readonly text: string;
      readonly parts?: readonly Ref[] }
  | { readonly id: Id; readonly kind: 'tool'; readonly tool: Tool }
  | { readonly id: Id; readonly kind: 'plan'; readonly entries: readonly PlanEntry[] }
  | { readonly id: Id; readonly kind: 'sub'; readonly sub: string }
  | { readonly id: Id; readonly kind: 'end'; readonly label: string; readonly detail?: string;
      readonly retry?: (() => unknown) | null }

/** An entry before it has its place's id. */
type Body = Entry extends infer E ? (E extends Entry ? Omit<E, 'id'> : never) : never

const FIELDS = ['kind', 'title', 'status', 'rawInput', 'rawOutput', 'locations', 'content'] as const

/** A change of a diff, read for what its line says. */
interface Change {
  readonly operation?: unknown
  readonly path?: unknown
  readonly oldPath?: unknown
}

/** A call's content as the transcript draws it. An ACP v2 diff is drawn as its patch's text (a
 *  patch drawn as the diff tab draws one), or as its changes listed (`modify /src/a.ts`) where it
 *  carries none, as localixd tells a diff to a client of ACP v1: a v1 agent's diff reaches v2
 *  with no text to draw. */
export function shown(content: ToolCallContent): ToolCallContent {
  if (content.type !== 'diff' || !('changes' in content)) return content
  const diff = content as Diff
  const text = diff.patch?.text ?? diff.changes.map((change) => {
    const { operation, path, oldPath } = change as Change
    const what = `${words(operation) || 'change'} `
    return typeof oldPath === 'string' ? `${what}${oldPath} -> ${words(path)}` : `${what}${words(path)}`
  }).join('\n')
  return { type: 'content', content: { type: 'text', text } }
}

export function createTranscript(read: () => readonly Entry[], write: (entries: Entry[]) => void) {
  let nextId = 1
  let streamIndex = -1
  let planIndex = -1
  const tools = new Map<string, number>()
  const put = (entry: Body, index = read().length): number => {
    const entries = read().slice()
    entries[index] = { id: entries[index]?.id ?? nextId++, ...entry } as Entry
    write(entries)
    return index
  }
  /** The entry being streamed at `index`, when it is of `kind`. */
  const streamed = (index: number) => {
    const prior = read()[index]
    return prior && (prior.kind === 'you' || prior.kind === 'say' || prior.kind === 'think') ? prior : null
  }
  function settle() {
    if (streamIndex < 0) return
    const index = streamIndex
    streamIndex = -1
    const prior = streamed(index)
    if (prior) put({ ...prior, live: false }, index)
  }
  function tool(update: ToolCallUpdate) {
    const index = tools.get(update.toolCallId)
    if (index === undefined) settle()
    const at = index === undefined ? undefined : read()[index]
    const prior = at?.kind === 'tool' ? at.tool : undefined
    const next: Record<string, unknown> = { ...prior, id: update.toolCallId, started: prior?.started ?? Date.now() }
    for (const name of FIELDS) {
      if (update[name] != null) next[name] = update[name]
    }
    if (update.content) next.content = update.content.map(shown)
    const made = next as unknown as Tool
    const took = ['completed', 'failed'].includes(made.status ?? '') ? made.took ?? Date.now() - made.started : made.took
    tools.set(update.toolCallId, put({ kind: 'tool', tool: { ...made, took } }, index))
  }
  return {
    clear() {
      streamIndex = planIndex = -1
      tools.clear()
    },
    settle,
    turn(text: string, parts: readonly Ref[] = []) {
      settle()
      planIndex = -1
      return put({ kind: 'turn', text, parts })
    },
    stream(kind: 'you' | 'say' | 'think', content: Said) {
      // A chat opened again tells the person's refs as blocks of their message: they are parts.
      const ref = kind === 'you' && content && !Array.isArray(content) && refOf(content)
      if (ref) {
        const prior = streamed(streamIndex)
        if (prior?.kind === 'you') put({ ...prior, parts: uniqueRefs([...(prior.parts || []), ref]) }, streamIndex)
        else {
          settle()
          streamIndex = put({ kind, live: true, text: '', parts: [ref] })
        }
        return
      }
      const text = textOf(content)
      if (!text) return
      const prior = streamed(streamIndex)
      if (prior?.kind === kind) put({ ...prior, live: true, text: prior.text + text }, streamIndex)
      else {
        settle()
        streamIndex = put({ kind, live: true, text })
      }
    },
    tool,
    /** One more piece of a call's output (`tool_call_content_chunk`), after what it had. */
    toolChunk(toolCallId: string, content: ToolCallContent) {
      const index = tools.get(toolCallId)
      const at = index === undefined ? undefined : read()[index]
      const had = at?.kind === 'tool' ? at.tool.content ?? [] : []
      tool({ toolCallId, content: [...had, content] })
    },
    plan(entries: readonly PlanEntry[] = []) {
      if (planIndex < 0) settle()
      planIndex = put({ kind: 'plan', entries: entries || [] }, planIndex < 0 ? undefined : planIndex)
    },
    /** A subagent began here: a row of its own where it was heard of (`id`, the chat's key). */
    began(id: string) {
      settle()
      put({ kind: 'sub', sub: id })
    },
    ended(label: string, detail?: string, retry?: (() => unknown) | null) {
      settle()
      put({ kind: 'end', label, detail, retry })
    },
  }
}

export type Transcript = ReturnType<typeof createTranscript>

/** What `update` says into transcript `into`, the chat's or a subagent's: the agent's words and
 *  thoughts (chunks, or whole messages block by block), its calls and their output, its plan's
 *  items. False for a kind that is not a transcript's, which the caller keeps elsewhere. */
export function tell(into: Transcript, update: KnownSessionUpdate): boolean {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': into.stream('say', update.content); return true
    case 'agent_thought_chunk': into.stream('think', update.content); return true
    case 'agent_message':
      for (const block of update.content ?? []) into.stream('say', block)
      return true
    case 'agent_thought':
      for (const block of update.content ?? []) into.stream('think', block)
      return true
    case 'tool_call_update': into.tool(update); return true
    case 'tool_call_content_chunk': into.toolChunk(update.toolCallId, update.content); return true
    case 'plan_update':
      // A plan of items is the transcript's checklist; one written as Markdown is not drawn.
      if (update.plan.type === 'items' && 'entries' in update.plan) into.plan(update.plan.entries as PlanEntry[])
      return true
    default: return false
  }
}

const counts = ['totalTokens', 'inputTokens', 'cachedReadTokens', 'cachedWriteTokens',
  'outputTokens', 'thoughtTokens'] as const

/** Token counts summed over turns. */
export type Totals = Partial<Record<(typeof counts)[number], number>>

export function countTokens(current: Totals | null, usage: Usage | null | undefined): Totals | null {
  if (!usage) return current
  const sum: Totals = { ...current }
  for (const key of counts) {
    const value = usage[key]
    if (typeof value === 'number') sum[key] = (sum[key] || 0) + value
  }
  return sum
}

/** The newest reading of each agent's plan usage, keyed by the agent. */
export function mergeUsage(
  current: Readonly<Record<string, HarnessUsage>>,
  readings: readonly HarnessUsage[],
): Record<string, HarnessUsage> {
  const usage = { ...current }
  for (const reading of readings) {
    if (typeof reading.harness !== 'string' || !Array.isArray(reading.windows)) continue
    const had = usage[reading.harness]
    if (!had || reading.checkedAt >= had.checkedAt) usage[reading.harness] = reading
  }
  return usage
}
