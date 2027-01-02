/**
 * What is half written goes with the chat between Localix Code's windows and the small window's (docs/ui.md
 * "Over other apps"): each page has drafts of its own, and says those of the chat before the person to the others a
 * moment after a key, and at once as they leave it. A new chat's words are kept by one name in both
 * (`NEW_CHAT_DRAFT`); of Localix Code's windows only the one the person was in last takes them from the small window, since
 * each has a new chat of its own.
 */
import { boolean, fields, string } from '@localix-code/contracts'

import type { Draft, UiHost } from '../host.tsx'
import type { PageChannel } from '../lib/page-channel.ts'
import { cleanDraft } from '../page/saved.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import type { Later } from '../workspace/when-linked.ts'

interface Way {
  readonly from: 'code' | 'small'
  /** The chat before the person; null, a new one. */
  readonly chat: () => string | null
  readonly front?: EventTarget
  readonly later?: Later
}

const SETTLE_MS = 150

const settled: Later = (run) => {
  const timer = setTimeout(run, SETTLE_MS)
  return () => clearTimeout(timer)
}

const nothing = () => {}
const isBlank = ({ text, parts }: Draft): boolean => text === '' && parts.length === 0

const head = fields({ from: string, key: string, left: boolean })

/** What a page said; null, it cannot be read. */
function toldBy(data: unknown): { from: string; key: string; left: boolean; draft: Draft } | null {
  const read = head(data)
  const draft = (data as { readonly draft?: unknown } | null)?.draft
  if (read === null || typeof draft !== 'object' || draft === null) return null
  return { ...read, draft: cleanDraft(draft as Draft) }
}

/** Keeps this page's drafts and the others' the same, until the returned call. */
export function followDraftWay(
  host: Pick<UiHost, 'readDraft' | 'writeDraft' | 'followDrafts'>,
  wire: Pick<PageChannel, 'say' | 'hear'>,
  { from, chat, front = globalThis, later = settled }: Way,
): () => void {
  /** Each draft as it was last said here, or heard. */
  const last = new Map<string, Draft>()
  // One that was never in front, as after a sign-in, is the one they come to too, till another says it was theirs.
  let wasLeftLast = true
  let stopWait = nothing
  /** `left`: it is said as this window is left, whether it has changed or not. */
  const say = (key: string, left = false) => {
    const draft = host.readDraft(key)
    last.set(key, draft)
    wire.say({ from, key, left, draft })
  }
  const sayNew = () => {
    // The chat they were at a moment ago is among those said before, and its last words count too.
    for (const key of new Set([NEW_CHAT_DRAFT, chat() ?? NEW_CHAT_DRAFT, ...last.keys()])) {
      const draft = host.readDraft(key)
      if (draft !== last.get(key) && (last.has(key) || !isBlank(draft))) say(key)
    }
  }
  const changed = () => {
    stopWait()
    stopWait = later(sayNew)
  }
  const leaves = () => {
    stopWait()
    sayNew()
    // The others hear by it that this window is the one the person was in.
    if (from === 'code') say(NEW_CHAT_DRAFT, true)
    wasLeftLast = true
  }
  const hears = (data: unknown) => {
    const told = toldBy(data)
    if (told === null) return
    const { key, draft } = told
    if (key === NEW_CHAT_DRAFT && from === 'code') {
      if (told.from === 'code') wasLeftLast = false
      if (!wasLeftLast) return
    }
    // A window with nothing written in it was left: what stands here was struck out by nobody.
    if (told.left && isBlank(draft)) return
    if (isBlank(draft) && isBlank(host.readDraft(key))) return
    host.writeDraft(key, draft)
    last.set(key, host.readDraft(key))
  }
  front.addEventListener('blur', leaves)
  const unhear = wire.hear(hears)
  const unfollow = host.followDrafts?.(changed)
  return () => {
    stopWait()
    unfollow?.()
    front.removeEventListener('blur', leaves)
    unhear()
  }
}
