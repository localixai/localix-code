/**
 * Which chats may use the apps of this Mac (docs/ui.md "Over other apps"): the person's word for each, kept on this
 * device and the same in every window of the app. A chat they begin in Wing may from its first message; of any other nobody
 * has said yet, and its agent asks once. A no is as good as a yes: it stands until the person presses the button
 * under the field.
 */
import { useSyncExternalStore } from 'react'

import { keptSetting } from '../lib/preferences.ts'

type Said = readonly (readonly [chat: string, may: boolean])[]

/** The chats remembered, the last ones spoken of first. */
const MOST = 400

const isSaid = (one: unknown): one is readonly [string, boolean] =>
  Array.isArray(one) && typeof one[0] === 'string' && typeof one[1] === 'boolean'

function decode(raw: string | null): Said {
  try {
    const kept: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(kept) ? kept.filter(isSaid) : []
  } catch {
    return []
  }
}

const kept = keptSetting('localix.mac-chats', decode, JSON.stringify)

/** What the person has said of that chat; null, nothing yet. */
export const macSaid = (chat: string): boolean | null =>
  kept.read().find(([id]) => id === chat)?.[1] ?? null

export function letMac(chat: string, may: boolean): void {
  if (macSaid(chat) === may) return
  kept.write([[chat, may], ...kept.read().filter(([id]) => id !== chat)].slice(0, MOST) as Said)
}

/** A chat is begun in Wing: it may, unless they have said no before its first message. */
export function beginsWithMac(chat: string): void {
  if (macSaid(chat) === null) letMac(chat, true)
}

/** A new chat has its own name now, and what was said of it before goes along. */
export function carryMac(from: string, to: string): void {
  const may = macSaid(from)
  if (may === null) return
  kept.write([[to, may], ...kept.read().filter(([id]) => id !== from && id !== to)])
}

export const useMacSaid = (chat: string): boolean | null =>
  useSyncExternalStore(kept.watch, () => macSaid(chat))
