/**
 * A reply the person works answers the agent in the chat it is in: a choice in an ```ask goes as
 * the person's next message, as the short list a model reads, and a widget's form sends its words
 * with the values it names. A quiz's answer stays on the page.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, SessionId } from '@localix-code/contracts'

import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { Markdown } from '../src/session/items/markdown.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import type { SessionScope } from '../src/session/session-context.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const cancelFrame = globalThis.cancelAnimationFrame
// A settled reply asks no frame; the stream's pace only stops the one it never began.
globalThis.requestAnimationFrame = () => 0
globalThis.cancelAnimationFrame = () => undefined
afterAll(() => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancelFrame
  page.close()
})

const REPLY = [
  '```ask Which store should the cache use?',
  '- SQLite',
  '- Postgres',
  '```',
  '',
  '```quiz Jitter',
  '### Why add jitter?',
  '- [x] So clients do not retry at once',
  '- [ ] To shorten each wait',
  '```',
  '',
  '<state name="Ann" />',
  '<form onsubmit={send("My answers", { name })}>',
  '<input bind="name" label="Name" />',
  '<button submit>Send</button>',
  '</form>',
].join('\n')

const scope: SessionScope = {
  id: 's1' as SessionId,
  cwd: '/w',
  asked: new Set(),
  busy: false,
  showThoughts: false,
  post: () => undefined,
}

/** A host that records what is posted, and does nothing else however deep it is reached. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

/** The words of every prompt posted, in order. */
const sent = (posted: readonly Intent[]) =>
  posted.flatMap((intent) =>
    'parts' in intent ? intent.parts.flatMap((part) => ('text' in part ? [part.text] : [])) : [],
  )

const press = (node: HTMLElement, words: string) =>
  act(async () => {
    const button = [...node.querySelectorAll('button')].find((one) =>
      one.textContent?.includes(words),
    )
    if (button === undefined) throw new Error(`no button "${words}"`)
    button.click()
  })

test('an ask and a form answer the agent; a quiz stays on the page', async () => {
  const posted: Intent[] = []
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <HostProvider value={recording(posted)}>
        <SessionScopeProvider value={scope}>
          <Markdown text={REPLY} reply="a1" />
        </SessionScopeProvider>
      </HostProvider>,
    ),
  )
  await press(node, 'So clients do not retry')
  expect(sent(posted)).toEqual([])
  await press(node, 'SQLite')
  expect(sent(posted)).toEqual(['- Which store should the cache use?: SQLite'])
  await press(node, 'Send')
  expect(sent(posted)[1]).toBe('My answers\n\n- name: Ann')
  expect(posted.every((intent) => intent.type === 'prompt')).toBe(true)
  await act(async () => root.unmount())
  node.remove()
})
