//! What the chat reads through localixd's own extension (`_ai.localix/*`), beside the session:
//! the session folder's files (a search as the person types a ref, a folder's entries) and each
//! agent's plan usage, watched while the link lasts. With no extension on the link (another ACP
//! agent) there is nothing to read: no files, no usage.
import type { HarnessUsage, LocalixApi } from '@localix-ai/localixd-sdk'
import { mergeUsage } from './transcript'

interface Chat {
  readonly folder: string
  readonly usage: Readonly<Record<string, HarnessUsage>>
}

interface Given {
  readonly localix: () => LocalixApi | null
  readonly read: () => Chat
  readonly patch: (change: { usage: Record<string, HarnessUsage> }) => void
  /** The number of the link now: what an older one answers is dropped. */
  readonly link: () => number
}

export function createDaemon({ localix, read, patch, link }: Given) {
  /** Usage readings kept, the newest of each agent. */
  function keepUsage(usage: readonly HarnessUsage[] | undefined) {
    if (Array.isArray(usage)) patch({ usage: mergeUsage(read().usage, usage) })
  }
  return {
    keepUsage,
    /** Starts watching usage, or reads it as it is, or has the agents read again. */
    async usage(method: 'watch' | 'list' | 'refresh') {
      const at = link()
      const api = localix()
      if (!api) return
      try {
        if (method === 'watch') return void await api.request('_ai.localix/usage/watch', {})
        const result = await api.request(method === 'list' ? '_ai.localix/usage/list' : '_ai.localix/usage/refresh', {})
        if (at === link()) keepUsage(result.usage)
      } catch { /* A daemon that cannot read an agent's usage shows none. */ }
    },
    /** The session folder's files matching `query`; nothing once the chat moved on. */
    async search(query: string) {
      const at = link()
      const api = localix()
      if (!api) return []
      const result = await api.request('_ai.localix/files/search', { root: read().folder, query, limit: 30 })
      return at === link() ? result.matches : []
    },
    /** A folder's entries (a path from the session's folder; '' its root), folders first. */
    async files(path?: string) {
      const at = link()
      const api = localix()
      if (!api) return []
      const result = await api.request('_ai.localix/files/list', { root: read().folder, ...(path ? { path } : {}) })
      return at === link() ? result.entries : []
    },
  }
}
