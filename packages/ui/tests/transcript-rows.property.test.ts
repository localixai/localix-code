/**
 * A streaming chat's rows are built again only where its items changed (TERM-152), and agree with
 * a build from scratch after every change: a word appended, an item added, one changed in the
 * middle, the last taken off, a subagent's calls arriving under their parent, the launches and
 * the cards' places changing. A row whose content did not change is the same object as before, so
 * the conversation draws only the row the agent writes into. The session's own items (`ownItems`)
 * agree with the plain reading of the rule they keep: its own, and the first item of each
 * subagent of its that runs as its own session.
 */
import { describe, expect, test } from 'bun:test'

import type { Item, ItemId, SubagentView } from '@localix-code/contracts'
import * as fc from 'fast-check'

import { sameRow, toRows } from '../src/lib/rows.ts'
import { rowsAfter } from '../src/lib/rows-memo.ts'
import type { RowsMemo } from '../src/lib/rows-memo.ts'
import { ownItems } from '../src/lib/subagents.ts'
import { id, text, thought, tool, user } from './support/items.ts'

/** One item to place, its kind and words chosen by the run. */
const spec = fc.record({
  kind: fc.constantFrom('user', 'text', 'empty', 'thought', 'tool', 'child', 'orphan'),
  streaming: fc.boolean(),
  parent: fc.nat(),
})
type Spec = typeof spec extends fc.Arbitrary<infer T> ? T : never

interface World {
  items: Item[]
  launches: ReadonlySet<string>
  anchors: ReadonlyMap<ItemId, string>
  next: number
}

type Maker = (raw: string, s: Spec, world: World, words: string) => Item

/** A call under one of the calls so far; one whose parent comes later (or never) waits. */
const MAKE: { readonly [K in Spec['kind']]: Maker } = {
  user: (raw) => user(raw),
  text: (raw, s, _, words) => text(raw, words, s.streaming),
  empty: (raw, s) => text(raw, '  ', s.streaming),
  thought: (raw, s, _, words) => ({
    ...thought(raw, s.streaming ? '' : words),
    streaming: s.streaming,
  }),
  tool: (raw, _, __, words) => tool(raw, { title: words }),
  child: (raw, s, world, words) => {
    const tools = world.items.filter((item) => 'tool' in item)
    const under = tools[s.parent % Math.max(1, tools.length)]
    return tool(raw, { title: words, parent: under?.id ?? null })
  },
  orphan: (raw, s, world, words) =>
    tool(raw, { title: words, parent: id(`i${world.next + (s.parent % 4)}`) }),
}

function made(world: World, s: Spec, round: number): Item {
  const raw = `i${world.next}`
  world.next += 1
  return MAKE[s.kind](raw, s, world, `words ${round}`)
}

/** The same item, changed as an update or a streamed word changes it: a new object. */
function changed(item: Item, round: number): Item {
  if ('markdown' in item) return { ...item, markdown: `${item.markdown} more ${round}` }
  if ('tool' in item) return { ...item, title: `${item.title} ${round}`, status: 'failed' }
  return { ...item }
}

