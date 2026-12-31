/**
 * An app of the test's own that takes commands: notes in folders. It goes by where a thing is said to be as an app does, one step after
 * another from the app itself, and says no by the system's numbers.
 */
import type { Commands } from '../../src/index.ts'
import type { Spec, Wire } from '../../src/commands/wire.ts'
import { isSpec } from '../../src/commands/wire.ts'

interface Item {
  readonly code: string
  readonly of: Item | null
  readonly fields: Record<string, Wire>
}

/** Its words, as the system reads them from an app. */
const TERMS = {
  kinds: [
    {
      name: 'application',
      code: 'capp',
      fields: [
        { name: 'name', code: 'pnam', type: ['text'], fixed: true },
        { name: 'selection', code: 'sele', type: ['note'], list: true, fixed: true },
      ],
      holds: ['folder', 'note'],
    },
    {
      name: 'folder',
      code: 'cfol',
      fields: [{ name: 'name', code: 'pnam', type: ['text'] }],
      holds: ['note'],
    },
    {
      name: 'note',
      code: 'note',
      fields: [
        { name: 'name', code: 'pnam', type: ['text'] },
        { name: 'body', code: 'body', type: ['text'] },
        { name: 'is pinned', code: 'pinn', type: ['boolean'] },
        { name: 'creation date', code: 'ascd', type: ['date'], fixed: true },
        { name: 'colour', code: 'colr', type: ['note colour'] },
        { name: 'container', code: 'cntr', type: ['folder'], fixed: true },
      ],
      holds: [],
    },
  ],
  commands: [
    {
      name: 'send',
      code: 'notesend',
      direct: { type: ['note'] },
      fields: [{ name: 'to', code: 'to  ', type: ['text'] }],
    },
    { name: 'do script', code: 'miscdosc', direct: { type: ['text'] }, fields: [] },
    { name: 'sort', code: 'DATASORT', direct: { type: ['note'] }, fields: [] },
    {
      name: 'export',
      code: 'noteexpt',
      direct: { type: ['note'] },
      fields: [
        { name: 'in', code: 'kfil', type: ['file'] },
        { name: 'as', code: 'fltp', type: ['note format'] },
      ],
    },
  ],
  choices: [
    {
      name: 'note colour',
      code: 'ncol',
      of: [
        { name: 'plain', code: 'cpla' },
        { name: 'light yellow', code: 'cyel' },
      ],
    },
    { name: 'note format', code: 'nfmt', of: [{ name: 'PDF', code: 'pdff' }] },
  ],
}

const NONE = new Error('error -1728: Can’t get it.')

type Fields = Readonly<Record<string, Wire>>

/** Its notes and folders, and the way to each by where it is said to be. */
class Shelf {
  readonly root: Item = { code: 'capp', of: null, fields: { pnam: 'Notes', sele: null } }
  readonly all: Item[] = []

  add(code: string, of: Item, fields: Fields): Item {
    const item = { code, of, fields: { 'ID  ': `x-${this.all.length}`, ...fields } }
    this.all.push(item)
    return item
  }

  specOf = (item: Item): Wire =>
    item === this.root
      ? null
      : { want: item.code, form: 'ID  ', key: item.fields['ID  '] ?? null, from: null }

  /** What stands in a thing: the app has every note as its own too. */
  inside = (of: Item, code: string): Item[] =>
    this.all.filter((item) => item.code === code && (of === this.root || item.of === of))

  find(wire: Wire | undefined): Item | Item[] {
    if (!isSpec(wire)) return this.root
    const { want, form, key, from } = wire
    const of = this.find(from)
    // What is counted in several is one of them.
    const among = Array.isArray(of) ? of : this.inside(of, want)
    if (form === 'test') return among.filter((item) => isSo(item, key))
    if (form === 'rang') {
      const [first, last] = (key as { range: readonly Spec[] }).range.map((end) => Number(end.key))
      return among.slice((first ?? 1) - 1, last)
    }
    if (form === 'indx' && typeof key === 'object') return among
    const one =
      form === 'indx'
        ? among.at(Number(key) < 0 ? Number(key) : Number(key) - 1)
        : among.find(({ fields }) => fields[form === 'name' ? 'pnam' : 'ID  '] === key)
    if (one === undefined) throw NONE
    return one
  }

  get = (wire: Wire | undefined): Wire => {
    if (!isSpec(wire) || wire.form !== 'prop') {
      const found = this.find(wire)
      return Array.isArray(found) ? found.map(this.specOf) : this.specOf(found)
    }
    // It knows a folder's name only of a folder it has told of.
    if (isSpec(wire.from) && wire.from.form === 'prop') throw NONE
    const code = codeIn(wire.key)
    const of = this.find(wire.from)
    if (!Array.isArray(of)) return this.field(of, code)
    // Of none it says that there is no such thing, and of one alone it tells the word itself, as some apps do.
    if (of.length === 0) throw NONE
    const all = of.map((item) => this.field(item, code))
    return isSpec(wire.from) && wire.from.form === 'test' && all.length === 1
      ? (all[0] ?? null)
      : all
  }

