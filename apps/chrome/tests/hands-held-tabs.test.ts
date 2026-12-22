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

  test('is not what a tab that closed or let go by itself is', async () => {
    const { held, end } = made()
    await held.hold(3)
    end(3, false)
    expect(await held.hold(3)).not.toBeNull()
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
})
