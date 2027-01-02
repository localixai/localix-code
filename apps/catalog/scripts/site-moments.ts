/**
 * What the site's live frames show (`site-frames.ts`): the moments of the shop's story, each a
 * screen the real ui draws, and where a press leads from each. A control a moment names no way for
 * is still answered: the page says it is in the app, and the control that goes on shows itself.
 */
export interface Moment {
  /** The name the page knows it by (`says` in the site's landing words). */
  readonly name: string
  readonly story: string
  /** It is a state of the small window (`spot-states.ts`), and not of a chat. */
  readonly spot?: true
  /** Controls pressed once it is drawn, by the start of their names. */
  readonly press?: readonly string[]
  /** The task's changes are open. */
  readonly changes?: true
  /** The shop's file and its checkout on an iPhone stand beside the chat, before the code or with
   *  it (`shop-desk.ts`), the side folded for their room. */
  readonly beside?: 'before' | 'after'
  /** Where a press leads: a pattern of the control's name, and the moment. `back` is the chat the
   *  person came from. */
  readonly ways?: readonly (readonly [name: string, to: string])[]
  /** The control that goes on with the story, by a pattern of its name. */
  readonly next?: string
  /** The moment that follows by itself. */
  readonly follows?: string
}

export interface Frame {
  readonly name: string
  readonly title: string
  readonly width: number
  readonly height: number
  /** The moment its picture shows. */
  readonly still: string
  readonly moments: readonly Moment[]
  /** It stands over something else: nothing is behind it. */
  readonly clear?: true
}

const OTHERS = ['Free delivery', 'Lazy photos', 'Receipt names', 'Dark theme'] as const

/** What the top line of every chat leads to. */
const LINE = [
  ['^Show the sidebar', 'list'],
  ['^New Session', 'new'],
] as const
/** What the agent's question is answered with. */
const ANSWERS = [
  ['^\\W*[12]?\\W*(Always allow|Allow)', 'run'],
  ['Deny', 'refused'],
] as const
/** What the composer of a chat at rest leads to. */
const FIELD = [
  ['^Model: ', 'models'],
  ['^Add to the message', 'add'],
] as const
const CHANGES = [['^(Review all|Open diff|cart\\.)|changed file', 'changes']] as const
const BACK = [['.', 'back']] as const
/** What the Mac's side leads to from every moment: the task's chat and the others beside it. */
const SIDE = [
  ['^SAVE10', 'story'],
  ...OTHERS.map((name, index) => [`^${name}`, `other-${index}`] as const),
  ['^New Session', 'new'],
] as const
/** What the folded side leads to while the file and the iPhone stand beside the chat. */
const RAIL = [['^(Show the sidebar|Show Sessions|Sessions)', 'list']] as const
const WINDOW = [...RAIL, ...FIELD, ...CHANGES] as const

const CHATS: readonly Moment[] = OTHERS.map((_, index) => ({
  name: `other-${index}`,
  story: `shop-other-${index}`,
  ways: [...LINE, ...FIELD],
  next: '^Show the sidebar',
}))

