/**
 * How an act takes what the probe and the debugger answer it (`page-acting.ts`, `real-acts.ts`,
 * `real-upload.ts`), an answer that says nothing included: a page is held awake only when it says
 * it is out of sight, a field is typed the other way only when it says it kept nothing, files go by
 * the page's chooser when the control took none and are dropped when no chooser came, a page's
 * dialog is answered as the call said, over an act and over an address alike, and an act that is
 * done is told so whatever came of its tab after it.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { ProbeAct } from '@localix-code/hands'

import { HeldTabs, STOPPED } from '../src/hands/held-tabs.ts'
import { awake } from '../src/hands/page-acting.ts'
import { chromePage } from '../src/hands/page-port.ts'
import { ProbeLink } from '../src/hands/probe-link.ts'
import { carryOut } from '../src/hands/real-acts.ts'
import { failure, fakeDebug, fakeLinger, until } from './support/fake-debug.ts'

const TAB = 3

const files = async (paths: readonly string[]) =>
  paths.map((path) => ({ path, name: 'a.csv', data: 'aGk=' }))

/** Tab 3 over a fake debugger, its probe answering each call by name (null where it says none);
 *  a list is answered one at a time. */
function tabWith(answers: Readonly<Record<string, unknown>>) {
  const fake = fakeDebug()
  const calls: { name: string; args: unknown }[] = []
  const link = new ProbeLink({
    run: async (_where, func, args) => {
      if (func.name !== 'callProbe') return undefined
      const { name, args: asked } = args[0] as { name: string; args: unknown }
      const nth = calls.filter((one) => one.name === name).length
      calls.push({ name, args: asked })
      const said = answers[name]
      return { ok: (Array.isArray(said) ? said[nth] : said) ?? null } as never
    },
    file: async () => undefined,
  })
  const { linger, pass } = fakeLinger()
  const held = new HeldTabs(fake.debug, async () => 'https://a.example/', linger)
  const act = async (one: Partial<ProbeAct> & Pick<ProbeAct, 'op'>) => {
    const hold = await held.hold(TAB)
    if (hold === null) throw new Error('not held')
    return carryOut({ tab: TAB, link, hold, files }, { ref: 'e1', epoch: '1', ...one })
  }
  return { ...fake, link, held, calls, act, pass }
}

describe('a page before it is read', () => {
  for (const [said, answer, taken] of [
    ['out of sight is held', { state: 'complete', seen: false }, [TAB]],
    ['in sight is not', { state: 'complete', seen: true }, []],
    ['that says nothing of it is not', 'complete', []],
  ] as const) {
    test(said, async () => {
      const { link, held, attached } = tabWith({ ready: answer })
      await awake(TAB, { link, held })
      expect(attached).toEqual([...taken])
    })
  }

  test('is let go a while after the last of its reads, none of them an act', async () => {
    const snapshot = { url: '', title: '', epoch: '1', outline: '' }
    const { link, held, attached, detached, pass } = tabWith({ ready: { seen: false }, snapshot })
    const page = chromePage(TAB, { link, held, mac: async () => true, files })
    await failure(page.snapshot())
    await failure(page.snapshot())
    expect(attached).toEqual([TAB])
    expect(detached).toEqual([])
    pass()
    expect(detached).toEqual([TAB])
  })
})

describe('a field filled', () => {
  const grab = { text: 'ab', keyed: true }

  test('that says it kept nothing is typed the other way, once', async () => {
    const { act, of } = tabWith({ grab, kept: { kept: false } })
    await act({ op: 'type', value: 'ab' })
    expect(of('Input.dispatchKeyEvent')).toHaveLength(4)
    expect(of('Input.insertText')).toEqual([{ text: 'ab' }])
  })

  for (const kept of [null, {}, { kept: true }]) {
    test(`that answers ${JSON.stringify(kept)} is typed once`, async () => {
      const { act, of } = tabWith({ grab, kept })
      await act({ op: 'type', value: 'ab' })
      expect(of('Input.dispatchKeyEvent')).toHaveLength(4)
      expect(of('Input.insertText')).toEqual([])
    })
  }
})

