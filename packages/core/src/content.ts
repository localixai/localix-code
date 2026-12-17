/**
 * ACP content blocks and the view model's text and prompt parts, both ways: what the agent says
 * as Markdown, what the person said as parts, and the parts a prompt sends as blocks. A file or
 * folder goes as a link, a snippet or gathered context as an embedded resource whose URI says
 * what it was (`uris.ts`), so the echo reads back into the same parts. Only ACP's own fields
 * carry them (the daemon passes no client's `_meta` on): a snippet's chip reads back as its file
 * and lines, and an image's name only from ACP's `uri`, so a symbol's name and a pasted image's
 * name stay with the item this window sent. Each block type the SDK knows is read by its entry in
 * a registry; a type added later reads as nothing.
 */
import type { ContentBlock, KnownContentBlock } from '@localix-ai/localixd-sdk'
import { isKnownContentBlock } from '@localix-ai/localixd-sdk'
import type { ContextSource, PromptPart } from '@localix-code/contracts'

import { contextOf, contextUri, fragmentOf, locate, mimeOf, uriOf } from './uris.ts'
import { baseName } from './uris.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, obj, str } from './wire.ts'

type BlockType = KnownContentBlock['type']

const typeOf = (block: Obj | null): BlockType | null =>
  knownTag(block, isKnownContentBlock, (known) => known.type)

const NO_TEXT = (): string => ''
const NO_PART = (): null => null

const MARKDOWN: { readonly [K in BlockType]: (block: Obj) => string } = {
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
  image: NO_TEXT,
  audio: NO_TEXT,
  skill: NO_TEXT,
}

/** A block as Markdown; '' for one that shows no text (an image, audio, a skill). */
export function markdownOf(block: unknown): string {
  const read = obj(block)
  const type = typeOf(read)
  return read && type ? MARKDOWN[type](read) : ''
}

const IMAGE_BLOCK: {
  readonly [K in BlockType]: (block: Obj) => { readonly mime: string; readonly data: string } | null
} = {
  text: NO_PART,
  resource_link: NO_PART,
  resource: NO_PART,
  image: (block) => {
    const data = str(block, 'data')
    const mime = str(block, 'mimeType')
    return data && mime ? { mime, data } : null
  },
  audio: NO_PART,
  skill: NO_PART,
}

/** An image block's MIME type and base64 data, or null for any other or empty block. */
export function imageOf(block: unknown): { readonly mime: string; readonly data: string } | null {
  const read = obj(block)
  const type = typeOf(read)
  return read && type ? IMAGE_BLOCK[type](read) : null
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
  const label = defaultLabel(at.path, start, end)
  return { kind: 'snippet', path: at.path, lines: at.lines, text, label }
}

/** An image's name: the last segment of ACP's `uri` when the block has one. */
function imageName(block: Obj): string | null {
  const uri = str(block, 'uri')
  const name = uri === null ? '' : baseName(locate(uri).path)
  return name === '' ? null : name
}

const PARTS: { readonly [K in BlockType]: (block: Obj) => PromptPart | null } = {
  text: (block) => ({ kind: 'text', text: str(block, 'text') ?? '' }),
  resource_link: linkPart,
  resource: resourcePart,
  image: (block) => {
    const data = str(block, 'data')
    const mime = str(block, 'mimeType')
    const name = imageName(block)
    return data === null || mime === null ? null : { kind: 'image', mime, data, name }
  },
  audio: NO_PART,
  skill: NO_PART,
}

/** A block as a part of what the person said, or null for one the ui does not show. */
export function partOf(block: unknown): PromptPart | null {
  const read = obj(block)
  const type = typeOf(read)
  return read && type ? PARTS[type](read) : null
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
export function plainOf(part: PromptPart): string | null {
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

type Block = ContentBlock

/** Each context source's MIME type, typed so a new source is given one, not left to plain text. */
const CONTEXT_MIMES: Readonly<Record<ContextSource, string>> = {
  problems: 'text/plain',
  terminal: 'text/plain',
  changes: 'text/x-diff',
  commit: 'text/plain',
  branch: 'text/plain',
  session: 'text/plain',
  issue: 'text/plain',
  pull: 'text/plain',
  page: 'text/plain',
  element: 'text/plain',
  card: 'text/plain',
}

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
    const uri = `${uriOf(part.path)}${fragmentOf(part.lines)}`
    return { type: 'resource', resource: { uri, mimeType: mimeOf(part.path), text: part.text } }
  },
  context: (part) => ({
    type: 'resource',
    resource: {
      uri: contextUri(part.source, part.label, part.ref),
      mimeType: CONTEXT_MIMES[part.source],
      text: part.text,
    },
  }),
  image: (part) => ({ type: 'image', data: part.data, mimeType: part.mime }),
}

/**
 * What a prompt sends: a file or folder as a link (a file's lines in the URI's fragment), a
 * snippet or gathered context embedded with its text, an image inline.
 */
export function blocksOf(parts: readonly PromptPart[]): Block[] {
  return parts.map((part) => (BLOCKS[part.kind] as (part: PromptPart) => Block)(part))
}

export { baseName }
