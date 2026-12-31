/** A thing that is elsewhere, told a part at a time: read, called, written to and gone through as any of the program's own. */
import { expect, test } from 'bun:test'

import { Live, Session } from '../src/index.ts'

/** Runs a program over them, and throws why it ended early. */
const programs = (given: Readonly<Record<string, unknown>>) => async (source: string) => {
  const ports = { now: () => performance.now(), date: Date.now, rest: () => Promise.resolve() }
  const { value, fault } = await new Session(given, ports).run(source)
  if (fault !== null) throw new Error(fault.why)
  return value
}

/** A shelf of books in another program: each step to one is told, and what it holds is asked for. */
function shelf() {
  const books = [
    { title: 'Emma', pages: 474 },
    { title: 'Ulysses', pages: 730 },
  ]
  const asked: string[] = []
  const book = (at: number): Live =>
    new Live({
      told: `books[${at}]`,
      lacks: (name) => `a book has no \`${name}\``,
      part: (name) => {
        const held = books[at]
        if (held === undefined || !Object.hasOwn(held, name)) return undefined
        const key = name as keyof typeof held
        return new Live({
          told: `books[${at}].${name}`,
          lacks: () => 'nothing',
          part: () => undefined,
          call: async () => (asked.push(`${name} of ${at}`), held[key]),
          isValue: true,
        })
      },
      put: async (name, value) => {
        asked.push(`${name} of ${at} = ${String(value)}`)
        Object.assign(books[at] ?? {}, { [name]: value })
      },
    })
  const all = new Live({
    told: 'books',
    lacks: (name) => `books have no \`${name}\``,
    part: (name, isValue) => {
      if (name === 'length') return Promise.resolve(books.length)
      if (/^\d+$/.test(name)) return book(Number(name))
      return isValue ? book(books.findIndex(({ title }) => title === name)) : undefined
    },
    each: async () => books.map((_, at) => book(at)),
  })
  return { all, asked }
}

test('a part is come to by its name, a number or a value, and asked for as it is called', async () => {
  const { all, asked } = shelf()
  const run = programs({ books: all })
  expect(await run("books[1].title() + ', ' + books['Emma'].pages()")).toBe('Ulysses, 474')
  expect(asked).toEqual(['title of 1', 'pages of 0'])
})

test('its length is waited for where it stands', async () => {
  const run = programs({ books: shelf().all })
  expect(await run('let n = 0; while (n < books.length) n += 1; n * books.length')).toBe(4)
})

test('what is put into it is waited for before the next line', async () => {
  const { all, asked } = shelf()
  const run = programs({ books: all })
  expect(await run('books[0].pages = 500; books[0].pages += 1; books[0].pages()')).toBe(501)
  expect(asked.at(-1)).toBe('pages of 0')
})

test('several things are gone through, spread, taken apart and mapped as a list', async () => {
  const run = programs({ books: shelf().all })
  expect(
    await run('const all = []; for (const book of books) all.push(book.title()); all.join()'),
  ).toBe('Emma,Ulysses')
  expect(await run('[...books].length')).toBe(2)
  expect(await run('const [first] = books; first.title()')).toBe('Emma')
  expect(
    await run('books.filter((book) => book.pages() > 500).map((book) => book.title())[0]'),
  ).toBe('Ulysses')
})

test('what it has not is said in its own words, and nothing leads out through it', async () => {
  const run = programs({ books: shelf().all })
  expect(run('books[0].price')).rejects.toThrow('a book has no `price`')
  expect(run('books[0].constructor')).rejects.toThrow('a book has no `constructor`')
  expect(run('books.sold()')).rejects.toThrow('books have no `sold`')
  expect(run('for (const word of books[0]) word')).rejects.toThrow('is no list')
})

test('a value that nobody has called is asked for where something is done with it', async () => {
  const run = programs({ books: shelf().all, given: (one: unknown) => typeof one })
  expect(await run("books[0].title === 'Emma' && books[1].pages > 700")).toBe(true)
  expect(await run("books[0].pages ? `${books[0].title}!` : 'none'")).toBe('Emma!')
  expect(await run('books[0].title.toUpperCase() + books[0].title.length')).toBe('EMMA4')
  expect(
    await run('let n = 0; for (const book of books) if (book.pages > 500) n += book.pages; n'),
  ).toBe(730)
  expect(await run('given(books[0].title)')).toBe('string')
  expect(await run("['Emma'].includes(books[0].title)")).toBe(true)
  expect(await run('given({ of: { title: books[0].title } }.of.title)')).toBe('string')
})
