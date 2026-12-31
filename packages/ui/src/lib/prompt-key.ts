/**
 * A new prompt's key, a version 4 UUID. `crypto.randomUUID` is offered only to a secure context,
 * and a page loaded from a string (the app's window loads the chat so) is none; its random bytes
 * (`crypto.getRandomValues`) are offered everywhere, so the key is made from them there. Other
 * ids made in the window (a comment on a page) take the same `uuid`.
 */
import type { PromptKey } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** So many of the keys made last are remembered: more than one asks after at once. */
const REMEMBERED = 32
let made: readonly string[] = []

/** A key for a prompt the person sends now. */
export function newPromptKey(): PromptKey {
  const key = promptKey(uuid()) as PromptKey
  made = [...made.slice(1 - REMEMBERED), key]
  return key
}

/** Whether this page made that key: what it sent is told by it from what another device did. */
export const isMadeHere = (key: string): boolean => made.includes(key)
