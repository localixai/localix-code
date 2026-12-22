/**
 * What a system notice lets the person answer without opening the window, and what comes of it:
 * an ask whose whole words fit offers Allow and Deny, a longer one Deny alone; an answer goes to
 * the very question it was read from, whatever its number is by now, and to no other; a reply is
 * sent to its chat, opened first when it is not, and kept as the chat's draft when it cannot be.
 */
import { expect, test } from 'bun:test'

import type { Ask, Intent, SessionView, ToolItem, ViewState } from '@localix-code/contracts'
import { askId, itemId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { EMPTY_DRAFT } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { answerNotice, askOffer } from '../src/workspace/notice-answers.ts'

const must = <T>(value: T | null): T => {
  if (value === null) throw new Error('fixture id rejected')
  return value
}
const S1 = must(sessionId('s1'))

const call = (command: string): ToolItem =>
  ({
    kind: 'tool',
    id: must(itemId('t1')),
    tool: 'execute',
    title: command,
    status: 'pending',
    input: null,
    body: [{ kind: 'terminal', command, output: '' }],
    locations: [],
  }) as unknown as ToolItem

const permission = (id: string, choices = ['allow_once', 'allow_always', 'reject_once']): Ask =>
  ({
    kind: 'permission',
    id: must(askId(id)),
    title: 'Run command',
    tool: must(itemId('t1')),
    options: choices.map((choice) => ({ id: `o-${choice}`, name: choice, choice })),
  }) as Ask

const chat = (asks: readonly Ask[], command = 'bun test', open = 'live'): SessionView =>
  ({
    id: S1,
    cwd: '/w/shop',
    title: 'Fix the cart',
    open,
    turn: { state: asks.length > 0 ? 'waiting' : 'idle', since: 1, stopReason: null },
    items: [call(command)],
    asks,
    queue: [],
  }) as unknown as SessionView

const viewWith = (session: SessionView | null, phase = 'ready'): ViewState =>
  ({
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase },
    open: session === null ? {} : { [S1]: session },
  }) as ViewState

