/**
 * A turn's changes in a host with and without a diff view: Review all and each file's Open diff
 * are drawn only where the host can show a diff, and Undo, which every host does, always is. Undo
 * reads Undone once the file was put back, never at the press: the host may refuse it.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HostAbility, Intent } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { TurnSummary } from '../src/session/turn-summary.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host whose every member does nothing. */
function idleHost(): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return idle() as UiHost
}

const tool = itemId('t1')
const session = sessionId('s1')
if (tool === null || session === null) throw new Error('ids')

const changes = {
  before: null,
  tools: [tool],
  files: [
    {
      path: '/w/src/a.ts',
      op: 'modify' as const,
      added: 2,
      removed: 1,
      tools: [tool],
      undone: false,
    },
  ],
  added: 2,
  removed: 1,
}

/** The labels of the summary's buttons, for a host that does `can`, and what they post. */
async function buttons(
  can: readonly HostAbility[],
  posted: Intent[],
  shown = changes,
): Promise<HTMLButtonElement[]> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const scope = {
    id: session as NonNullable<typeof session>,
    cwd: '/w',
    asked: new Set<never>(),
    showThoughts: false,
    post: (intent: Intent) => posted.push(intent),
  }
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={idleHost()}>
        <AbilitiesProvider
          value={{ intents: can, context: [], bindings: {}, dropHint: null, daemon: [] }}
        >
          <SessionScopeProvider value={scope}>
            <TurnSummary changes={shown} />
          </SessionScopeProvider>
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return [...root.querySelectorAll('button')] as unknown as HTMLButtonElement[]
}

const labelOf = (button: HTMLButtonElement) =>
  button.getAttribute('aria-label') ?? button.textContent?.trim() ?? ''

test('a host with no diff view offers Undo and nothing that would open a diff', async () => {
  const labels = (await buttons([], [])).map(labelOf)
  expect(labels).not.toContain('Review all')
  expect(labels).not.toContain('Open diff')
  expect(labels).toContain('Undo')
})

test('a host with a diff view offers Review all and each file’s diff', async () => {
  const labels = (await buttons(['diff.open', 'changes.open'], [])).map(labelOf)
  expect(labels).toContain('Review all')
  expect(labels).toContain('Open diff')
  expect(labels).toContain('Undo')
})

test('Undo pressed stays Undo until the file was put back', async () => {
  const posted: Intent[] = []
  const undo = (await buttons([], posted)).find((button) => labelOf(button) === 'Undo')
  await act(async () => undo?.click())
  expect(posted).toEqual([{ type: 'change.undo', session, tools: [tool], path: '/w/src/a.ts' }])
  expect(undo && labelOf(undo)).toBe('Undo')
  expect(undo?.disabled).toBe(false)
  const files = changes.files.map((file) => ({ ...file, undone: true }))
  const back = (await buttons([], [], { ...changes, files })).at(-1)
  expect(back && labelOf(back)).toBe('Undone')
  expect(back?.disabled).toBe(true)
})
