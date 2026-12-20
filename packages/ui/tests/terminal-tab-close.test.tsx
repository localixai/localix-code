/**
 * A terminal's shell ends with its tab (docs/windows.md): closing the tab closes the shell on the
 * daemon, so a closed tab never leaves a shell running that nothing shows; a tab that only moves to
 * another window, or a terminal another session still has open, keeps its shell. The foot's
 * Terminal takes a running shell of the project that no session has open before it asks for
 * another, so pressing it in session after session does not pile up shells on the daemon.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, TerminalEntry, ViewOp } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import type { DocsStore } from '../src/workspace/docs-store.ts'
import { createDocsStore, useWorkDocs } from '../src/workspace/docs-store.ts'
import type { Doc } from '../src/workspace/docs.ts'
import { docKey, opened } from '../src/workspace/docs.ts'
import type { Front, Terminals, Work } from '../src/workspace/front.ts'
import { useTerminals } from '../src/workspace/front.ts'
import { usePageSnapshot } from '../src/workspace/snapshot.ts'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) =>
  setTimeout(() => run(0), 0) as unknown as number
afterAll(() => {
  globalThis.requestAnimationFrame = frame
  page.close()
})

const shell = (id: string): Doc => ({ kind: 'terminal', id })

function memoryDocs(): DocsStore {
  const kept = new Map<string, string>()
  const keeping = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
  return createDocsStore(keeping, 'docs', () => {})
}

/** Session `session`'s documents over `docs`, each shell its close ended told to `ended`. */
function mountWork(docs: DocsStore, session: string) {
  const ended: string[] = []
  const seen: { work: Work | null } = { work: null }
  function Probe() {
    seen.work = useWorkDocs(docs, session, (id) => ended.push(id))
    return null
  }
  const root = createRoot(
    page.document.body.appendChild(page.document.createElement('div')) as never,
  )
  return { Probe, root, seen, ended }
}

test('closing a terminal’s tab ends its shell; a file’s tab ends nothing', async () => {
  const docs = memoryDocs()
  docs.change('s1', (now) => opened(opened(now, shell('t-1')), { kind: 'file', path: 'a.ts' }))
  const t = mountWork(docs, 's1')
  await act(async () => t.root.render(<t.Probe />))
  await act(async () => t.seen.work?.close('f:a.ts'))
  await act(async () => t.seen.work?.close(docKey(shell('t-1'))))
  expect(t.ended).toEqual(['t-1'])
  expect(docs.get('s1').docs).toEqual([])
  await act(async () => t.root.unmount())
})

test('a terminal another session still has open keeps its shell when one tab closes', async () => {
  const docs = memoryDocs()
  docs.change('s1', (now) => opened(now, shell('t-1')))
  docs.change('s2', (now) => opened(now, shell('t-1')))
  const t = mountWork(docs, 's1')
  await act(async () => t.root.render(<t.Probe />))
  await act(async () => t.seen.work?.close(docKey(shell('t-1'))))
  expect(t.ended).toEqual([])
  await act(async () => t.root.unmount())
})

test('a tab let go to another window keeps its shell', async () => {
  const docs = memoryDocs()
  docs.change('s1', (now) => opened(now, shell('t-1')))
  const t = mountWork(docs, 's1')
  await act(async () => t.root.render(<t.Probe />))
  await act(async () => t.seen.work?.release(docKey(shell('t-1'))))
  expect(t.ended).toEqual([])
  expect(docs.get('s1').docs).toEqual([])
  await act(async () => t.root.unmount())
})

const entry = (id: string, cwd: string, ended = false): TerminalEntry => ({
  id,
  cwd,
  folder: null,
  title: null,
  program: 'zsh',
  state: null,
  end: ended ? { code: 0, signal: null } : null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
})

/** The foot's Terminal in session `s3` of `/home/me/shop`, the daemon listing `list`. */
async function pressTerminal(docs: DocsStore, list: readonly TerminalEntry[]) {
  const posted: Intent[] = []
  const store = createPageStore({ post: (i) => posted.push(i), saved: null, save: () => {} })
  const opens: Doc[] = []
  const front = { open: (doc: Doc) => opens.push(doc), show: () => {} } as unknown as Front
  const seen: { terms: Terminals | null; listed: boolean } = { terms: null, listed: false }
  function Probe() {
    seen.terms = useTerminals(store, useWorkDocs(docs, 's3'), '/home/me/shop', front)
    seen.listed = usePageSnapshot(store).view.terminals.list !== null
    return null
  }
  const root = createRoot(
    page.document.body.appendChild(page.document.createElement('div')) as never,
  )
  await act(async () => root.render(<Probe />))
  const ops = [
    {
      op: 'connection',
      connection: { phase: 'ready', daemon: null, problem: null, harnesses: [], denied: [] },
    },
    { op: 'terminals.list', list },
  ] as unknown as readonly ViewOp[]
  await act(async () => store.receive({ type: 'ops', ops }))
  await until(() => seen.listed, 'the daemon’s list drawn')
  await act(async () => seen.terms?.show())
  await act(async () => root.unmount())
  return { opens, asked: posted.filter((each) => each.type === 'term.new') }
}

test('the foot’s Terminal takes the project’s running shell that no session has open', async () => {
  const docs = memoryDocs()
  docs.change('s1', (now) => opened(now, shell('held')))
  const list = [
    entry('held', '/home/me/shop'),
    entry('ended', '/home/me/shop', true),
    entry('elsewhere', '/home/me/other'),
    entry('left', '/home/me/shop'),
  ]
  const pressed = await pressTerminal(docs, list)
  expect(pressed.opens).toEqual([shell('left')])
  expect(pressed.asked).toEqual([])
})

test('with no such shell, the foot’s Terminal asks for a new one', async () => {
  const docs = memoryDocs()
  docs.change('s1', (now) => opened(now, shell('held')))
  const pressed = await pressTerminal(docs, [entry('held', '/home/me/shop')])
  expect(pressed.opens).toEqual([])
  expect(pressed.asked).toHaveLength(1)
})
