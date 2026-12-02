//! What the chat is told by its host besides localixd's messages, and what the draft holds besides
//! its words. The host's frames: `editor` (the session's open file and its selection, or null),
//! `icons` (the pictures of files), `sources` (what it can attach besides files: the uncommitted
//! changes, the session's terminal, the newest commits), `exists` (which written paths are there),
//! `context` (what a source attached holds, as the message goes) and `dropped` (paths let go over
//! the chat). The draft's refs: the chips the person attached, and the editor's file or selection,
//! which a prompt takes unless the person left it out until that file or selection changes. What
//! the page asks of the host is a message with `llx` in it, which the host keeps and never passes
//! to localixd.
import type { ContentBlock } from '@localix-ai/localixd-sdk'
import { nth } from '../shared/nth'
import type { GlyphTable } from './glyph-table'
import type { GitOp } from './git-pills'
import { blocksOf, editorRef, refKey, uniqueRefs, type Editor, type Ref } from './prompt-blocks'
import { readSources, type ContextRef, type Sources } from './sources'

/** A written path the host found: where it is and what it is (`file`, `folder`). */
export interface Hit {
  readonly path: string
  readonly kind: string
}

/** What the composer is asked to put in its field: a mark that opens its list, or words. */
export interface FillAsk {
  readonly mark?: string
  readonly text?: string
}

/** A fill as the composer takes it, numbered so the same ask twice is two. */
export type Fill = FillAsk & { readonly n: number }

/** What the draft and the host's frames keep in the chat's snapshot. */
export interface ContextState {
  readonly editor: Editor | null
  readonly glyphs: GlyphTable | null
  readonly sources: Sources
  readonly refs: readonly Ref[]
  readonly skip: string | null
  readonly fill: Fill | null
  readonly typed: boolean
}

/** What the context reads of the chat. */
interface Chat extends ContextState {
  readonly folder: string
}

/** A message to the host, which it keeps and never passes to localixd. */
type Ask = { readonly llx: string } & Readonly<Record<string, unknown>>

/** What a frame of the host may hold, each field checked before it is read. */
interface Told {
  readonly id?: unknown
  readonly hits?: unknown
  readonly text?: unknown
  readonly error?: unknown
  readonly paths?: unknown
  readonly path?: unknown
}
const toldOf = (value: unknown): Told => (typeof value === 'object' && value !== null ? value : {})
/** Whether a frame is an object: the host sends each of its frames as one. */
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
// The host's frames are its own shapes (`editor`, `icons`, a found path); one that holds what
// marks it (a path) is taken as the host sent it.
const isEditor = (value: unknown): value is Editor => isObject(value) && Boolean(toldOf(value).path)
const isHit = (value: unknown): value is Hit => isObject(value) && Boolean(toldOf(value).path)

export const contextState = (): ContextState => ({ editor: null, glyphs: null, sources: readSources(null), refs: [],
  skip: null, fill: null, typed: false })

const later = (run: () => void) => typeof queueMicrotask === 'function' ? queueMicrotask(run) : setTimeout(run, 0)

/** Which written paths are there, asked of the host in one message for each turn of the page and
 *  kept: `hit(path)` is undefined until it answers, then `{path, kind}` or null. */
function createExists(send: (ask: Ask) => void, base: () => string) {
  let hits = new Map<string, Hit | null | undefined>()
  let wanted = new Set<string>()
  let next = 1
  const waiting = new Map<unknown, (hits: Readonly<Record<string, unknown>>) => void>()
  const listeners = new Set<() => void>()
  const flush = () => {
    const paths = [...wanted]
    wanted = new Set()
    if (!paths.length) return
    for (const path of paths) hits.set(path, hits.get(path))
    send({ llx: 'exists', id: next++, paths, base: base() })
  }
  return {
    hit: (path: string) => hits.get(path),
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener) },
    ask(paths: readonly string[]) {
      const fresh = paths.filter((path) => !hits.has(path) && !wanted.has(path))
      if (!fresh.length) return
      if (!wanted.size) later(flush)
      for (const path of fresh) wanted.add(path)
    },
    /** The host's answers for these paths, asked now whatever is kept. */
    now(paths: readonly string[]): Promise<Readonly<Record<string, unknown>>> {
      const id = next++
      send({ llx: 'exists', id, paths, base: base() })
      return new Promise((resolve) => waiting.set(id, resolve))
    },
    /** The host's `exists` frame: the id it answers and each path's hit, null where none is. */
    answered(data: unknown) {
      const { id, hits: found } = toldOf(data)
      if (!isObject(found)) return
      const each: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(found))
      hits = new Map(hits)
      for (const [path, hit] of Object.entries(each)) hits.set(path, isHit(hit) ? hit : null)
      waiting.get(id)?.(each)
      waiting.delete(id)
      for (const listener of listeners) listener()
    },
    clear() { hits = new Map(); wanted = new Set(); waiting.clear() },
  }
}

/** What the sources attached hold, asked of the host as a message goes: one ask a source, each
 *  answered by its id with the text or why there is none. */
