/**
 * The window tool's actions in Chrome over a fake tab and page: `open` loads an address in the
 * tab beside the chat and answers its whole outline, an `interact` after it only what changed,
 * `steps` give the caller's reads back before each step, and `guide` prints a topic. Tabs keyed
 * under a prefix (a chat's scope, `c:w1`) are named so in every answer, step and guide.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_TAB_PREFIX } from '@localix-code/runtime'

import type { HandsPorts } from '../src/acts.ts'
import { HandActs } from '../src/acts.ts'
import type { PagePort } from '../src/interact.ts'
import type { KeyPrefix } from '../src/keys.ts'
import type { HandTab } from '../src/tabs.ts'
import { HandTabs } from '../src/tabs.ts'

/** What `work` failed with, or `no error`. */
const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const LINES = [
  '- heading "Cart"',
  '- text "0 items"',
  '- button "Add one more" [ref=e2]',
  '- link "Help"',
]

function fake(prefix: KeyPrefix = '') {
  let made = 1
  const tabs = new HandTabs(
    1,
    {
      create: async () => ({ id: (made += 1), split: true }),
      remove: async () => undefined,
      watch: () => () => undefined,
    },
    prefix,
  )
  let lines = [...LINES]
  /** The document the tab shows: a navigation the agent did not read makes a new one. */
  const doc = { epoch: '1' }
  const went: string[] = []
  const page = (): PagePort => ({
    goto: async () => {},
    snapshot: async () => ({
      epoch: doc.epoch,
      url: 'https://shop.test/',
      title: 'Shop',
      outline: lines.join('\n'),
      elements: [],
    }),
    act: async (act) => {
      if (act.epoch !== doc.epoch) throw new Error('stale: the page changed since the snapshot')
      lines = lines.map((line) =>
        line.replace(/"(\d+) items?"/, (_, n: string) => `"${Number(n) + 1} items"`),
      )
    },
    toolbar: async () => {},
    keys: async (keys) => keys.length,
    waitFor: async () => ({ shown: true, ms: 0 }),
    read: async () => ({ text: '', offset: 0, total: 0 }),
    told: () => [],
  })
  const ports: HandsPorts<HandTab> = {
    where: 'beside',
    tabs,
    page,
    go: async (tab, url) => {
      went.push(`${tab.key} ${url}`)
      return true
    },
    shoot: async () => ({ picture: { data: 'AA==', mimeType: 'image/jpeg' }, width: 2, height: 1 }),
  }
  return { acts: new HandActs(ports), went, doc }
}

describe('HandActs', () => {
  test('open loads the address in the tab beside the chat, so the person and the panel are there', async () => {
    const { acts, went } = fake()
    const opened = await acts.doers.open({ url: 'shop.test' })
    expect(went).toEqual(['w1 https://shop.test'])
    expect(opened.report).toBe('w1 (browser): Opened https://shop.test.')
    expect(opened.state).toContain('- button "Add one more" [e2]')
    const clicked = await acts.doers.interact({ tab: 'w1', click: 'e2' })
    expect(clicked.report).toBe('w1: Clicked e2.')
    expect(clicked.state).toBe(
      '### Page changes since you last read it whole (untrusted content)\n  - heading "Cart"\n- - text "0 items"\n+ - text "1 items"',
    )
  })

  test('a ref the agent read is refused once the tab went on to another document', async () => {
    const { acts, doc } = fake()
    await acts.doers.open({ url: 'shop.test' })
    doc.epoch = '2'
    const clicked = await acts.doers.interact({ tab: 'w1', click: 'e2' })
    expect(clicked.report).toBe(
      'w1: Clicked e2 not done: stale: the page changed since the snapshot',
    )
    expect(clicked.missed).toBe(true)
    // The page it was shown with that refusal names the new document's refs.
    expect((await acts.doers.interact({ tab: 'w1', click: 'e2' })).report).toBe('w1: Clicked e2.')
  })

  test('a ref in a tab the agent never read is refused', async () => {
    const { acts } = fake()
    const clicked = await acts.doers.interact({ tab: 'w1', click: 'e2' })
    expect(clicked.report).toStartWith('w1: Clicked e2 not done: no snapshot of this tab named e2')
  })

  test("steps give the caller's reads back before each step", async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const done = await acts.doers.steps({ steps: ['click w1 e2', 'click w1 e2'] })
    expect(done.report).toBe('1. w1: Clicked e2.\n2. w1: Clicked e2.')
    expect(done.state).toContain('+ - text "2 items"')
    expect(done.state).toContain('- - text "0 items"')
  })

  test('the actions are the page’s and close', () => {
    const { acts } = fake()
    expect(Object.keys(acts.doers).toSorted()).toEqual(
      ['close', 'guide', 'interact', 'open', 'screenshot', 'steps'].toSorted(),
    )
  })

  test('open beside makes a tab of its own beside the chat’s, and close ends it', async () => {
    const { acts, went } = fake()
    const opened = await acts.doers.open({ url: 'docs.test', beside: true })
    expect(went).toEqual(['w2 https://docs.test'])
    expect(opened.report).toStartWith(
      'w2 (browser): Opened https://docs.test. It is side by side with w1',
    )
    expect((await acts.doers.close({ tab: 'w2' })).report).toBe('Closed w2.')
  })

  test('a screenshot carries its picture', async () => {
    const { acts } = fake()
    const done = await acts.doers.screenshot({ tab: 'w1' })
    expect(done.report).toBe('w1: Screenshot of the page (2x1).')
    expect(done.shot).toEqual({ data: 'AA==', mimeType: 'image/jpeg' })
  })

  test('an address that is no web page opens nothing', async () => {
    const { acts } = fake()
    expect(await failure(acts.doers.open({ url: 'file:///etc' }))).toContain('only http and https')
  })

  test('guide prints a topic, and the overview names the rest', async () => {
    const { acts } = fake()
    expect((await acts.doers.guide({ topic: 'pages' })).report).toStartWith('A site in a tab')
    const overview = (await acts.doers.guide({})).report
    expect(overview).toContain('- commands: Short steps')
    expect(overview).toContain('- pages: A site in a tab')
    expect(await failure(acts.doers.guide({ topic: 'terminals' }))).toContain(
      'no topic `terminals`: the topics are window, commands, pages, tabs.',
    )
  })
})

describe('HandActs under a prefix', () => {
  test('tabs keyed under a prefix are named so in answers, steps and the guide', async () => {
    const { acts, went } = fake(CHROME_TAB_PREFIX)
    const opened = await acts.doers.open({ url: 'shop.test' })
    expect(opened.report).toBe('c:w1 (browser): Opened https://shop.test.')
    const beside = await acts.doers.open({ url: 'docs.test', beside: true })
    expect(beside.report).toStartWith(
      'c:w2 (browser): Opened https://docs.test. It is side by side with c:w1',
    )
    expect(went).toEqual(['c:w1 https://shop.test', 'c:w2 https://docs.test'])
    const done = await acts.doers.steps({ steps: ['click c:w1 e2'] })
    expect(done.report).toBe('c:w1: Clicked e2.')
    const overview = (await acts.doers.guide({})).report
    expect(overview).toContain('`c:w1`')
    expect((await acts.doers.guide({ topic: 'commands' })).report).toContain('`wait c:w3')
  })
})
