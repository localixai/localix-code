/** An app's own words for what it has and does, told in as few as say it: a program that does not know them asks. */
import type { Thing } from './app.ts'
import type { Field, Kind, Terms } from './terms.ts'

const typeOf = ({ type, list }: Field, terms: Terms): string => {
  const choices = terms.choicesOf(type)
  const said = choices.length > 0 ? choices.join(' | ') : type.join(' or ')
  return list ? `list of ${said}` : said
}

const fieldsOf = (fields: Iterable<Field>, terms: Terms): string =>
  [...fields]
    .map((field) => `${field.name}: ${typeOf(field, terms)}${field.fixed ? ' (read)' : ''}`)
    .join(', ')

function kindIn(terms: Terms, kind: Kind): string {
  const holds = kind.holds.map((one) => terms.kind(one)?.plural ?? one)
  return [
    `${kind.said}${kind.inherits === null || kind.inherits === kind.said ? '' : ` (a ${kind.inherits} too)`}`,
    `  ${fieldsOf(kind.fields.values(), terms)}`,
    ...(holds.length === 0 ? [] : [`  holds: ${holds.join(', ')}`]),
  ].join('\n')
}

const verbsIn = (terms: Terms): string =>
  [...terms.verbs.values()]
    .map(({ name, fields, direct }) => {
      const beside = [...fields.values()].map((field) => field.name).join(', ')
      const of = direct === null ? '' : direct.type.join(' or ')
      return `${name}(${[of, beside === '' ? '' : `{ ${beside} }`].filter(Boolean).join(', ')})`
    })
    .join(', ')

/** What there is to know of a kind by its name, of a command, or of all the app has. */
export function helpOf({ app, kind }: Thing, about: unknown): string {
  const { terms } = app
  if (about !== undefined) {
    if (typeof about !== 'string')
      throw new Error("`help` is told a kind or a command: help('note')")
    const named = terms.kind(about)
    const verb = terms.verb(about)
    const said = [
      ...(named === null ? [] : [kindIn(terms, named)]),
      ...(verb === null ? [] : [`${verb.name}({ ${fieldsOf(verb.fields.values(), terms)} })`]),
    ]
    return said.length > 0 ? said.join('\n') : `${app.name} has nothing called “${about}”`
  }
  const own = kind === null ? '' : kindIn(terms, kind)
  if (kind !== null && kind !== terms.kind('application')) return own
  const kinds = [...terms.kinds.values()].map(({ said }) => said).join(', ')
  return [
    own,
    `kinds: ${kinds}`,
    `commands: ${verbsIn(terms)}`,
    'help(kind or command) tells more of one',
  ].join('\n')
}
