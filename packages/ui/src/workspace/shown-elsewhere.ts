/**
 * What waits is said once: a question the small window shows, and the end of a turn it stands for, is not
 * said by the system's notice too. The notice stays listed, `quiet`, so the Dock counts it; it is
 * said aloud after all where the window over other apps does not show it within a moment, so a
 * question is never lost to one that is closed, put away or broken. What was shown there once is not
 * said again as that window goes.
 */
import { readChatKey } from './event-kinds.ts'
import type { WaitingNotice } from './notification-policy.ts'

/** The other place on this computer that shows chats that wait. */
export interface ShownElsewhere {
  /** It is there and the person has it on. */
  readonly on: () => boolean
  readonly has: (chat: string) => boolean
  /** Calls as what it shows changes, until the returned call. */
  readonly follow: (changed: () => void) => () => void
}

type Wait = (run: () => void, ms: number) => () => void

const waited: Wait = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/** How long a question may take to come up there: its page has to open the chat first. */
const COMES_MS = 1500

type Stand = 'coming' | 'shown' | 'aloud'

export class Quieted {
  private readonly stands = new Map<string, Stand>()
  private readonly stops = new Map<string, () => void>()

  constructor(
    /** Absent where there is no such place: all is said. */
    private readonly at: ShownElsewhere | undefined,
    private readonly again: () => void,
    private readonly wait: Wait = waited,
  ) {}

  /** Tells anew as that place shows something else, until the returned call. */
  follow(): () => void {
    const stop = this.at?.follow(this.again)
    return () => {
      stop?.()
      for (const id of this.stands.keys()) this.forget(id)
    }
  }

  /** `now` with what that place says, or is about to, marked quiet. */
  mark(now: readonly WaitingNotice[]): readonly WaitingNotice[] {
    const keys = new Set(now.map(idOf))
    for (const id of this.stands.keys()) if (!keys.has(id)) this.forget(id)
    const { at } = this
    if (!at?.on()) return now
    return now.map((notice) => (this.isQuiet(notice, at) ? { ...notice, quiet: true } : notice))
  }

  private isQuiet(notice: WaitingNotice, at: ShownElsewhere): boolean {
    const chat = readChatKey(notice.key)
    if (chat === null) return false
    const id = idOf(notice)
    if (at.has(chat.id)) this.stand(id, 'shown')
    else if (chat.news === 'ask' && !this.stands.has(id)) this.comes(id)
    const stand = this.stands.get(id)
    return stand === 'coming' || stand === 'shown'
  }

  private comes(id: string): void {
    this.stand(id, 'coming')
    this.stops.set(
      id,
      this.wait(() => {
        this.stand(id, 'aloud')
        this.again()
      }, COMES_MS),
    )
  }

  private stand(id: string, stand: Stand): void {
    this.stops.get(id)?.()
    this.stops.delete(id)
    this.stands.set(id, stand)
  }

  private forget(id: string): void {
    this.stops.get(id)?.()
    this.stops.delete(id)
    this.stands.delete(id)
  }
}

/** The next question of a chat is another one under the same key. */
const idOf = ({ key, ask }: WaitingNotice): string => `${key}\t${ask ?? ''}`
