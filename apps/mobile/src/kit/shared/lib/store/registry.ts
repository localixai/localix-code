/**
 * Who a piece of client state belongs to (the device or the account), and clearing it.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/lib/store/registry.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */

/**
 * Who a piece of client state belongs to (docs/STATE.md, k.2):
 * - `app`: the device (theme, pins). Survives sign-out.
 * - `account`: the signed-in person. Reset on sign-out and on an account switch.
 * - `chat`: one chat of the person. Also dropped when that chat is deleted.
 */
type StateScope = 'app' | 'account' | 'chat'

/** A registered container: a store made by `defineStore`, or a runtime singleton (L4). */
export interface StateEntry {
  readonly name: string
  readonly scope: StateScope
  /** Back to the initial state; a persisted store then re-reads the current account's copy. */
  readonly reset: () => void
  /** Drops what it holds for one chat. Required for the `chat` scope. */
  readonly forgetChat?: (chatId: string) => void
  /** Contract tests (T2): leaves something held, for `chatId` when the entry is per chat. */
  readonly probe?: (chatId: string) => void
  /** Contract tests (T2): whether anything is held, for `chatId` when given. */
  readonly holds?: (chatId?: string) => boolean
  /** The storage key of a persisted store (per-chat entries sit under `<key>:`). */
  readonly storageKey?: () => string | null
  /** Follows another tab's writes to the persisted copy; returns the stop. */
  readonly sync?: () => () => void
}

const entries = new Map<string, StateEntry>()

/**
 * Registers a container. A name is unique; registering it again (a module re-evaluated by hot
 * reload) replaces the earlier entry.
 */
export function registerState(entry: StateEntry): () => void {
  if (entry.scope === 'chat' && !entry.forgetChat) {
    throw new Error(`State "${entry.name}" is per chat but cannot forget a chat.`)
  }
  entries.set(entry.name, entry)
  return () => {
    if (entries.get(entry.name) !== entry) return
    entries.delete(entry.name)
  }
}
