/**
 * Builders for transcript items in the ui's tests: each takes only what a test is about and fills
 * the rest with quiet defaults.
 */
import type { Item, ItemId, ToolItem } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

export function id(raw: string): ItemId {
  const made = itemId(raw)
  if (!made) throw new Error('empty id')
  return made
}

export const user = (raw: string): Item => ({
  kind: 'user',
  subagent: null,
  id: id(raw),
  parts: [{ kind: 'text', text: raw }],
  at: null,
  echo: 'confirmed',
})

export const text = (raw: string, markdown = 'words', streaming = false): Item => ({
  kind: 'text',
  subagent: null,
  id: id(raw),
  markdown,
  streaming,
})

export const thought = (raw: string, markdown = 'hmm'): Item => ({
  kind: 'thought',
  subagent: null,
  id: id(raw),
  markdown,
  streaming: false,
  startedAt: null,
  endedAt: null,
})

export function tool(raw: string, fields: Partial<ToolItem> = {}): ToolItem {
  return {
    kind: 'tool',
    subagent: null,
    id: id(raw),
    title: raw,
    tool: 'read',
    status: 'completed',
    body: [],
    locations: [],
    input: null,
    output: null,
    cancellable: false,
    rest: 'here',
    parent: null,
    startedAt: null,
    endedAt: null,
    ...fields,
  }
}
