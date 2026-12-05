/**
 * The core's `read` and `write` ports on a phone: the files live where localixd runs, so they are
 * read and written through its files methods (`_ai.localix/files/read`, `files/write`), inside the
 * chat's folder. A write is the daemon's compare-and-swap: the file is replaced only while it still
 * has the hash it had when it was read with the text expected, so an undo never overwrites what
 * changed since. The app's window does the same over its own link (`apps/desktop`); the two are
 * one rule, kept apart only until the runtime holds it for every host.
 */

/** A request of the app's own to localixd: its method's name and params. */
export type Request = (method: string, params: unknown) => Promise<unknown>

/** localixd's answer to a write whose base is no longer the file's. */
const CONFLICT = -32010

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined

/** A path as the files methods take it, relative to `root`; null outside it. */
function inFolder(root: string, path: string): string | null {
  if (!path.startsWith('/')) return path
  const base = root.endsWith('/') ? root : `${root}/`
  return path.startsWith(base) ? path.slice(base.length) : null
}

export function daemonFiles(request: Request, root: () => string) {
  const located = (path: string) => {
    const inside = inFolder(root(), path)
    return inside === null ? null : { root: root(), path: inside }
  }
  const readHashed = async (where: { readonly root: string; readonly path: string }) => {
    const read = await request('_ai.localix/files/read', where)
    const text = field(read, 'text')
    const hash = field(read, 'hash')
    return typeof text === 'string' && typeof hash === 'string' ? { text, hash } : null
  }
  return {
    /** A file's text, or null when it is outside the folder, binary, too large or gone. */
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
        if (field(error, 'code') === CONFLICT) return false
        throw error
      }
    },
  }
}
