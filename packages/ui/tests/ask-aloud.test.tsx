/**
 * Each kind of question is answered aloud as it is by hand: the words said to the real card come out
 * as the same answer, and what is no answer to it answers nothing.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { Answer, Ask, FormField, Intent, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { Asks } from '../src/dock/asks.tsx'
import { HostProvider, type UiHost } from '../src/host.tsx'
import { MEANT_AFTER } from '../src/lib/meant.ts'
import { SlotsProvider } from '../src/slots.tsx'
import type { VoiceAsks } from '../src/voice/voice-answer.ts'
import { VoiceAnswerProvider } from '../src/voice/voice-answer.ts'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})
afterAll(() => page.close())

const id = sessionId('s1')

/** The card of that question; what is said to it, and the answers it gave. */
async function asked(ask: object, inTab = false) {
  const answers: Answer[] = []
  const host = {
    post: (intent: Intent) => {
      if (intent.type === 'answer') answers.push(intent.answer)
    },
    listen: () => () => undefined,
  } as unknown as UiHost
  let now: VoiceAsks | null = null
  const session = { id, cwd: '/w', items: [], subagents: [], harness: null, asks: [ask as Ask] }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <SlotsProvider value={inTab ? { browserAlerts: true } : {}}>
          <VoiceAnswerProvider value={(asks) => void (now = asks)}>
            <Asks session={session as unknown as SessionView} />
          </VoiceAnswerProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return {
    answers,
    lit: () => document.querySelector('.lx-choice[data-marked] .lx-choice-label')?.textContent,
    leans: (text: string) => act(async () => now?.leans?.(text)),
    stands: () => now,
    hint: () => now?.hints[0],
    expects: () => now?.expects,
    says: async (text: string) => {
      let heard: string | undefined
      await act(async () => {
        heard = now?.hears(text)
      })
      return heard
    },
  }
}

const option = (name: string, choice: string) => ({ id: name, name, choice })
const RUN = {
  kind: 'permission',
  id: 'a1',
  title: 'Run ls?',
  tool: null,
  options: [
    option('Yes', 'allow_once'),
    option('Yes, for this project', 'allow_always'),
    option('No', 'reject_once'),
  ],
}

test('a permission takes a yes for once, a yes for good, a no, and a number', async () => {
  for (const [said, picked] of [
    ['Yep', 'Yes'],
    ['always allow', 'Yes, for this project'],
    ['Yes, for this project.', 'Yes, for this project'],
    ['Nope.', 'No'],
    ['the third one', 'No'],
  ] as const) {
    const card = await asked(RUN)
    expect(card.hint()).toBe('Say “yes”, “no” or “always”')
    expect([said, await card.says(said), card.answers]).toEqual([
      said,
      'answer',
      [{ kind: 'option', option: picked }],
    ])
    await act(async () => root?.unmount())
  }
  const card = await asked(RUN)
  expect([await card.says('yes but look first'), card.answers]).toEqual(['none', []])
})

test('leave is never read out of a part of an answer', async () => {
  const options = [
    option('Yes, proceed', 'allow_once'),
    option("Yes, and don't ask again for git commands in this folder", 'allow_always'),
    option('No, and tell the agent what to do differently', 'reject_once'),
  ]
  const card = await asked({ ...RUN, options })
  for (const said of [
    'ask again',
    'again',
    'ask',
    'git',
    'this folder',
    'proceed',
    'what',
    'not always',
  ])
    expect([said, await card.says(said), card.answers]).toEqual([said, 'none', []])
  await card.leans('ask again')
  expect(card.lit()).toBe('Yes, proceed')
  expect([await card.says('Two.'), card.answers.length]).toEqual(['answer', 1])
})

test('the answer that is being said is lit before it is given', async () => {
  const card = await asked(RUN)
  expect(card.lit()).toBe('Yes')
  await card.leans('no')
  expect(card.lit()).toBe('No')
  await card.leans('no what is')
  expect([card.lit(), card.answers]).toEqual(['No', []])
})

test('without a yes for good, "always" answers nothing', async () => {
  const card = await asked({ ...RUN, options: [RUN.options[0], RUN.options[2]] })
  expect([card.hint(), await card.says('always')]).toEqual(['Say “yes” or “no”', 'none'])
})

const field = (name: string, type: string, more: Partial<FormField> = {}) => ({
  name,
  title: name,
  description: null,
  type,
  required: false,
  secret: false,
  choices: [],
  initial: null,
  ...more,
})
const choices = (...labels: readonly string[]) =>
  labels.map((label) => ({ value: label.toLowerCase(), label, description: null }))
