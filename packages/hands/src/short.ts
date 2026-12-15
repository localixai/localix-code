/**
 * Short steps: `click e12` is one `window` action in a few words, given as a string in `steps`. The
 * verbs are one table, which builds each step's action and is printed as the guide's `commands`
 * topic, so the short form and the action never drift apart. A verb Chrome cannot do (a script, a
 * size, a terminal) is not in it, nor `list`, the tool's own call.
 */
import type { KeyPrefix } from './keys.ts'
import { isTabWord, tabKey } from './keys.ts'
import { distance, words } from './short-words.ts'

export { words }

type Action = Record<string, unknown>

/** Whether a verb's first word may name its tab: never, when it looks like one and what the
 *  verb needs still follows it, or always. */
type TabWord = 'no' | 'maybe' | 'must'

/** A step's words as its verb reads them. */
interface Given {
  readonly tab: string | null
  readonly words: readonly string[]
  readonly flags: ReadonlyMap<string, string | null>
  readonly usage: (why: string) => Error
}

/** One verb: how it is written, what it does, and how its words become an action. */
interface Verb {
  readonly synopsis: string
  readonly says: string
  readonly tab: TabWord
  /** The words it needs after its tab, at least. */
  readonly needs: number
  /** The flags it takes; a name ending in `=` is followed by a value. */
  readonly flags: readonly string[]
  readonly build: (given: Given) => Action
}

const text = (given: Given, from = 0): string | undefined =>
  given.words.length > from ? given.words.slice(from).join(' ') : undefined

function number(given: Given, name: string): number | undefined {
  const value = given.flags.get(name)
  if (value === undefined || value === null) return undefined
  if (!/^\d+$/.test(value)) throw given.usage(`\`--${name}\` takes a number, not \`${value}\``)
  return Number(value)
}

/** The action `name` on the tab given, with only the fields that have a value. */
function action(name: string, given: Given, fields: Action = {}): Action {
  const set = Object.entries(fields).filter(([, value]) => value !== undefined)
  return {
    action: name,
    ...(given.tab === null ? {} : { tab: given.tab }),
    ...Object.fromEntries(set),
  }
}

function fill(given: Given): Action {
  const fields: Record<string, string> = {}
  for (let at = 0; at < given.words.length; at += 2) {
    const [ref, value] = [given.words[at] ?? '', given.words[at + 1]]
    if (value === undefined) throw given.usage(`${ref} has no text`)
    fields[ref] = value
  }
  return action('interact', given, { fill: fields })
}

/** Every verb, each one `window` action, by name. */
const VERBS: Readonly<Record<string, Verb>> = {
  open: {
    synopsis: 'open URL',
    says: 'a page in a new tab: an address (localhost:3000)',
    tab: 'no',
    needs: 1,
    flags: [],
    build: (g) => action('open', g, { url: text(g) }),
  },
  goto: {
    synopsis: 'goto [TAB] URL',
    says: 'another address in a page',
    tab: 'maybe',
    needs: 1,
    flags: [],
    build: (g) => action('interact', g, { url: text(g) }),
  },
  click: {
    synopsis: 'click [TAB] REF…',
    says: 'click controls in order',
    tab: 'maybe',
    needs: 1,
    flags: [],
    build: (g) =>
      action('interact', g, { click: g.words.length === 1 ? g.words[0] : [...g.words] }),
  },
  fill: {
    synopsis: 'fill [TAB] REF TEXT [REF TEXT]…',
    says: 'type TEXT into fields',
    tab: 'maybe',
    needs: 1,
    flags: [],
    build: fill,
  },
  select: {
    synopsis: 'select [TAB] REF OPTION',
    says: 'pick an option',
    tab: 'maybe',
    needs: 2,
    flags: [],
    build: (g) => action('interact', g, { select: { [g.words[0] ?? '']: text(g, 1) ?? '' } }),
  },
  press: {
    synopsis: 'press [TAB] KEY… [--delay MS]',
    says: 'press keys: Enter, Tab, Ctrl+A',
    tab: 'maybe',
    needs: 1,
    flags: ['delay='],
    build: (g) => action('interact', g, { keys: [...g.words], key_delay_ms: number(g, 'delay') }),
  },
  wait: {
    synopsis: 'wait [TAB] TEXT [--ms N]',
    says: 'until TEXT shows, at most N ms',
    tab: 'maybe',
    needs: 1,
    flags: ['ms='],
    build: (g) => action('interact', g, { wait_for: text(g), yield_ms: number(g, 'ms') }),
  },
  read: {
    synopsis: 'read [TAB] [--text [--from N]]',
    says: 'the page as it is; --text adds its whole text',
    tab: 'maybe',
    needs: 0,
    flags: ['text', 'from='],
    build: (g) =>
      action('interact', g, {
        read: g.flags.has('text') ? true : undefined,
        offset: number(g, 'from'),
      }),
  },
  shot: {
    synopsis: 'shot [TAB] [--of CSS]',
    says: 'a picture of a page, or of what CSS matches',
    tab: 'maybe',
    needs: 0,
    flags: ['of='],
    build: (g) => action('screenshot', g, { selector: g.flags.get('of') ?? undefined }),
  },
}

