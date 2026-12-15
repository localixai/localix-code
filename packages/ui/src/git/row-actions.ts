/**
 * What a row of the Git view's changes does: its own buttons (a file's Open File, and Stage,
 * Unstage or Discard by its group), what a group's row does to the whole group, and the keys
 * (Space stages or unstages, ⌫ discards in Changes). The mouse's buttons at a row's end and a
 * finger's sheet (`row-sheet.tsx`) are both read from here.
 */
import { byKind, type ByKind, type Group, type Row } from '@localix-code/view/git'

import type { GlyphName } from './git-glyphs.tsx'

// What a row asks of the view: its diff, its file opened, or an operation on what it stands for.
export type Ask = 'diff' | 'open' | 'stage' | 'unstage' | 'discard' | 'toggle'

export type Action = {
  readonly ask: Ask
  readonly name: string
  readonly glyph: GlyphName
  /** It cannot be taken back here (its files go to the Trash): a finger's sheet asks first. */
  readonly danger?: boolean
}
const OPEN: Action = { ask: 'open', name: 'Open File', glyph: 'open' }
const STAGE: Action = { ask: 'stage', name: 'Stage Changes', glyph: 'plus' }
const UNSTAGE: Action = { ask: 'unstage', name: 'Unstage Changes', glyph: 'minus' }
const DISCARD: Action = { ask: 'discard', name: 'Discard Changes', glyph: 'discard', danger: true }

/** What a row of each group does to what it holds. */
const OWN: Readonly<Record<Group, readonly Action[]>> = {
  staged: [UNSTAGE],
  changes: [DISCARD, STAGE],
  conflicts: [STAGE],
}

/** What a group's own row does to the whole group. */
const WHOLE: Readonly<Record<Group, readonly Action[]>> = {
  staged: [{ ...UNSTAGE, name: 'Unstage All' }],
  changes: [
    { ...DISCARD, name: 'Discard All' },
    { ...STAGE, name: 'Stage All' },
  ],
  conflicts: [{ ...STAGE, name: 'Stage All' }],
}

const ACTIONS: ByKind<readonly Action[]> = {
  group: (row) => WHOLE[row.group],
  folder: (row) => OWN[row.group],
  file: (row) => [OPEN, ...OWN[row.group]],
}

/** The buttons a row offers, in their order at its end. */
export const actions = (row: Row): readonly Action[] => byKind(row, ACTIONS)

// What Space does on a row (stage or unstage), and what ⌫ does (discard, in Changes alone).
export const spaced = (row: Row): Ask | null =>
  actions(row).find((one) => one.ask === 'stage' || one.ask === 'unstage')?.ask ?? null
export const erased = (row: Row): Ask | null =>
  actions(row).some((one) => one.ask === 'discard') ? 'discard' : null
