/**
 * A call whose pictures and long output are still with the daemon: opening it asks for them, and
 * a line under it says they are on their way, did not come, or are kept no more.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, ToolRest } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { ToolBody } from '../src/session/tools/tool-body.tsx'
import { id, tool } from './support/items.ts'

const page = new Window()
beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

async function drawn(rest: ToolRest) {
  const posted: Intent[] = []
  const session = sessionId('s1')
  if (!session) throw new Error('no id')
  const scope = {
    id: session,
    cwd: '/p',
    asked: new Set<never>(),
    busy: false,
    showThoughts: false,
    post: (intent: Intent) => void posted.push(intent),
  }
  const box = page.document.createElement('div')
  const body = [{ kind: 'image', mime: 'image/png', data: rest === 'here' ? 'QUJD' : '' }] as const
  await act(async () => {
    createRoot(box as unknown as HTMLElement).render(
      <SessionScopeProvider value={scope}>
        <ToolBody tool={tool('t1', { rest, body })} />
      </SessionScopeProvider>,
    )
  })
  return { box, posted }
}

const ASK = { type: 'tool.whole', session: 's1', tool: id('t1') }

test('a call with parts away asks for them as it opens, and shows no broken picture', async () => {
  const { box, posted } = await drawn('away')
  expect(posted as unknown[]).toEqual([ASK])
  expect(box.querySelector('img')).toBeNull()
  expect(box.textContent).toContain('Loading the rest')
})

test('a whole call asks for nothing and says nothing', async () => {
  const { box, posted } = await drawn('here')
  expect(posted).toEqual([])
  expect(box.querySelector('img')).not.toBeNull()
  expect(box.querySelector('.lx-tool-rest')).toBeNull()
})

test('what did not come is asked for again, and what is gone is said', async () => {
  const failed = await drawn('failed')
  expect(failed.posted).toEqual([])
  await act(async () => failed.box.querySelector('button')?.click())
  expect(failed.posted as unknown[]).toEqual([ASK])
  const gone = await drawn('gone')
  expect(gone.box.textContent).toContain('no longer kept')
  expect(gone.box.querySelector('button')).toBeNull()
})
