/**
 * An agent signing in by its own program (a `terminal` way), as every host sees it: the daemon
 * runs it on a terminal of its own (`terminals/open`, source `signIn`, no folder named), its frames
 * become the screen in the view, what the person types goes back as key events, Cancel closes it,
 * and a program that ends with 0 has the agent asked how it stands. One way of the agent's own is
 * still asked of the agent.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId, rowText, screenLines } from '@localix-code/contracts'

import { Driver, must } from './support/driver.ts'

const CLI = must(harnessId('localix-cli'))

const withWays = {
  jsonrpc: '2.0',
  method: '_ai.localix/harnesses/changed',
  params: {
    changed: [],
    harnesses: [
      {
        id: 'localix-cli',
        name: 'Localix CLI',
        state: 'ready',
        authMethods: [
          { id: 'openrouter', name: 'OpenRouter', kind: 'agent' },
          { id: 'cli', name: 'In a terminal', kind: 'terminal' },
        ],
      },
    ],
  },
}

const frame = (terminalId: string, full: boolean, lines: unknown[]) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/terminals/frame',
  params: {
    terminalId,
    cols: 60,
    rows: 20,
    full,
    lines,
    styles: [{ fg: '#ff0000', bold: true }],
    cursor: { x: 2, y: 1, shape: 'block', blinking: false },
    alternate: false,
    scroll: { total: 20, offset: 0, len: 20 },
  },
})

const exited = (terminalId: string, code: number) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/terminals/exited',
  params: { terminalId, code },
})

/** A program way taken and the daemon's terminal opened as `t-1`. */
function running(): Driver {
  const driver = new Driver().ready()
  driver.line(withWays)
  driver.intent({ type: 'agent.signin', id: CLI, method: 'cli' })
  driver.answer('_ai.localix/terminals/open', { terminalId: 't-1' })
  return driver
}

describe('an agent’s sign-in program on the daemon’s terminal', () => {
  test('a terminal way is opened by the daemon, with no folder; an own way asks the agent', () => {
    const driver = new Driver().ready()
    driver.line(withWays)
    driver.intent({ type: 'agent.signin', id: CLI, method: 'cli' })
    expect(driver.last('_ai.localix/terminals/open')?.params).toEqual({
      source: { kind: 'signIn', harnessId: 'localix-cli', methodId: 'cli' },
      cols: 60,
      rows: 32,
    })
    expect(driver.count('auth/login')).toBe(0)
    expect(driver.view.agents.terminal?.state).toEqual({ at: 'opening' })
    driver.intent({ type: 'agent.signin', id: CLI, method: 'openrouter' })
    expect(driver.count('auth/login')).toBe(1)
  })

  test('its frames are its screen: a full one, then the rows that changed, looks resolved', () => {
    const driver = running()
    driver.line(frame('t-1', true, [{ id: 1, y: 0, spans: [{ x: 0, text: 'Provider' }] }]))
    driver.line(frame('t-1', false, [{ id: 2, y: 1, spans: [{ x: 2, text: 'OpenAI', style: 0 }] }]))
    const screen = must(driver.view.agents.terminal).screen
    expect(screen.lines.map(rowText).slice(0, 2)).toEqual(['Provider', '  OpenAI'])
    expect(screen.lines[1]?.[0]?.look).toEqual({ fg: '#ff0000', bold: true })
    expect(screen.cursor).toEqual({ x: 2, y: 1, shape: 'block', blinking: false })
    // Another terminal's frame is not this one's.
    driver.line(frame('t-9', true, []))
    expect(rowText(must(driver.view.agents.terminal).screen.lines[0] ?? [])).toBe('Provider')
  })

  test('what the person types goes to the program as key events', () => {
    const driver = running()
    const mods = { shift: false, ctrl: true, alt: false, meta: false }
    driver.intent({
      type: 'agent.signin.keys',
      id: CLI,
      keys: [
        { type: 'text', text: 'sk-1' },
        { type: 'key', code: 'KeyC', text: 'c', mods, optionMeta: false },
      ],
    })
    expect(driver.last('_ai.localix/terminals/input')?.params).toEqual({
      terminalId: 't-1',
      events: [
        { type: 'text', text: 'sk-1' },
        { type: 'key', code: 'KeyC', text: 'c', mods: { ctrl: true } },
      ],
    })
  })

  test('the program is drawn to the place that shows it, asked once for a size', () => {
    const driver = running()
    const size = { type: 'agent.signin.size', id: CLI, cols: 100, rows: 30 } as const
    driver.intent(size)
    expect(driver.last('_ai.localix/terminals/resize')?.params).toEqual({
      terminalId: 't-1',
      cols: 100,
      rows: 30,
    })
    driver.line({
      ...frame('t-1', true, []),
      params: { ...frame('t-1', true, []).params, cols: 100, rows: 30 },
    })
    driver.intent(size)
    expect(driver.count('_ai.localix/terminals/resize')).toBe(1)
  })
})

