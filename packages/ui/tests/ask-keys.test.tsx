/**
 * The keys on a question's card do what the card shows: Space on a focused button is that button's
 * own press and never the marked answer, the row lit is the row Return gives, the next question
 * has the keys once the one before is answered, and a number is emptied and typed anew.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Ask, FormField, Intent, Item, SessionView } from '@localix-code/contracts'
import { askId, itemId, sessionId } from '@localix-code/contracts'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { FormAskCard } from '../src/dock/form-ask.tsx'
import { PermissionAskCard } from '../src/dock/permission-ask.tsx'
import { HostProvider } from '../src/host.tsx'
import { HandsAsked } from '../src/spot/hands-asked.tsx'
import { createPageStore } from '../src/page/store.ts'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

const must = <T,>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('missing')
  return value
}
const id = must(askId('a1'))
const tool = must(itemId('t1'))
const place = { who: 'Agent', at: 1, of: 1 }
const files = [
  { path: '/repo/retry.ts', from: null, op: 'modify', added: 1, removed: 0, hunks: [] },
]
const call = {
  kind: 'tool',
  id: tool,
  title: 'Edit',
  tool: 'edit',
  status: 'paused',
  locations: [],
  input: null,
}
const session = {
  id: must(sessionId('s1')),
  cwd: '/repo',
  items: [{ ...call, body: [{ kind: 'diff', files }] } as unknown as Item],
} as unknown as SessionView

/** A host that shows a file's diff, so the card's files are buttons. */
const can = {
  intents: ['diff.open'],
  context: [],
  bindings: {},
  dropHint: null,
  daemon: [],
} as const

let open: { readonly root: Root; readonly box: HTMLElement } | null = null
afterEach(() => {
  act(() => open?.root.unmount())
  open?.box.remove()
  open = null
})

function shown(card: ReactNode) {
  const posted: Intent[] = []
  const { host } = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <AbilitiesProvider value={can}>{card}</AbilitiesProvider>
      </HostProvider>,
    ),
  )
  open = { root, box }
  return {
    box,
    posted,
    answers: () => posted.flatMap((one) => (one.type === 'answer' ? one.answer : [])),
  }
}

/** The key as the browser gives it: to what has the focus, which presses itself if nobody took it. */
function press(key: string): void {
  act(() => {
    const at = must(document.activeElement)
    const event = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    at.dispatchEvent(event as never)
    const own = (key === ' ' || key === 'Enter') && at.tagName === 'BUTTON'
    if (own && !event.defaultPrevented) (at as HTMLElement).click()
  })
}
const focus = (node: Element | null | undefined) => act(() => (must(node) as HTMLElement).focus())

const permission: Extract<Ask, { kind: 'permission' }> = {
  kind: 'permission',
  id,
  title: 'Edit',
  tool,
  options: [
    { id: 'once', name: 'Allow', choice: 'allow_once' },
    { id: 'always', name: 'Always Allow', choice: 'allow_always' },
    { id: 'no', name: 'Deny', choice: 'reject_once' },
  ],
}
const asked = () => shown(<PermissionAskCard ask={permission} session={session} place={place} />)

test('Space on Deny denies, and Space on a file’s row opens its diff', () => {
  const { box, posted, answers } = asked()
  focus(box.querySelector('.lx-ask-file'))
  press(' ')
  expect(posted.map((one) => one.type)).toEqual(['diff.open'])
  focus(box.querySelector('button[aria-label="Deny"]'))
  press(' ')
  expect(answers()).toEqual([{ kind: 'option', option: 'no' }])
})

test('Space with the keys on the card itself still gives the marked answer', () => {
  const { answers } = asked()
  press(' ')
  expect(answers()).toEqual([{ kind: 'option', option: 'once' }])
})

test('the row lit by the arrows is the one Return gives, a row having the focus', () => {
  const { box, answers } = asked()
  focus(box.querySelector('.lx-choice'))
  press('ArrowDown')
  press('ArrowDown')
  expect(box.querySelector('.lx-choice[data-marked]')?.textContent).toContain('Deny')
  press('Enter')
  expect(answers()).toEqual([{ kind: 'option', option: 'no' }])
})

const field = (over: Partial<FormField>): FormField => ({
  name: 'n',
  title: 'N',
  description: null,
  type: 'string',
  required: true,
  secret: false,
  choices: [],
  initial: null,
  ...over,
})
const formed = (...fields: readonly FormField[]) =>
  shown(
    <FormAskCard
      ask={{ kind: 'form', id, message: 'Tell me', fields }}
      session={session}
      place={place}
    />,
  )
const choices = ['x', 'y'].map((value) => ({ value, label: value, description: null }))
const questions = ['a', 'b'].map((name) => field({ name, title: name, type: 'choice', choices }))

test('the next question is answered by the keys once the first was answered by a click', () => {
  const { box, answers } = formed(...questions)
  const first = box.querySelectorAll<HTMLElement>('.lx-choice')[1]
  focus(first)
  act(() => first?.click())
  expect(box.textContent).toContain('2 of 2')
  press('1')
  expect(answers()).toEqual([{ kind: 'form', values: { a: 'y', b: 'x' } }])
})

