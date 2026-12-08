/**
 * The `window` tool's fields a page in Chrome takes beyond those every host shares
 * (`contracts`' `window-tool.json`): the desktop app's words for each, less what Chrome's hands
 * cannot do (a script, a size, a page's dialogs answered for it).
 */

import { GROUP_COLORS } from './groups.ts'

/** Each field's JSON Schema, by name. */
export const BROWSER_FIELDS: Readonly<Record<string, object>> = {
  url: { type: 'string', description: 'browser: an address to open.' },
  click: {
    anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
    description: "browser: a control's ref from the outline, `e12`, or several in order.",
  },
  fill: {
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'browser: text to type into fields, by ref: {"e4": "ada@example.com"}.',
  },
  select: {
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'browser: the option to pick in a select, by ref: {"e7": "Large"}.',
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
    description: 'screenshot: crop it to the first element this CSS selector matches.',
  },
  beside: {
    type: 'boolean',
    description:
      "open: a second page in a tab of yours beside the chat's, side by side, to compare or work in while the person keeps theirs.",
  },
  tabs: {
    type: 'array',
    items: { type: 'string' },
    description: 'close: several of your tabs by key.',
  },
  ids: {
    type: 'array',
    items: { type: 'integer' },
    description: "group, ungroup, close: the person's tabs by id, as `tabs` lists them.",
  },
  group: {
    type: 'integer',
    description:
      "group: an existing group's id, to add `ids` to it or change it; ungroup: a group to undo.",
  },
  title: { type: 'string', description: "group: the group's name." },
  color: {
    type: 'string',
    enum: [...GROUP_COLORS],
    description: "group: the group's colour.",
  },
  collapsed: { type: 'boolean', description: 'group: fold the group (true) or open it.' },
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