const edit = fc.oneof(
  fc.record({ op: fc.constant('append' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('push' as const), at: fc.nat(), spec }),
  fc.record({ op: fc.constant('update' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('pop' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('remove' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('launches' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('anchor' as const), at: fc.nat() }),
)
type Edit = typeof edit extends fc.Arbitrary<infer T> ? T : never

/** Each edit, on the world's items; `at` picks an item (or the subset of calls launched). */
const EDITS: {
  readonly [K in Edit['op']]: (world: World, e: Extract<Edit, { op: K }>, round: number) => void
} = {
  append: (world, _, round) => {
    const last = world.items.at(-1)
    if (last) world.items[world.items.length - 1] = changed(last, round)
  },
  push: (world, e, round) => void world.items.push(made(world, e.spec, round)),
  update: (world, e, round) => {
    const at = e.at % Math.max(1, world.items.length)
    const item = world.items[at]
    if (item) world.items[at] = changed(item, round)
  },
  pop: (world) => void world.items.pop(),
  remove: (world, e) => void world.items.splice(e.at % Math.max(1, world.items.length), 1),
  launches: (world, e) => {
    const tools = world.items.filter((item) => 'tool' in item)
    world.launches = new Set(tools.filter((_, at) => (e.at >> at) % 2 === 1).map((t) => t.id))
  },
  anchor: (world, e) => {
    const item = world.items[e.at % Math.max(1, world.items.length)]
    world.anchors = item ? new Map([[item.id, 'sag']]) : new Map()
  },
}

function step(world: World, e: Edit, round: number): void {
  ;(EDITS[e.op] as (world: World, e: Edit, round: number) => void)(world, e, round)
}

describe('rows built again where the items changed', () => {
  test('agree with a build from scratch, and keep every unchanged row', () => {
    fc.assert(
      fc.property(
        fc.array(spec, { maxLength: 25 }),
        fc.array(edit, { maxLength: 30 }),
        (at, edits) => {
          const world: World = { items: [], launches: new Set(), anchors: new Map(), next: 0 }
          for (const s of at) world.items.push(made(world, s, 0))
          let memo: RowsMemo | null = null
          edits.forEach((e, round) => {
            step(world, e, round + 1)
            const items = [...world.items]
            const before = memo?.rows ?? []
            memo = rowsAfter(memo, items, world.launches, world.anchors)
            expect(memo.rows).toEqual(toRows(items, world.launches, world.anchors))
            memo.rows.forEach((row, n) => {
              const was = before[n]
              if (was && sameRow(was, row)) expect(row).toBe(was)
            })
          })
        },
      ),
      { numRuns: 400 },
    )
  })

  test('a word streamed into the last reply leaves every earlier row the same object', () => {
    const items: Item[] = [
      user('u'),
      tool('a'),
      tool('b'),
      text('t'),
      tool('c'),
      text('end', 'Lo', true),
    ]
    const first = rowsAfter(null, items, new Set(), new Map())
    const after = rowsAfter(
      first,
      items.with(items.length - 1, text('end', 'Looking', true)),
      new Set(),
      new Map(),
    )
    expect(after.rows.slice(0, -1)).toEqual(first.rows.slice(0, -1))
    first.rows.slice(0, -1).forEach((row, n) => expect(after.rows[n]).toBe(row))
    expect(after.rows.at(-1)).not.toBe(first.rows.at(-1))
  })
})

/** The rule `ownItems` keeps, read plainly: a model to hold the fast one to. */
function ownModel(
  items: readonly Item[],
  subagents: readonly SubagentView[],
  owner: string | null,
) {
  const ids = new Set<string>(items.map((item) => item.id))
  const anchors = new Map<ItemId, string>()
  for (const subagent of subagents) {
    if (subagent.parent !== owner || ids.has(subagent.id)) continue
    const first = items.find((item) => item.subagent === subagent.id)
    if (first) anchors.set(first.id, subagent.id)
  }
  return { items: items.filter((item) => item.subagent === owner || anchors.has(item.id)), anchors }
}

const subagent = (raw: string, parent: string | null): SubagentView => ({
  id: raw,
  name: null,
  title: raw,
  phase: 'running',
  background: false,
  parent,
  startedAt: null,
  endedAt: null,
  report: null,
  stop: 'none',
})

test("a session's own items agree with the plain rule", () => {
  const owner = fc.constantFrom(null, 'sag0', 'sag1')
  const piece = fc.record({ by: owner, launch: fc.boolean(), sag: fc.nat(3) })
  fc.assert(
    fc.property(
      fc.array(piece, { maxLength: 30 }),
      fc.array(fc.record({ parent: owner }), { maxLength: 4 }),
      owner,
      (pieces, agents, who) => {
        const items = pieces.map((p, at): Item => ({
          ...(p.launch ? tool(`sag${p.sag}`) : text(`i${at}`)),
          subagent: p.launch ? null : p.by,
        }))
        const all = agents.map((a, at) => subagent(`sag${at}`, a.parent))
        const fast = ownItems(items, all, who)
        const model = ownModel(items, all, who)
        expect(fast.items).toEqual(model.items)
        expect([...fast.anchors]).toEqual([...model.anchors])
      },
    ),
  )
})
