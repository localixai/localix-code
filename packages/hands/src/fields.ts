/**
 * The `window` tool's fields a page takes beyond those every host shares (`contracts`'
 * `window-tool.ts`), each with its words.
 */
type Fields = Readonly<Record<string, object>>

const REFS =
  'by its ref (e12), its name in the outline (Create account), or a place of the view (at 640,380)'

/** A control, or several in order. */
const controls = (description: string): object => ({
  anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  description,
})

/** A value for each control. */
const values = (description: string): object => ({
  type: 'object',
  additionalProperties: { type: 'string' },
  description,
})

const PAGE: Fields = {
  url: { type: 'string', description: 'browser: an address to open.' },
  find: {
    type: 'string',
    description:
      'browser: bring this text into sight, wherever in the page it is, scrolling a long list to it.',
  },
  scroll: {
    type: 'string',
    description: 'browser: down, up, top or bottom, or a control to bring into view.',
  },
  within: {
    type: 'string',
    description:
      'browser: the ref of one part of the page: read all of it, or scroll or find in it.',
  },
  fill: values(
    'browser: what each field is to hold, by ref or name: {"e4": "ada@example.com"}; a box to tick takes "true" or "false", a date or a range its value.',
  ),
  select: values('browser: the option to pick in each dropdown: {"e7": "Large"}.'),
  hover: controls('browser: rest the pointer on a control: a menu that opens on hover.'),
  click: controls(`browser: a control, ${REFS}; or several in order.`),
  double_click: controls('browser: a control to double-click.'),
  right_click: controls('browser: a control to right-click.'),
  drag: values('browser: drag one control onto another: {"e3": "e9"}.'),
  type: {
    type: 'string',
    description: 'browser: text typed where the focus is, after what is there.',
  },
  keys: {
    type: 'array',
    items: { type: 'string' },
    description: 'browser: keys to press, in order: ["ArrowUp", "Escape", "Ctrl+A"].',
  },
  key_delay_ms: {
    type: 'integer',
    minimum: 0,
    maximum: 2000,
    description: 'browser: ms to wait between `keys`.',
  },
  read: { type: 'boolean', description: "browser: also the page's whole text." },
  offset: {
    type: 'integer',
    minimum: 0,
    description: "browser, read: where in the page's text to go on from.",
  },
  selector: {
    type: 'string',
    description: 'screenshot: one element, by its ref or the CSS selector it matches first.',
  },
  steps: {
    type: 'array',
    items: { anyOf: [{ type: 'object' }, { type: 'string' }] },
    description:
      "steps: up to 16 actions run in order in one call, each an action's object or a short command (`click e12`, `wait Saved`); one with no `tab` works in the page the step before used. The first that fails or misses stops the rest; the answer is a line a step and the last step's tab.",
  },
  topic: {
    type: 'string',
    description:
      'guide: the topic to read (`commands`, `pages`); none: the overview and the topics.',
  },
}

/** Each field's JSON Schema, by name. */
export const browserFields = (): Fields => PAGE
