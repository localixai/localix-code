/**
 * The app's few secrets as the page uses them: a Localix Account's refresh token and the sign-in
 * under way, and the other machines' tokens. The shell keeps them in the app's private files
 * (`kept`, the phone plugin's `crate::kept`, 0600), sealed by a key of the Android Keystore that
 * never leaves it, so a copy of the app's folder carries no usable token; never the page's own
 * storage, which every later script of the origin could read for good. The page reads them once
 * as it starts and holds them in memory as a store the session and the machines' list read at
 * once; each change goes to the shell in the order it was made, and a forgotten name (Sign Out)
 * leaves the file.
 */
import type { TabStore } from '../session.ts'

/** The shell's side: what is kept, and keeping or forgetting one name. */
export interface KeptShell {
  readonly read: () => Promise<Readonly<Record<string, string>>>
  readonly write: (name: string, value: string | null) => Promise<void>
}

export type KeptStore = TabStore & Pick<Storage, 'getItem'>

/** A store over what the shell kept (`seed`), each change kept by the shell after the last. */
export function keptStore(
  seed: Readonly<Record<string, string>>,
  shell: Pick<KeptShell, 'write'>,
  warn: (text: string) => void,
): KeptStore {
  const held = new Map(Object.entries(seed))
  let last: Promise<void> = Promise.resolve()
  const keep = (name: string, value: string | null) => {
    last = last.then(() =>
      shell.write(name, value).catch((error: unknown) => {
        warn(`keeping ${name}: ${String(error)}`)
      }),
    )
  }
  return {
    getItem: (name) => held.get(name) ?? null,
    setItem: (name, value) => {
      if (held.get(name) === value) return
      held.set(name, value)
      keep(name, value)
    },
    removeItem: (name) => {
      if (!held.delete(name)) return
      keep(name, null)
    },
  }
}
