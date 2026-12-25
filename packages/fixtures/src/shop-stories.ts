/**
 * One task of one shop, told in four moments: the agent at work (`shop-work`), asking leave to run
 * the tests (`shop-ask`), running them (`shop-run`) and done (`shop-done`). The site's pictures of
 * the chat are these, drawn by the real ui (`apps/catalog/scripts/site-frames.ts`), so the page
 * tells one story and never shows a screen the product does not have.
 */
import type { DiffFile, Item, SessionRow, SessionView } from '@localix-code/contracts'
import { askId } from '@localix-code/contracts'

import { iid, listState, must, session, sid, terminal, text, tool, user } from './fixtures.ts'
import { OWN_ACCOUNTS } from './own-accounts.ts'
import type { Story } from './story-types.ts'

/** The shop's folder. */
const SHOP = '/Users/ana/acme-shop'
const ID = 's1'
const TITLE = 'SAVE10 promo code for the cart'
const TEST = 'bun test src/cart.test.ts'
const LOOK = 'twin screenshot iphone'
const MINUTE = 60_000

interface Other {
  readonly title: string
  readonly minutesAgo: number
  readonly asked: string
  readonly answered: string
}
/** The shop's other chats, all at rest: the one the story tells is the only one that asks. */
const OTHERS: readonly Other[] = [
  {
    title: 'Free delivery line in the header',
    minutesAgo: 95,
    asked: 'Say in the header that delivery is free from $30',
    answered:
      'Done. The header says **Free delivery from $30** on every page. On phones it is one line.',
  },
  {
    title: 'Lazy photos on product pages',
    minutesAgo: 60 * 26,
    asked: 'Product pages load every photo at once. Load them as I scroll',
    answered:
      'Done. Only the first photo loads with the page, the others as they come near the screen.',
  },
  {
    title: 'Receipt names every product',
    minutesAgo: 60 * 30,
    asked: 'The receipt email lists only the total. Name every product in it',
    answered:
      'Done. The receipt lists each product with its count and price, then delivery and the total.',
  },
  {
    title: 'Dark theme for the shop',
    minutesAgo: 60 * 24 * 5,
    asked: 'Add a dark theme that follows the system',
    answered: 'Done. The shop follows the system’s theme, and photos keep a light ground.',
  },
]

const line = (kind: 'added' | 'removed' | 'context', at: number, words: string) =>
  ({
    kind,
    text: words,
    old: kind === 'added' ? null : at,
    new: kind === 'removed' ? null : at,
  }) as const
const added = (at: number, words: string) => line('added', at, words)

const CART: DiffFile = {
  path: `${SHOP}/src/cart.ts`,
  from: null,
  op: 'modify',
  added: 7,
  removed: 3,
  hunks: [
    {
      header: '@@ -19,6 +19,10 @@',
      lines: [
        added(19, '/** Promo codes, and the share of the goods each takes off. */'),
        added(20, 'const CODES: Record<string, number> = { SAVE10: 0.1 };'),
        added(21, ''),
        line('removed', 19, 'export function total(items: Item[]): number {'),
        added(22, 'export function total(items: Item[], code = ""): number {'),
        line('context', 23, '  const goods = sum(items);'),
        added(24, '  const off = goods * (CODES[code] ?? 0);'),
        line('removed', 21, '  // Free delivery from $30.'),
        added(25, '  // Free delivery from $30, before the code.'),
        line('context', 26, '  const delivery = goods >= 30 ? 0 : 5;'),
        line('removed', 23, '  return goods + delivery;'),
        added(27, '  return goods - off + delivery;'),
        line('context', 28, '}'),
      ],
    },
  ],
}

const TESTS: DiffFile = {
  path: `${SHOP}/src/cart.test.ts`,
  from: null,
  op: 'modify',
  added: 9,
  removed: 0,
  hunks: [
    {
      header: '@@ -19,0 +20,9 @@',
      lines: [
        added(20, 'const mug = { name: "Mug", price: 20, count: 1 };'),
        added(21, ''),
        added(22, 'test("SAVE10 takes 10% off the goods, not off delivery", () => {'),
        added(23, '  expect(total([mug], "SAVE10")).toBe(23);'),
        added(24, '});'),
        added(25, ''),
        added(26, 'test("an unknown code takes nothing off", () => {'),
        added(27, '  expect(total([mug], "FREE")).toBe(25);'),
        added(28, '});'),
      ],
    },
  ],
}

/** `cart.ts` as the task leaves it, for a window that has it open beside the chat. */
export const SHOP_CART = {
  path: CART.path,
  text: `/** What is in the cart, and what it costs. */
export interface Item {
  name: string;
  /** In dollars. */
  price: number;
  count: number;
}

/** What the goods cost, before delivery. */
export function sum(items: Item[]): number {
  return items.reduce((all, item) => all + item.price * item.count, 0);
}

/** How many things are in the cart. */
export function count(items: Item[]): number {
  return items.reduce((all, item) => all + item.count, 0);
}

/** Promo codes, and the share of the goods each takes off. */
const CODES: Record<string, number> = { SAVE10: 0.1 };

export function total(items: Item[], code = ""): number {
  const goods = sum(items);
  const off = goods * (CODES[code] ?? 0);
  // Free delivery from $30, before the code.
  const delivery = goods >= 30 ? 0 : 5;
  return goods - off + delivery;
}
`,
}

/** What the task changed, as the chat's own view of changes is given it. */
export const SHOP_CHANGES: readonly DiffFile[] = [CART, TESTS]

const PASSED = [
  '✓ delivery is free from $30',
  '✓ SAVE10 takes 10% off the goods, not off delivery',
  '✓ an unknown code takes nothing off',
  '',
  ' 8 pass',
  ' 0 fail',
].join('\n')