function createGathering(send: (ask: Ask) => void) {
  let next = 1
  const waiting = new Map<unknown, { resolve: (text: string) => void; reject: (error: Error) => void }>()
  return {
    ask(ref: ContextRef): Promise<string> {
      const id = next++
      send({ llx: 'context', id, source: ref.source, ...(ref.ref ? { ref: ref.ref } : {}) })
      return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
    },
    answered(data: unknown) {
      const told = toldOf(data)
      const asked = waiting.get(told.id)
      if (!asked) return
      waiting.delete(told.id)
      if (typeof told.text === 'string') asked.resolve(told.text)
      else asked.reject(new Error(String(told.error || 'The host gave nothing.')))
    },
    clear() {
      for (const asked of waiting.values()) asked.reject(new Error('The chat linked again.'))
      waiting.clear()
    },
  }
}

/** What the context reads of the chat, changes in it, and asks of the host. */
interface Given {
  readonly read: () => Chat
  readonly patch: (change: Partial<ContextState>) => void
  readonly send: (ask: Ask) => void
}

export function createContext({ read, patch, send }: Given) {
  const exists = createExists(send, () => read().folder)
  const gathering = createGathering(send)
  let fills = 0
  const implicitKey = (editor: Editor | null) => { const ref = editorRef(editor); return ref ? refKey(ref) : null }
  /** The editor's ref as the composer shows it, with whether the prompt leaves it out. */
  const implicit = () => {
    const ref = editorRef(read().editor)
    return ref && { ref, skipped: read().skip === refKey(ref) }
  }
  const attach = (refs: readonly Ref[]) => {
    const next = uniqueRefs([...read().refs, ...refs])
    if (next.length !== read().refs.length) patch({ refs: next })
  }
  /** Paths given by a drop: a folder's ends in `/`; the others are asked of the host, and what is
   *  not there is left out. */
  async function attachPaths(paths: unknown) {
    const listed: readonly unknown[] = Array.isArray(paths) ? paths : []
    const given = listed.filter((path): path is string => typeof path === 'string' && path.startsWith('/'))
    const folders = given.filter((path) => path.endsWith('/'))
    attach(folders.map((path) => ({ kind: 'folder', path: path.replace(/\/+$/, '') })))
    const asked = given.filter((path) => !path.endsWith('/'))
    if (!asked.length) return
    const found = await exists.now(asked)
    attach(asked.map((path) => found[path]).filter(isHit).map((hit): Ref => hit.kind === 'folder'
      ? { kind: 'folder', path: hit.path.replace(/\/+$/, '') } : { kind: 'file', path: hit.path, lines: null }))
  }
  /** One frame of the host's (`name`, what it holds); whether it was one of the context's. */
  function frame(name: string, data: unknown): boolean {
    switch (name) {
      case 'editor': {
        const editor = isEditor(data) ? data : null
        const skip = read().skip && read().skip === implicitKey(editor) ? read().skip : null
        patch({ editor, skip })
        return true
      }
      case 'icons': patch({ glyphs: isObject(data) ? data : null }); return true
      case 'sources': patch({ sources: readSources(data) }); return true
      case 'context': gathering.answered(data); return true
      case 'exists': exists.answered(data); return true
      case 'dropped': void attachPaths(toldOf(data).paths); return true
    }
    return false
  }
  return {
    frame,
    exists,
    attach,
    attachPaths,
    detach: (key: string) => patch({ refs: read().refs.filter((ref) => refKey(ref) !== key) }),
    /** Leaves the editor's file out of the next prompt, or takes it in again. */
    toggleImplicit: () => patch({ skip: read().skip ? null : implicitKey(read().editor) }),
    implicit,
    /** The refs the next prompt sends, taken out of the draft: the editor's first, unless left out. */
    take() {
      const shown = implicit()
      const refs = uniqueRefs([...(shown && !shown.skipped ? [shown.ref] : []), ...read().refs])
      patch({ refs: [], skip: null })
      return refs
    },
    /** Something for the composer to put in its field: a mark that opens its list, or words. */
    fill: (what: FillAsk) => patch({ fill: { n: ++fills, ...what } }),
    typed: (typed: boolean) => { if (read().typed !== typed) patch({ typed }) },
    /** Opens a file in the session's editor at a line, a folder in the side's Files. */
    reveal: (path: string, line?: number | null, col?: number | null) => send({ llx: 'open', path, ...(line ? { line } : {}), ...(col ? { col } : {}) }),
    /** Brings what a source's chip names in front: the session's terminal, else the side's Git. */
    show: (ref: Pick<ContextRef, 'kind' | 'source'>) => send({ llx: 'show', what: ref.source === 'terminal' ? 'terminal' : 'git' }),
    /** An operation of the project's Git from the branch pill: a switch of branch, a new one. */
    git: (op: GitOp) => send({ llx: 'git', op }),
    /** The prompt's blocks: at once with no source attached, else a promise of them, each source
     *  with what it holds now, refused with why one could not be read. */
    blocks(text: string, refs: readonly Ref[]): ContentBlock[] | Promise<ContentBlock[]> {
      const sources = uniqueRefs(refs).filter((ref): ref is ContextRef => ref.kind === 'context')
      if (!sources.length) return blocksOf(text, refs)
      return Promise.all(sources.map((ref) => gathering.ask(ref).catch((error: Error) => {
        throw new Error(`${ref.label} could not be attached: ${error.message}`)
      }))).then((texts) => blocksOf(text, refs, new Map(sources.map((ref, at) => [refKey(ref), nth(texts, at)]))))
    },
    clear() { exists.clear(); gathering.clear(); patch({ refs: [], skip: null }) },
  }
}
