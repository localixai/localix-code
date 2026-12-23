/**
 * One `interact` in a page, in a fixed order and words: an address, a text found or a scroll, the
 * controls, text and keys, a wait for text, then the page as an outline; a control that misses
 * stops the call there, its keys and wait not done. Run against a page port that records what it
 * was asked.
 */
import { describe, expect, test } from 'bun:test'

import { runInteract, unread } from '../src/interact.ts'
import { NOTHING_READ } from '../src/known.ts'
import { fakePage, read, snapshot } from './support/page-port.ts'

describe('runInteract', () => {
  test('does the fields in order and reads the page after', async () => {
    const { page, asked } = fakePage()
    const done = await runInteract(
      page,
      {
        fill: { e1: 'ada@example.com' },
        click: 'Create account',
        keys: ['Enter'],
        wait_for: 'Welcome',
      },
      'https://shop.test/new',
      read('1'),
    )
    expect(asked).toEqual([
      'goto https://shop.test/new',
      'type e1 ada@example.com',
      'snapshot Create account',
      'click e2',
      'keys Enter',
      'wait Welcome',
      'snapshot',
    ])
    expect(done.missed).toBe(false)
    expect(done.report).toBe(
      [
        'Opened https://shop.test/new.',
        'Filled e1.',
        'Clicked "Create account" (e2).',
        'Pressed 1 keys.',
        '"Welcome" appeared after 1.3s',
      ].join('\n\n'),
    )
    expect(done.state).toStartWith('### Page (untrusted content)\nShop - https://shop.test/')
  })

  test('a control that misses stops the call before its keys and wait', async () => {
    const { page, asked } = fakePage()
    const done = await runInteract(
      page,
      { click: 'Pay', keys: ['Enter'], wait_for: 'Paid' },
      null,
      read('1'),
    )
    expect(done.missed).toBe(true)
    expect(done.report).toStartWith(
      'Clicked "Pay" not done: no control is named "Pay"; read the page for its refs',
    )
    expect(asked).not.toContain('keys Enter')
    expect(done.state).toContain('[e2]')
  })

  test('an act the page refuses is said by its ref', async () => {
    const { page } = fakePage({
      act: async () => {
        throw new Error('covered: a dialog "Cookies" is on top; answer or close it first')
      },
    })
    const done = await runInteract(page, { click: 'e2' }, null, read('1'))
    expect(done.report).toBe(
      'Clicked e2 not done: covered: a dialog "Cookies" is on top; answer or close it first',
    )
    expect(done.missed).toBe(true)
  })
})

describe('runInteract, the toolbar, the wait and the notices', () => {
  test("the browser's own controls and a reload key go to the toolbar", async () => {
    const { page, asked } = fakePage()
    await runInteract(page, { click: 'back', keys: ['a', 'Ctrl+R', 'b'] }, null, read('1'))
    expect(asked.slice(0, 4)).toEqual(['back', 'keys a', 'reload', 'keys b'])
  })

  test('a wait that never sees its text misses, and read adds the whole text', async () => {
    const { page } = fakePage()
    const done = await runInteract(
      page,
      { wait_for: 'Paid', yield_ms: 99999, read: true },
      null,
      read('1'),
    )
    expect(done.missed).toBe(true)
    expect(done.report).toBe(
      '"Paid" did not appear within 15.0s: the page may still be working; wait again, or read what it shows',
    )
    // The whole text is told apart from the outline, which alone is told as changes.
    expect(done.text).toBe('### Full text (untrusted content, characters 0-5 of 5)\nHello')
    expect(done.state).not.toContain('Full text')
  })

  test('what the page announced follows the report', async () => {
    const { page } = fakePage({ told: () => [{ kind: 'said', text: 'Saved' }] })
    const done = await runInteract(page, { click: 'e2' }, null, read('1'))
    expect(done.report).toBe(
      'Clicked e2.\n\n### The page said (untrusted content)\n- announced: "Saved"',
    )
  })
})

