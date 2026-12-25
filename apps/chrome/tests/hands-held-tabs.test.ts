/**
 * The tabs the hands hold by Chrome's debugger: taken once and kept awake, let go a while after the
 * last call, never held on to after the person's Cancel; a page's own dialogs answered only for
 * the agent's calls, as they say, and left to the person otherwise.
 */
import { describe, expect, test } from 'bun:test'

import { ENDED, HeldTabs, STOPPED } from '../src/hands/held-tabs.ts'
import { letGoOfLeftovers } from '../src/hands/leftovers.ts'
import { failure, fakeDebug, fakeLinger } from './support/fake-debug.ts'

const made = (options: Parameters<typeof fakeDebug>[0] = {}, url = 'https://shop.example/') => {
  const fake = fakeDebug(options)
  const { linger, pass } = fakeLinger()
  return { ...fake, pass, held: new HeldTabs(fake.debug, async () => url, linger) }
}

const confirm = { type: 'confirm', message: 'Remove Dana?' }

describe('a tab held', () => {
  test('is taken once, in view and in focus for its page', async () => {
    const { held, attached, of } = made()
    const [one, two] = await Promise.all([held.hold(3), held.hold(3)])
    expect(one).toBe(two)
    expect(attached).toEqual([3])
    expect(of('Emulation.setFocusEmulationEnabled')).toEqual([{ enabled: true }])
    expect(held.has(3)).toBe(true)
  })

  test("reads the console of this computer's own pages alone", async () => {
    const away = made()
    await away.held.hold(3)
    expect(away.of('Runtime.enable')).toHaveLength(0)
    const local = made({}, 'http://localhost:5173/')
    await local.held.hold(3)
    expect(local.of('Runtime.enable')).toHaveLength(1)
  })

  test('is let go a while after the last call, not between two', async () => {
    const { held, detached, pass } = made()
    await held.hold(3)
    held.begin(3, null)
    held.begin(3, null)
    held.end(3)
    pass()
    expect(detached).toEqual([])
    held.end(3)
    held.begin(3, null)
    pass()
    expect(detached).toEqual([])
    held.end(3)
    pass()
    expect(detached).toEqual([3])
    expect(held.has(3)).toBe(false)
  })

  test('taken only to be read, it is let go as after a call, each read putting that off', async () => {
    const { held, detached, pass } = made()
    await held.hold(3)
    held.begin(3, null)
    await held.hold(3)
    pass()
    expect(detached).toEqual([])
    held.end(3)
    await held.hold(3)
    pass()
    expect(detached).toEqual([3])
    // Once: nothing waits for a tab that is not held.
    pass()
    expect(detached).toEqual([3])
  })

  test('let go of behind its back, it is taken again and the command sent once more', async () => {
    const { held, lost, attached, of } = made()
    const hold = await held.hold(3)
    lost.add(3)
    await hold?.send('Input.insertText', { text: 'a' })
    expect(attached).toEqual([3, 3])
    expect(of('Input.insertText')).toEqual([{ text: 'a' }])
    expect(of('Emulation.setFocusEmulationEnabled')).toHaveLength(2)
  })

  test('one Chrome gives to no debugger is none, and why is said once', async () => {
    const { held } = made({ refuse: 'Host access is restricted by policy' })
    expect(await held.hold(3)).toBeNull()
    expect(held.whyNot(3)).toBe('Host access is restricted by policy')
    await held.hold(3)
    expect(held.whyNot(3)).toBeNull()
  })
})

/** The session's memory, as Chrome keeps it from one run of the worker to the next. */
const memory = () => {
  let items: Readonly<Record<string, unknown>> = {}
  const get = async (key: string) => ({ [key]: items[key] })
  return { get, set: async (more: typeof items) => void (items = { ...items, ...more }) }
}

