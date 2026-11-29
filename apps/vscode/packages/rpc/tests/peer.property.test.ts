/**
 * The peer's properties (S11): ids never repeat, and every answer settles exactly one pending
 * request, carrying that request's method and tag; an answer to nothing is invalid.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import type { Peer } from '../src/peer.ts'
import { createPeer, receive, request } from '../src/peer.ts'

type Step = { readonly send: string } | { readonly answer: number; readonly fail: boolean }

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ send: fc.constantFrom('session/list', 'session/new', 'initialize') }),
  fc.record({ answer: fc.nat({ max: 40 }), fail: fc.boolean() }),
)

const byNumber = (a: number, b: number) => a - b

describe('peer', () => {
  test('ids never repeat and every answer matches exactly one pending request', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        let peer: Peer<number> = createPeer()
        const seen = new Set<number>()
        const open = new Map<number, string>()
        for (const each of steps) {
          if ('send' in each) {
            const sent = request(peer, each.send, {}, seen.size)
            expect(seen.has(sent.id)).toBe(false)
            seen.add(sent.id)
            open.set(sent.id, each.send)
            peer = sent.peer
            continue
          }
          const body = each.fail
            ? { error: { code: -32602, message: 'Invalid params' } }
            : { result: { ok: true } }
          const line = JSON.stringify({ jsonrpc: '2.0', id: each.answer, ...body })
          const got = receive(peer, line)
          peer = got.peer
          const method = open.get(each.answer)
          if (method === undefined) {
            expect(got.message.kind).toBe('invalid')
          } else {
            expect(got.message).toMatchObject({ id: each.answer, method, tag: each.answer })
            expect(got.message.kind).toBe(each.fail ? 'error' : 'response')
            open.delete(each.answer)
          }
          expect([...peer.pending.keys()].toSorted(byNumber)).toEqual(
            [...open.keys()].toSorted(byNumber),
          )
        }
      }),
    )
  })
})
