//! What a prompt holds besides its words, pure. A ref is a file (`{kind:'file', path, lines,
//! text}`: lines and the selected text when it is a selection), a folder (`{kind:'folder', path}`),
//! a picture (`{kind:'image', name, mime, data}`) or a source of the session (`{kind:'context',
//! …}`, `sources.js`); paths are absolute. A prompt goes to the agent as ACP content blocks: its
//! words as text, a file as a link (`name:3-9`, its lines in the address's fragment), a folder as
//! a link that ends in a slash, a selection with its text as an embedded resource, a picture
//! inline, a source as an embedded resource of the text gathered as the message went. The same
//! blocks read back into refs when a chat opens, so a sent message shows the same parts.
import { baseName, fileUri, lineSuffix, uriPath } from './path-text'
import { contextOf, contextUri, sourceMime } from './sources'

/** One ref's identity: the same file and lines are one part of a prompt, never two. */
export function refKey(ref) {
  if (ref.kind === 'context') return `context:${ref.source}:${ref.ref ?? ''}`
  if (ref.kind === 'image') return `image:${ref.name}:${ref.data?.length ?? 0}`
  return `${ref.kind}:${ref.path}${lineSuffix(ref.lines)}`
}

/** How a ref reads on its chip: its name, and the quieter rest (`:12-20`, a folder's slash). */
export function refFace(ref) {
  if (ref.kind === 'context') return { name: ref.label, rest: ref.detail ? ` ${ref.detail}` : '' }
  if (ref.kind === 'image') return { name: ref.name || 'Image', rest: '' }
  if (ref.kind === 'folder') return { name: baseName(ref.path), rest: '/' }
  return { name: baseName(ref.path), rest: lineSuffix(ref.lines) }
}

/** The editor's file, or its selection, as the ref a prompt takes unless the person left it out. */
export function editorRef(editor) {
  if (!editor?.path) return null
  const lines = editor.lines?.start >= 1 ? { start: editor.lines.start, end: Math.max(editor.lines.start,
    editor.lines.end ?? editor.lines.start) } : null
  return { kind: 'file', path: editor.path, lines, text: lines && typeof editor.text === 'string' ? editor.text : null }
}

function blockOf(ref, gathered) {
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
export function uniqueRefs(refs) {
  const seen = new Set()
  return refs.filter((ref) => ref && !seen.has(refKey(ref)) && seen.add(refKey(ref)))
}

/** The prompt's blocks: the words first (none when there are none), then each ref once; a
 *  source with its text from `gathered`, by its key. */
export function blocksOf(text, refs = [], gathered = new Map()) {
  const words = text.trim() ? [{ type: 'text', text }] : []
  return [...words, ...uniqueRefs(refs).map((ref) => blockOf(ref, gathered))]
}

/** A block of a message the person sent, read back as a ref; null for words or the unknown. */
export function refOf(block) {
  if (block?.type === 'image' && typeof block.data === 'string') {
    return { kind: 'image', name: 'Image', mime: block.mimeType, data: block.data }
  }
  const uri = block?.type === 'resource_link' ? block.uri : block?.type === 'resource' ? block.resource?.uri : null
  const source = block?.type === 'resource' ? contextOf(uri) : null
  if (source) return source
  const at = uriPath(uri)
  if (!at) return null
  if (at.folder) return { kind: 'folder', path: at.path.replace(/\/+$/, '') }
  const text = block.type === 'resource' && typeof block.resource.text === 'string' ? block.resource.text : null
  return { kind: 'file', path: at.path, lines: at.lines, text }
}
