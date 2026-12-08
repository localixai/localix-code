/**
 * The window tool's actions in Chrome over a fake tab and page: `open` loads an address in the
 * tab beside the chat and answers its whole outline, an `interact` after it only what changed,
 * `steps` give the caller's reads back before each step, and `guide` prints a topic.
 */
import { describe, expect, test } from 'bun:test'

import type { HandsPorts } from '../src/hands/acts.ts'
import { HandActs } from '../src/hands/acts.ts'
import type { PagePort } from '../src/hands/interact.ts'
import type { HandTab } from '../src/hands/tabs.ts'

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

function fake() {
  const tabs = new Map<string, HandTab>([['w1', { key: 'w1', id: 1 }]])
  let lines = [...LINES]
  const went: string[] = []
  const page = (): PagePort => ({
    goto: async () => {},
    snapshot: async () => ({
      epoch: '1',
      url: 'https://shop.test/',
      title: 'Shop',
      outline: lines.join('\n'),
      elements: [],
    }),
    epoch: async () => '1',
    act: async () => {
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
  const ports: HandsPorts = {
    tabs: {
      get: (key) => {
        const tab = tabs.get(typeof key === 'string' ? key : 'w1')
        if (tab === undefined)
          throw new Error(`there is no browser tab \`${typeof key === 'string' ? key : ''}\``)
        return tab
      },
    },
    page,
    go: async (tab, url) => {
      went.push(`${tab.key} ${url}`)
      return true
    },
    shoot: async () => ({ picture: { data: 'AA==', mimeType: 'image/jpeg' }, width: 2, height: 1 }),
  }
  return { acts: new HandActs(ports), went }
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

  test("steps give the caller's reads back before each step", async () => {
    const { acts } = fake()
    await acts.doers.open({ url: 'shop.test' })
    const done = await acts.doers.steps({ steps: ['click w1 e2', 'click w1 e2'] })
    expect(done.report).toBe('1. w1: Clicked e2.\n2. w1: Clicked e2.')
    expect(done.state).toContain('+ - text "2 items"')
    expect(done.state).toContain('- - text "0 items"')
  })

  test("there are no tabs of the agent's own to show or close", () => {
    const { acts } = fake()
    expect(Object.keys(acts.doers).toSorted()).toEqual(
      ['guide', 'interact', 'open', 'screenshot', 'steps'].toSorted(),
    )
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
    expect((await acts.doers.guide({ topic: 'pages' })).report).toStartWith(
      'A site in the tab `w1`',
    )
    const overview = (await acts.doers.guide({})).report
    expect(overview).toContain('- commands: Short steps')
    expect(overview).toContain('- pages: A site in the tab `w1`')
    expect(await failure(acts.doers.guide({ topic: 'terminals' }))).toContain(
      'no topic `terminals`: the topics are window, commands, pages.',
    )
  })
})
