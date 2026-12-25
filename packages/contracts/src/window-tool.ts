/**
 * The `window` tool every host's MCP server offers a chat's agent: one name, and the fields every
 * host reads the same way. A host offers the actions and kinds it can; what it cannot do is not in
 * its schema, so the agent never sees it, and a field of a kind it does not offer is left out.
 */
export const WINDOW_TOOL = 'window'

/** The words every host's listing shares: the heading of the window's state, and the note that
 * nothing is open. */
export const WINDOW_LISTING = {
  window: 'Window:',
  nothing_open: 'No tabs are open for you yet: `open` puts one beside this chat.',
} as const

/** What a host can do, by its actions and kinds of tab, and the fields only it has. */
export interface WindowOffer {
  readonly actions: readonly string[]
  readonly kinds: readonly string[]
  readonly fields?: Readonly<Record<string, object>>
}

/** A shared field as its schema says it, and beside it the kind of tab it is for: none, for any. */
interface Field {
  readonly of?: 'file' | 'terminal' | 'device'
  readonly type: 'string' | 'integer'
  readonly minimum?: number
  readonly maximum?: number
  readonly description: string
}

const ACTION: Field = {
  type: 'string',
  description:
    'What to do: `list` first, then `open`, `interact`, `screenshot`, `close`; the actions this window offers are the ones listed.',
}
const KIND: Field = { type: 'string', description: 'open: the kind of tab.' }

/** The shared fields, in the order an agent reads them. */
const FIELDS: Readonly<Record<string, Field>> = {
  action: ACTION,
  kind: KIND,
  tab: {
    type: 'string',
    description: "A tab's id, as `open` or `list` gave it: `w1`, `t2`.",
  },
  since: {
    type: 'integer',
    minimum: 1,
    description:
      'list: the version the last listing ended with: only what changed since it is said.',
  },
  path: {
    of: 'file',
    type: 'string',
    description:
      "file: a text file of the project (UTF-8, up to 2 MB) to open in an editor, relative to the caller's directory; a file has one tab, shown when opened again.",
  },
  line: {
    of: 'file',
    type: 'integer',
    description: 'file, open: the line to show the person.',
  },
  command: { of: 'terminal', type: 'string', description: 'terminal: the program to start.' },
  workdir: {
    of: 'terminal',
    type: 'string',
    description: "terminal: where to start it, relative to the caller's directory.",
  },
  device: {
    of: 'device',
    type: 'string',
    description:
      'device: the name of a simulator, emulator or virtual machine of this computer; with none, the answer says which there are.',
  },
  input: {
    of: 'terminal',
    type: 'string',
    description: 'terminal: text to type; a line break is Enter. At most 4096 bytes.',
  },
  wait_for: {
    type: 'string',
    description:
      "Return as soon as the tab shows this text: a page's text, or a control's name or value as the outline gives it.",
  },
  yield_ms: {
    type: 'integer',
    minimum: 100,
    maximum: 30000,
    description: 'The longest the call waits, in ms (a page waits at most 15000).',
  },
}

/** The input schema of `offer`: the shared fields of its kinds, `action` and `kind` narrowed. */
export function windowSchema(offer: WindowOffer): object {
  const properties: Record<string, object> = {}
  for (const [name, { of, ...field }] of Object.entries(FIELDS)) {
    if (of === undefined || offer.kinds.includes(of)) properties[name] = field
  }
  properties['action'] = { ...ACTION, enum: [...offer.actions] }
  properties['kind'] = { ...KIND, enum: [...offer.kinds] }
  return { type: 'object', required: ['action'], properties: { ...properties, ...offer.fields } }
}
