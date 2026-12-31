/**
 * The apps of one chat as the hands' programs hold them: each by its own name, and what the system shows over them all as
 * `system`. What the agent has read of an app is known at its next call, however many others it has been in meanwhile. An act
 * may bring another app in front: the tab is that app's from then on, by the new name.
 */
import type { KeyedTab, Reads } from '@localix-code/hands'

import type { AppUnder, Known } from './app-known.ts'
import { nothingKnown } from './app-known.ts'
import { SYSTEM } from './system-page.ts'

const LEFT = 'no app is open in this chat now: `open` one by its name'

export class AppTabs {
  private readonly known = new Map<string, Known>()

  /** `apps`: where the session is and has been, where it is now last; none, the person has taken it back. */
  constructor(
    private readonly apps: () => readonly AppUnder[],
    private readonly reads: Reads,
  ) {}

  /** The app the session is in now. */
  now(): AppUnder {
    const now = this.apps().at(-1)
    if (now === undefined) throw new Error(LEFT)
    return now
  }

  /** The app of that tab; the system's own place is reached through the one the session is in. One that is not open here any more is none, and never the one that is. */
  under({ key }: KeyedTab): AppUnder {
    const app = this.apps().findLast(({ name }) => name === key)
    if (app !== undefined) return app
    if (key === SYSTEM) return this.now()
    throw new Error(`${key} is no longer open in this chat: open('${key}') brings it back`)
  }

  of({ key }: KeyedTab): Known {
    const known = this.known.get(key) ?? nothingKnown()
    this.known.set(key, known)
    return known
  }

  /** The tab of an app the session has gone to: by its own name, however it was asked for. */
  readonly goes: (app: Pick<AppUnder, 'name'>) => KeyedTab = ({ name }) => ({
    key: name,
  })

  /** Where the app `from` was, `to` is now: the way there and the refs that were told are known still, and how the window of the other looked is not what this one's is held against. */
  renamed(from: string, to: string): void {
    const known = this.known.get(from)
    const read = this.reads.known.get(from)
    this.known.delete(from)
    this.reads.known.delete(from)
    if (known !== undefined) this.known.set(to, known)
    if (read !== undefined) this.reads.known.set(to, { ...read, seen: null, lies: null })
  }
}
