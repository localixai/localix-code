/**
 * The page's side of `links`: which paths written in the transcript are files. A path is asked
 * once per folder; the paths first read in one frame go to the host as one `links` intent per
 * folder, sent in a window that draws no frame too (`nextFrame`), since a path read is marked
 * asked and never asked again. Its answer is remembered and told to the anchors waiting on it. A
 * path the host did not answer stays unasked-for-again and draws as written.
 */
import type { HostMessage, Intent, LinkHit } from '@localix-code/contracts'
import type { LinkSource } from '../host.tsx'
import { nextFrame } from '../lib/next-frame.ts'

/** Remembered answers, at most; past it the oldest go (a long session writes many paths). */
const MAX_REMEMBERED = 4000

export interface LinkCache extends LinkSource {
  readonly receive: (message: Extract<HostMessage, { type: 'links' }>) => void
}

const keyOf = (base: string | null, text: string): string => `${base ?? ''}\u0000${text}`

export function createLinkCache(post: (intent: Intent) => void): LinkCache {
  const known = new Map<string, LinkHit | null>()
  const waiting = new Map<string | null, Set<string>>()
  const listeners = new Set<() => void>()
  let due = false

  const flush = () => {
    due = false
    for (const [base, texts] of waiting) post({ type: 'links', base, candidates: [...texts] })
    waiting.clear()
  }
  const forget = () => {
    for (const key of known.keys()) {
      if (known.size <= MAX_REMEMBERED) return
      known.delete(key)
    }
  }
  const ask = (base: string | null, text: string) => {
    known.set(keyOf(base, text), null)
    forget()
    const texts = waiting.get(base) ?? new Set<string>()
    texts.add(text)
    waiting.set(base, texts)
    if (due) return
    due = true
    nextFrame(flush)
  }

  return {
    read: (base, text) => {
      const key = keyOf(base, text)
      if (!known.has(key)) ask(base, text)
      return known.get(key) ?? undefined
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    receive: (message) => {
      for (const hit of message.hits) known.set(keyOf(message.base, hit.text), hit)
      forget()
      for (const listener of listeners) listener()
    },
  }
}
