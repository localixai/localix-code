//! What the chat is told by its host besides localixd's messages, and what the draft holds besides
//! its words. The host's frames: `editor` (the session's open file and its selection, or null),
//! `icons` (the pictures of files), `sources` (what it can attach besides files: the uncommitted
//! changes, the session's terminal, the newest commits), `exists` (which written paths are there),
//! `context` (what a source attached holds, as the message goes) and `dropped` (paths let go over
//! the chat). The draft's refs: the chips the person attached, and the editor's file or selection,
//! which a prompt takes unless the person left it out until that file or selection changes. What
//! the page asks of the host is a message with `llx` in it, which the host keeps and never passes
//! to localixd.
import { blocksOf, editorRef, refKey, uniqueRefs } from './prompt-blocks'
import { readSources } from './sources'

export const contextState = () => ({ editor: null, glyphs: null, sources: readSources(null), refs: [], skip: null,
  fill: null, typed: false })

const later = (run) => typeof queueMicrotask === 'function' ? queueMicrotask(run) : setTimeout(run, 0)

/** Which written paths are there, asked of the host in one message for each turn of the page and
 *  kept: `hit(path)` is undefined until it answers, then `{path, kind}` or null. */
function createExists(send, base) {
  let hits = new Map()
  let wanted = new Set()
  let next = 1
  const waiting = new Map()
  const listeners = new Set()
  const flush = () => {
    const paths = [...wanted]
    wanted = new Set()
    if (!paths.length) return
    for (const path of paths) hits.set(path, hits.get(path))
    send({ llx: 'exists', id: next++, paths, base: base() })
  }
  return {
    hit: (path) => hits.get(path),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    ask(paths) {
      const fresh = paths.filter((path) => !hits.has(path) && !wanted.has(path))
      if (!fresh.length) return
      if (!wanted.size) later(flush)
      for (const path of fresh) wanted.add(path)
    },
    /** The host's answers for these paths, asked now whatever is kept. */
    now(paths) {
      const id = next++
      send({ llx: 'exists', id, paths, base: base() })
      return new Promise((resolve) => waiting.set(id, resolve))
    },
    answered({ id, hits: found } = {}) {
      if (!found) return
      hits = new Map(hits)
      for (const [path, hit] of Object.entries(found)) hits.set(path, hit && hit.path ? hit : null)
      waiting.get(id)?.(found)
      waiting.delete(id)
      for (const listener of listeners) listener()
    },
    clear() { hits = new Map(); wanted = new Set(); waiting.clear() },
  }
}

/** What the sources attached hold, asked of the host as a message goes: one ask a source, each
 *  answered by its id with the text or why there is none. */
function createGathering(send) {
  let next = 1
  const waiting = new Map()
  return {
    ask(ref) {
      const id = next++
      send({ llx: 'context', id, source: ref.source, ...(ref.ref ? { ref: ref.ref } : {}) })
      return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
    },
    answered(data) {
      const asked = waiting.get(data?.id)
      if (!asked) return
      waiting.delete(data.id)
      if (typeof data.text === 'string') asked.resolve(data.text)
      else asked.reject(new Error(String(data.error || 'The host gave nothing.')))
    },
    clear() {
      for (const asked of waiting.values()) asked.reject(new Error('The chat linked again.'))
      waiting.clear()
    },
  }
}

export function createContext({ read, patch, send }) {
  const exists = createExists(send, () => read().folder)
  const gathering = createGathering(send)
  let fills = 0
  const implicitKey = (editor) => { const ref = editorRef(editor); return ref ? refKey(ref) : null }
  /** The editor's ref as the composer shows it, with whether the prompt leaves it out. */
  const implicit = () => {
    const ref = editorRef(read().editor)
    return ref && { ref, skipped: read().skip === refKey(ref) }
  }
  const attach = (refs) => {
    const next = uniqueRefs([...read().refs, ...refs])
    if (next.length !== read().refs.length) patch({ refs: next })
  }
  /** Paths given by a drop: a folder's ends in `/`; the others are asked of the host, and what is
   *  not there is left out. */
  async function attachPaths(paths) {
    const given = (paths || []).filter((path) => typeof path === 'string' && path.startsWith('/'))
    const folders = given.filter((path) => path.endsWith('/'))
    attach(folders.map((path) => ({ kind: 'folder', path: path.replace(/\/+$/, '') })))
    const asked = given.filter((path) => !path.endsWith('/'))
    if (!asked.length) return
    const found = await exists.now(asked)
    attach(asked.map((path) => found[path]).filter((hit) => hit?.path).map((hit) => hit.kind === 'folder'
      ? { kind: 'folder', path: hit.path.replace(/\/+$/, '') } : { kind: 'file', path: hit.path, lines: null }))
  }
  function frame(name, data) {
    switch (name) {
      case 'editor': {
        const skip = read().skip && read().skip === implicitKey(data) ? read().skip : null
        patch({ editor: data?.path ? data : null, skip })
        return true
      }
      case 'icons': patch({ glyphs: data || null }); return true
      case 'sources': patch({ sources: readSources(data) }); return true
      case 'context': gathering.answered(data); return true
      case 'exists': exists.answered(data); return true
      case 'dropped': void attachPaths(data?.paths); return true
    }
    return false
  }
  return {
    frame,
    exists,
    attach,
    attachPaths,
    detach: (key) => patch({ refs: read().refs.filter((ref) => refKey(ref) !== key) }),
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
    fill: (what) => patch({ fill: { n: ++fills, ...what } }),
    typed: (typed) => { if (read().typed !== typed) patch({ typed }) },
    /** Opens a file in the session's editor at a line, a folder in the side's Files. */
    reveal: (path, line, col) => send({ llx: 'open', path, ...(line ? { line } : {}), ...(col ? { col } : {}) }),
    /** Brings what a source's chip names in front: the session's terminal, else the side's Git. */
    show: (ref) => send({ llx: 'show', what: ref.source === 'terminal' ? 'terminal' : 'git' }),
    /** An operation of the project's Git from the branch pill: a switch of branch, a new one. */
    git: (op) => send({ llx: 'git', op }),
    /** The prompt's blocks: at once with no source attached, else a promise of them, each source
     *  with what it holds now, refused with why one could not be read. */
    blocks(text, refs) {
      const sources = uniqueRefs(refs).filter((ref) => ref.kind === 'context')
      if (!sources.length) return blocksOf(text, refs)
      return Promise.all(sources.map((ref) => gathering.ask(ref).catch((error) => {
        throw new Error(`${ref.label} could not be attached: ${error.message}`)
      }))).then((texts) => blocksOf(text, refs, new Map(sources.map((ref, at) => [refKey(ref), texts[at]]))))
    },
    clear() { exists.clear(); gathering.clear(); patch({ refs: [], skip: null }) },
  }
}
