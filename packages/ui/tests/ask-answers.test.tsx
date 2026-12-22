/**
 * What each question's card sends as it is answered: the page opened or declined, a whole form's
 * values or its skip, and a set of questions' picks, each for its own chat and question.
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Answer, Ask, FormField, Intent, SessionView } from '@localix-code/contracts'
import { askId, sessionId } from '@localix-code/contracts'

import { FormAskCard } from '../src/dock/form-ask.tsx'
import { LinkAskCard } from '../src/dock/link-ask.tsx'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

const id = askId('a1')
if (id === null) throw new Error('fixture id rejected')
const session = { id: sessionId('s1') } as SessionView
const place = { who: 'Agent', at: 1, of: 1 }

/** The answers sent as the buttons named are pressed in turn. */
async function answers(card: ReactNode, ...names: readonly string[]) {
  const posted: Intent[] = []
  const { host } = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  await act(async () => root.render(<HostProvider value={host}>{card}</HostProvider>))
  for (const name of names) {
    const button = [...box.querySelectorAll<HTMLElement>('.lx-ask-footer .lx-button')].find(
      (each) => each.textContent?.startsWith(name),
    )
    if (button === undefined) throw new Error(`no ${name}`)
    await act(async () => button.click())
  }
  await act(async () => root.unmount())
  box.remove()
  return posted
}

const sent = (answer: Answer): Intent[] => [
  { type: 'answer', session: session.id, ask: id, answer },
]

test('a page asked for is opened or declined', async () => {
  const ask = { kind: 'link', id, message: '', url: 'https://example.dev/a' } as const
  const card = <LinkAskCard ask={ask} session={session} place={place} />
  expect(await answers(card, 'Open')).toEqual(sent({ kind: 'accept' }))
  expect(await answers(card, 'Decline')).toEqual(sent({ kind: 'decline' }))
})

const field = (over: Partial<FormField>): FormField => ({
  name: 'n',
  title: 'N',
  description: null,
  type: 'string',
  required: false,
  secret: false,
  choices: [],
  initial: null,
  ...over,
})
const form = (...fields: readonly FormField[]): Extract<Ask, { kind: 'form' }> => ({
  kind: 'form',
  id,
  message: 'Tell me',
  fields,
})

test('a whole form sends its values without the empty ones, or is skipped', async () => {
  const ask = form(field({ name: 'a', initial: ' yes ' }), field({ name: 'b', initial: '' }))
  const card = <FormAskCard ask={ask} session={session} place={place} />
  expect(await answers(card, 'Send')).toEqual(sent({ kind: 'form', values: { a: 'yes' } }))
  expect(await answers(card, 'Skip')).toEqual(sent({ kind: 'decline' }))
})

test('a set of questions sends the picks of every step, or is skipped', async () => {
  const choices = ['x', 'y'].map((value) => ({ value, label: value, description: null }))
  const ask = form(
    field({ name: 'a', type: 'choice', choices }),
    field({ name: 'b', type: 'choice', choices }),
  )
  const card = <FormAskCard ask={ask} session={session} place={place} />
  expect(await answers(card, 'Next', 'Send')).toEqual(
    sent({ kind: 'form', values: { a: 'x', b: 'x' } }),
  )
  expect(await answers(card, 'Next', 'Skip')).toEqual(sent({ kind: 'decline' }))
})
