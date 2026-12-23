/**
 * The person's tabs of the chat's window, listed and grouped over a fake of Chrome's: the
 * listing names each tab by id with its group, `group` makes, fills and changes a group,
 * `ungroup` takes tabs out, and what Chrome would do to the person's screen or cannot do is
 * refused in words before anything is done.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_TAB_PREFIX } from '@localix-code/runtime'

import type { GroupInfo, TabInfo, WindowTabsPort } from '../src/groups.ts'
import type { KeyPrefix } from '../src/keys.ts'
import { WindowGroups } from '../src/groups.ts'

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

function fake(prefix: KeyPrefix = '') {
  const tabs: TabInfo[] = [
    {
      id: 10,
      title: 'Inbox',
      url: 'https://mail.test/inbox',
      groupId: -1,
      pinned: true,
      active: false,
    },
    {
      id: 11,
      title: 'Shop',
      url: 'http://127.0.0.1:17788/shop.html',
      groupId: -1,
      pinned: false,
      active: true,
    },
    {
      id: 12,
      title: 'Repo',
      url: 'https://github.com/a/b',
      groupId: 7,
      pinned: false,
      active: false,
    },
    {
      id: 13,
      title: 'Issues',
      url: 'https://github.com/a/b/issues',
      groupId: 7,
      pinned: false,
      active: false,
    },
    {
      id: 14,
      title: 'Docs',
      url: 'https://docs.test/start',
      groupId: -1,
      pinned: false,
      active: false,
    },
  ]
  const groups: GroupInfo[] = [{ id: 7, title: 'Code', color: 'blue', collapsed: false }]
  const calls: string[] = []
  const port: WindowTabsPort = {
    window: async () => 1,
    tabs: async () => tabs,
    groups: async () => groups,
    group: async (ids, into) => {
      calls.push(`group ${ids.join(',')} into ${into ?? 'new'}`)
      const id = into ?? 8
      if (into === null) groups.push({ id, title: '', color: 'grey', collapsed: false })
      for (const tab of tabs) if (ids.includes(tab.id)) tab.groupId = id
      return id
    },
    ungroup: async (ids) => {
      calls.push(`ungroup ${ids.join(',')}`)
      for (const tab of tabs) if (ids.includes(tab.id)) tab.groupId = -1
    },
    remove: async (ids) => {
      calls.push(`remove ${ids.join(',')}`)
    },
    update: async (id, change) => {
      calls.push(`update ${id} ${JSON.stringify(change)}`)
      const group = groups.find((one) => one.id === id)
      if (group !== undefined) Object.assign(group, change)
    },
  }
  return { groups: new WindowGroups(port, 11, prefix), calls }
}

describe('WindowGroups', () => {
  test('the listing names every tab by id, under its group, and marks the chat’s own', async () => {
    const listing = await fake().groups.list()
    expect(listing).toContain('5 tabs')
    expect(listing).toContain('- 10 Inbox (mail.test/inbox), pinned')
    expect(listing).toContain(
      '- 11 Shop (127.0.0.1:17788/shop.html), w1: beside this chat, in front',
    )
    expect(listing).toContain('Group 7 "Code" (blue):\n  - 12 Repo (github.com/a/b)')
    expect(await fake(CHROME_TAB_PREFIX).groups.list()).toContain('c:w1: beside this chat')
  })

  test('group makes a group of tabs with a title and a colour', async () => {
    const { groups, calls } = fake()
    const report = await groups.group({ ids: [11, 14], title: 'Reading', color: 'green' })
    expect(report).toBe('Grouped 11, 14 as group 8 "Reading" (green).')
    expect(calls).toEqual(['group 11,14 into new', 'update 8 {"title":"Reading","color":"green"}'])
  })

  test('a new group with no colour asked takes one no other group of the window has', async () => {
    const { groups, calls } = fake()
    const report = await groups.group({ ids: [14], title: 'Docs' })
    expect(report).toBe('Grouped 14 as group 8 "Docs" (red).')
    expect(calls.at(-1)).toBe('update 8 {"title":"Docs","color":"red"}')
  })

  test('group adds to a group, or changes one with no tabs named', async () => {
    const { groups, calls } = fake()
    expect(await groups.group({ ids: [14], group: 7 })).toBe(
      'Grouped 14 into group 7 "Code" (blue).',
    )
    expect(await groups.group({ group: 7, title: 'Work', collapsed: true })).toBe(
      'Group 7 is now "Work" (blue), collapsed.',
    )
    expect(calls.at(-1)).toBe('update 7 {"title":"Work","collapsed":true}')
  })

  test('ungroup takes tabs out, or a whole group', async () => {
    const { groups, calls } = fake()
    expect(await groups.ungroup({ ids: [12] })).toBe('Took 12 out of its group.')
    expect(await groups.ungroup({ group: 7 })).toBe('Took 13 out of its group.')
    expect(calls).toEqual(['ungroup 12', 'ungroup 13'])
  })

  test("close ends the person's tabs they named, never the chat's own", async () => {
    const { groups, calls } = fake()
    expect(await groups.close({ ids: [14] })).toBe('Closed 14: Docs.')
    expect(await failure(groups.close({ ids: [11] }))).toContain('the tab this chat is beside')
    expect(calls).toEqual(['remove 14'])
  })

  test('what cannot or must not be done is refused, and nothing is done', async () => {
    const { groups, calls } = fake()
    expect(await failure(groups.group({ ids: [99] }))).toContain('no tab 99 in this window')
    expect(await failure(groups.group({ ids: [10] }))).toContain('10 is pinned')
    expect(await failure(groups.group({ ids: [11], color: 'gold' }))).toContain(
      '`color` is one of blue, red',
    )
    expect(await failure(groups.group({ ids: [11, 14], collapsed: true }))).toContain(
      'the person is on 11',
    )
    expect(await failure(groups.group({ group: 3, title: 'x' }))).toContain('no group 3')
    expect(await failure(groups.group({}))).toContain('`ids`')
    expect(calls).toEqual([])
  })
})
