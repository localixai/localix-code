/**
 * The keys of the window over other apps, before the composer hears them: with nothing written
 * Return does what the window offers first (a button, else putting the answer in); Command and a number presses a button, with N begins a new session, and with Shift and A lists those there are. Escape says no to what the agent's hands
 * ask; else it leaves the window once nothing in it (a menu, a list) wanted it, and Command and W
 * leaves it whatever is open. A letter typed at a window that is one line shows its field and stands
 * in it. An agent at work goes on: only its Stop ends it.
 * While a voice is heard Return ends it and Escape drops it, whatever has the focus, and no button is pressed.
 */
import { isComposed } from '../lib/composing.ts'
import { pressedIs } from '../workspace/keys.ts'
import { SESSIONS_KEYS } from './spot-sessions.tsx'
import type { Spoken } from './spot-voice.ts'

interface SpotKeyActs {
  /** Nothing is written in the field. */
  readonly empty: () => boolean
  readonly enter: () => void
  readonly deed: (at: number) => void
  /** No to the question that stands; false, there is none. */
  readonly refuse: () => boolean
  /** The voice that is heard; null, nobody speaks. */
  readonly voice: () => Spoken | null
  /** Shows the field with the caret in it; null, it is there. */
  readonly write: (() => void) | null
  readonly anew: () => void
  /** Lists the sessions there are. */
  readonly list: () => void
  readonly leave: () => void
}

/** A panel or a list is open, or what has the focus answers keys itself: a control that Return
 *  presses, a question. */
const isTaken = (event: KeyboardEvent): boolean => {
  const at = event.target
  return (
    document.querySelector('.lx-in-page, .lx-dialog') !== null ||
    (at instanceof Element &&
      (at.closest('button, [role="menu"], [role="listbox"], .lx-ask, .lx-hands-asked') !== null ||
        at.getAttribute('aria-expanded') === 'true'))
  )
}

const isHeld = (mac: boolean, { metaKey, ctrlKey }: KeyboardEvent): boolean =>
  mac ? metaKey && !ctrlKey : ctrlKey && !metaKey

/** What a chord does, whatever is open; null, it is none of the window's. */
function chordOf(mac: boolean, event: KeyboardEvent, acts: SpotKeyActs): (() => void) | null {
  if (!isHeld(mac, event)) return null
  if (event.code === 'KeyW') return acts.leave
  if (event.code === 'KeyN') return acts.anew
  const deed = () => {
    if (acts.voice()?.waits() ?? true) acts.deed(Number(event.key) - 1)
  }
  return /^[1-9]$/.test(event.key) ? deed : null
}

/** What a key does to the voice that is heard; null, nothing. */
function voicePress(key: string, voice: Spoken | null): (() => void) | null {
  // One that only waits for a word leaves the keys to the window.
  if (voice === null || voice.waits()) return null
  return { Escape: voice.cancel, Enter: voice.finish }[key] ?? null
}

/** What a key alone does before the composer has it; null, it is the composer's. */
function pressOf(key: string, acts: SpotKeyActs): (() => void) | null {
  // Before the composer, whose Escape would stop the agent.
  if (key === 'Escape')
    return () => {
      if (!acts.refuse()) acts.leave()
    }
  if (acts.write !== null || !acts.empty()) return null
  return key === 'Enter' ? acts.enter : null
}

/** Hears them until the returned call. */
export function spotKeys(mac: boolean, acts: SpotKeyActs): () => void {
  const first = (event: KeyboardEvent) => {
    const { key, shiftKey, altKey, metaKey, ctrlKey } = event
    const taken = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (pressedIs(SESSIONS_KEYS, event, mac)) {
      taken()
      acts.list()
      return
    }
    if (isComposed(event) || altKey || shiftKey) return
    const chord = chordOf(mac, event, acts)
    if (chord !== null) {
      taken()
      chord()
      return
    }
    if (metaKey || ctrlKey) return
    const spoken = voicePress(key, acts.voice())
    if (spoken !== null) {
      taken()
      spoken()
      return
    }
    if (isTaken(event)) return
    // The field has the caret by the time the letter is typed.
    if (key.length === 1 && key !== ' ') acts.write?.()
    const press = pressOf(key, acts)
    if (press === null) return
    taken()
    press()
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
