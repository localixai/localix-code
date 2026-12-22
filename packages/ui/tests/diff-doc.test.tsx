/**
 * A changed file's diff in its tab: what was read last shows at once when the tab comes back and
 * while the file is read again, in the place of a read that failed too; only a file never read
 * waits with nothing.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, Profiler } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { DiffFile } from '@localix-code/contracts'

import { DiffDoc } from '../src/workspace/doc-view.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const diffOf = (text: string) =>
  ({
    path: 'a.ts',
    hunks: [{ header: '@@ -1 +1 @@', lines: [{ kind: 'added', old: null, new: 1, text }] }],
  }) as unknown as DiffFile

/** The project's diffs, each read answered by the test in its turn. */
function project() {
  const asked: PromiseWithResolvers<DiffFile | null>[] = []
  const readers = {
    files: {},
    diff: () => {
      const read = Promise.withResolvers<DiffFile | null>()
      asked.push(read)
      return read.promise
    },
  } as unknown as WorkspaceReaders
  let draws = 0
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const draw = (path: string | null, changed: number) =>
    act(async () =>
      root?.render(
        path === null ? null : (
          <Profiler id="diff" onRender={() => void (draws += 1)}>
            <DiffDoc readers={readers} path={path} changed={changed} />
          </Profiler>
        ),
      ),
    )
  const drawn = () => {
    const now = draws
    draws = 0
    return now
  }
  const answer = (diff: DiffFile | null) => act(async () => asked.shift()?.resolve(diff))
  const fail = (why: string) => act(async () => asked.shift()?.reject(new Error(why)))
  return { node, draw, drawn, answer, fail }
}

const FAILED = 'This change could not be read: no Git'

test('a diff shows while it is read again, and comes back at once with its tab', async () => {
  const { node, draw, drawn, answer } = project()
  await draw('a.ts', 0)
  expect(node.textContent).toBe('')
  await answer(diffOf('one'))
  expect(node.textContent).toContain('one')
  drawn()
  await draw('a.ts', 1)
  expect(node.textContent).toContain('one')
  // Nothing of it changed, so it is drawn once for the change told, not once more for itself.
  expect(drawn()).toBe(1)
  await answer(diffOf('two'))
  expect(node.textContent).toContain('two')
  // Another file never read waits; back at the first, its last diff is there before the answer.
  await draw('b.ts', 1)
  expect(node.textContent).toBe('')
  await draw('a.ts', 1)
  expect(node.textContent).toContain('two')
  await draw(null, 1)
  await draw('a.ts', 1)
  expect(node.textContent).toContain('two')
})

test('the last diff read stands while a read that failed is tried again', async () => {
  const { node, draw, answer, fail } = project()
  await draw('a.ts', 0)
  await fail('no Git')
  expect(node.textContent).toBe(FAILED)
  // With none read before, the words stay until the answer.
  await draw('a.ts', 1)
  expect(node.textContent).toBe(FAILED)
  await answer(diffOf('one'))
  await draw('a.ts', 2)
  await fail('no Git')
  expect(node.textContent).toBe(FAILED)
  await draw('a.ts', 3)
  expect(node.textContent).toContain('one')
})
