/**
 * A choice among a few, where each one needs a sentence to be chosen well (for how long a device
 * may open a terminal, what a new device may do on a machine): what is chosen over the row
 * (`label`), the choices in one row the field's width (`Segmented`), and under it the chosen
 * one's sentence (with none chosen yet, what choosing is for: `none`), read out as the choice
 * changes. In a dialog the sentence's place is kept two lines tall, so a longer one never moves
 * the buttons under it.
 */
import { Segmented } from './segmented.tsx'

export interface Choice<T extends string> {
  readonly value: T
  readonly label: string
  /** What choosing it means, one sentence. */
  readonly said: string
}

export function ChoiceField<T extends string>(props: {
  readonly label: string
  readonly choices: readonly Choice<T>[]
  /** The chosen one; null while nothing is chosen yet. */
  readonly value: T | null
  /** What stands in the sentence's place while nothing is chosen. */
  readonly none?: string
  readonly pick: (value: T) => void
}) {
  const chosen = props.choices.find((choice) => choice.value === props.value)
  return (
    <div className="lx-pick-field">
      <span className="lx-pick-field-label" aria-hidden="true">
        {props.label}
      </span>
      <Segmented
        label={props.label}
        choices={props.choices}
        value={props.value}
        pick={props.pick}
        stretch
      />
      <p className="lx-pick-field-said" aria-live="polite">
        {chosen?.said ?? props.none ?? ''}
      </p>
    </div>
  )
}
