/**
 * The pages' own scripts as the shell calls them (`scripts.rs`, `hands.rs`, TERM-136): find in page
 * with its ask, the pick with its ask, the evidence function and the system's way back handed in,
 * and the agent's hands: the shim the probe posts through and a call of the probe. Each call is one
 * expression the page's web view runs; one that does not parse is never run, so the pick would end
 * at once with nothing picked. Parsed here; the hands' shim and call are run too, in a realm of
 * their own with a stand-in message handler, since the page itself is the twin's to show.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

/** Every system's page scripts (find, pick, evidence), and the Mac's own hands. */
const SCRIPTS = new URL('../src-tauri/src/pages/scripts/', import.meta.url)
const HANDS = new URL('../src-tauri/src/platform/macos/pages/scripts/', import.meta.url)
const read = (name: string): string =>
  readFileSync(new URL(name, name.startsWith('hands-') ? HANDS : SCRIPTS), 'utf8')

const parser = new Bun.Transpiler({ loader: 'js' })

/** Whether `code` parses as a script, without running it; else what the parser said. */
function parses(code: string): true | string {
  try {
    parser.transformSync(code)
    return true
  } catch (error) {
    return String(error)
  }
}

describe("the page's scripts, as the shell calls them", () => {
  test("the pick, its evidence and each system's way back handed in, parses", () => {
    const mac = '(body) => globalThis.webkit.messageHandlers.localixPages.postMessage(body)'
    const android = '(body) => globalThis.localixPages.postMessage(body)'
    for (const post of [mac, android])
      expect(parses(`${read('pick.js')}(7, ${read('evidence.js')}, ${post})`)).toBe(true)
  })

  test('letting go of a pick parses', () => {
    expect(parses(read('unpick.js'))).toBe(true)
  })

  test('find in page parses', () => {
    expect(parses(`${read('find.js')}(${JSON.stringify({ type: 'close' })})`)).toBe(true)
  })

  test("the hands' shim and a call of the probe parse", () => {
    expect(parses(`${read('hands-shim.js')}\n;PROBE\n;'installed'`)).toBe(true)
    const args = '("__dloop_call", "__CALL_KEY__", "7", "e-1", "snapshot", null)'
    expect(parses(`${read('hands-call.js')}${args}`)).toBe(true)
  })
})

/** A world of its own with a stand-in message handler, the shim put in. */
function world() {
  const posted: string[] = []
  const realm = createContext({
    JSON,
    Object,
    String,
    webkit: {
      messageHandlers: { localixPages: { postMessage: (body: string) => posted.push(body) } },
    },
  })
  runInContext('var globalThis = this', realm)
  runInContext(read('hands-shim.js'), realm)
  return { posted, run: (code: string): unknown => runInContext(code, realm) }
}

describe("the agent's hands in a page", () => {
  test("the probe's post reaches Localix's handler as a hands message, the first shim kept", () => {
    const { posted, run } = world()
    run(read('hands-shim.js'))
    run('ipc.postMessage("t0ken\\n{\\"ok\\":1,\\"id\\":\\"7\\"}")')
    expect(posted.map((body) => JSON.parse(body))).toEqual([
      { kind: 'hands', body: 't0ken\n{"ok":1,"id":"7"}' },
    ])
    expect(run('(() => { ipc.postMessage = null; return typeof ipc.postMessage })()')).toBe(
      'function',
    )
  })

  test('a call says whether the probe took it, or that the document has none yet', () => {
    const { run } = world()
    const call = `${read('hands-call.js')}("__dloop_call", "__CALL_KEY__", "7", "e-1", "snapshot", null)`
    expect(run(call)).toBe('missing')
    run(
      'var seen = []; this.__dloop_call = (...call) => (seen.push(call), call[0] === "__CALL_KEY__")',
    )
    expect(run(call)).toBe('called')
    expect(run('JSON.stringify(seen)')).toBe(
      JSON.stringify([['__CALL_KEY__', '7', 'e-1', 'snapshot', null]]),
    )
    const refused = `${read('hands-call.js')}("__dloop_call", "guess", "8", "", "ready", null)`
    expect(run(refused)).toBe('refused')
  })
})