const DONE = `Done. \`total()\` takes an optional promo code:

- **SAVE10** takes 10% off the goods; delivery stays free from $30.
- An unknown code takes nothing off.

All 8 tests pass, and the checkout on the iPhone went from $34.00 to **$30.60**.`

function read(id: string, file: string, at: number): Item {
  const locations = [{ path: `${SHOP}/src/${file}`, line: null }]
  return tool(id, {
    title: `Read ${file}`,
    tool: 'read',
    locations,
    startedAt: at,
    endedAt: at + 300,
  })
}

function edit(id: string, file: DiffFile, at: number, ended: boolean): Item {
  return tool(id, {
    title: `Edit ${file.path.split('/').at(-1) ?? ''}`,
    tool: 'edit',
    status: ended ? 'completed' : 'running',
    body: [{ kind: 'diff', files: [file] }],
    locations: [{ path: file.path, line: 20 }],
    startedAt: at,
    endedAt: ended ? at + 900 : null,
  })
}

/** What the chat holds before the tests: the ask, what was read, the edits. */
function begun(now: number, edited: boolean): Item[] {
  const at = now - 2 * MINUTE
  return [
    user('u1', 'Add a SAVE10 promo code to the cart, with tests', at),
    read('r1', 'cart.ts', at + 2000),
    read('r2', 'checkout.ts', at + 2600),
    read('r3', 'cart.test.ts', at + 3100),
    text('m1', 'A code takes its share off the goods alone, so delivery stays free from $30.'),
    edit('e1', CART, at + 9000, true),
    edit('e2', TESTS, at + 14_000, edited),
  ]
}

const running = (now: number, state: 'running' | 'waiting') => ({
  state,
  since: now - 2 * MINUTE,
  stopReason: null,
})

function shop(
  now: number,
  items: readonly Item[],
  extra: Partial<SessionView>,
  open: string = ID,
): Story {
  const base = listState(now)
  const view = session(open, items, { title: TITLE, cwd: SHOP, ...extra })
  const [first] = base.sessions
  const row = (id: string, title: string, ago: number, turn: SessionRow['turn']): SessionRow => {
    const at = now - ago * MINUTE
    const kept = { ...must(first ?? null), id: sid(id), title, cwd: SHOP, turn }
    return { ...kept, updatedAt: at, orderAt: at, createdAt: at - MINUTE }
  }
  const sessions = [
    row(ID, TITLE, 0, open === ID ? view.turn.state : 'idle'),
    ...OTHERS.map(({ title, minutesAgo }, index) => row(`o${index}`, title, minutesAgo, 'idle')),
  ]
  const account = OWN_ACCOUNTS[1]?.[1] ?? base.account
  const workspace = {
    ...base.workspace,
    folders: [{ name: 'acme-shop', path: SHOP }],
    problems: { errors: 0, warnings: 0 },
    changes: 2,
    git: { branch: 'promo-codes', head: '4be19c2', ahead: 0, behind: 0, added: 16, removed: 3 },
  }
  return {
    state: { ...base, account, sessions, workspace, open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats: [],
  }
}

const call = (now: number, status: 'paused' | 'running' | 'completed'): Item =>
  tool('x1', {
    title: TEST,
    tool: 'execute',
    status,
    input: JSON.stringify({ command: TEST }),
    body: status === 'completed' ? [terminal(TEST, PASSED, 0)] : [],
    startedAt: now - 1000,
    endedAt: status === 'completed' ? now : null,
  })

/** The checkout looked at on the iPhone, once the tests passed. */
const looked = (now: number): Item =>
  tool('x2', {
    title: LOOK,
    tool: 'execute',
    input: JSON.stringify({ command: LOOK, description: 'Look at the checkout on the iPhone' }),
    body: [terminal(LOOK, 'iphone.png', 0)],
    startedAt: now - 600,
    endedAt: now,
  })

const IDLE = { state: 'idle', stopReason: 'end_turn' } as const

/** One of the shop's other chats, as it was left. */
const other = (now: number, index: number): Story => {
  const { title, minutesAgo, asked, answered } = must(OTHERS[index] ?? null)
  const at = now - minutesAgo * MINUTE
  const items = [user('u1', asked, at), text('m1', answered)]
  return shop(now, items, { title, turn: { ...IDLE, since: at } }, `o${index}`)
}

const REFUSED = `I did not run the tests. The change is written in \`cart.ts\` with two tests beside it; run them when you are ready.`

export const SHOP_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'shop-work': (now) => shop(now, begun(now, false), { turn: running(now, 'running') }),
  'shop-ask': (now) =>
    shop(now, [...begun(now, true), call(now, 'paused')], {
      turn: running(now, 'waiting'),
      asks: [
        {
          kind: 'permission',
          id: must(askId('a1')),
          title: TEST,
          tool: iid('x1'),
          options: [
            { id: 'once', name: 'Allow', choice: 'allow_once' },
            { id: 'always', name: 'Always allow bun test', choice: 'allow_always' },
            { id: 'no', name: 'Deny', choice: 'reject_once' },
          ],
        },
      ],
    }),
  'shop-run': (now) =>
    shop(now, [...begun(now, true), call(now, 'running')], { turn: running(now, 'running') }),
  'shop-done': (now) =>
    shop(now, [...begun(now, true), call(now, 'completed'), looked(now), text('m2', DONE)], {
      turn: { state: 'idle', since: now, stopReason: 'end_turn' },
    }),
  'shop-refused': (now) =>
    shop(now, [...begun(now, true), text('m2', REFUSED)], { turn: { ...IDLE, since: now } }),
  ...Object.fromEntries(
    OTHERS.map((_, index) => [`shop-other-${index}`, (now: number) => other(now, index)]),
  ),
}
