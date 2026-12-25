/**
 * A device's tab as a person has it (TERM-183): it becomes the device chosen in its place, starts
 * it, shows its screen kept while the tab is there and ended with it; what the pointer, the wheel
 * and the keys do reaches the device at its share of the picture. The choice itself is
 * `device-choice.test.tsx`.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import type { HostMessage, SessionId, SessionRow } from '@localix-code/contracts'
import { act } from 'react'

import { DeviceDoc } from '../src/device/device-doc.tsx'
import { DeviceKeeper } from '../src/device/device-keeper.tsx'
import type { DevicesPort } from '../src/device/devices-port.ts'
import { DevicesContext } from '../src/device/devices-port.ts'
import { cornerOf } from '../src/device/screen-corner.ts'
import { placeOn } from '../src/device/screen-hands.ts'
import { pixelsOf } from '../src/device/screen-place.ts'
import { HostProvider } from '../src/host.tsx'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import type { WorkDocs } from '../src/workspace/docs.ts'
import {
  closed,
  deviceChosen,
  docKey,
  NO_DOCS,
  opened,
  readDoc,
  reopened,
} from '../src/workspace/docs.ts'
import { splitBeside } from '../src/workspace/splits.ts'
import { computer, devicePlace, here, host, phone, posted, store } from './support/device-page.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), 0) })
afterAll(() => page.close())

let place: ReturnType<typeof devicePlace>
beforeEach(() => {
  place = devicePlace()
})

describe('a device’s tab', () => {
  test('starts a stopped device, says why it did not, and shows its screen once it runs', async () => {
    const { box, draw, button } = place
    const { port, said, refuse, tell } = computer(here(phone('stopped')))
    refuse('No simulator here.')
    await draw(port, 'phone')
    await act(async () => button('Start').click())
    expect(said).toEqual(['start phone'])
    expect(box.textContent).toContain('No simulator here.')
    await act(async () => tell(here(phone('starting'))))
    expect(box.textContent).toContain('Starting phone')
    await act(async () => tell(here(phone('running'))))
    expect(said).toContain('open phone')
    expect(box.querySelector('canvas')).not.toBeNull()
    await act(async () => button('Stop Device').click())
    expect(said).toContain('stop phone')
  })
})

describe('a device’s tab, asked for something', () => {
  test('says why a start or a download did not come, though it was under way meanwhile', async () => {
    const { box, draw, button } = place
    const start = computer(here(phone('stopped')))
    const port: DevicesPort = {
      ...start.port,
      // As the computer tells it: on its way, then as it was, then the answer.
      start: async () => {
        start.tell(here(phone('starting')))
        await Promise.resolve()
        start.tell(here(phone('stopped')))
        return 'No simulator here.'
      },
    }
    await draw(port, 'phone')
    await act(async () => button('Start').click())
    expect(box.textContent).toContain('No simulator here.')

    const none = { kind: 'missing', size: 9 } as const
    const download = computer(none)
    await draw(
      {
        ...download.port,
        install: async () => {
          download.tell({ kind: 'coming', received: 1, size: 9 })
          await Promise.resolve()
          download.tell(none)
          return 'No space is left.'
        },
      },
      null,
    )
    await act(async () => button('Download').click())
    expect(box.textContent).toContain('No space is left.')
  })

  test('hears how a start under way ended, as a device just made is', async () => {
    const { box, draw } = place
    const { port, said, refuse, tell } = computer(here(phone('starting')))
    refuse('No runtime here.')
    await draw(port, 'phone')
    expect(said).toEqual(['start phone'])
    await act(async () => tell(here(phone('stopped'))))
    expect(box.textContent).toContain('No runtime here.')
  })

  test('sends the device its buttons and keys, and leaves Command’s keys to the window', async () => {
    const { box, draw, button } = place
    const { port, acts } = computer(here(phone('running')))
    await draw(port, 'phone')
    await act(async () => button('Home').click())
    const field = box.querySelector('textarea') as HTMLTextAreaElement
    const key = (type: string, init: KeyboardEventInit) =>
      field.dispatchEvent(
        new page.KeyboardEvent(type, {
          bubbles: true,
          cancelable: true,
          ...init,
        } as never) as unknown as Event,
      )
    await act(async () => {
      field.focus()
      key('keydown', { key: 'w', code: 'KeyW', metaKey: true })
      key('keydown', { key: 'A', code: 'KeyA', shiftKey: true })
      field.blur()
    })
    expect(acts).toEqual([
      { kind: 'button', name: 'home' },
      { kind: 'press', down: true, code: 'KeyA', key: 'A' },
      { kind: 'press', down: false, code: 'KeyA', key: 'A' },
    ])
  })
})

const AT_WORK: SessionRow = {
  id: 's9' as SessionId,
  title: 'Far away',
  cwd: '/work/other',
  harness: null,
  turn: 'running',
  updatedAt: 1,
  orderAt: 1,
  createdAt: null,
}

/** The window's state: whether a newer localixd waits for this one's work, and that work. */
const told = (outdated: boolean, running: boolean): HostMessage => {
  const { connection } = store.snapshot().view
  const kept = { serve: '0.19.0', acp: '0.20.0', idle: 'no' } as const
  const { outdated: _was, ...current } = connection
  return {
    type: 'ops',
    ops: [
      { op: 'connection', connection: outdated ? { ...current, outdated: kept } : current },
      { op: 'sessions', rows: running ? [AT_WORK] : [], listing: 'complete' },
    ],
  }
}

