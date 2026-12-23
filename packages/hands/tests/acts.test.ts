/**
 * The window tool's actions over a fake tab and page: `open` loads an address and answers its whole
 * outline, an `interact` after it only what changed, `steps` give the caller's reads back before
 * each step, and `guide` prints a topic. A part of the page read apart leaves what was read whole.
 */
import { describe, expect, test } from 'bun:test'

import type { HandsPorts, KeyedTab } from '../src/acts.ts'
import { HandActs } from '../src/acts.ts'
import type { PagePort } from '../src/page.ts'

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

/** The page tabs of a chat, keyed as the window keys them. */
function pageTabs() {
  let last = ''
  let made = 0
  const get = (key: unknown): KeyedTab => ({ key: typeof key === 'string' ? key : last })
  return {
    get,
    forOpen: async (key: unknown) => {
      if (typeof key === 'string') return get(key)
      made += 1
      last = `p:${made}`
      return { key: last }
    },
    close: async (keys: readonly string[]) => [...keys],
  }
}

function fake() {
  /** The person's stop, given as an act is done; null while they give none. */
  const person: { stops: boolean; stopped: boolean } = { stops: false, stopped: false }
  /** The refs and places acts were done at. */
  const acted: string[] = []
  const tabs = pageTabs()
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
  const ports: HandsPorts<KeyedTab> = {
    tabs,
    begins: () => () => {
      if (person.stopped) throw new Error('the person stopped you')
    },
    page,
    go: async (tab, url) => {
      went.push(`${tab.key} ${url}`)
      return true
    },
    shoot: async () => ({
      picture: { data: 'AA==', mimeType: 'image/jpeg' },
      width: 2,
      height: 1,
    }),
  }
  return { acts: new HandActs(ports), person, went, doc, acted }
}

describe('HandActs', () => {
  test('open loads the address in a page of the chat', async () => {
    const { acts, went } = fake()
    const opened = await acts.doers.open({ url: 'shop.test' })
    expect(went).toEqual(['p:1 https://shop.test'])
    expect(opened.report).toBe('p:1 (browser): Opened https://shop.test.')
    expect(opened.state).toContain('- button "Add one more" [e2]')
    const clicked = await acts.doers.interact({ tab: 'p:1', click: 'e2' })
    expect(clicked.report).toBe('p:1: Clicked e2.')
    expect(clicked.state).toBe(
      '### Page changes since you last read it whole (untrusted content)\n  - heading "Cart"\n- - text "0 items"\n+ - text "1 items"',
    )
  })

  test('a ref the agent read is refused once the tab went on to another document', async () => {
    const { acts, doc } = fake()
    await acts.doers.open({ url: 'shop.test' })
    doc.epoch = '2'
    const clicked = await acts.doers.interact({ tab: 'p:1', click: 'e2' })
    expect(clicked.report).toBe(
      'p:1: Clicked e2 not done: stale: the page changed since the snapshot',
    )
    expect(clicked.missed).toBe(true)
    // The page it was shown with that refusal names the new document's refs.
    expect((await acts.doers.interact({ tab: 'p:1', click: 'e2' })).report).toBe('p:1: Clicked e2.')
  })

  test('a ref in a tab the agent never read is refused', async () => {
    const { acts } = fake()
    const clicked = await acts.doers.interact({ tab: 'p:1', click: 'e2' })
    expect(clicked.report).toStartWith('p:1: Clicked e2 not done: no snapshot of this tab named e2')
  })

  test("steps give the caller's reads back before each step", async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const done = await acts.doers.steps({ steps: ['click p:1 e2', 'click p:1 e2'] })
    expect(done.report).toBe('1. p:1: Clicked e2.\n2. p:1: Clicked e2.')
    expect(done.state).toContain('+ - text "2 items"')
    expect(done.state).toContain('- - text "0 items"')
  })

  test("a step's own read is not the caller's: the next is told against what the caller read", async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const done = await acts.doers.steps({ steps: ['click p:1 e2', 'read p:1'] })
    expect(done.state).toContain('- - text "0 items"')
    expect(done.state).toContain('+ - text "1 items"')
    // The last step's page is what the caller was given, so it is what the caller knows.
    const again = await acts.doers.interact({ tab: 'p:1' })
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
})

describe('HandActs, pictures and the guide', () => {
  test('a screenshot carries its picture', async () => {
    const { acts } = fake()
    const done = await acts.doers.screenshot({ tab: 'p:1' })
    expect(done.report).toStartWith('p:1: Screenshot of the page (2x1).')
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
      'no topic `terminals`: the topics are window, commands, pages.',
    )
  })
})

describe('a part of a page', () => {
  test('a part read apart leaves what later changes are told against', async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const part = await acts.doers.interact({ tab: 'p:1', within: 'e2' })
    expect(part.state).toContain('- table "Prices"')
    const after = await acts.doers.interact({ tab: 'p:1', click: 'e2' })
    expect(after.state).toStartWith('### Page changes since you last read it whole')
  })
})

describe('a call the person stops', () => {
  test('begins no step of any kind after the one it was at', async () => {
    for (const next of ['open b.test', { action: 'guide' }, { action: 'screenshot' }, 'click e2']) {
      const { acts, person, went, acted } = fake()
      await acts.doers.open({ url: 'shop.test' })
      person.stops = true
      const done = await acts.doers.steps({ steps: ['click e2', next] })
      expect(done.report).toBe(
        '1. p:1: Clicked e2.\nthe person stopped you. Stopped at step 1 of 2: step 2 was not done.',
      )
      expect(done.missed).toBe(true)
      expect(went).toHaveLength(1)
      expect(acted).toEqual(['e2'])
    }
  })
})