/** A page whose chat the test sets, and what it posts. */
function pageWith(first: ViewState) {
  const posted: Intent[] = []
  const real = createPageStore({
    post: (intent) => posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  let view = first
  const listeners = new Set<() => void>()
  const store: PageStore = {
    ...real,
    snapshot: () => ({ ...real.snapshot(), view }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  let ends: (() => void) | null = null
  const later = (run: () => void) => {
    ends = run
    return () => {
      ends = null
    }
  }
  return {
    store,
    posted,
    later,
    listening: () => listeners.size,
    late: () => ends?.(),
    set: (next: ViewState) => {
      view = next
      for (const listener of listeners) listener()
    },
  }
}

const offer = (command?: string) => must(askOffer(viewWith(chat([permission('7')], command)), S1))

test('an ask says the whole of what it would do, and offers Allow and Deny', () => {
  const { body, answers } = offer()
  expect(body).toContain('bun test')
  expect(answers).toEqual(['allow', 'refuse'])
})

test('a command too long to be read whole in a notice is never allowed from one', () => {
  expect(offer(`echo ${'x'.repeat(400)}`).answers).toEqual(['refuse'])
  expect(offer('one\ntwo\nthree\nfour\nfive\nsix').answers).toEqual(['refuse'])
})

test('an ask with no single yes, or a form of no choices, offers no Allow', () => {
  const always = viewWith(chat([permission('7', ['allow_always', 'reject_once'])]))
  expect(askOffer(always, S1)?.answers).toEqual(['refuse'])
  const form = { kind: 'form', id: must(askId('8')), message: 'Name?', fields: [] } as Ask
  expect(askOffer(viewWith(chat([form])), S1)).toMatchObject({ body: 'Name?', answers: [] })
  const silent = { ...form, message: '' } as Ask
  expect(askOffer(viewWith(chat([silent])), S1)).toBeNull()
  expect(askOffer(viewWith(null), S1)).toBeNull()
})

test('Allow and Deny answer the question they were read from', () => {
  const page = pageWith(viewWith(chat([permission('7')])))
  const press = { key: 'chat:s1:ask', ask: offer().ask, text: null }
  answerNotice(page.store, { ...press, answer: 'allow' }, { later: page.later })
  expect(page.posted.at(-1)).toEqual({
    type: 'answer',
    session: S1,
    ask: must(askId('7')),
    answer: { kind: 'option', option: 'o-allow_once' },
  })
  answerNotice(page.store, { ...press, answer: 'refuse' }, { later: page.later })
  expect(page.posted.at(-1)).toMatchObject({ answer: { option: 'o-reject_once' } })
  expect(page.listening()).toBe(0)
})

test('the same question under a new number, after a lost connection, is still answered', () => {
  const page = pageWith(viewWith(chat([]), 'starting'))
  const press = { key: 'chat:s1:ask', ask: offer().ask, text: null, answer: 'allow' } as const
  answerNotice(page.store, press, { later: page.later })
  expect(page.posted).toEqual([])
  page.set(viewWith(chat([permission('1')])))
  expect(page.posted.at(-1)).toMatchObject({ type: 'answer', ask: must(askId('1')) })
})

test('another question that took its number is not answered, and the person is told again', () => {
  const page = pageWith(viewWith(chat([permission('7')], 'rm -rf build')))
  let unanswered = 0
  const press = { key: 'chat:s1:ask', ask: offer().ask, text: null, answer: 'allow' } as const
  answerNotice(page.store, press, { later: page.later, unanswered: () => (unanswered += 1) })
  page.late()
  expect(page.posted).toEqual([])
  expect(unanswered).toBe(1)
  expect(page.listening()).toBe(0)
})

test('a reply goes to its chat, which is opened first when it is not', () => {
  const page = pageWith(viewWith(null))
  const press = {
    key: 'chat:s1:reply',
    ask: null,
    text: ' Now the tests ',
    answer: 'reply',
  } as const
  answerNotice(page.store, press, { later: page.later })
  expect(page.posted).toEqual([{ type: 'session.open', id: S1 }])
  page.set(viewWith(chat([], 'bun test', 'opening')))
  expect(page.posted).toHaveLength(1)
  page.set(viewWith(chat([])))
  expect(page.posted.at(-1)).toMatchObject({
    type: 'prompt',
    session: S1,
    parts: [{ kind: 'text', text: 'Now the tests' }],
  })
})

test('a reply that could not be sent is kept in the chat’s field, after what was there', () => {
  const page = pageWith(viewWith(null, 'failed'))
  page.store.host.writeDraft('s1', { text: 'half a thought', parts: [] })
  const press = { key: 'chat:s1:reply', ask: null, text: 'Now the tests', answer: 'reply' } as const
  answerNotice(page.store, press, { later: page.later })
  page.late()
  expect(page.posted).toEqual([])
  expect(page.store.host.readDraft('s1').text).toBe('half a thought\nNow the tests')
})

test('an empty reply and a key of no chat do nothing', () => {
  const page = pageWith(viewWith(chat([])))
  answerNotice(page.store, { key: 'chat:s1:reply', ask: null, text: '  ', answer: 'reply' })
  answerNotice(page.store, { key: 'account', ask: null, text: 'x', answer: 'reply' })
  expect(page.posted).toEqual([])
  expect(page.store.host.readDraft('s1')).toEqual(EMPTY_DRAFT)
})

const question = (labels: readonly string[], own = true, many = false): Ask =>
  ({
    kind: 'form',
    id: must(askId('9')),
    message: 'Where do you see it?',
    fields: [
      {
        name: 'q1',
        title: 'Where do you see it?',
        description: null,
        type: many ? 'choices' : 'choice',
        required: false,
        secret: false,
        choices: labels.map((label) => ({ value: `v-${label}`, label, description: null })),
        initial: null,
      },
      ...(own
        ? [
            {
              name: 'q1_own',
              title: 'Other',
              description: null,
              type: 'string',
              required: false,
              secret: false,
              choices: [],
              initial: null,
            },
          ]
        : []),
    ],
  }) as Ask

const asked = (ask: Ask) => must(askOffer(viewWith(chat([ask])), S1))

test('a question is said with every choice, a button each where all of them fit', () => {
  const two = asked(question(['Mac', 'Phone']))
  expect(two.body).toBe('Where do you see it?\n1. Mac\n2. Phone')
  expect(two.answers).toEqual(['pick', 'reply'])
  expect(two.picks?.map((pick) => pick.label)).toEqual(['1. Mac', '2. Phone'])
  // Three choices take every button; four are listed, never some of them as buttons.
  expect(asked(question(['a', 'b', 'c'])).answers).toEqual(['pick'])
  const four = asked(question(['a', 'b', 'c', 'd']))
  expect(four.answers).toEqual(['reply'])
  expect(four.picks).toBeUndefined()
  expect(four.body).toContain('4. d')
})

test('several answers to one question are given in the chat', () => {
  const said = asked(question(['Mac', 'Phone'], true, true))
  expect(said.answers).toEqual([])
  expect(said.body).toContain('2. Phone')
})

test('a choice pressed, or words written back, answer the question as its card would', () => {
  const ask = question(['Mac', 'Phone'])
  const page = pageWith(viewWith(chat([ask])))
  const press = { key: 'chat:s1:ask', ask: asked(ask).ask }
  answerNotice(page.store, { ...press, answer: 'pick', text: 'v-Phone' }, { later: page.later })
  expect(page.posted.at(-1)).toEqual({
    type: 'answer',
    session: S1,
    ask: must(askId('9')),
    answer: { kind: 'form', values: { q1: 'v-Phone' } },
  })
  answerNotice(page.store, { ...press, answer: 'reply', text: ' Watch ' }, { later: page.later })
  expect(page.posted.at(-1)).toMatchObject({ answer: { values: { q1_own: 'Watch' } } })
})

test('words written back to a question that is gone are kept in the chat’s field', () => {
  const page = pageWith(viewWith(chat([])))
  const press = { key: 'chat:s1:ask', ask: 'question', answer: 'reply', text: 'Watch' } as const
  answerNotice(page.store, press, { later: page.later })
  page.late()
  expect(page.posted).toEqual([])
  expect(page.store.host.readDraft('s1').text).toBe('Watch')
})
