/**
 * The words an app takes commands in, looked up as a program writes them: `toRecipients` for what the app calls “to recipient”. An app may leave out what
 * it has, so a word that the kind of a thing does not have is looked for in all of them, and the app has the last say.
 */
import { near } from '@localix-code/program'

import { COMMON } from './wire.ts'

export interface Field {
  /** As a program writes it, and as the app does. */
  readonly name: string
  readonly said: string
  readonly code: string
  readonly type: readonly string[]
  readonly list: boolean
  /** It is only read. */
  readonly fixed: boolean
  readonly optional: boolean
}

export interface Kind {
  /** As the app calls it, and as a program calls all there are. */
  readonly said: string
  readonly plural: string
  readonly code: string
  readonly inherits: string | null
  readonly fields: ReadonlyMap<string, Field>
  /** The kinds of things that stand in it, as the app calls them. */
  readonly holds: readonly string[]
}

export interface Verb {
  readonly name: string
  readonly said: string
  readonly code: string
  readonly direct: Field | null
  readonly fields: ReadonlyMap<string, Field>
}

type Raw = Readonly<Record<string, unknown>>

const isRaw = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const words = (value: unknown): string => (typeof value === 'string' ? value : '')
const each = (value: unknown): readonly Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const all = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === 'string') : []

