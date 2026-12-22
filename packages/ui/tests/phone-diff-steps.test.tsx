/**
 * A diff on a phone: its sheet says where the file stands among the project's changed ones ("2 of
 * 3") as Git answers, a step goes to the next one's diff in its place, and a change the project
 * tells is counted at once.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { SessionId } from '@localix-code/contracts'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { GitFile } from '../src/files/shapes.ts'
import { HostProvider } from '../src/host.tsx'
import { PHONE_QUERY } from '../src/lib/screen.ts'
import { createPageStore } from '../src/page/store.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { opened } from '../src/workspace/docs.ts'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { menuFired } from '../src/workspace/use-workspace-keys.ts'
import { Workspace } from '../src/workspace/workspace.tsx'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
const real = {
  matchMedia: globalThis.matchMedia,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
}
Object.assign(globalThis, {
  matchMedia: (query: string) => ({
    matches: query === PHONE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
})
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})
afterAll(async () => {
  Object.assign(globalThis, real)
  await page.happyDOM.close()
})

const nothing = () => undefined
const never = () => new Promise<never>(nothing)
const S1 = 's1' as SessionId
const changedFile = (path: string): GitFile => ({ path, index: 'unmodified', worktree: 'modified' })

/** The phone's window over a project whose `paths` are changed, the diff of `b.ts` in front. */
async function phone(paths: string[]) {
  let tell = nothing as () => void
  const port = new Proxy({}, { get: (_, key) => (key === 'root' ? '/w/shop' : never) })
  const readers = {
    list: never,
    changes: never,
    git: port,
    files: port,
    watch: (listener: (change: { dirs: null; git: boolean }) => void) => {
      tell = () => listener({ dirs: null, git: true })
      return nothing
    },
    status: async () => ({ repository: true, branch: 'main', files: paths.map(changedFile) }),
    diff: never,
  } as unknown as WorkspaceReaders
  const docs = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  docs.change(S1, (now) => opened(now, { kind: 'diff', path: 'b.ts' }))
  const saved = { route: { kind: 'session', session: S1 }, drafts: {} } as const
  const store = createPageStore({ post: nothing, saved, save: nothing })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <Workspace store={store} readers={readers} folder="/w/shop" docs={docs} />
      </HostProvider>,
    ),
  )
  // The diff's sheet comes over the chat.
  await act(async () => menuFired('tab-last'))
  return { docs, tell: () => act(async () => tell()) }
}

const count = () => document.querySelector('.lx-line-count')?.textContent

test('a diff says its place among the changed files, and steps to the next', async () => {
  const paths = ['a.ts', 'b.ts', 'c.ts']
  const { docs, tell } = await phone(paths)
  await until(() => count() === '2 of 3', 'the place')
  paths.push('d.ts')
  await tell()
  await until(() => count() === '2 of 4', 'the change told')
  const next = document.querySelector<HTMLButtonElement>('button[aria-label="Next Change"]')
  await act(async () => next?.click())
  expect(docs.get(S1).front).toBe('d:c.ts')
  expect(count()).toBe('3 of 4')
})
