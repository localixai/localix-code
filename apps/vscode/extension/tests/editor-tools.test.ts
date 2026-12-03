/**
 * The pure half of the editor's tools: where a symbol sits on its line, the input a position
 * tool takes, locations as lines the agent reads, other extensions' tools (the agent's own
 * duplicates left out), and a tool result's text parts joined.
 */
import { describe, expect, test } from 'bun:test'

import {
  columnOf,
  declaredTools,
  foreignTools,
  locationsText,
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
