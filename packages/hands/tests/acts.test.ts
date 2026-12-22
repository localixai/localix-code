/**
 * The window tool's actions in Chrome over a fake tab and page: `open` loads an address in the
 * tab beside the chat and answers its whole outline, an `interact` after it only what changed,
 * `steps` give the caller's reads back before each step, and `guide` prints a topic. Tabs keyed
 * under a prefix (a chat's scope, `c:w1`) are named so in every answer, step and guide. A tab the
 * page opened is the agent's, told with its page; a part of the page read apart leaves what was
 * read whole; a place in a picture is one of the page's view.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_TAB_PREFIX } from '@localix-code/runtime'

import type { HandsPorts } from '../src/acts.ts'
import { HandActs } from '../src/acts.ts'
import type { KeyPrefix } from '../src/keys.ts'
import type { PagePort } from '../src/page.ts'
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
  /** The tabs the page opens in the next call. */
  const opened: number[] = []
  /** The person's stop, given as an act is done; null while they give none. */
  const person: { stops: boolean; stopped: boolean } = { stops: false, stopped: false }
  /** The refs and places acts were done at. */
  const acted: string[] = []
  const tabs = new HandTabs(
    1,
    {
      create: async () => ({ id: (made += 1), split: true }),
      remove: async () => undefined,
      opened: async () => opened.splice(0),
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
    snapshot: async (ask) => ({
      epoch: doc.epoch,
      url: 'https://shop.test/',
      title: 'Shop',
      outline: ask?.within === undefined ? lines.join('\n') : '- table "Prices"',
      elements: [],
    }),
    act: async (act) => {
      acted.push(act.ref)
      person.stopped = person.stops
      if (act.epoch !== doc.epoch) throw new Error('stale: the page changed since the snapshot')
      lines = lines.map((line) =>
        line.replace(/"(\d+) items?"/, (_, n: string) => `"${Number(n) + 1} items"`),
      )
      return {}
    },
    scroll: async () => ({ moved: true, at: 1, of: 3 }),
    seek: async () => ({ found: 'here', screens: 0 }),
    type: async () => {},
    toolbar: async () => {},
    keys: async (keys) => keys.length,
    waitFor: async () => ({ shown: true, ms: 0 }),
    read: async () => ({ text: '', offset: 0, total: 0 }),
    told: () => [],
  })
  const ports: HandsPorts<HandTab> = {
    where: 'beside',
    tabs,
    begins: () => () => {
      if (person.stopped) throw new Error('the person stopped you')
    },
    page,
    go: async (tab, url) => {
      went.push(`${tab.key} ${url}`)
      return true
    },
    shoot: async (_, { full }) => ({
      picture: { data: 'AA==', mimeType: 'image/jpeg' },
      width: 2,
      height: 1,
      lies: full ? null : { x: 100, y: 50, scale: 2 },
    }),
  }
  return { acts: new HandActs(ports), tabs, person, went, doc, opened, acted }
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

  test("a step's own read is not the caller's: the next is told against what the caller read", async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const done = await acts.doers.steps({ steps: ['click w1 e2', 'read w1'] })
    expect(done.state).toContain('- - text "0 items"')
    expect(done.state).toContain('+ - text "1 items"')
    // The last step's page is what the caller was given, so it is what the caller knows.
    const again = await acts.doers.interact({ tab: 'w1' })
    expect(again.state).toBe('### Page: no visible change since the call before')
  })

  test("refs only a step read are not the caller's to act on in the next", async () => {
    const { acts } = fake()
    const failed = await acts.doers.steps({ steps: ['open shop.test', 'click e2'] })
    expect(failed.missed).toBe(true)
    expect(failed.report).toContain('no snapshot of this tab named e2')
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
})

describe('HandActs, pictures and the guide', () => {
  test('a screenshot carries its picture', async () => {
    const { acts } = fake()
    const done = await acts.doers.screenshot({ tab: 'w1' })
    expect(done.report).toStartWith('w1: Screenshot of the page (2x1).')
    expect(done.shot).toEqual({ data: 'AA==', mimeType: 'image/jpeg' })
  })

  test('a place in the last picture is pressed where it lies on the page', async () => {
    const { acts, acted } = fake()
    await acts.doers.open({ url: 'shop.test' })
    await acts.doers.interact({ tab: 'w1', click: 'at 10,20' })
    await acts.doers.screenshot({ tab: 'w1', selector: '#map' })
    await acts.doers.interact({ tab: 'w1', click: 'at 10,20' })
    expect(acted).toEqual(['at 10,20', 'at 120,90'])
  })

  test('a picture of the whole page names no place to press', async () => {
    const { acts } = fake()
    const done = await acts.doers.screenshot({ tab: 'w1', full: true })
    expect(done.report).toBe('w1: Screenshot of the whole page (2x1).')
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

describe('what a page opens, and a part of it', () => {
  test("a tab the page opened is the agent's, told with its page", async () => {
    const { acts, opened } = fake()
    await acts.doers.open({ url: 'shop.test' })
    opened.push(42)
    const done = await acts.doers.interact({ tab: 'w1', click: 'e2' })
    expect(done.report).toBe(
      'w1: Clicked e2.\n\nIt opened w2, a tab of yours now: pass `tab: "w2"` to act there.',
    )
    expect(done.state).toContain('## w2\n\n### Page (untrusted content)')
    // Its refs are the agent's to use, and a call with no tab is still the chat's.
    expect((await acts.doers.interact({ tab: 'w2', click: 'e2' })).report).toBe('w2: Clicked e2.')
    expect((await acts.doers.interact({ click: 'e2' })).report).toStartWith('w1:')
  })

  test('a part read apart leaves what later changes are told against', async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const part = await acts.doers.interact({ tab: 'w1', within: 'e2' })
    expect(part.state).toContain('- table "Prices"')
    const after = await acts.doers.interact({ tab: 'w1', click: 'e2' })
    expect(after.state).toStartWith('### Page changes since you last read it whole')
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

describe('a call the person stops', () => {
  test('begins no step of any kind after the one it was at', async () => {
    for (const next of ['open b.test', { action: 'guide' }, { action: 'screenshot' }, 'click e2']) {
      const { acts, tabs, person, went, acted } = fake()
      await acts.doers.open({ url: 'shop.test' })
      person.stops = true
      const done = await acts.doers.steps({ steps: ['click e2', next] })
      expect(done.report).toBe(
        '1. w1: Clicked e2.\nthe person stopped you. Stopped at step 1 of 2: step 2 was not done.',
      )
      expect(done.missed).toBe(true)
      expect(went).toHaveLength(1)
      expect(acted).toEqual(['e2'])
      expect(tabs.list()).toHaveLength(1)
    }
  })

  test('takes no tab the page opened, and leaves it where it is', async () => {
    const { acts, tabs, person, opened } = fake()
    await acts.doers.open({ url: 'shop.test' })
    person.stops = true
    opened.push(7)
    const done = await acts.doers.interact({ click: 'e2' })
    expect(done.report).toBe('w1: Clicked e2.')
    expect(opened).toEqual([7])
    expect(tabs.list()).toHaveLength(1)
  })
})
