/**
 * A line an agent asks of a file through its `window` tool, in a window that turns between two
 * projects of one machine: the file opens at that line in the project in use, and the other
 * project's file of the same path opens as it always does.
 */
import { afterAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { NO_PLACE } from '@localix-code/contracts'
import { stopRoute } from '@localix-code/ui'

// The file as the workspace draws it: by the project's files port.
import { FileEditor } from '../../../packages/ui/src/editor/file-editor.tsx'
import type { MachineWindow } from '../src/host/machine-window.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import { WarmWindowPool } from '../src/host/window-pool.ts'
import { memoryPort } from '../src/host/window-route.ts'
import { fakeDaemon } from './support/daemon.ts'

const dom = new Window({ url: 'http://localhost/' })
const saved = new Map<string, unknown>()
const stand = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  IntersectionObserver: dom.IntersectionObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  matchMedia: dom.matchMedia.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
for (const [name, value] of Object.entries(stand)) {
  saved.set(name, Reflect.get(globalThis, name))
  put(name, value)
}
afterAll(() => {
  stopRoute()
  dom.close()
  for (const [name, value] of saved) put(name, value)
})

/** Turns of the page until `met`; fails naming what never came. */
async function until(met: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 500 && !met(); turn += 1) await act(() => Bun.sleep(0))
  if (!met()) throw new Error(`never came: ${what}`)
}

const TEXT = {
  text: '# Shop\n\nend',
  hash: 'h0',
  size: 11,
  modified: 1,
  tooLarge: false,
  binary: false,
}

test('an agent’s line is for the project in use, whichever the window turned from', async () => {
  const pool = new WarmWindowPool()
  const daemon = fakeDaemon((method) => (method === '_ai.localix/files/read' ? TEXT : undefined))
  const turnTo = (folder: string): MachineWindow => {
    const at = { id: 'm1', name: 'Mac', folder, kept: 'k.m1', closed: false }
    const route = { first: { ...NO_PLACE, machine: 'm1' }, named: false }
    const port = memoryPort()
    const { connect } = daemon
    const deps = { at, route: { ...route, port }, connect, acts: null }
    return pool.acquire({ at, route, port, windowName: null, create: () => machineWindow(deps) })
  }
  const asks = (path: string) =>
    daemon.ask('mcp/message', {
      serverId: 'window/c1',
      requestId: path,
      method: 'tools/call',
      params: { name: 'window', arguments: { action: 'open', kind: 'file', path, line: 3 } },
    })
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const show = async (files: MachineWindow['readers']['files'], path: string) => {
    await act(async () => root.render(<FileEditor files={files} path={path} changed={0} />))
    await until(() => node.querySelector('h1, .cm-content') !== null, `${path} of ${files.root}`)
    return node.querySelector('h1') === null ? 'its text' : 'drawn'
  }
  const first = turnTo('/w/first').readers.files
  await until(() => daemon.called.includes('session/list'), 'the machine')
  await asks('README.md')
  const second = turnTo('/w/second').readers.files
  expect(await show(second, 'README.md')).toBe('drawn')
  expect(await show(first, 'README.md')).toBe('its text')
  await asks('GUIDE.md')
  expect(await show(first, 'GUIDE.md')).toBe('drawn')
  expect(await show(second, 'GUIDE.md')).toBe('its text')
  await act(async () => root.unmount())
  pool.dispose()
})
