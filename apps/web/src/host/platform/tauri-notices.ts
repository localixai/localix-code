/**
 * The system's notices over the shell's commands (`notices.rs` on macOS, `plugins/phone/src/
 * notices.rs` on Android): what waits is told whole each time it changes, a press on a notice
 * leads to its event, and an answer given on one (its Allow, Deny or Reply button) comes back as
 * the shell's `notice-answer`, to the window whose page listed it.
 */
import type {
  NoticeAnswer,
  NoticePress,
  NoticeTeller,
  WaitingNotice,
  WorkNow,
} from '@localix-code/ui'
import { NOTICE_ANSWERS } from '@localix-code/ui'

/** What the notices take of the shell, given so a test can play it. */
export interface NoticesShell {
  readonly tell: (now: readonly WaitingNotice[]) => Promise<unknown>
  /** Says what the agents do now (Android's service); null where the shell has none. */
  readonly work: ((work: WorkNow | null) => Promise<unknown>) | null
  /** Hears this window's event `name`; resolves to how to stop. */
  readonly listen: (name: string, heard: (payload: unknown) => void) => Promise<() => void>
  /** A press on the notice of event `key`. */
  readonly fired: (key: string) => void
  readonly warn: (text: string) => void
}

const isAnswer = (value: unknown): value is NoticeAnswer =>
  NOTICE_ANSWERS.some((each) => each === value)

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** A told answer, read as what it is; null for anything else. */
export function pressOf(payload: unknown): NoticePress | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { key, answer, ask, text } = payload as Readonly<Record<string, unknown>>
  if (typeof key !== 'string' || !isAnswer(answer)) return null
  return { key, answer, ask: textOf(ask), text: textOf(text) }
}

export function tauriNotices({ tell, work, listen, fired, warn }: NoticesShell): NoticeTeller {
  const failed = (what: string) => (error: unknown) => warn(`${what}: ${String(error)}`)
  listen('notice', (payload) => {
    if (typeof payload === 'string') fired(payload)
  }).catch(failed('a press on a notice'))
  return {
    tell: (now) => void tell(now).catch(failed('what waits, told outside the window')),
    working: work === null ? null : (now) => void work(now).catch(failed('what the agents do now')),
    answered: (heard) => {
      let stopped = false
      let stop: (() => void) | null = null
      listen('notice-answer', (payload) => {
        const press = pressOf(payload)
        if (press === null) warn('an answer on a notice could not be read')
        else if (!stopped) heard(press)
      }).then((unlisten) => {
        if (stopped) unlisten()
        else stop = unlisten
      }, failed('the answers on notices'))
      return () => {
        stopped = true
        stop?.()
      }
    },
  }
}
