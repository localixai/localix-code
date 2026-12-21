/**
 * A connection's Git reads asked at once by readers that know nothing of each other (the chips over
 * the composer, the Git view, the project's tree): one call to localixd, one answer for all.
 * Before, a reconnection asked the same `git/status` of a project two and three times, each its
 * whole list of changed files, through a phone's link. A read asked after a change was told, or
 * on a new connection, is a call of its own: it never takes an answer asked before it.
 */
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { HostNotes } from '../src/host-notes.ts'
import { joinedReads } from '../src/joined-reads.ts'

const STATUS = '_ai.localix/git/status'
const AT = { root: '/work/lab', counts: true }

function daemon() {
  const asked: string[] = []
  const held: (() => void)[] = []
  const request = standIn(
    (method) =>
      new Promise((done) => {
        asked.push(method)
        const n = asked.length
        held.push(() => done({ n }))
      }),
  )
  const answer = async () => {
    for (const go of held.splice(0)) go()
    await Promise.resolve()
  }
  return { asked, request, answer }
}

describe('reads asked at once', () => {
  test('share one call and one answer', async () => {
    const { asked, request, answer } = daemon()
    const notes = new HostNotes()
    const joined = joinedReads(request, notes)
    const both = Promise.all([joined(STATUS, AT), joined(STATUS, { ...AT })])
    await answer()
    expect(await both).toEqual([{ n: 1 }, { n: 1 }] as never)
    expect(asked).toEqual([STATUS])
  })

  test('with other params, or after the answer came, are calls of their own', async () => {
    const { asked, request, answer } = daemon()
    const joined = joinedReads(request, new HostNotes())
    const first = Promise.all([joined(STATUS, AT), joined(STATUS, { root: '/work/lab' })])
    await answer()
    await first
    const later = joined(STATUS, AT)
    await answer()
    await later
    expect(asked).toEqual([STATUS, STATUS, STATUS])
  })

  test('never take an answer asked before a change was told', async () => {
    const { asked, request, answer } = daemon()
    const notes = new HostNotes()
    const joined = joinedReads(request, notes)
    const before = joined(STATUS, AT)
    const told = notes.handlers(() => true)['_ai.localix/files/changed'] as (note: object) => void
    told({ root: '/work/lab' })
    const after = joined(STATUS, AT)
    await answer()
    expect(await before).toEqual({ n: 1 } as never)
    expect(await after).toEqual({ n: 2 } as never)
    expect(asked).toHaveLength(2)
  })

  test('never take an answer of an earlier connection', async () => {
    const { asked, request } = daemon()
    const notes = new HostNotes()
    const joined = joinedReads(request, notes)
    void joined(STATUS, AT)
    notes.connected()
    void joined(STATUS, AT)
    expect(asked).toHaveLength(2)
  })

  test('that are not reads are never joined', async () => {
    const { asked, request } = daemon()
    const joined = joinedReads(request, new HostNotes())
    void joined('_ai.localix/git/stage' as typeof STATUS, AT)
    void joined('_ai.localix/git/stage' as typeof STATUS, AT)
    expect(asked).toHaveLength(2)
  })
})
