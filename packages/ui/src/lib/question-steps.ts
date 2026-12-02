/**
 * A form read as a set of questions, one a step: a field of choices (one or several) starts a
 * step, and an optional text field right after it is that question's own answer, typed instead
 * of or beside a choice. A form with any other field is not a set of questions (null), and is
 * drawn whole. What a step holds, and the values a form sends (empty answers left out). Pure.
 */
import type { FieldType, FieldValue, FormField } from '@localix-code/contracts'

export interface QuestionStep {
  readonly field: FormField
  /** Several choices may be picked. */
  readonly many: boolean
  /** The text field for an answer of the person's own, when the form gives one. */
  readonly own: FormField | null
}

/** What each field type is to a set of questions. */
const ROLE: { readonly [T in FieldType]: 'one' | 'many' | 'own' | null } = {
  choice: 'one',
  choices: 'many',
  string: 'own',
  number: null,
  integer: null,
  boolean: null,
}

export function questionSteps(fields: readonly FormField[]): QuestionStep[] | null {
  const steps: QuestionStep[] = []
  for (const field of fields) {
    const role = ROLE[field.type]
    const last = steps.at(-1)
    if (role === 'own' && last && last.own === null && !field.required) {
      steps[steps.length - 1] = { ...last, own: field }
    } else if ((role === 'one' || role === 'many') && field.choices.length > 0) {
      steps.push({ field, many: role === 'many', own: null })
    } else {
      return null
    }
  }
  return steps.length > 0 ? steps : null
}

/** What a step's field holds now: the picked values, as a list either way. */
export function pickedOf(values: Readonly<Record<string, FieldValue>>, name: string): string[] {
  const value = values[name]
  if (typeof value === 'string') return value ? [value] : []
  return Array.isArray(value) ? [...(value as readonly string[])] : []
}

/** Whether a step has an answer: a pick, or words of the person's own. */
export function answered(step: QuestionStep, values: Readonly<Record<string, FieldValue>>) {
  const own = step.own ? values[step.own.name] : undefined
  return (
    pickedOf(values, step.field.name).length > 0 || (typeof own === 'string' && own.trim() !== '')
  )
}

/** The values to send: empty text and empty lists left out. */
export function sendable(values: Readonly<Record<string, FieldValue>>): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {}
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string' && value.trim() === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    out[name] = typeof value === 'string' ? value.trim() : value
  }
  return out
}
