//! The chat's files, as the core's `read` and `write` ports: through localixd's files methods on
//! the tab's own link, inside the tab's project. A write is localixd's compare-and-swap: the file
//! is replaced only while it still has the hash it had when it was read with the text expected,
//! so an undo never overwrites what changed since.

/** A request of the tab's own to localixd: its method's name and params. */
export type Request = (method: string, params: unknown) => Promise<unknown>

/** localixd's answer to a write whose base is no longer the file's. */
const CONFLICT = -32010

/** A path as localixd's files methods take it: relative to the project, or null outside it. */
export function inProject(root: string, path: string): string | null {
  if (!path.startsWith('/')) return path
  const base = root.endsWith('/') ? root : `${root}/`
  return path.startsWith(base) ? path.slice(base.length) : null
}

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined

const isConflict = (error: unknown): boolean => field(error, 'code') === CONFLICT

/** The core's file ports over `request`, inside the project `root()` names; none without one. */
export function projectFiles(request: Request, root: () => string) {
  const located = (path: string) => {
    const folder = root()
    const inside = folder ? inProject(folder, path) : null
    return inside === null ? null : { root: folder, path: inside }
  }
  const readHashed = async (where: { root: string; path: string }) => {
    const read = await request('_ai.localix/files/read', where)
    const text = field(read, 'text')
    const hash = field(read, 'hash')
    return typeof text === 'string' && typeof hash === 'string' ? { text, hash } : null
  }
  return {
    /** A file's text, or null when it is outside the project, binary, too large or gone. */
    read: async (path: string): Promise<string | null> => {
      const where = located(path)
      return where === null ? null : ((await readHashed(where))?.text ?? null)
    },
    /** Replaces a file's text while it reads `expected`; whether it did. */
    write: async (path: string, expected: string, text: string): Promise<boolean> => {
      const where = located(path)
      if (where === null) return false
      const now = await readHashed(where)
      if (now === null || now.text !== expected) return false
      try {
        await request('_ai.localix/files/write', { ...where, text, base: now.hash })
        return true
      } catch (error) {
        if (isConflict(error)) return false
        throw error
      }
    },
  }
}
