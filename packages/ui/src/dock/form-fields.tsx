/**
 * One field of a form the agent asks the person to fill, drawn by its type through a registry
 * (LS-TYPE-3): a text field, a number field, a switch, a set of choices (a row of buttons when
 * few and short, a select otherwise), or boxes to tick for several choices.
 */
import type { FieldType, FieldValue, FormField } from '@localix-code/contracts'
import type { FC } from 'react'
import { useState } from 'react'

import { Segmented } from '../controls/segmented.tsx'
import { SwitchMark } from '../controls/switch.tsx'

export interface FieldProps {
  readonly field: FormField
  readonly value: FieldValue | undefined
  readonly id: string
  /** The field's new value; undefined takes it out. */
  readonly set: (value: FieldValue | undefined) => void
}

function TextField({ field, value, id, set }: FieldProps) {
  return (
    <input
      id={id}
      className="lx-input"
      type={field.secret ? 'password' : 'text'}
      autoComplete={field.secret ? 'off' : undefined}
      required={field.required}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => set(event.target.value)}
    />
  )
}

/**
 * The number a field's text is; undefined for an empty field, NaN for a text that is no number of
 * the field's kind, which holds the form back (`complete`) instead of being left out unsaid.
 */
function numberOf(box: HTMLInputElement, whole: boolean): number | undefined {
  if (box.value === '') return box.validity.badInput ? Number.NaN : undefined
  const number = Number(box.value)
  return whole && !Number.isInteger(number) ? Number.NaN : number
}

/** A number as it is typed: the field keeps the text, so it can be emptied and typed anew. */
function NumberField({ field, value, id, set, whole }: FieldProps & { readonly whole: boolean }) {
  const [typed, setTyped] = useState(() => (typeof value === 'number' ? String(value) : ''))
  return (
    <input
      id={id}
      className="lx-input"
      type="number"
      step={whole ? 1 : 'any'}
      required={field.required}
      value={typed}
      // Each input, not each change of the value: a part of a number (`-`, `5e`) has the value of
      // an empty field, so typing it, or wiping it away, is no change and `onChange` is not told.
      onInput={(event) => {
        setTyped(event.currentTarget.value)
        set(numberOf(event.currentTarget, whole))
      }}
    />
  )
}

function SwitchField({ value, id, set }: FieldProps) {
  const on = value === true
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      className="lx-switch-field"
      onClick={() => set(!on)}
    >
      <SwitchMark on={on} />
    </button>
  )
}

function ChoiceField({ field, value, id, set }: FieldProps) {
  const short =
    field.choices.length <= 4 && field.choices.every((choice) => choice.label.length <= 18)
  if (!short) {
    return (
      <select
        id={id}
        className="lx-input"
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => set(event.target.value)}
      >
        <option value="" disabled>
          Choose…
        </option>
        {field.choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    )
  }
  return (
    <Segmented
      id={id}
      label={field.title}
      choices={field.choices}
      value={typeof value === 'string' ? value : null}
      pick={set}
    />
  )
}

function ChoicesField({ field, value, id, set }: FieldProps) {
  const picked: readonly string[] = Array.isArray(value) ? (value as readonly string[]) : []
  return (
    <div id={id} className="lx-segmented" role="group" aria-label={field.title}>
      {field.choices.map((choice) => {
        const on = picked.includes(choice.value)
        return (
          <button
            key={choice.value}
            type="button"
            role="checkbox"
            aria-checked={on}
            className="lx-segment"
            title={choice.description ?? undefined}
            onClick={() =>
              set(on ? picked.filter((one) => one !== choice.value) : [...picked, choice.value])
            }
          >
            {choice.label}
          </button>
        )
      })}
    </div>
  )
}

export const FIELDS: { readonly [T in FieldType]: FC<FieldProps> } = {
  string: TextField,
  number: (props) => <NumberField {...props} whole={false} />,
  integer: (props) => <NumberField {...props} whole />,
  boolean: SwitchField,
  choice: ChoiceField,
  choices: ChoicesField,
}

/** The values a form starts with: each field's initial value, when it has one. */
export function initialValues(fields: readonly FormField[]): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {}
  for (const field of fields) if (field.initial !== null) values[field.name] = field.initial
  return values
}

/** The values with one field's changed, or taken out when it has none. */
export function withField(
  values: Readonly<Record<string, FieldValue>>,
  name: string,
  value: FieldValue | undefined,
): Record<string, FieldValue> {
  const { [name]: _was, ...rest } = values
  return value === undefined ? rest : { ...rest, [name]: value }
}

/** Whether every required field has a value, and no number is half typed. */
export function complete(
  fields: readonly FormField[],
  values: Readonly<Record<string, FieldValue>>,
): boolean {
  return fields.every((field) => {
    const value = values[field.name]
    if (Number.isNaN(value)) return false
    if (!field.required) return true
    return value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0)
  })
}
