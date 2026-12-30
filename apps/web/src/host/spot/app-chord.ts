/**
 * Keys pressed together, by one name for each however an agent writes them ("Meta + Return", "cmd+enter"),
 * so that the person is told of a key by its one name. The desk reads them as freely
 * (`Chord.swift`). Pure.
 */

/** The parts of a chord that agents write in words of their own. */
const PARTS: Readonly<Record<string, string>> = {
  meta: 'cmd',
  command: 'cmd',
  control: 'ctrl',
  option: 'alt',
  opt: 'alt',
  return: 'enter',
  spacebar: 'space',
  del: 'delete',
  esc: 'escape',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
}

/** A lone sign that is a key by itself. */
const SIGNS: Readonly<Record<string, string>> = { ' ': 'space', '\n': 'enter', '\r': 'enter' }

/** The parts of a chord by their one name each, the key itself last. */
export function partsOf(chord: string): readonly string[] {
  const sign = SIGNS[chord]
  if (sign !== undefined) return [sign]
  const parts = chord
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
  // "Meta++": the last key is the plus itself.
  const named = parts.at(-1) === '' ? [...parts.slice(0, -2), '+'] : parts
  return named.map((part) => PARTS[part] ?? part)
}