const form = (...fields: readonly object[]) => ({
  kind: 'form',
  id: 'a2',
  message: 'Which?',
  fields,
})

test('questions are answered one after another, with a way back, and any other words are the person’s own', async () => {
  const card = await asked(
    form(
      field('store', 'choice', { choices: choices('Postgres', 'SQLite') }),
      field('store_own', 'string'),
      field('parts', 'choices', { choices: choices('Api', 'Site', 'Docs') }),
    ),
  )
  expect(card.hint()).toBe('Say an answer or its number')
  expect(await card.says('the second one')).toBe('more')
  expect(card.hint()).toBe('Say the answers, then “send”')
  expect(await card.says('back')).toBe('more')
  expect(await card.says('Redis on the old box.')).toBe('more')
  expect(await card.says('send')).toBe('none')
  expect(await card.says('api and docs')).toBe('more')
  expect(await card.says('everything else')).toBe('none')
  expect(await card.says('done')).toBe('answer')
  expect(card.answers).toEqual([
    {
      kind: 'form',
      values: { store_own: 'Redis on the old box', parts: ['api', 'docs'] },
    },
  ])
})

test('the voice is told the answers of the question that stands, each in its turn', async () => {
  const run = await asked(RUN)
  expect(run.expects()).toEqual(expect.arrayContaining(['yes', 'no', 'always', 'two']))
  await act(async () => root?.unmount())
  const card = await asked(
    form(
      field('store', 'choice', { choices: choices('Postgres', 'SQLite') }),
      field('host', 'choice', { choices: choices('Mac', 'Server') }),
    ),
  )
  expect(card.expects()).toEqual(expect.arrayContaining(['Postgres', 'SQLite', 'skip']))
  await card.says('SQLite')
  expect(card.expects()).toEqual(expect.arrayContaining(['Mac', 'Server']))
  expect(card.expects()).not.toContain('Postgres')
})

test('what was asked before takes no answer once the next one stands', async () => {
  const same = choices('Yes', 'No')
  const card = await asked(
    form(field('first', 'choice', { choices: same }), field('second', 'choice', { choices: same })),
  )
  const before = card.stands()
  expect(await card.says('yes')).toBe('more')
  expect(card.stands()?.step).not.toBe(before?.step)
  expect(before?.hears('no')).toBe('none')
  expect(card.answers).toEqual([])
})

test('one question is skipped by a word', async () => {
  const card = await asked(form(field('store', 'choice', { choices: choices('A', 'B') })))
  expect([await card.says('skip'), card.answers]).toEqual(['answer', [{ kind: 'decline' }]])
})

test('a form is filled value by value, what it needs first', async () => {
  const card = await asked(
    form(
      field('Note', 'string'),
      field('Port', 'integer', { required: true }),
      field('Public', 'boolean', { required: true }),
    ),
  )
  expect(card.hint()).toBe('Say a value for “Port”')
  expect([await card.says('many'), await card.says('8080')]).toEqual(['none', 'more'])
  expect([await card.says('send'), await card.says('no')]).toEqual(['none', 'more'])
  expect(card.hint()).toBe('Say a value for “Note”')
  expect(await card.says('Port nine')).toBe('more')
  expect(await card.says('send')).toBe('answer')
  expect(card.answers).toEqual([{ kind: 'form', values: { Port: 9, Public: false } }])
})

test('a secret is typed and never said', async () => {
  const card = await asked(form(field('Key', 'string', { required: true, secret: true })))
  expect([card.hint(), await card.says('abc')]).toEqual(['Type the rest', 'none'])
})

test('a page opens for a yes, but in a browser for a press alone', async () => {
  const link = { kind: 'link', id: 'a3', message: 'Sign in', url: 'https://example.com/' }
  // No page is opened here: what is looked at is the answer.
  page.document.addEventListener('click', (event) => event.preventDefault())
  const app = await asked(link)
  // A press in its first moment was meant for something else; nobody says a word so fast.
  await Bun.sleep(MEANT_AFTER)
  expect([await app.says('yes'), app.answers]).toEqual(['answer', [{ kind: 'accept' }]])
  await act(async () => root?.unmount())
  const tab = await asked(link, true)
  expect([tab.hint(), await tab.says('yes'), await tab.says('no'), tab.answers]).toEqual([
    'Press Open, or say “no”',
    'none',
    'answer',
    [{ kind: 'decline' }],
  ])
})
