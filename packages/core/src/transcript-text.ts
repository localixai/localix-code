/**
 * A chat's transcript as plain text, for a prompt that hands another chat to the agent: "You:"
 * and "Agent:" lines, a tool call as one line, thoughts and notices left out, newest last. Cut to
 * `TEXT_CAP` bytes of UTF-8 by dropping the oldest turns, and the head of the one left if needed.
 */
import type { Item, PromptPart } from '@localix-code/contracts'

export const TEXT_CAP = 32 * 1024

const PARTS: {
  readonly [K in PromptPart['kind']]: (part: Extract<PromptPart, { kind: K }>) => string
} = {
  text: (part) => part.text,
  file: (part) => `@${part.path}${part.lines ? `:${part.lines.start}-${part.lines.end}` : ''}`,
  folder: (part) => `@${part.path}/`,
  snippet: (part) => `[${part.label}]`,
  context: (part) => `[${part.label}]`,
  image: (part) => `[image${part.name ? ` ${part.name}` : ''}]`,
}

const partText = (part: PromptPart) => (PARTS[part.kind] as (part: PromptPart) => string)(part)

const LINES: { readonly [K in Item['kind']]: (item: Extract<Item, { kind: K }>) => string | null } =
  {
    user: (item) => `You: ${item.parts.map(partText).join(' ')}`,
    text: (item) => `Agent: ${item.markdown}`,
    tool: (item) => `[tool] ${item.title} — ${item.status}`,
    thought: () => null,
    notice: () => null,
    compaction: () => null,
  }

const lineOf = (item: Item) => (LINES[item.kind] as (item: Item) => string | null)(item)

/** The UTF-8 size of one UTF-16 code unit (a surrogate counts half of its pair's four). */
function unitBytes(code: number): number {
  if (code < 0x80) return 1
  if (code < 0x800 || (code >= 0xd800 && code < 0xe000)) return 2
  return 3
}

function bytesOf(text: string): number {
  let total = 0
  for (let at = 0; at < text.length; at += 1) total += unitBytes(text.charCodeAt(at))
  return total
}

/** The end of `text` that fits in `cap` bytes, marked as cut. */
function tailOf(text: string, cap: number): string {
  let total = 3
  let at = text.length
  while (at > 0 && total + unitBytes(text.charCodeAt(at - 1)) <= cap) {
    at -= 1
    total += unitBytes(text.charCodeAt(at))
  }
  return `…${text.slice(at)}`
}

/** The items' turns as text, each turn starting at what the person said. */
function turnsOf(items: readonly Item[]): string[] {
  const turns: string[][] = []
  for (const item of items) {
    const line = lineOf(item)
    if (line === null) continue
    const last = turns.at(-1)
    if (!last || 'parts' in item) turns.push([line])
    else last.push(line)
  }
  return turns.map((lines) => lines.join('\n'))
}

export function transcriptText(items: readonly Item[], cap = TEXT_CAP): string {
  const turns = turnsOf(items)
  let size = turns.reduce((sum, turn) => sum + bytesOf(turn) + 2, 0)
  while (turns.length > 1 && size > cap) size -= bytesOf(turns.shift() ?? '') + 2
  const text = turns.join('\n\n')
  return bytesOf(text) > cap ? tailOf(text, cap) : text
}