describe('runInteract, further down the page and where the focus is', () => {
  test('a text is found, then the controls are acted on', async () => {
    const { page, asked } = fakePage()
    const done = await runInteract(page, { find: 'Order 7', click: 'e2' }, null, read('1'))
    expect(asked).toEqual(['seek Order 7', 'click e2', 'snapshot'])
    expect(done.report).toBe('Found "Order 7" (3 screens on): it is in sight.\n\nClicked e2.')
  })

  test('a text that is folded away, or nowhere, stops the call and says which', async () => {
    const { page, asked } = fakePage()
    const folded = await runInteract(page, { find: 'Terms', click: 'e2' }, null, read('1'))
    expect(folded.missed).toBe(true)
    expect(folded.report).toContain('"Terms" is in the page but folded away')
    const none = await runInteract(page, { find: 'Nothing', click: 'e2' }, null, read('1'))
    expect(none.report).toBe('"Nothing" is nowhere in the page, looked through to its end.')
    expect(asked).not.toContain('click e2')
  })

  test('a scroll says where it stands, and an end that nothing moved', async () => {
    const { page, asked } = fakePage()
    const down = await runInteract(page, { scroll: 'down' }, null, read('1'))
    expect(down.report).toBe('Scrolled down: now at screen 2.7 of 9.0.')
    expect((await runInteract(page, { scroll: 'up' }, null, read('1'))).report).toBe(
      'Nothing moved: this is the top.',
    )
    await runInteract(page, { scroll: 'e2' }, null, read('1'))
    await runInteract(page, { scroll: 'down', within: 'e1' }, null, read('1'))
    expect(asked.filter((one) => one.startsWith('scroll'))).toEqual([
      'scroll down',
      'scroll up',
      'scroll here e2',
      'scroll down e1',
    ])
  })

  test('text is typed where the focus is, before the keys', async () => {
    const { page, asked } = fakePage()
    const done = await runInteract(page, { type: 'hello', keys: ['Enter'] }, null, read('1'))
    expect(asked.slice(0, 2)).toEqual(['type hello', 'keys Enter'])
    expect(done.report).toBe('Typed 5 characters.\n\nPressed 1 keys.')
  })

  test("the browser's own Back and Forward by their keys", async () => {
    const { page, asked } = fakePage()
    await runInteract(page, { keys: ['Alt+ArrowLeft', 'Cmd+]', 'F5'] }, null, read('1'))
    expect(asked.slice(0, 3)).toEqual(['back', 'forward', 'reload'])
  })
})

describe("runInteract, the page's own dialogs", () => {
  test('a call says how one is answered, and one that does not agrees to nothing', async () => {
    const said: unknown[] = []
    const { page } = fakePage({ dialog: (answer) => void said.push(answer) })
    for (const dialog of ['accept', 'dismiss', 'Falcons'])
      await runInteract(page, { click: 'e2', dialog }, null, read('1'))
    await runInteract(page, { click: 'e2' }, null, read('1'))
    expect(said).toEqual([
      { accept: true, text: null },
      { accept: false, text: null },
      { accept: true, text: 'Falcons' },
      null,
    ])
  })

  test("where they are the person's, a call that would answer one is refused", async () => {
    const { page } = fakePage()
    const answered = runInteract(page, { click: 'e2', dialog: 'accept' }, null, read('1'))
    expect(await answered.catch((error: Error) => error.message)).toBe(
      "this page's dialogs are the person's to answer",
    )
  })
})

/** A page that went on to another document (epoch 2) since the snapshot of epoch 1. */
const movedOn = () =>
  fakePage({
    act: async (act) => {
      if (act.epoch !== '2') throw new Error('stale: the page changed since the snapshot')
      return {}
    },
  })

describe('refs and their snapshot', () => {
  test('a ref is acted in the snapshot that named it, so a page moved on refuses it', async () => {
    const { page } = movedOn()
    const done = await runInteract(page, { click: 'e2' }, null, read('1'))
    expect(done.report).toBe('Clicked e2 not done: stale: the page changed since the snapshot')
    expect(done.missed).toBe(true)
  })

  test('a ref no snapshot named is refused, and nothing is done', async () => {
    const { page, asked } = fakePage()
    const done = await runInteract(
      page,
      { fill: { e1: 'ada' }, keys: ['Enter'] },
      null,
      NOTHING_READ,
    )
    expect(done.missed).toBe(true)
    expect(done.report).toStartWith('Filled e1 not done: no snapshot of this tab named e1')
    expect(asked).toEqual(['snapshot'])
  })

  test('the call answers the epoch of the snapshot it showed', async () => {
    const { page } = fakePage({ snapshot: async () => ({ ...snapshot, epoch: '7' }) })
    expect((await runInteract(page, {}, null, NOTHING_READ)).epoch).toBe('7')
  })
})

describe('an address that does not open', () => {
  test('stops the call at once: nothing after it is done', async () => {
    const { page, asked } = fakePage({
      goto: async () => {
        throw new Error('the page is still loading')
      },
    })
    const done = await runInteract(
      page,
      { click: 'e2', keys: ['Enter'], wait_for: 'Paid' },
      'https://shop.test/pay',
      read('1'),
    )
    expect(done.missed).toBe(true)
    expect(done.report).toBe(
      'Opening https://shop.test/pay did not finish (the page is still loading): nothing after it was done.',
    )
    expect(asked).toEqual(['snapshot'])
  })
})

describe('unread', () => {
  test('a field a page does not take is refused with what it takes', () => {
    expect(() => unread({ action: 'interact', tab: 'w1', script: '1' })).toThrow(
      'a browser tab takes no `script`: nothing was done. It takes `url`, `find`, `scroll`,',
    )
    expect(() => unread({ action: 'interact', tab: 'w1', click: 'e1' })).not.toThrow()
  })
})