describe('what a run of the worker left held', () => {
  test('is let go by the next one, and nothing that others hold', async () => {
    const kept = memory()
    const before = made()
    await letGoOfLeftovers(before.held, before.debug, kept)
    await before.held.hold(3)
    await before.held.hold(4)
    await before.held.release(4)
    // Chrome ends the worker here; a panel holds tab 7.
    const after = made()
    await letGoOfLeftovers(after.held, after.debug, kept)
    expect(after.detached).toEqual([3])
    // The run after that finds nothing left.
    const last = made()
    await letGoOfLeftovers(last.held, last.debug, kept)
    expect(last.detached).toEqual([])
  })
})

describe("the person's Cancel on Chrome's bar", () => {
  test('ends the agent’s work until they say to go on', async () => {
    const { held, end, attached } = made()
    await held.hold(3)
    end(3, true)
    expect(held.has(3)).toBe(false)
    expect(await failure(held.hold(3))).toBe(ENDED)
    held.resume()
    expect(await held.hold(3)).not.toBeNull()
    expect(attached).toEqual([3, 3])
  })

  test('beside a chat ends it in every tab, a new one too, until their next word', async () => {
    const { held, end } = made()
    held.cancelEndsAll()
    await held.hold(3)
    end(3, true)
    expect(await failure(held.hold(4))).toBe(ENDED)
    expect(() => held.allowed(null)).toThrow(ENDED)
    held.resume()
    expect(await held.hold(4)).not.toBeNull()
  })

  test('with no chat beside keeps the agent out of that tab alone', async () => {
    const { held, end } = made()
    await held.hold(3)
    end(3, true)
    expect(() => held.allowed(3)).toThrow(ENDED)
    held.allowed(null)
    expect(await held.hold(4)).not.toBeNull()
  })

  test('Stop lets go of all at once and takes none until they go on', async () => {
    const { held, detached } = made()
    await held.hold(3)
    held.begin(3, null)
    held.stop()
    expect(detached).toEqual([3])
    expect(await failure(held.hold(4))).toBe(STOPPED)
    held.resume()
    expect(await held.hold(4)).not.toBeNull()
  })

  test('a turn that ended lets go of the tabs no call runs in', async () => {
    const { held, detached } = made()
    await held.hold(3)
    await held.hold(4)
    held.begin(4, null)
    held.rest()
    expect(detached).toEqual([3])
  })

  test('ends the calls under way in every tab, also once they said to go on', async () => {
    for (const [how, why] of [
      ['cancel', ENDED],
      ['stop', STOPPED],
    ] as const) {
      const { held, end } = made()
      await held.hold(3)
      const goesOn = held.callBegins()
      goesOn()
      if (how === 'cancel') end(3, true)
      else held.stop()
      expect(goesOn).toThrow(why)
      held.resume()
      expect(goesOn).toThrow(why)
      // The next call is one they said to make.
      held.callBegins()()
    }
  })

  test('is not what a tab that closed or let go by itself is', async () => {
    const { held, end } = made()
    await held.hold(3)
    end(3, false)
    expect(await held.hold(3)).not.toBeNull()
  })
})

/** Chrome's giving of a tab, which waits from `shut` to `open`. */
function gate() {
  const { promise, resolve: open } = Promise.withResolvers<void>()
  let closed = false
  return {
    until: async () => (closed ? promise : undefined),
    shut: () => void (closed = true),
    open,
  }
}