test('the keys stay on a button that is there in the next question too', () => {
  const { box } = formed(...questions)
  const next = [...box.querySelectorAll('.lx-ask-footer button')].at(-1)
  focus(next)
  press('Enter')
  expect(box.textContent).toContain('2 of 2')
  expect(document.activeElement === next).toBe(true)
})

test('← goes to the question before, → on, and → never sends the last one', () => {
  const { box, answers } = formed(...questions)
  press('ArrowRight')
  expect(box.textContent).toContain('2 of 2')
  press('ArrowRight')
  expect(answers()).toEqual([])
  press('ArrowLeft')
  expect(box.textContent).toContain('1 of 2')
  expect(box.querySelector('[aria-checked="true"]')?.textContent).toContain('x')
})

test('↓ past the last answer, or a letter, goes into an answer of one’s own, and ↑ comes back', () => {
  const [first] = questions
  const { box } = formed(must(first), field({ name: 'own', title: 'Own', required: false }))
  const own = box.querySelector('.lx-choice-own')
  press('ArrowDown')
  expect(document.activeElement === own).toBe(false)
  press('ArrowDown')
  expect(document.activeElement === own).toBe(true)
  press('ArrowUp')
  expect(document.activeElement === own).toBe(false)
  expect(box.querySelector('.lx-choice[data-marked]')?.textContent).toContain('y')
  press('h')
  expect(document.activeElement === own).toBe(true)
})

test('the agent’s hands are let by Return and refused by Escape', () => {
  const said: string[] = []
  const ask = {
    words: 'Send it?',
    yes: 'Send',
    allow: () => said.push('yes'),
    refuse: () => said.push('no'),
  }
  shown(<HandsAsked ask={ask} />)
  press('Enter')
  press('Escape')
  expect(said).toEqual(['yes', 'no'])
})

test('all that the hands are to do is told, every line of it', () => {
  const words = 'Write it?\nType “Dear Anna,\nsee you.\nAda” in Mail'
  const { box } = shown(
    <HandsAsked ask={{ words, yes: 'Type', allow: () => undefined, refuse: () => undefined }} />,
  )
  expect(box.querySelector('.lx-hands-of')?.textContent).toBe(
    'Type “Dear Anna,\nsee you.\nAda” in Mail',
  )
})

test('the agent’s own words have their lines, and what is really done stands apart from them', () => {
  const words = 'Send these?\u2028- Anna\u2028- Boris\nPress “Send” in Mail'
  const { box } = shown(
    <HandsAsked ask={{ words, yes: 'Press', allow: () => undefined, refuse: () => undefined }} />,
  )
  expect(box.querySelector('.lx-hands-said')?.textContent).toBe('Send these?\n- Anna\n- Boris')
  expect(box.querySelector('.lx-hands-of')?.textContent).toBe('Press “Send” in Mail')
})

for (const type of ['integer', 'number'] as const)
  test(`a field of a ${type} is emptied, which holds the form back, and typed anew`, () => {
    const { box, answers } = formed(field({ type, initial: 5 }))
    const input = must(box.querySelector('input'))
    const send = must([...box.querySelectorAll<HTMLButtonElement>('.lx-ask-footer button')].at(-1))
    expect(input.value).toBe('5')
    act(() => typeInto(input, ''))
    expect(input.value).toBe('')
    expect(send.disabled).toBe(true)
    act(() => typeInto(input, '7'))
    act(() => send.click())
    expect(answers()).toEqual([{ kind: 'form', values: { n: 7 } }])
  })

test('an optional number emptied is left out, and a part of one is not sent as a whole', () => {
  const { box, answers } = formed(field({ type: 'integer', required: false, initial: 5 }))
  const input = must(box.querySelector('input'))
  const send = must([...box.querySelectorAll<HTMLButtonElement>('.lx-ask-footer button')].at(-1))
  act(() => typeInto(input, '2.5'))
  expect(send.disabled).toBe(true)
  act(() => typeInto(input, ''))
  act(() => send.click())
  expect(answers()).toEqual([{ kind: 'form', values: {} }])
})

/** The field's text as a browser tells it: a part of a number has no value, only `badInput`. */
function typeNumber(input: HTMLInputElement, value: string, badInput = false): void {
  Object.defineProperty(input, 'validity', { value: { badInput }, configurable: true })
  act(() => typeInto(input, value))
}

test('an optional number half typed holds the form back, and wiped away it does not', () => {
  const { box, answers } = formed(field({ type: 'integer', required: false }))
  const input = must(box.querySelector('input'))
  const send = must([...box.querySelectorAll<HTMLButtonElement>('.lx-ask-footer button')].at(-1))
  expect(send.disabled).toBe(false)
  // `-`, `-5`, Backspace, Backspace: the first and the last leave the value as it was, empty.
  typeNumber(input, '', true)
  expect(send.disabled).toBe(true)
  typeNumber(input, '-5')
  expect(send.disabled).toBe(false)
  typeNumber(input, '', true)
  expect(send.disabled).toBe(true)
  typeNumber(input, '')
  expect(send.disabled).toBe(false)
  act(() => send.click())
  expect(answers()).toEqual([{ kind: 'form', values: {} }])
})
