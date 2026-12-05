/**
 * The updates as the page reads them from the app's shell: the app's update in each of its
 * states, the automatic setting, the last look; and a server's versions, what is newer for it
 * (urgent, taken back) and the steps of an update, all read at the edge with anything else
 * dropped.
 */
import { describe, expect, test } from 'bun:test'

import { catalogOf, serverOf } from '../src/local-wire.ts'
import { UPDATE_EVENT, UPDATE_LAYERS, updateLayerOf, updateStateOf } from '../src/update-wire.ts'

const state = (app: unknown) => ({
  version: '0.1.0',
  app,
  auto: true,
  checking: false,
  checked: 1_733_400_000,
  error: null,
  signed: true,
})

describe("the app's update", () => {
  test('each state reads whole', () => {
    expect(updateStateOf(state({ state: 'current' }))?.app).toEqual({ state: 'current' })
    expect(
      updateStateOf(state({ state: 'available', to: '0.2.0', size: 31_000_000, urgent: true }))
        ?.app,
    ).toEqual({ state: 'available', to: '0.2.0', size: 31_000_000, urgent: true })
    expect(updateStateOf(state({ state: 'downloading', to: '0.2.0', done: 1.7 }))?.app).toEqual({
      state: 'downloading',
      to: '0.2.0',
      done: 1,
    })
    expect(updateStateOf(state({ state: 'asked', to: '0.2.0' }))?.app.state).toBe('asked')
    expect(updateStateOf(state({ state: 'failed', why: 'did not match' }))?.app).toEqual({
      state: 'failed',
      to: null,
      why: 'did not match',
    })
  })

  test('the look and the setting read, the time in milliseconds', () => {
    const read = updateStateOf({ ...state({ state: 'current' }), auto: false, error: 'offline' })
    expect(read?.checked).toBe(1_733_400_000_000)
    expect(read?.auto).toBe(false)
    expect(read?.error).toBe('offline')
    expect(read?.signed).toBe(true)
    expect(updateStateOf({ ...state({ state: 'current' }), auto: undefined })?.auto).toBe(true)
  })

  test('what does not read is dropped', () => {
    expect(updateStateOf(state({ state: 'installing', to: '0.2.0' }))).toBeNull()
    expect(updateStateOf(state({ state: 'available', to: '0.2.0' }))).toBeNull()
    expect(updateStateOf({ app: { state: 'current' } })).toBeNull()
    expect(updateStateOf('nonsense')).toBeNull()
  })

  test('the shell tells the state by one event', () => {
    expect(UPDATE_EVENT).toBe('update://state')
  })

  test('a layer is a word the shell knows', () => {
    expect(UPDATE_LAYERS).toEqual(['all', 'system', 'localixd', 'claude', 'codex', 'llx'])
    expect(updateLayerOf('localixd')).toBe('localixd')
    expect(updateLayerOf('codex')).toBe('codex')
    expect(updateLayerOf('kernel')).toBeNull()
  })
})

describe("a server's updates", () => {
  const server = {
    id: 'ab12cd',
    name: 'This phone',
    agents: ['claude'],
    port: 43001,
    phase: 'running',
    installed: true,
    waiting: true,
    versions: {
      ubuntu: '24.04.5',
      localixd: '0.5.1',
      system: '1',
      agents: { claude: '2.1.0', cursor: '1.0.0' },
      refused: { version: '0.6.0', why: 'localixd 0.6.0 did not start' },
    },
    offer: {
      urgent: true,
      layers: [
        { layer: 'localixd', from: '0.5.1', to: '0.6.1', urgent: true, refused: false },
        { layer: 'agent', agent: 'claude', from: '2.1.0', to: '2.1.30', urgent: false },
        { layer: 'agent', to: '9' },
        { layer: 'kernel', to: '6.1' },
      ],
    },
    job: {
      share: 0.2,
      steps: [
        { step: 'update-system', label: 'System packages', state: 'done' },
        { step: 'update-agent', agent: 'claude', label: 'Claude Code', state: 'running' },
        { step: 'update-localixd', label: 'localixd 0.6.1', state: 'waiting' },
        { step: 'start', label: 'Start', state: 'waiting' },
      ],
    },
  }

  test('its versions, what is newer and its update steps read', () => {
    const read = serverOf(server)
    expect(read?.versions.localixd).toBe('0.5.1')
    expect(read?.versions.node).toBeNull()
    expect(read?.versions.agents).toEqual({ claude: '2.1.0' })
    expect(read?.versions.refused?.version).toBe('0.6.0')
    expect(read?.offer.layers.map((layer) => [layer.layer, layer.to])).toEqual([
      ['localixd', '0.6.1'],
      ['agent', '2.1.30'],
    ])
    expect(read?.offer.urgent).toBe(true)
    expect(read?.waiting).toBe(true)
    expect(read?.job?.steps.map((step) => step.step)).toEqual([
      'update-system',
      'update-agent',
      'update-localixd',
      'start',
    ])
  })

  test('a server from before updates reads with nothing held and nothing newer', () => {
    const { versions: _v, offer: _o, waiting: _w, ...before } = server
    const read = serverOf(before)
    expect(read?.offer).toEqual({ layers: [], urgent: false })
    expect(read?.versions.refused).toBeNull()
    expect(read?.waiting).toBe(false)
  })

  test('the catalog says whether the prepared system is on the phone', () => {
    expect(catalogOf({ base: 129_892_478, ready: true, agents: [], keys: [] })?.ready).toBe(true)
    expect(catalogOf({ base: 129_892_478, agents: [], keys: [] })?.ready).toBe(false)
  })
})
