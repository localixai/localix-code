/**
 * Layers in words, as an agent reads them: what a layer sets and nothing it does not, the names
 * behind its values, what is hidden left out, and a tree too large cut with the way to the rest.
 */
import { expect, test } from 'bun:test'

import type { Layer, Names } from '../src/design/layer.ts'
import { colour, sides } from '../src/design/layer.ts'
import { outline } from '../src/design/outline.ts'

const NAMES: Names = {
  style: async (id) => (id === 'S:1' ? 'Heading/L' : null),
  variable: async (id) => ({ 'V:1': 'bg/surface', 'V:2': 'space/4' })[id] ?? null,
  component: async () => 'Button',
}

const INK = { r: 17 / 255, g: 17 / 255, b: 17 / 255 }
const solid = (bound?: string) => [
  {
    type: 'SOLID',
    color: INK,
    ...(bound ? { boundVariables: { color: { type: 'VARIABLE_ALIAS', id: bound } } } : {}),
  },
]
const layer = (id: string, more: Partial<Layer> & Record<string, unknown>): Layer => ({
  id,
  name: `Layer ${id}`,
  type: 'FRAME',
  width: 100,
  height: 40,
  x: 0,
  y: 0,
  opacity: 1,
  ...more,
})

test('a frame says its layout, its colours and the names behind them', async () => {
  const card = layer('1:2', {
    name: 'Card',
    layoutMode: 'VERTICAL',
    itemSpacing: 16,
    paddingTop: 24,
    paddingRight: 16,
    paddingBottom: 24,
    paddingLeft: 16,
    counterAxisAlignItems: 'CENTER',
    layoutSizingVertical: 'HUG',
    fills: solid('V:1'),
    cornerRadius: 12,
    boundVariables: { itemSpacing: { id: 'V:2' }, fills: [{ id: 'V:1' }] },
    children: [
      layer('1:3', {
        name: 'Title',
        type: 'TEXT',
        x: 16,
        y: 24.004,
        characters: 'Pay\nnow',
        fontName: { family: 'Inter', style: 'Semi Bold' },
        fontSize: 20,
        lineHeight: { unit: 'PIXELS', value: 28 },
        fills: solid(),
        textStyleId: 'S:1',
      }),
    ],
  })
  expect((await outline([card], NAMES)).split('\n')).toEqual([
    'frame "Card" [1:2] 100×40 at 0,0',
    '  layout: column, gap 16, padding 24 16, align center',
    '  sizing: height hug',
    '  fill: #111111 (bg/surface)',
    '  radius: 12',
    '  variables: itemSpacing (space/4)',
    '  text "Title" [1:3] 100×40 at 16,24',
    '    text: "Pay\\nnow"',
    '    font: Inter Semi Bold 20/28',
    '    fill: #111111',
    '    styles: Heading/L',
  ])
})

test('an instance says its component and the properties a person set', async () => {
  const said = await outline(
    [
      layer('1:8', {
        type: 'INSTANCE',
        componentProperties: {
          State: { type: 'VARIANT', value: 'Default' },
          'Label#4:0': { type: 'TEXT', value: 'Pay' },
          'Icon#4:1': { type: 'INSTANCE_SWAP', value: '9:1' },
        },
      }),
    ],
    NAMES,
  )
  expect(said).toContain('component: Button, State=Default, Label=Pay')
  expect(said).not.toContain('9:1')
})

test('what is hidden is left out, and what differs along a layer is said as mixed', async () => {
  const said = await outline(
    [
      layer('1:1', {
        children: [
          layer('1:2', { visible: false, name: 'Secret' }),
          layer('1:3', {
            type: 'TEXT',
            characters: 'x',
            fontName: Symbol('mixed'),
            fontSize: Symbol('mixed'),
            fills: Symbol('mixed'),
          }),
        ],
        fills: [{ type: 'SOLID', color: INK, visible: false }],
      }),
    ],
    NAMES,
  )
  expect(said).not.toContain('Secret')
  expect(said).toContain('font: mixed fonts mixed')
  expect(said.match(/fill:/g)).toEqual(['fill:'])
  expect(said).toContain('fill: mixed')
})

test('a tree too large is cut at its depth, and says what to read for the rest', async () => {
  const deep = layer('1:1', {
    children: Array.from({ length: 3 }, (_, at) =>
      layer(`2:${at}`, { children: [layer(`3:${at}`, {}), layer(`4:${at}`, {})] }),
    ),
  })
  const said = await outline([deep], NAMES, { layers: 5, text: 10 })
  // The whole second level is there: the cut is of the deepest.
  for (const id of ['2:0', '2:1', '2:2', '3:0']) expect(said).toContain(`[${id}]`)
  expect(said).toContain('(1 more inside: read [2:0] by itself)')
  expect(said).toContain('(2 more inside: read [2:2] by itself)')
})

test('a long text is cut with how much is left', async () => {
  const text = layer('1:1', { type: 'TEXT', characters: 'a'.repeat(25) })
  expect(await outline([text], NAMES, { layers: 5, text: 10 })).toContain(
    '"aaaaaaaaaa" and 15 more characters',
  )
})

test('colours and sides read as a stylesheet’s', () => {
  expect(colour({ r: 1, g: 0, b: 0 })).toBe('#ff0000')
  expect(colour({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('#00000080')
  expect(colour({ r: 0, g: 0, b: 0 }, 0.25)).toBe('#00000040')
  expect(sides([0, 0, 0, 0])).toBeNull()
  expect(sides([8, 8, 8, 8])).toBe('8')
  expect(sides([1, 2, 3, 4])).toBe('1 2 3 4')
})
