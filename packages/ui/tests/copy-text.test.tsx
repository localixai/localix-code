/**
 * Copying from the chat: an answer, a command's output (its colours dropped) and a code block each
 * copy what they show, say Copied, and are at rest again once the pointer or the keys leave.
 */
import { afterAll, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, SessionId, TextItem } from '@localix-code/contracts'

import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { AgentText } from '../src/session/items/agent-text.tsx'
import { CodeBlock } from '../src/session/items/code-block.tsx'
import type { SessionScope } from '../src/session/session-context.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { ToolActs } from '../src/session/tools/tool-acts.tsx'
import { text, tool } from './support/items.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
// The answer's drawing gives its frame back as it goes; the page made here has none to give back.
Object.assign(globalThis, { cancelAnimationFrame: () => undefined })

async function drawn(what: ReactNode) {
  const posted: Intent[] = []
  const post = (intent: Intent) => void posted.push(intent)
  const { host } = createPageStore({ post, saved: null, save: () => undefined })
  const scope: SessionScope = {
    id: 's1' as SessionId,
    cwd: '/w',
    asked: new Set(),
    showThoughts: false,
    post,
  }
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <SessionScopeProvider value={scope}>{what}</SessionScopeProvider>
      </HostProvider>,
    ),
  )
  return { box, posted, done: () => act(async () => root.unmount()) }
}

/** A ghost button's words as it is pressed and left; what it copied. */
async function pressed(what: ReactNode, selector: string) {
  const { box, posted, done } = await drawn(what)
  const button = box.querySelector<HTMLElement>(selector)
  if (button === null) throw new Error('no copy button')
  const words = () => button.textContent || button.getAttribute('aria-label')
  const said = [words()]
  await act(async () => button.click())
  said.push(words())
  await act(async () => {
    const out = { bubbles: true, relatedTarget: page.document.body }
    button.dispatchEvent(new page.MouseEvent('mouseout', out) as never)
  })
  said.push(words())
  const copied = posted.flatMap((intent) => (intent.type === 'copy' ? [intent.text] : []))
  await done()
  return { said, copied }
}

test('an answer is copied as it was written', async () => {
  const item = text('a', 'Some **words**') as TextItem
  expect(await pressed(<AgentText item={item} />, '.lx-agent-actions button')).toEqual({
    said: ['Copy', 'Copied', 'Copy'],
    copied: ['Some **words**'],
  })
})

test('a command’s output is copied without its colours', async () => {
  const body = {
    kind: 'terminal',
    terminal: 't',
    command: 'x',
    cwd: null,
    output: '\u001b[32mok\u001b[0m\ndone',
    exit: null,
  } as const
  expect(await pressed(<ToolActs tool={tool('t', { body: [body] })} />, 'button')).toEqual({
    said: ['Copy output', 'Copied', 'Copy output'],
    copied: ['ok\ndone'],
  })
})

test('a code block is copied without its frame', async () => {
  const block = (
    <CodeBlock>
      <code className="language-ts">{'const a = 1\n'}</code>
    </CodeBlock>
  )
  expect(await pressed(block, '.lx-code-actions button')).toEqual({
    said: ['Copy', 'Copied', 'Copy'],
    copied: ['const a = 1'],
  })
})
