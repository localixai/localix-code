/**
 * How a call reaches the probe in a tab and comes back (`probe-link.ts`), against a fake Chrome
 * whose `executeScript` runs the function as Chrome does, serialized into the tab's isolated
 * world (here a realm of its own): the replies routed by id, the probe put in again when the
 * document changed, the page's notices drained, and a call that is never answered timed out.
 */
import { describe, expect, test } from 'bun:test'
import { createContext, runInContext } from 'node:vm'

import type { Injector } from '../src/hands/probe-link.ts'
import { ProbeLink } from '../src/hands/probe-link.ts'

/** What `work` failed with, or `no error`. */
const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

/** A stand-in for the probe bundle: answers `ready`, `echo` and never `hang`, as evaluate.ts does. */
const PROBE = `
Object.defineProperty(window, '__dloop_call', { value(key, id, word, name, args) {
  if (key !== '__CALL_KEY__') return false
  if (name === 'hang') return true
  const body = name === 'fail' ? { err: 'stale: the element is gone' } : { ok: name === 'ready' ? 'complete' : args }
  Promise.resolve().then(() => window.ipc.postMessage('__TOKEN__\\n' + JSON.stringify({ ...body, id, word, told: [{ kind: 'said', text: 'Saved' }] })))
  return true
} })
`

/** A tab whose document can be replaced, and the injector Chrome would be. */
function fakeTab() {
  const made = { realms: 0, files: 0 }
  let realm = createContext({})
  const fresh = () => {
    const sandbox: Record<string, unknown> = { setTimeout, clearTimeout, JSON, Promise, Map }
    sandbox['window'] = sandbox
    realm = createContext(sandbox)
    made.realms++
  }
  fresh()
  const injector: Injector = {
    run: async (_tab, func, args) =>
      (await runInContext(`(${func.toString()})(...${JSON.stringify(args)})`, realm)) as never,
    file: async () => {
      made.files++
      runInContext(PROBE, realm)
    },
  }
  return { injector, made, navigate: fresh }
}

describe('ProbeLink', () => {
  test('puts the probe in once and answers each call by its id', async () => {
    const tab = fakeTab()
    const link = new ProbeLink(tab.injector)
    expect(await link.call(7, 'ready', null)).toBe('complete')
    expect(await link.call(7, 'echo', { a: 1 })).toEqual({ a: 1 })
    expect(tab.made.files).toBe(1)
    expect(link.told(7)).toEqual([
      { kind: 'said', text: 'Saved' },
      { kind: 'said', text: 'Saved' },
    ])
    expect(link.told(7)).toEqual([])
  })

  test('a new document gets the probe again', async () => {
    const tab = fakeTab()
    const link = new ProbeLink(tab.injector)
    await link.call(7, 'ready', null)
    tab.navigate()
    expect(await link.call(7, 'ready', null)).toBe('complete')
    expect(tab.made.files).toBe(2)
  })

  test("the probe's error is the call's", async () => {
    const link = new ProbeLink(fakeTab().injector)
    expect(await failure(link.call(7, 'fail', null))).toContain('stale: the element is gone')
  })

  test('a call never answered ends with why', async () => {
    const link = new ProbeLink(fakeTab().injector, 30)
    expect(await failure(link.call(7, 'hang', null))).toContain(
      'the page did not answer `hang` within 0.03 s',
    )
  })

  test('a page Chrome lets no extension into says so', async () => {
    const link = new ProbeLink({
      run: async () => {
        throw new Error('Cannot access a chrome:// URL')
      },
      file: async () => {},
    })
    expect(await failure(link.call(7, 'ready', null))).toContain(
      'this page cannot be acted in: Cannot access a chrome:// URL',
    )
  })
})
