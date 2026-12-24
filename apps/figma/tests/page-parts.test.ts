/**
 * The page's half with the file behind a port: an ask meets its own answer and no frame of the
 * page's own is heard as Figma; the agent's tools read the layer named, or the selection; and a chip names its layers.
 */
import { expect, test } from 'bun:test'

import type { AnyAsk, ToPlugin } from '../src/bridge.ts'
import { figmaTools } from '../src/page/agent-tools.ts'
import { refOf } from '../src/page/intents.ts'
import { keptOf, taken } from '../src/page/kept-pairing.ts'
import type { PluginPort, Told } from '../src/page/plugin-port.ts'
import { isInside, pluginPort } from '../src/page/plugin-port.ts'

function around() {
  const sent: ToPlugin[] = []
  const heard: { say?: (own: boolean, data: unknown) => void } = {}
  const parent = {
    postMessage: (message: unknown) =>
      void sent.push((message as { readonly pluginMessage: ToPlugin }).pluginMessage),
  }
  const port = pluginPort({ parent, hear: (listener) => void (heard.say = listener) })
  /** A message come to the page; `own` when a frame of the page's own sent it. */
  const say = (message: unknown, own = false): void => heard.say?.(own, { pluginMessage: message })
  return { port, sent, say }
}

test('answers in any order each reach the ask they are of', async () => {
  const { port, sent, say } = around()
  const words = port.ask('outline', { of: ['1:2'] })
  const svg = port.ask('svg', { id: null })
  expect(sent.map((message) => (message.type === 'ask' ? message.what : null))).toEqual([
    { kind: 'outline', of: ['1:2'] },
    { kind: 'svg', id: null },
  ])
  say({ type: 'refused', ask: 2, why: 'nothing is selected' })
  say({ type: 'answered', ask: 1, answer: 'frame' })
  expect(await words).toBe('frame')
  expect(svg).rejects.toThrow('nothing is selected')
})

test('a frame the page itself holds is never heard as Figma', () => {
  const { port, say } = around()
  const heard: Told[] = []
  const stop = port.hear((message) => heard.push(message))
  say({ type: 'selection', selection: null }, true)
  expect(heard).toEqual([])
  say({ type: 'selection', selection: null })
  expect(heard).toHaveLength(1)
  stop()
  say({ type: 'selection', selection: null })
  expect(heard).toHaveLength(1)
})

function tools(answers: Readonly<Record<string, unknown>>, draws = true) {
  const asked: AnyAsk[] = []
  const ask = (async (kind: string, what: object) => {
    asked.push({ kind, ...what } as AnyAsk)
    return answers[kind]
  }) as PluginPort['ask']
  return { box: figmaTools({ ask }, draws), asked }
}

test('a frame is the page’s own at any depth, and a window around it never is', () => {
  interface Frame {
    parent: Frame
  }
  const top = {} as Frame
  top.parent = top
  const outer: Frame = { parent: top }
  const page: Frame = { parent: outer }
  const child: Frame = { parent: page }
  const grandchild: Frame = { parent: child }
  expect([child, grandchild].map((frame) => isInside(page, frame))).toEqual([true, true])
  expect([outer, top, page, null].map((frame) => isInside(page, frame))).toEqual([
    false,
    false,
    false,
    false,
  ])
})

test('a tool takes the layer named, an address’s dash read as an id’s colon, or the selection', async () => {
  const { box, asked } = tools({ outline: 'frame' })
  expect(await box.call('read_design', { layer: '12-34' })).toEqual({
    text: 'frame',
    isError: false,
  })
  await box.call('read_design', {})
  await box.call('read_design', { layer: 'page' })
  expect(asked).toEqual([
    { kind: 'outline', of: ['12:34'] },
    { kind: 'outline', of: 'selection' },
    { kind: 'outline', of: 'page' },
  ])
})

test('a picture goes to the agent as one, with the layer’s name', async () => {
  const { box } = tools({ picture: { name: 'Card', png: Uint8Array.of(1, 2, 3) } })
  expect(await box.call('see_design', {})).toEqual({
    text: 'Card',
    images: [{ data: 'AQID', mimeType: 'image/png' }],
    isError: false,
  })
})

/** The tools that change the file, where Figma lets a plugin draw or not. */
const only = (draws: boolean) =>
  tools({}, draws)
    .box.list()
    .filter((tool) => tool.annotations?.readOnlyHint !== true)
    .map(({ name }) => name)

test('where Figma lets nothing be drawn every tool only reads; elsewhere two draw and say so', () => {
  expect(only(false)).toEqual([])
  expect(only(true)).toEqual(['draw_design', 'change_design'])
})

test('a name that is no tool is refused for the agent to see', async () => {
  const { box } = tools({})
  expect((await box.call('edit_design', {})).isError).toBe(true)
})

test('an SVG past what an answer carries is refused with what to do', () => {
  const { box } = tools({ svg: 'x'.repeat(60_001) })
  expect(box.call('read_svg', { layer: '1:2' })).rejects.toThrow('name a smaller one')
})

test('a selection is the message’s context by its layers’ ids', () => {
  expect(refOf({ ids: ['1:2', 'I5:6;7:8'], label: '2 layers' })).toEqual({
    kind: 'view',
    at: '1:2 I5:6;7:8',
    label: '2 layers',
  })
})

test('a pairing comes back from what is kept as it went, and is kept as text', async () => {
  const paired = {
    machine: Uint8Array.of(0, 255, 7),
    own: { public: Uint8Array.of(1), secret: Uint8Array.of(2, 3) },
  }
  const kept = keptOf(paired)
  expect(JSON.parse(JSON.stringify(kept))).toEqual(kept)
  expect(taken(kept)).toEqual(paired)
})