describe('on a computer whose localixd is from before devices', () => {
  const older = computer({ kind: 'older' })

  test('kept for its work, the tab offers its restart, asking first when that ends something', async () => {
    const { box, draw, button } = place
    posted.length = 0
    await act(async () => store.receive(told(true, false)))
    await draw(older.port, 'phone')
    expect(box.textContent).toContain('The service needs a restart')
    await act(async () => button('Restart').click())
    expect(posted).toEqual([{ type: 'daemon.restart' }])
    await act(async () => store.receive(told(true, true)))
    await act(async () => button('Restart').click())
    expect(posted).toHaveLength(1)
    expect(document.body.textContent).toContain('Restart the Service?')
  })

  test('with no newer one there, says the computer needs an update', async () => {
    const { box, draw } = place
    await act(async () => store.receive(told(false, false)))
    await draw(older.port, null)
    expect(box.textContent).toContain('This computer needs an update')
    expect(box.querySelector('button')).toBeNull()
  })
})

test('a screen is kept while a tab of it is open anywhere, and ended with the last', async () => {
  const { root } = place
  const { port, said } = computer(here(phone('running')))
  const kept = new Map<string, string>()
  const docs = createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => undefined,
  )
  const doc = { kind: 'device', id: 'phone' } as const
  const drawn = (shown: boolean) =>
    act(async () =>
      root.render(
        <HostProvider value={host}>
          <DevicesContext.Provider value={port}>
            <DeviceKeeper docs={docs} />
            {shown ? <DeviceDoc id="phone" choose={() => undefined} older={null} /> : null}
          </DevicesContext.Provider>
        </HostProvider>,
      ),
    )
  await act(async () => {
    docs.change('s1', (now) => opened(now, doc))
    docs.change('s2', (now) => opened(now, doc))
  })
  await drawn(true)
  await drawn(false)
  await drawn(true)
  expect(said.filter((each) => each.startsWith('open'))).toEqual(['open phone'])
  expect(said).toContain('hide phone')
  await act(async () => docs.change('s1', (now) => closed(now, docKey(doc))))
  expect(said).not.toContain('close phone')
  await drawn(false)
  await act(async () => docs.change('s2', (now) => closed(now, docKey(doc))))
  expect(said.at(-1)).toBe('close phone')
})

const keys = (docs: WorkDocs) => docs.docs.map(docKey)

describe('the documents', () => {
  const offer = { kind: 'device', id: null } as const
  const file = { kind: 'file', path: 'a.ts' } as const

  test('turn the offer into the device in its place, in its split too', () => {
    const split = splitBeside(opened(NO_DOCS, file), docKey(file), offer, { across: true })
    const chosen = deviceChosen(split, 'phone')
    expect(keys(chosen)).toEqual(['f:a.ts', 'v:phone'])
    expect(JSON.stringify(chosen.splits)).toContain('v:phone')
    expect(JSON.stringify(chosen.splits)).not.toContain('"v:"')
  })

  test('go to the tab a device has already', () => {
    const both = opened(opened(opened(NO_DOCS, { kind: 'device', id: 'phone' }), file), offer)
    const chosen = deviceChosen(both, 'phone')
    expect(keys(chosen)).toEqual(['v:phone', 'f:a.ts'])
    expect(chosen.front).toBe('v:phone')
    // An offer never taken is nothing to reopen; a device's tab is.
    expect(reopened(closed(opened(NO_DOCS, offer), 'v:')).docs).toEqual([])
    expect(keys(reopened(closed(chosen, 'v:phone')))).toContain('v:phone')
  })

  test('come back from what was kept', () => {
    expect(readDoc({ kind: 'device', id: 'phone' })).toEqual({ kind: 'device', id: 'phone' })
    expect(readDoc({ kind: 'device', id: 7 })).toEqual(offer)
  })
})

test('a phone that says how round its glass is has its picture cut so', () => {
  const pixel = { width: 1080, height: 2400, os: 'android', corner: 104 }
  expect(cornerOf(pixel, { width: 270, height: 600 })).toBe(26)
  expect(cornerOf({ ...pixel, corner: 0 }, { width: 270, height: 600 })).toBeNull()
})

test('an iPhone’s picture has its own corners, whichever way it is held', () => {
  const pro = { width: 1206, height: 2622, os: 'ios' }
  expect(cornerOf(pro, { width: 201, height: 437 })).toBe(31)
  expect(cornerOf({ ...pro, width: 2622, height: 1206 }, { width: 437, height: 201 })).toBe(31)
  for (const other of [{ width: 750, height: 1334, os: 'ios' }, { ...pro, os: 'android' }, null])
    expect(cornerOf(other, { width: 201, height: 437 })).toBeNull()
})

describe('a place on the picture', () => {
  const at = { left: 100, top: 50, width: 200, height: 400 }
  test('is its share, held to the edges', () => {
    expect(placeOn({ clientX: 150, clientY: 250 }, at)).toEqual({ x: 0.25, y: 0.5 })
    expect(placeOn({ clientX: 0, clientY: 900 }, at)).toEqual({ x: 0, y: 1 })
    expect(placeOn({ clientX: 5, clientY: 5 }, { ...at, width: 0 })).toEqual({ x: 0, y: 0 })
  })

  test('is asked for in the display’s pixels, never past the device’s own', () => {
    expect(pixelsOf({ width: 300, height: 600 }, null, 2)).toEqual({ width: 600, height: 1200 })
    expect(pixelsOf({ width: 900, height: 600 }, { width: 1280, height: 800 }, 2)).toEqual({
      width: 1280,
      height: 800,
    })
  })
})
