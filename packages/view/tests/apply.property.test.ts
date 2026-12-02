/**
 * The reducer's properties (S11): a page that takes a snapshot midway and the ops after it has
 * the state of one that applied every op from the start; `item.append` changes only the item it
 * names, and only a streaming kind's text or a tool's terminal; no op mutates the old state.
 */
import { describe, expect, test } from 'bun:test'

import type { ViewOp } from '@localix-code/contracts'
import * as fc from 'fast-check'

import { apply, applyAll, EMPTY_STATE } from '../src/apply.ts'
import { op } from './support/arbitraries.ts'

describe('apply', () => {
  test('snapshot + later ops = the full replay', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), fc.nat(), (ops, cut) => {
        const at = cut % (ops.length + 1)
        const full = applyAll(EMPTY_STATE, ops)
        const snapshot: ViewOp = { op: 'snapshot', state: applyAll(EMPTY_STATE, ops.slice(0, at)) }
        expect(applyAll(EMPTY_STATE, [snapshot, ...ops.slice(at)])).toEqual(full)
      }),
    )
  })

  test('item.append touches only its item, and only streaming text or a terminal', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), op, (ops, last) => {
        const before = applyAll(EMPTY_STATE, ops)
        if (last.op !== 'item.append') return
        const after = apply(before, last)
        const old = before.open[last.session]
        const now = after.open[last.session]
        if (!old || !now) {
          expect(after).toEqual(before)
          return
        }
        now.items.forEach((item, index) => {
          const prior = old.items[index]
          if (item.id !== last.id) expect(item === prior).toBe(true)
          if (item.id !== last.id || item === prior) return
          if (last.terminal === null) {
            expect(['text', 'thought', 'compaction']).toContain(item.kind)
            expect('markdown' in item && prior && 'markdown' in prior ? item.markdown : null).toBe(
              prior && 'markdown' in prior ? prior.markdown + last.text : null,
            )
          } else {
            expect('body' in item).toBe(true)
          }
        })
      }),
    )
  })

  test('no op changes the state it was given', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), op, (ops, next) => {
        const before = applyAll(EMPTY_STATE, ops)
        const copy = structuredClone(before)
        apply(before, next)
        expect(before).toEqual(copy)
      }),
    )
  })
})