export const FRAMES: readonly Frame[] = [
  {
    name: 'shelf',
    title: 'Localix Code over other apps',
    width: 600,
    height: 620,
    still: 'rest',
    clear: true,
    moments: [
      { name: 'rest', story: 'shop-rest', spot: true, ways: [['.', 'ask']] },
      { name: 'news', story: 'shop-news', spot: true, ways: [['.', 'ask']], next: '^Allow' },
      {
        name: 'ask',
        story: 'shop-ask',
        spot: true,
        ways: [['^Fold', 'news'], ...ANSWERS],
        next: '^\\W*1?\\W*Allow',
      },
      { name: 'run', story: 'shop-run', spot: true, ways: [['^Fold', 'rest']] },
      { name: 'done', story: 'shop-done', spot: true },
    ],
  },
  {
    name: 'phone',
    title: 'Localix Code on a phone',
    width: 390,
    height: 700,
    still: 'ask',
    moments: [
      { name: 'work', story: 'shop-work', ways: [...LINE, ...CHANGES] },
      {
        name: 'ask',
        story: 'shop-ask',
        ways: [...ANSWERS, ['^Events', 'events'], ...LINE, ...CHANGES],
        next: '^\\W*1?\\W*Allow',
      },
      {
        name: 'run',
        story: 'shop-run',
        ways: [...LINE, ...CHANGES, ['^Stop', 'refused']],
        follows: 'done',
      },
      {
        name: 'done',
        story: 'shop-done',
        ways: [...LINE, ...FIELD, ...CHANGES],
        next: '^Review all',
      },
      {
        name: 'changes',
        story: 'shop-done',
        changes: true,
        ways: [['^Close', 'back']],
        next: '^Close',
      },
      {
        name: 'refused',
        story: 'shop-refused',
        ways: [...LINE, ...FIELD, ...CHANGES],
        next: '^Review all',
      },
      { name: 'events', story: 'shop-ask', press: ['Events'], ways: BACK, next: '^SAVE10' },
      {
        name: 'list',
        story: 'shop-done',
        press: ['Show the sidebar'],
        ways: [
          ['^SAVE10', 'story'],
          ...OTHERS.map((name, index) => [`^${name}`, `other-${index}`] as const),
          ['^New Session', 'new'],
        ],
        next: '^SAVE10',
      },
      {
        name: 'new',
        story: 'shop-done',
        press: ['New Session'],
        ways: LINE,
        next: '^Show the sidebar',
      },
      { name: 'models', story: 'shop-done', press: ['Model'], ways: BACK, next: '^Claude Opus' },
      {
        name: 'add',
        story: 'shop-done',
        press: ['Add to the message'],
        ways: BACK,
        next: '^Add Context',
      },
      ...CHATS,
    ],
  },
  {
    name: 'window',
    title: 'Localix Code on a Mac',
    width: 1200,
    height: 640,
    still: 'work',
    moments: [
      {
        name: 'ask',
        story: 'shop-ask',
        beside: 'before',
        ways: [...ANSWERS, ['^Event Center', 'events'], ...RAIL, ...CHANGES],
        next: '^\\W*1?\\W*Allow',
      },
      { name: 'work', story: 'shop-work', beside: 'before', ways: RAIL },
      {
        name: 'run',
        story: 'shop-run',
        beside: 'before',
        ways: [...RAIL, ...CHANGES, ['^Stop', 'refused']],
        follows: 'done',
      },
      { name: 'done', story: 'shop-done', beside: 'after', ways: WINDOW, next: '^Review all' },
      {
        name: 'changes',
        story: 'shop-done',
        beside: 'after',
        changes: true,
        ways: [['^Close', 'back'], ...RAIL],
        next: '^Close 2 files',
      },
      {
        name: 'refused',
        story: 'shop-refused',
        beside: 'before',
        ways: WINDOW,
        next: '^Review all',
      },
      {
        name: 'events',
        story: 'shop-ask',
        beside: 'before',
        press: ['Event Center'],
        ways: BACK,
        next: '^SAVE10',
      },
      { name: 'list', story: 'shop-done', ways: [...SIDE, ...FIELD, ...CHANGES], next: '^SAVE10' },
      { name: 'new', story: 'shop-done', press: ['New Session'], ways: SIDE, next: '^SAVE10' },
      {
        name: 'models',
        story: 'shop-done',
        beside: 'after',
        press: ['Model'],
        ways: BACK,
        next: '^Claude Opus',
      },
      {
        name: 'add',
        story: 'shop-done',
        beside: 'after',
        press: ['Add to the message'],
        ways: BACK,
        next: '^Add Context',
      },
      ...OTHERS.map((_, index) => ({
        name: `other-${index}`,
        story: `shop-other-${index}`,
        ways: [...SIDE, ...FIELD],
        next: '^SAVE10',
      })),
    ],
  },
]
