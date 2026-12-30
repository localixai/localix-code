/**
 * Where a voice's words stand in the field while they are heard: at the caret, before it, drawn by
 * React into a node of its own (`voice/live-words.tsx`). They are no part of the message until they
 * are final, so nothing half-heard is kept or sent, and nothing is typed among them meanwhile. While a
 * voice only waits for its first word the field is the person's as ever: what they type, paste or
 * compose there goes in, and the voice gives way to it (`voice/by-hand.ts`).
 */
import type { Extension } from '@codemirror/state'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'

import { HostWidget } from './chips.ts'

export interface Spoken {
  readonly at: number
  /** Nothing was said yet, and nobody asked for it. */
  readonly waits: boolean
  /** The key of the node they are drawn into (`hostOf`). */
  readonly key: object
}

/** A voice at the caret: it waits for the first word, or speaks. */
export type VoiceInField = 'waits' | 'speaks'

/** Says how a voice stands there; null, it is over. */
const speaking = StateEffect.define<VoiceInField | null>()

const SPOKEN = StateField.define<Spoken | null>({
  create: () => null,
  update: (spoken, transaction) => {
    // Nobody types among the words of who speaks: what comes meanwhile was written before them, in another window.
    const side = spoken?.waits === false ? 1 : -1
    let next = spoken && { ...spoken, at: transaction.changes.mapPos(spoken.at, side) }
    for (const effect of transaction.effects)
      if (effect.is(speaking)) {
        const waits = effect.value === 'waits'
        const place = next ?? { at: transaction.state.selection.main.to, key: {} }
        next = effect.value === null ? null : { ...place, waits }
      }
    return next
  },
  provide: (field) =>
    EditorView.decorations.from(field, (spoken) =>
      spoken === null
        ? Decoration.none
        : Decoration.set(
            Decoration.widget({ widget: new HostWidget(spoken.key), side: -1 }).range(spoken.at),
          ),
    ),
})

/** The place of a voice's words, for as long as one is heard. */
export const spokenIn = (state: EditorState): Spoken | null => state.field(SPOKEN)

export const SPEAKING: Extension = [
  SPOKEN,
  EditorState.readOnly.compute([SPOKEN], (state) => spokenIn(state)?.waits === false),
]

/** The field's own part in a voice. */
export const voiceOf = (view: EditorView) => ({
  speak: (how: VoiceInField | null): void => {
    const now = spokenIn(view.state)
    const stands = now && (now.waits ? 'waits' : 'speaks')
    if (stands !== how) view.dispatch({ effects: speaking.of(how) })
  },
  spokenAt: (): number | null => spokenIn(view.state)?.at ?? null,
})
