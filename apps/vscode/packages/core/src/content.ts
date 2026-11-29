/**
 * ACP content blocks and the view model's text and prompt parts, both ways: what the agent says
 * as Markdown, what the person said as parts, and the parts a prompt sends as blocks. A file or
 * folder goes as a link, a snippet or gathered context as an embedded resource whose URI says
 * what it was (`uris.ts`), so the echo reads back into the same parts. Each block type is read by
 * its entry in a registry; a type without one reads as nothing.
 */
import type { A } from '@localix-acp/acp'
import type { PromptPart } from '@localix-acp/contracts'

import { contextOf, contextUri, fragmentOf, locate, mimeOf, uriOf } from './uris.ts'
import { baseName } from './uris.ts'
import type { Obj } from './wire.ts'
import { child, obj, str } from './wire.ts'

/** Where a chip's label or an image's name rides on a block: our own `_meta` keys. */
const LABEL = 'ai.localix/label'
const NAME = 'ai.localix/name'

const MARKDOWN: Readonly<Record<string, (block: Obj) => string>> = {
  text: (block) => str(block, 'text') ?? '',
  resource_link: (block) => {
    const uri = str(block, 'uri') ?? ''
    return `[${str(block, 'title') ?? str(block, 'name') ?? uri}](${uri})`
  },
  resource: (block) => {
    const resource = child(block, 'resource')
    const text = str(resource, 'text')
    return text === null ? '' : `\n\`\`\`\n${text}\n\`\`\`\n`
  },
}

/** A block as Markdown; '' for one that shows no text (an image, audio). */
export function markdownOf(block: unknown): string {
  const read = obj(block)
  const type = str(read, 'type') ?? ''
  const show = Object.hasOwn(MARKDOWN, type) ? MARKDOWN[type] : undefined
  return read && show ? show(read) : ''
}

export function markdownOfAll(blocks: readonly unknown[]): string {
  return blocks.map(markdownOf).join('')
}

function defaultLabel(path: string, start: number, end: number): string {
  return `${baseName(path)}:${start}-${end}`
}

function linkPart(block: Obj): PromptPart {
  const at = locate(str(block, 'uri') ?? '')
  return at.folder
    ? { kind: 'folder', path: at.path }
    : { kind: 'file', path: at.path, lines: at.lines }
}

/** An embedded resource: gathered context by its scheme, a file's lines as a snippet. */
function resourcePart(block: Obj): PromptPart {
  const resource = child(block, 'resource')
  const uri = str(resource, 'uri') ?? ''
  const text = str(resource, 'text') ?? ''
  const context = contextOf(uri)
  if (context) return { kind: 'context', ...context, text }
  const at = locate(uri)
  if (!at.lines) return { kind: 'file', path: at.path, lines: null }
  const { start, end } = at.lines
  const label = str(child(block, '_meta'), LABEL) ?? defaultLabel(at.path, start, end)
  return { kind: 'snippet', path: at.path, lines: at.lines, text, label }
}

const PARTS: Readonly<Record<string, (block: Obj) => PromptPart | null>> = {
  text: (block) => ({ kind: 'text', text: str(block, 'text') ?? '' }),
  resource_link: linkPart,
  resource: resourcePart,
  image: (block) => {
    const data = str(block, 'data')
    const mime = str(block, 'mimeType')
    const name = str(child(block, '_meta'), NAME)
    return data === null || mime === null ? null : { kind: 'image', mime, data, name }
  },
}

/** A block as a part of what the person said, or null for one the ui does not show. */
export function partOf(block: unknown): PromptPart | null {
  const read = obj(block)
  const type = str(read, 'type') ?? ''
  const make = Object.hasOwn(PARTS, type) ? PARTS[type] : undefined
  return read && make ? make(read) : null
}

const PLAIN: { readonly [K in PromptPart['kind']]: boolean } = {
  text: true,
  file: false,
  folder: false,
  snippet: false,
  context: false,
  image: false,
}

/** The text of a plain text part; null for any other part (a snippet has text, but is no text). */
function plainOf(part: PromptPart): string | null {
  return PLAIN[part.kind] && 'text' in part ? part.text : null
}

/** Parts in order, consecutive texts joined, as a chunked message comes in. */
export function mergeParts(parts: readonly PromptPart[], next: PromptPart): PromptPart[] {
  const last = parts.at(-1)
  const before = last ? plainOf(last) : null
  const after = plainOf(next)
  if (before !== null && after !== null) {
    return [...parts.slice(0, -1), { kind: 'text', text: before + after }]
  }
  return [...parts, next]
}

type Block = A.ContentBlock

const CONTEXT_MIMES: Readonly<Record<string, string>> = { changes: 'text/x-diff' }

const BLOCKS: {
  readonly [K in PromptPart['kind']]: (part: Extract<PromptPart, { kind: K }>) => Block
} = {
  text: (part) => ({ type: 'text', text: part.text }),
  file: (part) => {
    const suffix = part.lines ? `:${part.lines.start}-${part.lines.end}` : ''
    return {
      type: 'resource_link',
      name: `${baseName(part.path)}${suffix}`,
      uri: `${uriOf(part.path)}${fragmentOf(part.lines)}`,
    }
  },
  folder: (part) => ({
    type: 'resource_link',
    name: `${baseName(part.path)}/`,
    uri: `${uriOf(part.path)}/`,
  }),
  snippet: (part) => {
    const { start, end } = part.lines
    const label = part.label === defaultLabel(part.path, start, end) ? null : part.label
    const uri = `${uriOf(part.path)}${fragmentOf(part.lines)}`
    const resource = { uri, mimeType: mimeOf(part.path), text: part.text }
    return label === null
      ? { type: 'resource', resource }
      : { type: 'resource', resource, _meta: { [LABEL]: label } }
  },
  context: (part) => ({
    type: 'resource',
    resource: {
      uri: contextUri(part.source, part.label, part.ref),
      mimeType: CONTEXT_MIMES[part.source] ?? 'text/plain',
      text: part.text,
    },
  }),
  image: (part) => {
    const block = { type: 'image', data: part.data, mimeType: part.mime }
    return part.name === null ? block : { ...block, _meta: { [NAME]: part.name } }
  },
}

/**
 * What a prompt sends: a file or folder as a link (a file's lines in the URI's fragment), a
 * snippet or gathered context embedded with its text, an image inline.
 */
export function blocksOf(parts: readonly PromptPart[]): Block[] {
  return parts.map((part) => (BLOCKS[part.kind] as (part: PromptPart) => Block)(part))
}

export { baseName }
