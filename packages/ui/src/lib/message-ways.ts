/**
 * The message being written, as a part of the window beside it reaches it (a page's comments,
 * TERM-173): sent from there, or shown, its chat in front, the caret in its field and its comments
 * lit. The composer says it is there by its draft's key while it is drawn.
 */
import { createContext, useContext, useEffect, useRef } from 'react'

/** Sent: at once, or after the turn that runs. */
export type Sent = 'now' | 'later'

export interface MessageWays {
  /** Sends what is written; null where it cannot go now (its chat is not live, nothing in it). */
  readonly send: () => Sent | null
  readonly show: () => void
}

const ways = new Map<string, { readonly current: MessageWays }>()

/** The message with the draft `key`; null while no composer holds it. */
export const messageAt = (key: string): MessageWays | null => ways.get(key)?.current ?? null

/** The composer of the draft `key`, for as long as the caller is drawn. */
export function useMessageWays(key: string, own: MessageWays): void {
  const latest = useRef(own)
  latest.current = own
  useEffect(() => {
    ways.set(key, latest)
    return () => {
      if (ways.get(key) === latest) ways.delete(key)
    }
  }, [key])
}

/** Brings the chat in front of what covers it, where it can be covered. */
export const ChatFrontContext = createContext<(() => void) | null>(null)
export const useChatFront = (): (() => void) | null => useContext(ChatFrontContext)
