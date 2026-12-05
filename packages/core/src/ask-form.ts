/**
 * An elicitation's requested schema as form fields: strings (a choice when it lists its values),
 * arrays of listed strings (several choices), numbers, integers and booleans, each by its entry
 * in a registry over the property type. A listed value keeps its title and description. A
 * property of another type is left out and said in the log by the caller.
 */
import type { KnownElicitationPropertySchema } from '@localix-ai/localixd-sdk'
import { isKnownElicitationPropertySchema } from '@localix-ai/localixd-sdk'
import type { FieldChoice, FormField } from '@localix-code/contracts'

import type { Obj } from './wire.ts'
import { bool, child, knownTag, list, num, str, strings } from './wire.ts'

type Base = Pick<FormField, 'name' | 'title' | 'description' | 'required' | 'secret'>

/** Where an agent marks a field secret: ACP has no word for it, so it is said in `_meta`. */
const SECRET = 'ai.localix/secret'

/** The values a property lists: `oneOf`/`anyOf` entries with `const`, else a plain `enum`. */
function choicesOf(property: Obj | null): FieldChoice[] {
  const entries = [...list(property, 'oneOf'), ...list(property, 'anyOf')]
  const named = entries.flatMap((option) => {
    const value = str(option, 'const')
    if (value === null) return []
    return [
      { value, label: str(option, 'title') ?? value, description: str(option, 'description') },
    ]
  })
  if (named.length > 0) return named
  return strings(property, 'enum').map((value) => ({ value, label: value, description: null }))
}

const FIELDS: {
  readonly [K in KnownElicitationPropertySchema['type']]: (
    property: Obj,
    base: Base,
  ) => FormField | null
} = {
  string: (property, base) => {
    const choices = choicesOf(property)
    const type = choices.length > 0 ? 'choice' : 'string'
    return { ...base, type, choices, initial: str(property, 'default') }
  },
  array: (property, base) => {
    const choices = choicesOf(child(property, 'items'))
    if (choices.length === 0) return null
    return { ...base, type: 'choices', choices, initial: strings(property, 'default') }
  },
  number: (property, base) => ({
    ...base,
    type: 'number',
    choices: [],
    initial: num(property, 'default'),
  }),
  integer: (property, base) => ({
    ...base,
    type: 'integer',
    choices: [],
    initial: num(property, 'default'),
  }),
  boolean: (property, base) => ({
    ...base,
    type: 'boolean',
    choices: [],
    initial: bool(property, 'default'),
  }),
}

/** The fields of a form, and the names of properties it could not show. */
export function fieldsOf(schema: Obj | null): { fields: FormField[]; skipped: string[] } {
  const properties = child(schema, 'properties') ?? {}
  const required = new Set(strings(schema, 'required'))
  const fields: FormField[] = []
  const skipped: string[] = []
  for (const [name, raw] of Object.entries(properties)) {
    const property = child(properties, name)
    const type = knownTag(property, isKnownElicitationPropertySchema, (known) => known.type)
    const make = type ? FIELDS[type] : undefined
    const base: Base = {
      name,
      title: str(property, 'title') ?? name,
      description: str(property, 'description'),
      required: required.has(name),
      secret: bool(child(property, '_meta'), SECRET) ?? false,
    }
    const field = property && make && raw !== null ? make(property, base) : null
    if (field) fields.push(field)
    else skipped.push(name)
  }
  return { fields, skipped }
}
