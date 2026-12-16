/**
 * The documents' row and the terminal as drop places: a tab dropped before another moves there,
 * a project file dropped on a tab opens before it, a tab of another window opens here and that
 * window is told to close it, and paths dropped on a terminal are typed at its prompt, quoted.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { writeDrag } from '../src/drag/payload.ts'
import type { DragPayload } from '../src/drag/payload.ts'
import { TerminalDrop, useTabDrag } from '../src/workspace/doc-drag.tsx'
import type { Doc, WorkDocs } from '../src/workspace/docs.ts'
import { docKey, moved, opened } from '../src/workspace/docs.ts'
import { carriedText, followTaken, PAGE, takenElsewhere } from '../src/workspace/tab-carry.ts'
import { until } from './support/until.ts'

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

const file = (path: string): Doc => ({ kind: 'file', path })
const DOCS: WorkDocs = { docs: [file('a'), file('b'), file('c')], front: 'f:a' }

test('a tab moves before another, or last; the front stays', () => {
  expect(moved(DOCS, 'f:c', 'f:a').docs.map(docKey)).toEqual(['f:c', 'f:a', 'f:b'])
  expect(moved(DOCS, 'f:a', null).docs.map(docKey)).toEqual(['f:b', 'f:c', 'f:a'])
  expect(moved(DOCS, 'f:a', 'f:a')).toBe(DOCS)
  expect(moved(DOCS, 'f:c', 'f:a').front).toBe('f:a')
})

function transfer() {
  const data = new Map<string, string>()
  return {
    setData: (type: string, text: string) => void data.set(type, text),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()]
    },
    files: [],
    computer: false,
    dropEffect: 'none',
  }
}

function drop(onto: Element, payload: DragPayload) {
  const dt = transfer()
  writeDrag(dt, payload)
  for (const type of ['dragenter', 'dragover', 'drop']) {
    const event = new page.Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: dt })
    onto.dispatchEvent(event as unknown as Event)
  }
}

function Tab(props: { readonly docs: { now: WorkDocs }; readonly at: string }) {
  const drag = {
    open: (doc: Doc) => (props.docs.now = opened(props.docs.now, doc)),
    move: (key: string, before: string | null) =>
      (props.docs.now = moved(props.docs.now, key, before)),
  }
  const tab = useTabDrag(drag, { key: props.at, label: props.at, path: null }, file(props.at))
  return <div data-tab={props.at} {...tab.props} />
}

test('a tab dropped on another goes before it; a file dropped on a tab opens before it', async () => {
  const docs = { now: DOCS }
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<Tab docs={docs} at="f:a" />))
  const onto = node.querySelector('[data-tab]') as Element
  await act(async () => drop(onto, { tab: { key: 'f:c', label: 'c', path: 'c' } }))
  expect(docs.now.docs.map(docKey)).toEqual(['f:c', 'f:a', 'f:b'])
  await act(async () => drop(onto, { entries: [{ root: '/p', path: 'src/d.ts', folder: false }] }))
  expect(docs.now.docs.map(docKey)).toEqual(['f:c', 'f:src/d.ts', 'f:a', 'f:b'])
  expect(docs.now.front).toBe('f:src/d.ts')
  await act(async () => root.unmount())
})

test('a tab of another window opens before the tab it is dropped on; that window is told', async () => {
  const docs = { now: DOCS }
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const heard: unknown[] = []
  const other = new BroadcastChannel('localix-tab-carry')
  other.addEventListener('message', (event) => heard.push(event.data))
  await act(async () => root.render(<Tab docs={docs} at="f:b" />))
  const onto = node.querySelector('[data-tab]') as Element
  const carry = carriedText(file('src/x.ts'), 'session-1')
  await act(async () =>
    drop(onto, { tab: { key: 'f:src/x.ts', label: 'x.ts', path: 'src/x.ts', from: 'w2', carry } }),
  )
  expect(docs.now.docs.map(docKey)).toEqual(['f:a', 'f:src/x.ts', 'f:b', 'f:c'])
  await until(() => heard.length > 0, 'the other window hearing its tab was taken')
  expect(heard).toEqual([{ from: 'w2', key: 'f:src/x.ts' }])
  // Its own tab, carried and dropped back in its own row, only moves.
  const own = { key: 'f:c', label: 'c', path: 'c', from: PAGE, carry: carriedText(file('c'), 's') }
  await act(async () => drop(onto, { tab: own }))
  expect(docs.now.docs.map(docKey)).toEqual(['f:a', 'f:src/x.ts', 'f:c', 'f:b'])
  other.close()
  await act(async () => root.unmount())
})

test('a window closes the tab another window says it took, and only its own', async () => {
  const closed: string[] = []
  const stop = followTaken((key) => closed.push(key))
  const other = new BroadcastChannel('localix-tab-carry')
  // A channel's message has no target origin: the channel is the origin's own.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  const say = (data: unknown) => other.postMessage(data)
  say({ from: PAGE, key: 'f:a' })
  say({ from: 'someone-else', key: 'f:b' })
  say({ nonsense: true })
  // A last message this window takes, so everything before it was heard by then.
  say({ from: PAGE, key: 'f:last' })
  await until(() => closed.includes('f:last'), 'the last message')
  expect(closed).toEqual(['f:a', 'f:last'])
  stop()
  other.close()
})

test('a drag another window accepted is not torn out; one nothing took may be', () => {
  expect(takenElsewhere('move')).toBe(true)
  expect(takenElsewhere('none')).toBe(false)
  expect(takenElsewhere(undefined)).toBe(false)
})

test('paths dropped on a terminal are typed at its prompt, quoted', async () => {
  const posted: Intent[] = []
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <TerminalDrop post={(intent) => posted.push(intent)}>
        <span />
      </TerminalDrop>,
    ),
  )
  const entries = [
    { root: '/p/', path: 'src/a.ts', folder: false },
    { root: '/p/', path: 'my docs', folder: true },
  ]
  await act(async () => drop(node.firstElementChild as Element, { entries }))
  expect(posted).toEqual([
    { type: 'term.keys', keys: [{ type: 'paste', text: "/p/src/a.ts '/p/my docs' " }] },
  ])
  await act(async () => root.unmount())
})
