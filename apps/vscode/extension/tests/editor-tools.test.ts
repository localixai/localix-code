/**
 * The pure half of the editor's tools: where a symbol sits on its line and in its file, a file's
 * outline, the input a position tool takes, locations as lines the agent reads, other extensions' tools (the agent's own
 * duplicates left out), and a tool result's text parts joined.
 */
import { describe, expect, test } from 'bun:test'

import type { Outlined } from '../src/mcp/editor-tool-parts.ts'
import {
  columnOf,
  declaredTools,
  foreignTools,
  locationsText,
  nearest,
  outlineText,
  positionInput,
  resultText,
  EDITOR_TOOLS,
} from '../src/mcp/editor-tool-parts.ts'

describe('a symbol on its line', () => {
  test('the column of the symbol as a whole word, 0-based', () => {
    expect(columnOf('const total = subtotal + total', 'total')).toBe(6)
    expect(columnOf('  goods(lines)', 'goods')).toBe(2)
  })
  test('a word that only contains it does not count; one that is missing is null', () => {
    expect(columnOf('const subtotal = 1', 'total')).toBeNull()
    expect(columnOf('x', '')).toBeNull()
  })
})

describe('a symbol in its file', () => {
  const lines = ['import { total } from "./cart"', '', 'const a = 1', 'show(total)', 'x']

  test('is on the line asked when it is there', () => {
    expect(nearest(lines, { line: 3, symbol: 'total' })).toEqual({ line: 3, column: 5 })
  })
  test('is on the nearest line that has it when the lines moved since they were read', () => {
    expect(nearest(lines, { line: 4, symbol: 'total' })).toEqual({ line: 3, column: 5 })
    expect(nearest(lines, { line: 1, symbol: 'total' })).toEqual({ line: 0, column: 9 })
    expect(nearest(lines, { line: 90, symbol: 'total' })).toEqual({ line: 3, column: 5 })
  })
  test('is nowhere when no line has it as a word', () => {
    expect(nearest(lines, { line: 0, symbol: 'tot' })).toBeNull()
    expect(nearest([], { line: 0, symbol: 'x' })).toBeNull()
  })
})

/** A symbol of an outline. */
const one = (name: string, children: Outlined[] = []): Outlined => ({
  name,
  kind: 'Method',
  from: 3,
  to: 9,
  children,
})

describe("a file's outline", () => {
  test('is a line a symbol with the lines it spans, two deep', () => {
    const cart = { ...one('Cart', [one('add', [one('local')])]), kind: 'Class', from: 1, to: 20 }
    expect(outlineText([cart, { ...one('PROMO'), kind: 'Constant', from: 22, to: 22 }], 10)).toBe(
      '1-20  Class Cart\n  3-9  Method add\n22  Constant PROMO',
    )
  })
  test('says how many it left out, and that there are none', () => {
    expect(outlineText([one('a'), one('b'), one('c')], 2)).toBe(
      '3-9  Method a\n3-9  Method b\n(1 more left out)',
    )
    expect(outlineText([], 2)).toBe('None found.')
  })
})

describe('the tools as an agent is told of them', () => {
  test('all but the rename change nothing, and say so', () => {
    const writes = EDITOR_TOOLS.filter((tool) => tool.annotations?.readOnlyHint !== true)
    expect(writes.map((tool) => tool.name)).toEqual(['rename'])
  })
})

describe('the input of a position tool', () => {
  test('takes a path, a 1-based line and a symbol', () => {
    expect(positionInput({ path: 'src/a.ts', line: 3, symbol: 'goods' })).toEqual({
      path: 'src/a.ts',
      line: 2,
      symbol: 'goods',
    })
  })
  test('anything missing or not a positive line is said in words', () => {
    expect(positionInput({ path: 'a.ts', line: 0, symbol: 'x' })).toBe(
      'path, line (from 1) and symbol are needed',
    )
    expect(positionInput({ line: 2, symbol: 'x' })).toBe(
      'path, line (from 1) and symbol are needed',
    )
  })
})

const at = (line: number) => ({ path: 'src/cart.ts', line, column: 3, text: `  line ${line}  ` })

describe('locations as lines', () => {
  test('one per location with its text, then how many were left out', () => {
    expect(locationsText([at(4), at(9)], 10)).toBe(
      'src/cart.ts:4:3  line 4\nsrc/cart.ts:9:3  line 9',
    )
    expect(locationsText([at(1), at(2), at(3)], 2)).toBe(
      'src/cart.ts:1:3  line 1\nsrc/cart.ts:2:3  line 2\n(1 more left out)',
    )
    expect(locationsText([], 5)).toBe('None found.')
  })
})

describe("other extensions' tools", () => {
  const tools = [
    { name: 'run_in_terminal', description: 'Run a command', inputSchema: { type: 'object' } },
    { name: 'mermaid_render', description: 'Render a diagram', inputSchema: undefined },
    { name: 'problems', description: 'clash', inputSchema: { type: 'object' } },
  ]

  test('are only those an extension declares, never one named like ours', () => {
    expect(foreignTools(tools, new Set(['mermaid_render', 'problems']))).toEqual([
      { name: 'mermaid_render', description: 'Render a diagram', inputSchema: { type: 'object' } },
    ])
  })

  test("the editor's own tools, declared by no extension, are left out", () => {
    expect(foreignTools(tools, new Set())).toEqual([])
  })

  test('a manifest is read for the names it declares, whatever its shape', () => {
    const manifest = { contributes: { languageModelTools: [{ name: 'a' }, { title: 'b' }, 'c'] } }
    expect(declaredTools(manifest)).toEqual(['a'])
    expect(declaredTools({ contributes: { languageModelTools: 'x' } })).toEqual([])
    expect(declaredTools(null)).toEqual([])
  })

  test('our own tools all have an object schema', () => {
    for (const tool of EDITOR_TOOLS) expect(tool.inputSchema).toMatchObject({ type: 'object' })
  })
})

describe("a tool result's text", () => {
  test('the text parts joined; other parts named by kind', () => {
    expect(resultText([{ value: 'one' }, { value: 'two' }, { data: 1 }])).toBe('one\ntwo\n[data]')
    expect(resultText([])).toBe('(no output)')
  })
})
