/**
 * The editor's own parts of the `@` list: the time budget of a slow search and the symbols
 * picked. The rows' order every host shares is the runtime's
 * (`packages/runtime/tests/mentions.test.ts`).
 */
import { describe, expect, test } from 'bun:test'

import type { SymbolKind } from '@localix-code/contracts'

import { withinBudget } from '../src/mentions/budget.ts'
import type { Scheduler } from '../src/mentions/budget.ts'
import type { SymbolRow } from '../src/mentions/pick-symbols.ts'
import { pickSymbols } from '../src/mentions/pick-symbols.ts'

const manual = () => {
  let fire: (() => void) | null = null
  let cancelled = false
  const scheduler: Scheduler = {
    set: (run) => {
      fire = run
      return () => {
        cancelled = true
      }
    },
  }
  return { scheduler, fire: () => fire?.(), cancelled: () => cancelled }
}

describe('withinBudget', () => {
  test('work in time gives its value and clears the timeout', async () => {
    const clock = manual()
    const done = await withinBudget(Promise.resolve(3), 10, () => undefined, clock.scheduler)
    expect(done).toEqual({ value: 3 })
    expect(clock.cancelled()).toBe(true)
  })

  test('late work answers null and is told to stop', async () => {
    const clock = manual()
    let stopped = false
    const pending = withinBudget(
      new Promise<number>(() => undefined),
      10,
      () => {
        stopped = true
      },
      clock.scheduler,
    )
    clock.fire()
    expect(await pending).toBeNull()
    expect(stopped).toBe(true)
  })
})

const symbol = (name: string, path: string, kind: SymbolKind): SymbolRow => ({
  ref: { kind: 'symbol', path, lines: { start: 1, end: 1 }, name, symbol: kind },
  label: name,
  detail: path,
  group: 'symbols',
  scope: null,
  icon: 'symbol',
})

describe('pickSymbols', () => {
  test('declarations only when there are some, each name once per file, at most the cap', () => {
    const picked = pickSymbols([
      symbol('steps', '/w/a.ts', 'variable'),
      symbol('steps', '/w/b.ts', 'variable'),
      symbol('Steps', '/w/c.ts', 'type'),
      symbol('Steps', '/w/c.ts', 'type'),
      symbol('runSteps', '/w/d.ts', 'function'),
    ])
    expect(picked.map((row) => `${row.label}@${row.ref.path}`)).toEqual([
      'Steps@/w/c.ts',
      'runSteps@/w/d.ts',
    ])
  })

  test('locals are kept when nothing else matched', () => {
    const locals = [symbol('steps', '/w/a.ts', 'variable'), symbol('steps', '/w/b.ts', 'variable')]
    expect(pickSymbols(locals)).toHaveLength(2)
    const many = Array.from({ length: 20 }, (_, index) =>
      symbol(`f${index}`, '/w/a.ts', 'function'),
    )
    expect(pickSymbols(many)).toHaveLength(12)
  })
})
