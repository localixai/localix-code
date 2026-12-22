/**
 * A page port for the hands' tests: it records what it was asked, in order, and answers as a small
 * page would (a field and a button, an order found, terms folded away).
 */
import type { Known } from '../../src/known.ts'
import { NOTHING_READ } from '../../src/known.ts'
import type { PagePort, Snapshot } from '../../src/page.ts'

/** The page the port shows: a field and a button. */
export const snapshot: Snapshot = {
  epoch: '1',
  url: 'https://shop.test/',
  title: 'Shop',
  outline: '- textbox "Email" [ref=e1]\n- button "Create account" [ref=e2]',
  elements: [
    { ref: 'e1', role: 'textbox', name: 'Email' },
    { ref: 'e2', role: 'button', name: 'Create account' },
  ],
}

/** An agent that last read the snapshot of `issued`. */
export const read = (issued: string): Known => ({ ...NOTHING_READ, issued })

/** A page port that records what it was asked, any part of it replaced by `over`. */
export function fakePage(over: Partial<PagePort> = {}): { page: PagePort; asked: string[] } {
  const asked: string[] = []
  const page: PagePort = {
    goto: async (url) => void asked.push(`goto ${url}`),
    snapshot: async (ask) => (
      asked.push(['snapshot', ask?.named ?? ask?.within].filter(Boolean).join(' ')),
      snapshot
    ),
    act: async (act) => {
      asked.push(`${act.op} ${act.ref}${act.value === undefined ? '' : ` ${act.value}`}`)
      return {}
    },
    scroll: async ({ to, ref }) => {
      asked.push(['scroll', to, ref].filter(Boolean).join(' '))
      return { moved: to !== 'up', at: 1.7, of: 9 }
    },
    seek: async ({ text }) => {
      asked.push(`seek ${text}`)
      return {
        found: text === 'Order 7' ? 'here' : text === 'Terms' ? 'folded' : 'none',
        screens: 3,
      }
    },
    type: async (text) => void asked.push(`type ${text}`),
    toolbar: async (control) => void asked.push(control),
    keys: async (keys) => (asked.push(`keys ${keys.join(' ')}`), keys.length),
    waitFor: async (text) => (asked.push(`wait ${text}`), { shown: text === 'Welcome', ms: 1300 }),
    read: async (offset) => ({ text: 'Hello', offset, total: 5 }),
    told: () => [],
    ...over,
  }
  return { page, asked }
}
