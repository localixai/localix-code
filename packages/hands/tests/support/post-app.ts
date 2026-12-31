/**
 * An app of the test's own that sends: letters, each to somebody, and chats, some with no name. A letter may be written over and a chat move to another place while the person is asked,
 * and it may not tell whom a letter goes to.
 */
import type { Commands } from '../../src/index.ts'
import { isSpec } from '../../src/commands/wire.ts'
import type { Spec, Wire } from '../../src/commands/wire.ts'

const text = (name: string, code: string) => ({ name, code, type: ['text'] })
const WAYS = { 'to recipient': 'trcp', 'cc recipient': 'crcp', 'bcc recipient': 'brcp' } as const
type Way = (typeof WAYS)[keyof typeof WAYS]

const TERMS = {
  kinds: [
    {
      name: 'application',
      code: 'capp',
      fields: [],
      holds: ['outgoing message', 'message', 'chat'],
    },
    {
      name: 'outgoing message',
      code: 'bcke',
      fields: [text('subject', 'subj')],
      holds: Object.keys(WAYS),
    },
    {
      name: 'message',
      code: 'mssg',
      fields: [
        text('subject', 'subj'),
        { name: 'deleted status', code: 'isdl', type: ['boolean'] },
      ],
      holds: [],
    },
    { name: 'chat', code: 'icht', fields: [text('name', 'pnam'), text('id', 'ID  ')], holds: [] },
    ...Object.entries(WAYS).map(([name, code]) => ({
      name,
      code,
      fields: [text('address', 'radd')],
      holds: [],
    })),
  ],
  commands: [
    {
      name: 'send',
      code: 'postsend',
      direct: { type: ['any'] },
      fields: [{ name: 'to', code: 'TO  ', type: ['chat'] }],
    },
    { name: 'set password', code: 'postpset', direct: { type: ['text'] }, fields: [] },
  ],
  choices: [],
}

export type Letter = { readonly id: string; readonly subj: string } & {
  readonly [W in Way]?: readonly string[]
}
interface Chat {
  readonly id: string
  readonly name: string | null
}

const NONE = new Error('error -1728: Can’t get it.')
const isEvery = ({ form, key }: Spec): boolean => form === 'indx' && typeof key === 'object'

/** `letters` and `chats` are what it has now, to be changed by a test; `isShut`: it does not tell whom a letter goes to. */
export function postApp(letters: Letter[], chats: Chat[] = []) {
  const state = { letters, chats, isShut: false }
  const sent: { command: string; direct?: Wire; fields?: Readonly<Record<string, Wire>> }[] = []
  const one = ({ want, form, key }: Spec): Letter | Chat => {
    const among: readonly (Letter | Chat)[] = want === 'icht' ? state.chats : state.letters
    const found = form === 'indx' ? among[Number(key) - 1] : among.find(({ id }) => id === key)
    if (found === undefined) throw NONE
    return found
  }
  const specOf = (want: string, { id }: Letter | Chat): Spec => ({
    want,
    form: 'ID  ',
    key: id,
    from: null,
  })
  function get(spec: Spec): Wire {
    const { want, form, key, from } = spec
    if (form !== 'prop') {
      if (!isEvery(spec)) return specOf(want, one(spec))
      return (want === 'icht' ? state.chats : state.letters).map((each) => specOf(want, each))
    }
    const code = (key as { type: string }).type
    if (!isSpec(from)) return null
    if (code !== 'radd') {
      const of = one(from)
      if (code === 'ID  ') return of.id
      return 'subj' in of ? of.subj : of.name
    }
    if (state.isShut) throw new Error('error -10000: no')
    const all = (one(from.from as Spec) as Letter)[from.want as Way] ?? []
    if (all.length === 0) throw NONE
    return [...all]
  }
  const port: Commands = {
    runs: async () => true,
    terms: async () => ({ id: 'com.test.post', name: 'Post', terms: TERMS }),
    tell: async ({ command, direct, fields }) => {
      if (command === 'coregetd') return isSpec(direct) ? get(direct) : null
      sent.push({
        command,
        ...(direct === undefined ? {} : { direct }),
        ...(fields === undefined ? {} : { fields }),
      })
      return null
    },
  }
  return { port, state, sent }
}
