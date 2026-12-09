/**
 * One field of a form the agent asks the person to fill, drawn by its type through a registry
 * (LS-TYPE-3): a text field, a number field, a switch, a set of choices (a row of buttons when
 * few and short, a select otherwise), or boxes to tick for several choices.
 */
import type { FieldType, FieldValue, FormField } from '@localix-code/contracts'
import type { FC } from 'react'
import { SwitchMark } from '../controls/switch.tsx'

export interface FieldProps {
  readonly field: FormField
  readonly value: FieldValue | undefined
  readonly id: string
  readonly set: (value: FieldValue) => void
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

function NumberField({ field, value, id, set, whole }: FieldProps & { readonly whole: boolean }) {
  return (
    <input
      id={id}
      className="lx-input"
      type="number"
      step={whole ? 1 : 'any'}
      required={field.required}
      value={typeof value === 'number' ? value : ''}
      onChange={(event) => {
        const parsed = whole ? Number.parseInt(event.target.value, 10) : Number(event.target.value)
        if (!Number.isNaN(parsed)) set(parsed)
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
    <div id={id} className="lx-segmented" role="radiogroup" aria-label={field.title}>
      {field.choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          aria-checked={value === choice.value}
          className="lx-segment"
          onClick={() => set(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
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

/** Whether every required field has a value. */
export function complete(
  fields: readonly FormField[],
  values: Readonly<Record<string, FieldValue>>,
): boolean {
  return fields.every((field) => {
    const value = values[field.name]
    if (!field.required) return true
    return value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0)
  })
}
