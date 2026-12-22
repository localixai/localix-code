/**
 * What an agent does on the hard pages (`tests/site/`), and what must come of it: the calls it
 * makes, what the page itself saw happen (its `saw`), and what the answers say. Each one failed
 * once, on a page of the web or on these.
 */

type Input = Readonly<Record<string, unknown>>
type Said = readonly (string | RegExp)[]

export interface HardCase {
  readonly what: string
  /** The page of the site the tab opens at. */
  readonly page: string
  /** The calls, in order; `SITE` in one stands for the site's address. */
  readonly steps: readonly Input[]
  /** What the page saw. */
  readonly saw?: object
  /** What the last answer says. */
  readonly says?: Said
  /** What the first one said. */
  readonly first?: Said
}

const act = (input: Input): Input => ({ action: 'interact', ...input })
const picture = (input: Input = {}): Input => ({ action: 'screenshot', ...input })

/** Answers that come late: from the server, or once the page has moved. */
export const LATE: readonly HardCase[] = [
  {
    what: 'a click whose answer comes from the server after 1.2 s',
    page: 'late.html',
    steps: [act({ click: 'Search flights' })],
    saw: { searches: 1 },
    says: ['Larnaca to Vienna'],
  },
  {
    what: 'a button that is off until the server answers',
    page: 'late.html',
    steps: [act({ click: 'Pay invoice' })],
    saw: { pays: 1 },
    says: ['Invoice paid'],
  },
  {
    what: 'a form that sends itself a moment after its button',
    page: 'late.html',
    steps: [act({ click: 'Continue to seats' })],
    says: ['Choose seats'],
  },
  {
    what: 'a panel that fades in',
    page: 'sight.html',
    steps: [act({ click: 'Open panel' }), act({ click: 'Apply filters' })],
    saw: { applied: 1 },
  },
  {
    what: 'Back and Forward over pages nobody touched',
    page: 'late-next.html',
    steps: [act({ url: 'SITE/late.html' }), act({ click: 'back' }), act({ click: 'forward' })],
    says: ['Late answers'],
  },
]

/** What is not in view: far down, in a list of its own, or drawn only once it is. */
export const FAR: readonly HardCase[] = [
  {
    what: 'controls at the end of a long page, by their names',
    page: 'long.html',
    steps: [act({ fill: { 'Your email': 'ada@example.com' }, click: 'Subscribe' })],
    saw: { subscribed: 'ada@example.com' },
  },
  {
    what: 'what the page is about, after a hundred and sixty links of its menu',
    page: 'long.html',
    steps: [act({})],
    says: [
      'button "Save chapter 1"',
      /more lines in this navigation: `within` e\d+/,
      'screens below',
    ],
  },
  {
    what: 'a row deep in a list that draws only the rows near',
    page: 'long.html',
    steps: [act({ find: 'Order 10237', click: 'Open order 10237' })],
    saw: { opened: 10237 },
  },
  {
    what: 'the next part of the page, scrolled to',
    page: 'long.html',
    steps: [act({}), act({ scroll: 'down' }), act({ scroll: 'down' }), act({ scroll: 'down' })],
    says: [/heading 2 "Chapter [4-9]"/, 'Scrolled down: now at screen'],
  },
  {
    what: 'a part drawn only once it is in view',
    page: 'long.html',
    steps: [act({ scroll: 'bottom' }), act({ click: 'Write a review' })],
    says: ['Clicked "Write a review"'],
  },
]

/** Fields of every kind, and the ones that only look like one. */
export const FIELDS: readonly HardCase[] = [
  {
    what: 'a phone field that rewrites what is typed',
    page: 'fields.html',
    steps: [act({ fill: { Phone: '5551234567' } })],
    says: ['(555) 123-4567'],
  },
  {
    what: 'a code spread over six boxes',
    page: 'fields.html',
    steps: [act({ fill: { 'Digit 1': '482913' } })],
    saw: { otp: '482913' },
  },
  {
    what: 'a range, a time, a day, a month and a colour as people write them',
    page: 'fields.html',
    steps: [
      act({
        fill: {
          Volume: '70',
          Time: '2:30 pm',
          Meeting: 'Nov 5, 2026 9:15 am',
          Month: 'March 2027',
          Colour: 'red',
        },
      }),
    ],
    saw: { volume: 70 },
    says: ['"14:30"', '"2026-11-05T09:15"', '"2027-03"', '"#ff0000"'],
  },
  {
    what: 'a switch whose box has no size, pressed',
    page: 'fields.html',
    steps: [act({ click: 'Email digests' })],
    saw: { digests: true },
  },
  {
    what: 'the same switch, filled',
    page: 'fields.html',
    steps: [act({ fill: { 'Email digests': 'true' } })],
    saw: { digests: true },
  },
  {
    what: 'an editor that keeps its own text, filled twice',
    page: 'fields.html',
    steps: [act({ fill: { Message: 'Hello Ada' } }), act({ fill: { Message: 'Good evening' } })],
    saw: { message: 'Good evening', messageBroken: false },
  },
  {
    what: 'text typed after what a field holds, and a key',
    page: 'fields.html',
    steps: [
      act({ fill: { Tag: 'gar' } }),
      act({ click: 'Tag', type: 'den' }),
      act({ keys: ['Enter'] }),
    ],
    saw: { tags: ['garden'] },
  },
  {
    what: 'a suggestion that comes from the server',
    page: 'fields.html',
    steps: [act({ fill: { City: 'li' } }), act({ click: 'Limassol' })],
    saw: { city: 'Limassol' },
  },
]

/** The pointer in all its ways. */
export const POINTER: readonly HardCase[] = [
  {
    what: 'a menu a style shows under the pointer',
    page: 'menus.html',
    steps: [act({ hover: 'Products' }), act({ click: 'Pricing' })],
    saw: { pricing: 1 },
  },
  {
    what: 'a button a row shows under the pointer, the row named by its words',
    page: 'menus.html',
    steps: [act({ hover: 'Quarterly report' }), act({ click: 'Archive' })],
    saw: { archived: 1 },
  },
  {
    what: 'a menu a script shows under the pointer',
    page: 'menus.html',
    steps: [act({ hover: 'Account' }), act({ click: 'Sign out' })],
    saw: { signedOut: 1 },
  },
  {
    what: 'a dropdown the page draws itself, picked from in one call',
    page: 'menus.html',
    steps: [act({ select: { 'Choose a size': 'Large' } })],
    saw: { size: 'Large' },
  },
  {
    what: 'a right click and its menu',
    page: 'menus.html',
    steps: [act({ right_click: 'notes.txt' })],
    saw: { context: 1 },
    says: ['menuitem "Delete file"'],
  },
  {
    what: 'a double click',
    page: 'menus.html',
    steps: [act({ double_click: 'Untitled board' })],
    saw: { renamed: 1 },
    says: ['textbox "Board name"'],
  },
  {
    what: 'a card dragged to another column',
    page: 'drag.html',
    steps: [act({ drag: { 'Write the brief': 'Done' } })],
    saw: { moved: 'done' },
  },
  {
    what: 'a seat on a canvas, by its place in a picture of it',
    page: 'drag.html',
    steps: [picture({ selector: '#pad' }), act({ click: 'at 133,68' })],
    saw: { seat: '12' },
  },
  {
    what: 'a button that takes real presses only, and the clipboard',
    page: 'windows.html',
    steps: [act({ click: ['Confirm presence', 'Copy link'] })],
    saw: { trusted: true, copied: 'yes' },
  },
]