  private field(item: Item, code: string): Wire {
    if (code === 'cntr') return item.of === null ? null : this.specOf(item.of)
    const value = item.fields[code]
    if (value === undefined) throw NONE
    return value
  }

  set(wire: Wire | undefined, data: Wire): null {
    const { from, key } = wire as Spec
    for (const item of [this.find(from)].flat()) item.fields[codeIn(key)] = data
    return null
  }

  make({ kocl, insh, prdt }: Fields): Wire {
    const at = insh as { of?: Spec } | Spec | undefined
    const within = at === undefined ? null : isSpec(at) ? at : (at.of?.from ?? null)
    const fields = (prdt as { record?: Fields } | undefined)?.record ?? {}
    return this.specOf(this.add(codeIn(kocl), this.find(within) as Item, { ...fields }))
  }

  remove(wire: Wire | undefined): null {
    for (const item of [this.find(wire)].flat()) this.all.splice(this.all.indexOf(item), 1)
    return null
  }
}

const codeIn = (wire: Wire | undefined): string => (wire as { type: string }).type

/** Whether a note is what a test picks by. */
function isSo(item: Item, test: Wire): boolean {
  const { how, tests, test: sign, of } = test as Fields
  if (Array.isArray(tests)) {
    const each = tests.map((one: Wire) => isSo(item, one))
    return how === 'NOT ' ? !each[0] : how === 'OR  ' ? each.some(Boolean) : each.every(Boolean)
  }
  const [left, right = null] = of as readonly Wire[]
  const value = item.fields[codeIn((left as Spec).key)] ?? null
  if (sign === 'cont') return JSON.stringify(value).includes(JSON.stringify(right).slice(1, -1))
  return JSON.stringify(value) === JSON.stringify(right)
}

function filled(): Shelf {
  const shelf = new Shelf()
  const [work, home] = ['Work', 'Home'].map((pnam) => shelf.add('cfol', shelf.root, { pnam }))
  const add = (of: Item | undefined, fields: Fields) => shelf.add('note', of ?? shelf.root, fields)
  add(work, {
    pnam: 'Plan',
    body: 'one',
    pinn: true,
    ascd: { date: 1000 },
    colr: { choice: 'cpla' },
  })
  add(home, {
    pnam: 'Groceries',
    body: 'milk',
    pinn: false,
    ascd: { date: 2000 },
    colr: { choice: 'cyel' },
  })
  add(home, {
    pnam: 'Trip',
    body: 'hotel',
    pinn: false,
    ascd: { date: 3000 },
    colr: { choice: 'cpla' },
  })
  return shelf
}

/** The app, and every command it was told. `asks`: the system is to ask the person before the first. `tells`: it tells its words only as it runs, for which it asks too, and
 *  the person says yes, or no. */
export function notesApp({
  asks = false,
  asked = async () => undefined,
  tells,
  chosen = [],
}: {
  readonly asks?: boolean
  /** The system's question stands before the person until this is over. */
  readonly asked?: () => Promise<void>
  readonly tells?: 'yes' | 'no'
  readonly chosen?: readonly string[]
} = {}) {
  const shelf = filled()
  const picked = shelf.all.filter(({ fields }) => chosen.some((name) => name === fields['pnam']))
  const [one] = picked
  // Of one alone it answers with no list, as some apps do.
  if (one !== undefined)
    shelf.root.fields['sele'] = picked.length === 1 ? shelf.specOf(one) : picked.map(shelf.specOf)
  const told: { command: string; direct?: Wire; fields?: Fields }[] = []
  const does: Readonly<Record<string, (direct: Wire | undefined, fields: Fields) => Wire>> = {
    coregetd: shelf.get,
    corecnte: (direct, { kocl }) => shelf.inside(shelf.find(direct) as Item, codeIn(kocl)).length,
    coredoex: (direct) => shelf.get(direct) !== undefined,
    coresetd: (direct, { data = null }) => shelf.set(direct, data),
    corecrel: (_direct, fields) => shelf.make(fields),
    coredelo: (direct) => shelf.remove(direct),
    notesend: () => null,
    noteexpt: () => null,
  }
  let isAllowed = !asks
  const counts = { terms: 0, asks: 0 }
  const port: Commands = {
    runs: async () => told.length > 0,
    terms: async (app, mayAsk) => {
      counts.terms += 1
      if (tells !== undefined && mayAsk !== true) throw new Error('asks')
      if (tells === 'no') throw new Error('denied')
      if (app.toLowerCase() !== 'notes')
        throw new Error(`there is no app called "${app}" on this Mac`)
      return { id: 'com.test.notes', name: 'Notes', terms: TERMS }
    },
    tell: async ({ command, direct, fields = {}, asks: mayAsk }) => {
      if (mayAsk === true) {
        counts.asks += 1
        await asked()
        isAllowed = true
        return null
      }
      if (!isAllowed) throw new Error('asks')
      told.push({ command, ...(direct === undefined ? {} : { direct }), fields })
      const work = does[command]
      if (work === undefined) throw new Error('error -1708')
      return work(direct, fields)
    },
  }
  const notes = () => shelf.all.filter(({ code }) => code === 'note').map(({ fields }) => fields)
  return { port, told, counts, notes }
}
