/**
 * A new chat in a window with no folder: a session runs in a folder, so there is no model to offer
 * and nothing a first prompt could start. The new chat is drawn as every new chat is, the lab's
 * mark over quiet start rows: the machine's recent projects and Open Folder… with its keys.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, OptionalHostIntent, ProjectRow } from '@localix-code/contracts'

import { AbilitiesProvider } from '../src/abilities.tsx'
import type { Reach } from '../src/home/no-folder.tsx'
import { MachineWaitProvider } from '../src/home/machine-wait.tsx'
import { NoFolder } from '../src/home/no-folder.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'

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

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

const PROJECTS: readonly ProjectRow[] = ['shop', 'api', 'notes', 'old'].map((name) => ({
  path: `/Users/me/work/${name}`,
  name,
  pinned: name === 'shop',
  openedAt: 1,
  repo: true,
}))

/** Draws the no-folder chat for a host that does `can`, keeping what it posts and the projects
 *  it opens (none where the host opens no project). */
async function draw(
  can: readonly OptionalHostIntent[],
  posted: Intent[],
  opened?: string[],
  reach: Reach = 'ready',
): Promise<HTMLElement> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = { intents: can, context: [], bindings: {}, dropHint: null, daemon: [] }
  const slots = opened ? { openProject: (path: string) => void opened.push(path) } : {}
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording(posted)}>
        <AbilitiesProvider value={host}>
          <SlotsProvider value={slots}>
            <NoFolder projects={reach === 'ready' ? PROJECTS : []} reach={reach} machine="Studio" />
          </SlotsProvider>
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return root as unknown as HTMLElement
}

/** The start row whose words are `label` (one line, or the first of two). */
const card = (root: HTMLElement, label: string) =>
  Array.from(root.querySelectorAll('button')).find(
    (each) =>
      (each.querySelector('.lx-start-line') ?? each.querySelector('.lx-start-label'))
        ?.textContent === label,
  )

/** Every row's words, in order. */
const rows = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('button')).map(
    (each) =>
      (each.querySelector('.lx-start-line') ?? each.querySelector('.lx-start-label'))?.textContent,
  )

test('with no project open, the window asks for one under the mark, and one opens a folder', async () => {
  const posted: Intent[] = []
  const root = await draw(['folder.open'], posted)
  expect(root.querySelector('.lx-empty-mark')).not.toBeNull()
  expect(root.querySelector('h1')?.textContent).toBe('Open a Project')
  await act(async () => card(root, 'Open Folder…')?.click())
  expect(posted).toEqual([{ type: 'folder.open' }])
})

test('every recent project of the machine is a row with its folder, opened with one press', async () => {
  const opened: string[] = []
  const root = await draw(['folder.open'], [], opened)
  expect(rows(root)).toEqual(['Open Folder…', ...PROJECTS.map((project) => project.name)])
  expect(root.textContent).toContain('/Users/me/work/api')
  await act(async () => card(root, 'api')?.click())
  expect(opened).toEqual(['/Users/me/work/api'])
})

test('a host that opens neither draws no button and says where projects will be', async () => {
  const posted: Intent[] = []
  const root = await draw([], posted)
  expect(root.textContent).toContain('The projects you open show here.')
  expect(root.querySelector('button')).toBeNull()
})

test('while the machine is reached the chooser stands as it will: Open Folder…, its rows waiting', async () => {
  const posted: Intent[] = []
  const root = await draw(['folder.open'], posted, [], 'starting')
  expect(root.querySelector('h1')?.textContent).toBe('Open a Project')
  // No sentence that only waits: the rows' own places, as the kit's skeleton.
  expect(root.textContent).not.toContain('Connecting')
  expect(rows(root)).toEqual(['Open Folder…'])
  expect(root.querySelectorAll('.lx-start[data-waiting] .lx-skeleton').length).toBeGreaterThan(0)
  // Not reachable at all is an answer, said in words.
  const none = await draw(['folder.open'], [], [], 'none')
  expect(none.textContent).toContain('No computer is in use.')
})

test('a computer that cannot answer leads with why, and offers nothing that would not open', async () => {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = {
    intents: ['folder.open' as const],
    context: [],
    bindings: {},
    dropHint: null,
    daemon: [],
  }
  const away = {
    at: 'quiet',
    title: 'Remote access is off',
    hint: 'Turn it on in Localix Code on Studio.',
  } as const
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording([])}>
        <AbilitiesProvider value={host}>
          <SlotsProvider value={{}}>
            <MachineWaitProvider value={away}>
              <NoFolder projects={[]} reach="starting" machine="Studio" />
            </MachineWaitProvider>
          </SlotsProvider>
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  expect(root.textContent).toContain('Remote access is off')
  expect(root.textContent).toContain('Turn it on in Localix Code on Studio.')
  expect(root.textContent).not.toContain('Open Folder…')
  expect(root.textContent).not.toContain('Open a Project')
  root.remove()
})

test('where no project was ever opened, the choice is one act: the last step of a start', async () => {
  const posted: Intent[] = []
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = {
    intents: ['folder.open'] as const,
    context: [],
    bindings: {},
    dropHint: null,
    daemon: [],
  }
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording(posted)}>
        <AbilitiesProvider value={host}>
          <NoFolder projects={[]} reach="ready" machine="Studio" />
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  expect(root.querySelector('h1')?.textContent).toBe('Open Your First Project')
  expect(root.textContent).toContain('Studio')
  const acts = [...root.querySelectorAll('button')]
  expect(acts).toHaveLength(1)
  await act(async () => (acts[0] as unknown as HTMLElement).click())
  expect(posted).toContainEqual({ type: 'folder.open' })
})