describe('an agent’s sign-in program put away or ended', () => {
  test('Cancel closes its terminal and puts it away', () => {
    const driver = running()
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    expect(driver.last('_ai.localix/terminals/close')?.params).toEqual({ terminalId: 't-1' })
    expect(driver.view.agents.terminal).toBeNull()
  })

  test('cancelled before the daemon answered, the terminal it opens is closed', () => {
    const driver = new Driver().ready()
    driver.line(withWays)
    driver.intent({ type: 'agent.signin', id: CLI, method: 'cli' })
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    driver.answer('_ai.localix/terminals/open', { terminalId: 't-2' })
    expect(driver.last('_ai.localix/terminals/close')?.params).toEqual({ terminalId: 't-2' })
    expect(driver.view.agents.terminal).toBeNull()
  })

  test('ended with 0, the agent is asked how it stands; its last screen stays', () => {
    const driver = running()
    driver.line(exited('t-1', 0))
    expect(driver.view.agents.terminal?.state).toEqual({
      at: 'ended',
      terminal: 't-1',
      end: { code: 0, signal: null },
      agent: 'asked',
    })
    expect(driver.last('auth/status')?.params).toEqual({
      _meta: { 'ai.localix/harness': { id: 'localix-cli' } },
    })
  })

  test('an agent that cannot say how it stands leaves the program ended, not checked forever', () => {
    const driver = running()
    driver.line(exited('t-1', 0))
    driver.fail('auth/status', -32601, 'method not found')
    expect(driver.view.agents.terminal?.state).toMatchObject({ at: 'ended', agent: 'silent' })
  })

  test('an agent that answers has said how it stands, signed in or not', () => {
    const driver = running()
    driver.line(exited('t-1', 0))
    driver.answer('auth/status', { state: 'unauthenticated' })
    expect(driver.view.agents.terminal?.state).toMatchObject({ at: 'ended', agent: 'said' })
    expect(driver.view.agents.signedIn[CLI]).not.toBe('authenticated')
  })

  test('a row that goes on in the next is kept as wrapped, so a long address reads whole', () => {
    const driver = running()
    driver.line(
      frame('t-1', true, [
        { id: 1, y: 0, wrapped: true, spans: [{ x: 0, text: 'https://example.com/login?a=' }] },
        { id: 2, y: 1, spans: [{ x: 0, text: 'b&c=d' }] },
        { id: 3, y: 2, spans: [{ x: 0, text: 'Waiting…' }] },
      ]),
    )
    const screen = driver.view.agents.terminal?.screen
    expect(screen?.wrapped.slice(0, 3)).toEqual([true, false, false])
    expect(screen ? screenLines(screen).slice(0, 2) : []).toEqual([
      'https://example.com/login?a=b&c=d',
      'Waiting…',
    ])
  })

  test('ended otherwise, nobody is asked; one the daemon refused says why', () => {
    const driver = running()
    const asked = driver.count('auth/status')
    driver.line(exited('t-1', 1))
    expect(driver.count('auth/status')).toBe(asked)
    const refused = new Driver().ready()
    refused.line(withWays)
    refused.intent({ type: 'agent.signin', id: CLI, method: 'cli' })
    refused.fail('_ai.localix/terminals/open', -32602, 'not a terminal sign-in method')
    expect(refused.view.agents.terminal?.state).toEqual({
      at: 'failed',
      why: 'not a terminal sign-in method',
    })
  })
})