/** A word whatever its case and what stands between its parts. */
export const keyOf = (word: string): string => word.replaceAll(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/** `to recipient` as a program writes it. */
export const camel = (said: string): string =>
  said
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((part, at) =>
      at === 0
        ? /^\p{Lu}{2,}$/u.test(part)
          ? part
          : (part[0] ?? '').toLowerCase() + part.slice(1)
        : (part[0] ?? '').toUpperCase() + part.slice(1),
    )
    .join('')

const fieldOf = (raw: Raw): Field => ({
  name: camel(words(raw['name'])),
  said: words(raw['name']),
  code: words(raw['code']),
  type: all(raw['type']),
  list: raw['list'] === true,
  fixed: raw['fixed'] === true,
  optional: raw['optional'] === true,
})

const byKey = (fields: readonly Field[]): ReadonlyMap<string, Field> =>
  new Map(fields.map((field) => [keyOf(field.name), field]))

/** Those that every app has, though not every one says so. */
const EVERY: readonly Field[] = Object.entries(COMMON).map(([name, code]) => ({
  name,
  said: name,
  code,
  type: ['any'],
  list: false,
  fixed: name !== 'name' && name !== 'contents',
  optional: false,
}))

export class Terms {
  readonly kinds: ReadonlyMap<string, Kind>
  readonly verbs: ReadonlyMap<string, Verb>
  private readonly choices: ReadonlyMap<
    string,
    readonly { readonly said: string; readonly code: string }[]
  >

  /** `raw`: as the system read them from the app. */
  constructor(raw: unknown) {
    const { kinds, commands, choices } = isRaw(raw) ? raw : {}
    this.kinds = kindsOf(each(kinds))
    this.verbs = new Map(
      each(commands).map((one) => [
        keyOf(words(one['name'])),
        {
          name: camel(words(one['name'])),
          said: words(one['name']),
          code: words(one['code']),
          direct: isRaw(one['direct']) ? fieldOf(one['direct']) : null,
          fields: byKey(each(one['fields']).map(fieldOf)),
        },
      ]),
    )
    this.choices = new Map(
      each(choices).map((one) => [
        keyOf(words(one['name'])),
        each(one['of']).map((word) => ({ said: words(word['name']), code: words(word['code']) })),
      ]),
    )
  }

  /** The kind of that name, one or several of it (`note`, `Note`, `notes`). */
  kind(name: string): Kind | null {
    const key = keyOf(name)
    return (
      this.kinds.get(key) ??
      [...this.kinds.values()].find(({ plural }) => keyOf(plural) === key) ??
      null
    )
  }

  kindOf(code: string): Kind | null {
    if (code === '') return null
    return [...this.kinds.values()].find((kind) => kind.code === code) ?? null
  }

  /** The kind and those it is one of, the nearest first. */
  private line(kind: Kind): readonly Kind[] {
    const line: Kind[] = []
    for (let one: Kind | null = kind; one !== null && !line.includes(one);)
      one =
        (line.push(one),
        one.inherits === null ? null : (this.kinds.get(keyOf(one.inherits)) ?? null))
    return line
  }

  /** What a thing of that kind is told by; of no kind that is known, of any. */
  field(kind: Kind | null, name: string): Field | null {
    const key = keyOf(name)
    const own = kind === null ? [] : this.line(kind)
    for (const one of [...own, ...this.kinds.values()]) {
      const field = one.fields.get(key)
      if (field !== undefined) return field
    }
    return EVERY.find((field) => keyOf(field.name) === key) ?? null
  }

  /** The kind of the things that stand in one of `kind` by that name, one or all of them. */
  inside(kind: Kind | null, name: string): Kind | null {
    const found = this.kind(name)
    // Something may be added to a kind that is nowhere told of itself.
    if (found === null || found.code === '') return null
    if (kind === null) return found
    const held = this.line(kind).flatMap(({ holds }) => holds.map(keyOf))
    if (held.includes(keyOf(found.said))) return found
    // It is so called in full, and not only one of them.
    return keyOf(found.plural) === keyOf(name) ? found : null
  }

  verb(name: string): Verb | null {
    return this.verbs.get(keyOf(name)) ?? null
  }

  /** The code of a word out of those a type has to choose from; null, it has none so called. */
  choice(types: readonly string[], word: string): string | null {
    for (const type of types) {
      const found = this.choices.get(keyOf(type))?.find(({ said }) => keyOf(said) === keyOf(word))
      if (found !== undefined) return found.code
    }
    return null
  }

  /** What there is to choose from, where any of the types is of that sort. */
  choicesOf(types: readonly string[]): readonly string[] {
    return types.flatMap((type) => this.choices.get(keyOf(type))?.map(({ said }) => said) ?? [])
  }

  wordOf(code: string): string {
    for (const among of this.choices.values()) {
      const found = among.find((one) => one.code === code)
      if (found !== undefined) return found.said
    }
    return code
  }

  /** The name of a field by its code, of that kind first. */
  nameOf(kind: Kind | null, code: string): string {
    const own = kind === null ? [] : this.line(kind)
    for (const { fields } of [...own, ...this.kinds.values()])
      for (const field of fields.values()) if (field.code === code) return field.name
    return EVERY.find((field) => field.code === code)?.name ?? code
  }

  /** Every name there is to go on by from a thing of that kind. */
  namesOf(kind: Kind | null): readonly string[] {
    if (kind === null) return []
    const line = this.line(kind)
    return [
      ...line.flatMap(({ fields }) => [...fields.values()].map(({ name }) => name)),
      ...line.flatMap(({ holds }) => holds.map((one) => this.kind(one)?.plural ?? camel(one))),
    ]
  }

  /** Why a thing of that kind has nothing by a name. */
  lacks(kind: Kind | null, name: string): string {
    const names = [...new Set(this.namesOf(kind))]
    const what = kind === null ? 'it' : `${/^[aeiou]/i.test(kind.said) ? 'an' : 'a'} ${kind.said}`
    // It may be called by what it is: a note's folder is its container.
    const own = kind === null ? [] : this.line(kind).flatMap(({ fields }) => [...fields.values()])
    const such = own.find(({ type }) => type.some((one) => keyOf(one) === keyOf(name)))
    if (such !== undefined) return `${what} has no \`${name}\`: \`${such.name}\` is its ${name}`
    const instead = near(name, [...names, ...[...this.verbs.values()].map((verb) => verb.name)])
    if (instead !== null) return `${what} has no \`${name}\`: \`${instead}\` is meant`
    return `${what} has no \`${name}\`; it has: ${names.join(', ')}`
  }
}

/** The kinds by their names; what is told of one several times is put together. */
function kindsOf(raws: readonly Raw[]): ReadonlyMap<string, Kind> {
  const kinds = new Map<string, Kind>()
  for (const raw of raws) {
    const said = words(raw['name'])
    const was = kinds.get(keyOf(said))
    const plural = words(raw['plural'])
    kinds.set(keyOf(said), {
      said,
      plural: was?.plural ?? camel(plural === '' ? `${said}s` : plural),
      code: was?.code ?? words(raw['code']),
      inherits: was?.inherits ?? (words(raw['inherits']) || null),
      fields: new Map([...(was?.fields ?? []), ...byKey(each(raw['fields']).map(fieldOf))]),
      holds: [...(was?.holds ?? []), ...all(raw['holds'])],
    })
  }
  return kinds
}
