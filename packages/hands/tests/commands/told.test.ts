/** What an app answers with, as a program has it: what is nobody's to read is left out, whichever way the app has put it, and a page of Localix Code's is not read by way of its browser. */
import { expect, test } from 'bun:test'

import type { App } from '../../src/commands/app.ts'
import { Terms } from '../../src/commands/terms.ts'
import { valueOf } from '../../src/commands/told.ts'
import type { Wire } from '../../src/commands/wire.ts'
import { isSpec } from '../../src/commands/wire.ts'
import type { Commands } from '../../src/index.ts'
import { programsOver } from '../support/chat-app.ts'

const text = (name: string, code: string) => ({ name, code, type: ['text'] })

test('a secret in a record is left out, by its code and by its own name', () => {
  const kinds = [
    { name: 'account', code: 'acct', fields: [text('name', 'pnam'), text('password', 'ppas')] },
  ]
  const app = { name: 'Post', terms: new Terms({ kinds }) } as unknown as App
  const of = (wire: Wire) =>
    valueOf(app, wire, () => {
      throw new Error('no thing')
    })
  expect(of({ record: { pnam: 'Home', ppas: 'x' } })).toEqual({ name: 'Home' })
  expect(of({ named: { pnam: 'Home', ppas: 'x', 'pass phrase': 'y', colour: 'red' } })).toEqual({
    name: 'Home',
    colour: 'red',
  })
  expect(of({ named: { password: 'x', inside: { named: { secret: 'y', way: 'z' } } } })).toEqual({
    inside: { way: 'z' },
  })
})

test('the words of a page are asked for after its address, and of Localix Code’s own not at all', async () => {
  const pages = ['https://example.com/a', 'https://code.localix.ai/chats']
  const told: string[] = []
  const commands: Commands = {
    runs: async () => true,
    terms: async () => ({
      id: 'com.test.browser',
      name: 'Browser',
      terms: {
        kinds: [
          { name: 'application', code: 'capp', fields: [], holds: ['document'] },
          {
            name: 'document',
            code: 'docu',
            fields: [text('text', 'ctxt'), text('URL', 'pURL'), text('name', 'pnam')],
          },
        ],
      },
    }),
    tell: async ({ direct }) => {
      if (!isSpec(direct) || !isSpec(direct.from)) return null
      const code = (direct.key as { type: string }).type
      told.push(code)
      const all = pages.map((page) => (code === 'pURL' ? page : `the words of ${page}`))
      return typeof direct.from.key === 'number' ? (all[direct.from.key - 1] ?? null) : all
    },
  }
  const { run } = programsOver({}, { commands })
  const of = (program: string) => run(`const { documents } = Application('Browser'); ${program}`)
  expect((await of('documents[0].text()')).report).toBe('the words of https://example.com/a')
  for (const line of ['documents[1].text()', 'documents.text()']) {
    told.length = 0
    expect([line, (await of(line)).missed, told]).toEqual([line, true, ['pURL']])
  }
  expect((await of('documents.name()')).missed).toBe(false)
})
