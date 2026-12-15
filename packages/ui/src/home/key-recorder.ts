/**
 * Recording a shortcut's chord in Settings. While a row records, every key is the recorder's: the
 * workspace's own keys stand aside (`shortcuts.ts` `recording`) and the press goes no further.
 * Escape cancels, ⌫ or Delete alone removes the shortcut, a chord with ⌘, ⌃ or ⌥ is kept, and a
 * chord another shortcut has asks first whether to move it. What the chip shows as keys go down
 * and up is `recordHint`.
 */
import { useEffect, useRef, useState } from 'react'

import type { Pressed, WorkspaceKey, WorkspaceKeyId } from '../workspace/key-table.ts'
import { isRow, partOfCode, WORKSPACE_KEYS } from '../workspace/key-table.ts'
import { keyName } from '../workspace/keys.ts'
import type { Bindings } from '../workspace/shortcuts.ts'
import { bindKey, chordOf, clashes, setRecording } from '../workspace/shortcuts.ts'

/** What the recording chip says, and whether it says what the press lacks. */
export interface RecordHint {
  readonly text: string
  readonly short: boolean
}

const MODIFIER_KEYS = new Set(['Meta', 'Shift', 'Control', 'Alt'])
/** The event of a key let go; every other is a press. */
const RELEASES = new Set(['keyup'])

/** The modifiers held, as each system writes them: `⌃⇧` on a Mac, `Ctrl+Shift+` elsewhere. */
function heldWords(pressed: Pressed, mac: boolean): string {
  const held = [
    [pressed.ctrlKey, '⌃', 'Ctrl'],
    [pressed.altKey, '⌥', 'Alt'],
    [pressed.shiftKey, '⇧', 'Shift'],
    [pressed.metaKey && mac, '⌘', ''],
  ] as const
  const words = held.filter(([on]) => on).map(([, glyph, word]) => (mac ? glyph : word))
  return mac ? words.join('') : words.map((word) => `${word}+`).join('')
}

/**
 * What the chip shows for a press that is not yet a chord: the modifiers held so far, a digit
 * asked of a row of places, or a bare key with the modifier it needs. Null for a chord.
 */
export function recordHint(
  pressed: Pressed & { readonly key: string; readonly type: string },
  mac: boolean,
  row: boolean,
): RecordHint | null {
  const mods = heldWords(pressed, mac)
  if (MODIFIER_KEYS.has(pressed.key) || RELEASES.has(pressed.type)) {
    return { text: mods ? `${mods}…` : 'Press keys…', short: false }
  }
  if (chordOf(pressed, mac, row) !== null) return null
  if (row && !/^Digit[1-9]$/.test(pressed.code)) return { text: `${mods}1…8?`, short: true }
  const part = partOfCode(pressed.code)
  const key = part === null ? pressed.key.toUpperCase() : keyName(part)
  return { text: `${key}: add ${mac ? '⌘, ⌃ or ⌥' : 'Ctrl or Alt'}`, short: true }
}

/** A chord another shortcut has, held while the person says whether to move it. */
export interface Asking {
  readonly id: WorkspaceKeyId
  readonly keys: string
  readonly owner: WorkspaceKey
}

const REMOVES = new Set(['Backspace', 'Delete'])

/** The row recording, what its chip says, the question of a taken chord, and their acts. */
export function useRecorder(bound: Bindings, mac: boolean) {
  const [id, setId] = useState<WorkspaceKeyId | null>(null)
  const [hint, setHint] = useState<RecordHint | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const latest = useRef(bound)
  latest.current = bound
  const stop = () => {
    setId(null)
    setHint(null)
  }
  useEffect(() => {
    if (id === null) return undefined
    const row = WORKSPACE_KEYS.some((key) => key.id === id && isRow(key))
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return stop()
      // A key let go keeps what its press said; only the modifiers held change the chip then.
      const up = RELEASES.has(event.type)
      if (up && !MODIFIER_KEYS.has(event.key)) return undefined
      const held = event.metaKey || event.ctrlKey || event.altKey
      if (!up && REMOVES.has(event.key) && !held) {
        bindKey(id, null)
        return stop()
      }
      const keys = up ? null : chordOf(event, mac, row)
      if (keys === null) return setHint(recordHint(event, mac, row))
      stop()
      const owner = clashes(id, keys, latest.current, mac)[0]
      if (owner === undefined) bindKey(id, keys)
      else setAsking({ id, keys, owner })
    }
    setRecording(true)
    window.addEventListener('keydown', onKey, { capture: true })
    window.addEventListener('keyup', onKey, { capture: true })
    return () => {
      setRecording(false)
      window.removeEventListener('keydown', onKey, { capture: true })
      window.removeEventListener('keyup', onKey, { capture: true })
    }
  }, [id, mac])
  return {
    id,
    hint,
    asking,
    /** Starts recording `next`, or stops when it is the row recording. */
    toggle: (next: WorkspaceKeyId) => {
      setAsking(null)
      setHint(null)
      setId(id === next ? null : next)
    },
    stop,
    cancelAsk: () => setAsking(null),
  }
}