/** The words and flags of `rest`, and where the words after `--` begin. */
function split(row: Verb, rest: readonly string[], usage: (why: string) => Error) {
  const flags = new Map<string, string | null>()
  const kept: string[] = []
  let literal = Infinity
  for (let at = 0; at < rest.length; at++) {
    const word = rest[at] ?? ''
    if (literal !== Infinity || !word.startsWith('--')) kept.push(word)
    else if (word === '--') literal = kept.length
    else {
      const flag = row.flags.find((one) => one.replace(/=$/, '') === word.slice(2))
      if (flag === undefined) throw usage(`no option \`${word}\``)
      const value = flag.endsWith('=') ? rest[++at] : null
      if (value === undefined) throw usage(`\`${word}\` needs a value`)
      flags.set(flag.replace(/=$/, ''), value)
    }
  }
  return { flags, kept, literal }
}

/** `rest`, the words after the verb, read by its row: flags by name, the tab (under `prefix`) first. */
function read(name: string, row: Verb, rest: readonly string[], prefix: KeyPrefix): Given {
  const usage = (why: string) => new Error(`${name}: ${why}: ${row.synopsis}`)
  const { flags, kept, literal } = split(row, rest, usage)
  const first = kept[0] !== undefined && isTabWord(kept[0], prefix)
  if (row.tab === 'must' && !first) throw usage(`needs a tab: \`${tabKey(prefix, 1)}\``)
  const maybe = row.tab === 'maybe' && first && literal > 0 && kept.length > row.needs
  const tab = row.tab === 'must' || maybe ? (kept.shift() ?? null) : null
  if (kept.length < row.needs) throw usage('needs more')
  return { tab, words: kept, flags, usage }
}

/** One step written as a string, as its action, its tab a key under `prefix`; an `Error` that
 *  says how it is written. */
export function stepOf(line: string, prefix: KeyPrefix = ''): Action {
  const [name, ...rest] = words(line)
  if (name === undefined) throw new Error('a step is empty')
  const row = VERBS[name]
  if (row === undefined) {
    const names = Object.keys(VERBS)
    const near = names
      .map((one) => ({ one, far: distance(one, name) }))
      .filter(({ far }) => far <= 2)
      .toSorted((a, b) => a.far - b.far)[0]
    const guess = near === undefined ? '' : `, did you mean \`${near.one}\`?`
    throw new Error(`no command \`${name}\`${guess} The commands: ${names.join(', ')}`)
  }
  return row.build(read(name, row, rest, prefix))
}

const LEAD = `Short steps: each a \`window\` action in a few words, given as a string in \`steps\`.
\`{"action": "steps", "steps": ["<step>", …]}\`, each step one of these, or an action's object:`

/** How a step finds its tab and runs, its keys under `prefix`. */
const rules = (prefix: KeyPrefix): string => {
  const [first, third] = [tabKey(prefix, 1), tabKey(prefix, 3)]
  return `TAB (\`${first}\`) comes first, and only when what the step needs still follows it: \`wait ${third}
ready\` waits in ${third} for "ready", \`wait ${third}\` waits for "${third}". With none, a step works in the page
the step before used, else the one you used last; each answer starts with its tab's id.
REF is a ref of the outline (\`e12\`) or a control's exact name (\`click "Create account"\`), so a
page you have not read is worked in one call. A step splits into words as a shell does, with no
substitution: quote a TEXT of several words. TEXT has no escapes: \`\\n\` is a backslash and an n;
Enter is \`press Enter\`. After \`--\` the rest of the step is values.

\`\`\`json
{"action": "steps", "steps": ["open localhost:3000", "click \\"Create account\\"", "wait Welcome"]}
{"action": "steps", "steps": ["fill e4 \\"it's me\\"", "click Save", "wait Saved"]}
\`\`\`

The steps run in order in one call, each checked before the first runs. The first that fails or
misses (a ref gone, a name no control has, text that never showed) stops the rest, and the call
is an error. The answer is a line a step and, once, the last step's tab: a page's changes told
against what you last read whole. At most 16 steps, a \`shot\` only last.`
}

/** The guide's topic of the short commands: the table, then how steps find their tab (a key under
 *  `prefix`) and run. */
export function commandsGuide(prefix: KeyPrefix = ''): string {
  const listed = Object.values(VERBS).map((one) => `- \`${one.synopsis}\`: ${one.says}.`)
  return `${LEAD}\n${listed.join('\n')}\n\n${rules(prefix)}`
}
