//! What a prompt holds besides its words, pure. A ref is a file (`{kind:'file', path, lines,
//! text}`: lines and the selected text when it is a selection), a folder (`{kind:'folder', path}`),
//! a picture (`{kind:'image', name, mime, data}`) or a source of the session (`{kind:'context',
//! …}`, `sources.ts`); paths are absolute. A prompt goes to the agent as ACP content blocks: its
//! words as text, a file as a link (`name:3-9`, its lines in the address's fragment), a folder as
//! a link that ends in a slash, a selection with its text as an embedded resource, a picture
//! inline, a source as an embedded resource of the text gathered as the message went. The same
//! blocks read back into refs when a chat opens, so a sent message shows the same parts.
import type { ContentBlock, ToolCallContent } from '@localix-ai/localixd-sdk'
import { baseName, fileUri, lineSuffix, uriPath, type Lines } from './path-text'
import { contextOf, contextUri, sourceMime, type ContextRef } from './sources'
import type { Said } from './transcript'

/** A file, or lines of it: with the selected text when the lines are a selection. */
export interface FileRef {
  readonly kind: 'file'
  readonly path: string
  readonly lines?: Lines | null
  readonly text?: string | null
}

/** A folder, whole. */
export interface FolderRef {
  readonly kind: 'folder'
  readonly path: string
}

/** A picture: its name, its type and its bytes in base64. */
export interface ImageRef {
  readonly kind: 'image'
  readonly name: string
  readonly mime: string
  readonly data: string
}

/** What a prompt holds besides its words. */
export type Ref = FileRef | FolderRef | ImageRef | ContextRef

/** The session's open file as the host tells it (`editor`): its path and name, and the lines,
 *  columns and text of its selection when there is one. */
export interface Editor {
  readonly path: string
  readonly name?: string | null
  readonly lines?: { readonly start: number; readonly end?: number | null } | null
  readonly cols?: { readonly start: number; readonly end: number } | null
  readonly text?: string | null
}

/** A block of a message, of the content blocks or of a tool's content. */
type Block = ContentBlock | ToolCallContent
// The SDK's decoders took each block whole: one of a kind the protocol names has its fields.
const isImage = (block: Block): block is Extract<ContentBlock, { type: 'image' }> => block.type === 'image'
const isLink = (block: Block): block is Extract<ContentBlock, { type: 'resource_link' }> => block.type === 'resource_link'
const isResource = (block: Block): block is Extract<ContentBlock, { type: 'resource' }> => block.type === 'resource'
const isList = (said: Said): said is readonly Said[] => Array.isArray(said)

/** One ref's identity: the same file and lines are one part of a prompt, never two. */
export function refKey(ref: Ref): string {
  if (ref.kind === 'context') return `context:${ref.source}:${ref.ref ?? ''}`
  if (ref.kind === 'image') return `image:${ref.name}:${ref.data?.length ?? 0}`
  return `${ref.kind}:${ref.path}${lineSuffix(ref.kind === 'file' ? ref.lines : null)}`
}

/** How a ref reads on its chip: its name, and the quieter rest (`:12-20`, a folder's slash). */
export function refFace(ref: Ref): { name: string; rest: string } {
  if (ref.kind === 'context') return { name: ref.label, rest: ref.detail ? ` ${ref.detail}` : '' }
  if (ref.kind === 'image') return { name: ref.name || 'Image', rest: '' }
  if (ref.kind === 'folder') return { name: baseName(ref.path), rest: '/' }
  return { name: baseName(ref.path), rest: lineSuffix(ref.lines) }
}

/** The editor's file, or its selection, as the ref a prompt takes unless the person left it out. */
export function editorRef(editor: Editor | null | undefined): FileRef | null {
  if (!editor?.path) return null
  const selected = editor.lines
  const lines = selected && selected.start >= 1 ? { start: selected.start, end: Math.max(selected.start,
    selected.end ?? selected.start) } : null
  return { kind: 'file', path: editor.path, lines, text: lines && typeof editor.text === 'string' ? editor.text : null }
}

function blockOf(ref: Ref, gathered: ReadonlyMap<string, string>): ContentBlock {
  if (ref.kind === 'context') {
    return { type: 'resource', resource: { uri: contextUri(ref), mimeType: sourceMime(ref.source),
      text: gathered.get(refKey(ref)) ?? '' } }
  }
  if (ref.kind === 'image') return { type: 'image', data: ref.data, mimeType: ref.mime }
  if (ref.kind === 'folder') {
    const path = ref.path.replace(/\/+$/, '')
    return { type: 'resource_link', name: `${baseName(path)}/`, uri: `${fileUri(path)}/` }
  }
  if (ref.lines && typeof ref.text === 'string') {
    return { type: 'resource', resource: { uri: fileUri(ref.path, ref.lines), text: ref.text } }
  }
  return { type: 'resource_link', name: `${baseName(ref.path)}${lineSuffix(ref.lines)}`,
    uri: fileUri(ref.path, ref.lines) }
}

/** The refs a prompt sends, each once, in order. */
export function uniqueRefs(refs: readonly Ref[]): Ref[] {
  const seen = new Set<string>()
  return refs.filter((ref) => ref && !seen.has(refKey(ref)) && seen.add(refKey(ref)))
}

/** The prompt's blocks: the words first (none when there are none), then each ref once; a
 *  source with its text from `gathered`, by its key. */
export function blocksOf(text: string, refs: readonly Ref[] = [], gathered: ReadonlyMap<string, string> = new Map()): ContentBlock[] {
  const words: ContentBlock[] = text.trim() ? [{ type: 'text', text }] : []
  return [...words, ...uniqueRefs(refs).map((ref) => blockOf(ref, gathered))]
}

/** A block of a message the person sent, read back as a ref; null for words or the unknown. */
export function refOf(said: Said): Ref | null {
  const block = said && !isList(said) ? said : null
  if (block && isImage(block) && typeof block.data === 'string') {
    return { kind: 'image', name: 'Image', mime: block.mimeType, data: block.data }
  }
  const resource = block && isResource(block) ? block : null
  const uri = block && isLink(block) ? block.uri : resource ? resource.resource?.uri : null
  const source = resource ? contextOf(uri) : null
  if (source) return source
  const at = uriPath(uri)
  if (!at) return null
  if (at.folder) return { kind: 'folder', path: at.path.replace(/\/+$/, '') }
  const text = resource && typeof resource.resource.text === 'string' ? resource.resource.text : null
  return { kind: 'file', path: at.path, lines: at.lines, text }
}