describe("the person's word as Chrome is giving a tab", () => {
  test('Stop leaves the tab not held, and the call goes no further', async () => {
    for (const [options, left] of [
      [{}, [3]],
      [{ refuse: 'Host access is restricted by policy' }, []],
    ] as const) {
      const { until, shut, open } = gate()
      const { held, detached } = made({ ...options, until })
      shut()
      const calls = [failure(held.hold(3)), failure(held.hold(3))]
      held.stop()
      open()
      expect(await Promise.all(calls)).toEqual([STOPPED, STOPPED])
      expect(held.has(3)).toBe(false)
      expect(detached).toEqual([...left])
      held.resume()
      expect(await failure(held.hold(3))).toBe('no error')
    }
  })

  test('Stop as a tab lost to another is taken again sends nothing more there', async () => {
    const { until, shut, open } = gate()
    const { held, lost, detached, of } = made({ until })
    const hold = await held.hold(3)
    shut()
    lost.add(3)
    const call = failure(hold?.send('Input.insertText', { text: 'a' }) ?? Promise.resolve())
    await Bun.sleep(0)
    held.stop()
    open()
    expect(await call).toBe(STOPPED)
    expect(of('Input.insertText')).toEqual([])
    // Once by Stop, once for what Chrome gave after it.
    expect(detached).toEqual([3, 3])
  })

  test('Cancel in one tab ends the call another is being taken for', async () => {
    const { until, shut, open } = gate()
    const { held, end, detached } = made({ until })
    held.cancelEndsAll()
    await held.hold(3)
    shut()
    const call = failure(held.hold(4))
    end(3, true)
    open()
    expect(await call).toBe(ENDED)
    expect(detached).toEqual([4])
  })
})

/** How the page's dialogs were answered, in order. */
const answers = (of: (method: string) => unknown[]) => of('Page.handleJavaScriptDialog')

describe("a page's own dialog", () => {
  test('is refused in the agent’s call and told, or answered as the call says', async () => {
    const { held, tell, of } = made()
    await held.hold(3)
    held.begin(3, null)
    tell(3, 'Page.javascriptDialogOpening', confirm)
    held.end(3)
    held.begin(3, { accept: true, text: null })
    tell(3, 'Page.javascriptDialogClosed')
    tell(3, 'Page.javascriptDialogOpening', {
      type: 'prompt',
      message: 'Name',
      defaultPrompt: 'Team',
    })
    expect(answers(of)).toEqual([
      { accept: false, promptText: '' },
      { accept: true, promptText: 'Team' },
    ])
    expect(held.now(3)?.watch.drain()).toEqual([
      {
        kind: 'dialog',
        text: 'a confirm: "Remove Dana?", answered Cancel (to agree, do it again with `dialog`: "accept")',
      },
      { kind: 'dialog', text: 'a prompt: "Name", answered OK' },
    ])
  })

  test('an alert is read and closed', async () => {
    const { held, tell, of } = made()
    await held.hold(3)
    held.begin(3, null)
    tell(3, 'Page.javascriptDialogOpening', { type: 'alert', message: 'Hello' })
    expect(answers(of)).toEqual([{ accept: true, promptText: '' }])
  })

  test('one the person’s own press opened is left to them, and said to the next call', async () => {
    const { held, tell, of } = made()
    await held.hold(3)
    tell(3, 'Page.javascriptDialogOpening', confirm)
    expect(answers(of)).toEqual([])
    expect(() => held.begin(3, null)).toThrow('the page shows a confirm, "Remove Dana?", and waits')
    held.begin(3, { accept: true, text: null })
    expect(answers(of)).toEqual([{ accept: true, promptText: '' }])
  })

  test('up, keeps its tab held, so that an answer asked for late reaches it', async () => {
    const { held, detached, tell, pass, of } = made()
    await held.hold(3)
    tell(3, 'Page.javascriptDialogOpening', confirm)
    expect(() => held.begin(3, null)).toThrow('and waits')
    // The agent asks the person: its turn is over, and a while goes by.
    held.rest()
    pass()
    expect(detached).toEqual([])
    await held.hold(3)
    held.begin(3, { accept: true, text: null })
    expect(of('Page.handleJavaScriptDialog')).toEqual([{ accept: true, promptText: '' }])
    held.end(3)
    pass()
    expect(detached).toEqual([3])
  })

  test('answered by the person, lets the tab go a while after', async () => {
    const { held, detached, tell, pass } = made()
    await held.hold(3)
    tell(3, 'Page.javascriptDialogOpening', confirm)
    expect(() => held.begin(3, null)).toThrow('and waits')
    pass()
    tell(3, 'Page.javascriptDialogClosed')
    expect(detached).toEqual([])
    pass()
    expect(detached).toEqual([3])
  })
})