describe('files given', () => {
  const upload = { op: 'upload', value: '/tmp/a.csv' } as const
  const aim = { x: 1, y: 2 }
  const choosers = [{ enabled: true }, { enabled: false }]

  test('to a field that takes them open no chooser', async () => {
    const { act, of } = tabWith({ give: { given: true }, aim })
    await act(upload)
    expect(of('Page.setInterceptFileChooserDialog')).toEqual([])
  })

  test('to a button that opens no chooser are dropped on it', async () => {
    const { act, of, tell, calls } = tabWith({ give: [null, { given: true }], aim })
    const done = act(upload)
    await until(() => of('Input.dispatchMouseEvent').length === 3)
    tell(TAB, 'Page.fileChooserOpened', {})
    await done
    expect(of('DOM.resolveNode')).toEqual([])
    expect(of('Page.setInterceptFileChooserDialog')).toEqual(choosers)
    const gives = calls.filter(({ name }) => name === 'give').map(({ args }) => args)
    expect(gives).toMatchObject([{ drop: false }, { drop: true }])
  })

  test('to a button go to the field its chooser is for', async () => {
    const { act, of, tell } = tabWith({ aim })
    const done = failure(act(upload))
    await until(() => of('Input.dispatchMouseEvent').length === 3)
    tell(TAB, 'Page.fileChooserOpened', { backendNodeId: 12 })
    await done
    expect(of('DOM.resolveNode')).toEqual([{ backendNodeId: 12 }])
    expect(of('Page.setInterceptFileChooserDialog')).toEqual(choosers)
  })
})

test('a drag the probe gave no end is not begun', async () => {
  const { act, of } = tabWith({ aim: { x: 1, y: 2 } })
  expect(await failure(act({ op: 'drag', value: 'e2' }))).toBe('a drag needs a place to let go')
  expect(of('Input.dispatchMouseEvent')).toEqual([])
})

/** An event of Chrome's that never comes. */
const event = () => ({ addListener: () => undefined, removeListener: () => undefined })

const real = (globalThis as { chrome?: unknown }).chrome
/** What Chrome does as an address is loaded. */
let loading: (() => void) | null = null
beforeEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = {
    tabs: {
      update: async () => {
        loading?.()
        throw new Error('no address')
      },
      onUpdated: event(),
      onRemoved: event(),
    },
    webNavigation: {
      onBeforeNavigate: event(),
      onCommitted: event(),
      onDOMContentLoaded: event(),
      onErrorOccurred: event(),
    },
  }
})
afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = real
})

/** Tab 3, whose page asks as it is acted in, each dialog answered as `said`. */
const opened = async (
  said: Parameters<NonNullable<ReturnType<typeof chromePage>['dialog']>>[0],
) => {
  const tab = tabWith({})
  await tab.held.hold(TAB)
  const { link, held, tell, of } = tab
  const confirm = () =>
    tell(TAB, 'Page.javascriptDialogOpening', { type: 'confirm', message: 'Sure?' })
  loading = confirm
  const parts = { link, held, mac: async () => (confirm(), false), files }
  const page = chromePage(TAB, parts)
  page.dialog?.(said)
  return { page, answers: () => of('Page.handleJavaScriptDialog') }
}

describe("a page's dialog", () => {
  test('is answered over an act as the call said, refused when it said nothing', async () => {
    const agreed = await opened({ accept: true, text: null })
    await failure(agreed.page.keys([], 0))
    expect(agreed.answers()).toEqual([{ accept: true, promptText: '' }])
    const silent = await opened(null)
    await failure(silent.page.keys([], 0))
    expect(silent.answers()).toEqual([{ accept: false, promptText: '' }])
  })

  test('is answered over an address as the call said, agreed to when it said nothing', async () => {
    const refused = await opened({ accept: false, text: null })
    expect(await failure(refused.page.goto('https://b.example/'))).toBe('no address')
    expect(refused.answers()).toEqual([{ accept: false, promptText: '' }])
    const silent = await opened(null)
    await failure(silent.page.goto('https://b.example/'))
    expect(silent.answers()).toEqual([{ accept: true, promptText: '' }])
  })
})

/** A key pressed in tab 3, its page settling only once `settle` is called. */
const pressing = async () => {
  const { promise: settled, resolve: settle } = Promise.withResolvers<void>()
  const tab = tabWith({})
  const { link, held } = tab
  await held.hold(TAB)
  const call = link.call.bind(link)
  let settling = false
  link.call = async (where, name, args, frame) => {
    if (name !== 'settle') return call(where, name, args, frame)
    settling = true
    await settled
    return { navigating: false }
  }
  const page = chromePage(TAB, { link, held, mac: async () => true, files })
  const done = page.keys(['a'], 0)
  await until(() => settling)
  return { ...tab, page, done, settle }
}

describe('an act that is done', () => {
  test('is told so though the person stopped the agent, and the next look says they did', async () => {
    const { held, page, done, settle } = await pressing()
    held.stop()
    settle()
    expect(await done).toBe(1)
    expect(await failure(page.snapshot())).toBe(STOPPED)
    expect(await failure(page.keys(['a'], 0))).toBe(STOPPED)
  })

  test('is told so though its tab closed as it settled', async () => {
    const { held, done, settle } = await pressing()
    held.forget(TAB)
    settle()
    expect(await done).toBe(1)
  })
})
