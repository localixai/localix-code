/**
 * One `interact` in a page, in the desktop's order and words (`web.rs` `run`): an address, the
 * controls, keys, a wait for text, then the page as an outline; a control that misses stops the
 * call there, its keys and wait not done. Run against a page port that records what it was asked.
 */
import { describe, expect, test } from 'bun:test'

import type { PagePort, Snapshot } from '../src/hands/interact.ts'
import { runInteract, unread } from '../src/hands/interact.ts'

const snapshot: Snapshot = {
  epoch: '1',
  url: 'https://shop.test/',
  title: 'Shop',
  outline: '- textbox "Email" [ref=e1]\n- button "Create account" [ref=e2]',
  elements: [
    { ref: 'e1', role: 'textbox', name: 'Email' },
    { ref: 'e2', role: 'button', name: 'Create account' },
  ],
}

function fakePage(over: Partial<PagePort> = {}): { page: PagePort; asked: string[] } {
  const asked: string[] = []
  const page: PagePort = {
    goto: async (url) => void asked.push(`goto ${url}`),
    snapshot: async () => (asked.push('snapshot'), snapshot),
    epoch: async () => '1',
    act: async (act) =>
      void asked.push(`${act.op} ${act.ref}${act.value === undefined ? '' : ` ${act.value}`}`),
    toolbar: async (control) => void asked.push(control),
    keys: async (keys) => (asked.push(`keys ${keys.join(' ')}`), keys.length),
    waitFor: async (text) => (asked.push(`wait ${text}`), { shown: text === 'Welcome', ms: 1300 }),
    read: async (offset) => ({ text: 'Hello', offset, total: 5 }),
    told: () => [],
    ...over,
  }
  return { page, asked }
}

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
    )
    expect(asked).toEqual([
      'goto https://shop.test/new',
      'type e1 ada@example.com',
      'snapshot',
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
    const done = await runInteract(page, { click: 'Pay', keys: ['Enter'], wait_for: 'Paid' }, null)
    expect(done.missed).toBe(true)
    expect(done.report).toBe(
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
    const done = await runInteract(page, { click: 'e2' }, null)
    expect(done.report).toBe(
      'Clicked e2 not done: covered: a dialog "Cookies" is on top; answer or close it first',
    )
    expect(done.missed).toBe(true)
  })

  test("the browser's own controls and a reload key go to the toolbar", async () => {
    const { page, asked } = fakePage()
    await runInteract(page, { click: 'back', keys: ['a', 'Ctrl+R', 'b'] }, null)
    expect(asked.slice(0, 4)).toEqual(['back', 'keys a', 'reload', 'keys b'])
  })

  test('a wait that never sees its text misses, and read adds the whole text', async () => {
    const { page } = fakePage()
    const done = await runInteract(page, { wait_for: 'Paid', yield_ms: 99999, read: true }, null)
    expect(done.missed).toBe(true)
    expect(done.report).toBe(
      '"Paid" did not appear within 15.0s: the page may still be working; wait again, or read what it shows',
    )
    expect(done.state).toContain('### Full text (untrusted content, characters 0-5 of 5)\nHello')
  })

  test('what the page announced follows the report', async () => {
    const { page } = fakePage({ told: () => [{ kind: 'said', text: 'Saved' }] })
    const done = await runInteract(page, { click: 'e2' }, null)
    expect(done.report).toBe(
      'Clicked e2.\n\n### The page said (untrusted content)\n- announced: "Saved"',
    )
  })
})

describe('unread', () => {
  test('a field a page does not take is refused with what it takes', () => {
    expect(() => unread({ action: 'interact', tab: 'w1', script: '1' })).toThrow(
      'a browser tab takes no `script`: nothing was done. It takes `url`, `click`, `fill`, `select`, `keys`, `key_delay_ms`, `read`, `offset`, `wait_for`, `yield_ms`.',
    )
    expect(() => unread({ action: 'interact', tab: 'w1', click: 'e1' })).not.toThrow()
  })
})
