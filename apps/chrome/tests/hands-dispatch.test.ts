/**
 * The person's own tabs are reachable beside a chat alone: with no chat beside (the machine's
 * browser), listing, grouping and closing them by id are refused before Chrome is asked, while
 * the agent's own tabs still close by key.
 */
import { describe, expect, test } from 'bun:test'

import type { PersonalTabs } from '../src/hands/dispatch.ts'
import { doersOf, NOT_YOURS } from '../src/hands/dispatch.ts'
import type { Done } from '../src/hands/interact.ts'

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const done = (report: string): Done => ({ report, state: null, missed: false })

function made(withPersonal: boolean) {
  const asked: string[] = []
  const own = {
    open: async () => done('opened'),
    close: async () => {
      asked.push('own close')
      return done('closed w1')
    },
  }
  const personal: PersonalTabs = {
    list: async () => (asked.push('list'), 'tabs'),
    group: async () => (asked.push('group'), 'grouped'),
    ungroup: async () => (asked.push('ungroup'), 'ungrouped'),
    close: async () => (asked.push('close'), 'closed'),
  }
  return { doers: doersOf(own, withPersonal ? personal : null), asked }
}

describe('the person’s tabs', () => {
  test('beside a chat they are listed, grouped and closed on the person’s word', async () => {
    const { doers, asked } = made(true)
    expect((await doers.tabs({})).report).toBe('tabs')
    await doers.group({ ids: [1] })
    await doers.ungroup({ ids: [1] })
    await doers.close({ ids: [1] })
    expect(asked).toEqual(['list', 'group', 'ungroup', 'close'])
  })

  test('with no chat beside every action on them is refused, and nothing is asked', async () => {
    const { doers, asked } = made(false)
    for (const work of [
      doers.tabs({}),
      doers.group({ ids: [1] }),
      doers.ungroup({ group: 3 }),
      doers.close({ ids: [1] }),
    ])
      expect(await failure(work)).toBe(NOT_YOURS)
    expect(asked).toEqual([])
    expect((await doers.close({ tabs: ['w1'] })).report).toBe('closed w1')
    expect(asked).toEqual(['own close'])
  })
})
