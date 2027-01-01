/**
 * The keys of the window over other apps, before the composer hears them: Command with N begins a new
 * session, and with Shift and A lists those there are. Escape leaves the window once nothing in it
 * (a menu, a list) wanted it, and Command and W leaves it whatever is open. A letter typed at a window that is one
 * line shows its field and stands in it. An agent at work goes on: only its Stop ends it.
 * While a voice is heard Return ends it and Escape drops it, whatever has the focus.
 */
import { isComposed } from '../../lib/composing.ts'
import { pressedIs } from '../../workspace/keys.ts'
import { SESSIONS_KEYS } from './spot-sessions.tsx'
import type { Spoken } from './spot-voice.ts'

interface SpotKeyActs {
  /** The voice that is heard; null, nobody speaks. */
  readonly voice: () => Spoken | null
  /** Shows the field with the caret in it; null, it is there. */
  readonly write: (() => void) | null
  readonly anew: () => void
  /** Lists the sessions there are. */
  readonly list: () => void
  readonly leave: () => void
}

/** A panel or a list is open, or what has the focus answers keys itself: a question. */
const isTaken = (event: KeyboardEvent): boolean => {
  const at = event.target
  return (
    document.querySelector('.lx-in-page, .lx-dialog') !== null ||
    (at instanceof Element &&
      (at.closest('button, [role="menu"], [role="listbox"], .lx-ask, .lx-asked-there') !== null ||
        at.getAttribute('aria-expanded') === 'true'))
  )
}

const isHeld = (mac: boolean, { metaKey, ctrlKey }: KeyboardEvent): boolean =>
  mac ? metaKey && !ctrlKey : ctrlKey && !metaKey

/** What a chord does, whatever is open; null, it is none of the window's. */
function chordOf(mac: boolean, event: KeyboardEvent, acts: SpotKeyActs): (() => void) | null {
  if (!isHeld(mac, event)) return null
  return { KeyW: acts.leave, KeyN: acts.anew }[event.code] ?? null
}

/** What a key does to the voice that is heard; null, nothing. */
function voicePress(key: string, voice: Spoken | null): (() => void) | null {
  // One that only waits for a word leaves the keys to the window.
  if (voice === null || voice.waits()) return null
  return { Escape: voice.cancel, Enter: voice.finish }[key] ?? null
}

/** Hears them until the returned call. */
export function spotKeys(mac: boolean, acts: SpotKeyActs): () => void {
  const first = (event: KeyboardEvent) => {
    const { key, shiftKey, altKey, metaKey, ctrlKey } = event
    const takes = (act: () => void) => {
      event.preventDefault()
      event.stopPropagation()
      act()
    }
    if (pressedIs(SESSIONS_KEYS, event, mac)) return takes(acts.list)
    if (isComposed(event) || altKey || shiftKey) return undefined
    const chord = chordOf(mac, event, acts)
    if (chord !== null) return takes(chord)
    if (metaKey || ctrlKey) return undefined
    const spoken = voicePress(key, acts.voice())
    if (spoken !== null) return takes(spoken)
    if (isTaken(event)) return undefined
    // Before the composer, whose Escape would stop the agent.
    if (key === 'Escape') return takes(acts.leave)
    // The field has the caret by the time the letter is typed.
    if (key.length === 1 && key !== ' ') acts.write?.()
    return undefined
  }
  const last = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) acts.leave()
  }
  window.addEventListener('keydown', first, true)
  window.addEventListener('keydown', last)
  return () => {
    window.removeEventListener('keydown', first, true)
    window.removeEventListener('keydown', last)
  }
}
