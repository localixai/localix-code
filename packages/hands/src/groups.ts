/**
 * The person's tabs of the chat's window, as the agent sees and sorts them when asked: `tabs`
 * lists them by Chrome's id with their groups, `group` makes a group of some, adds to one or
 * changes its title, colour and fold, `ungroup` takes tabs out. Only titles and addresses are
 * seen; nothing is read or done inside a tab but the chat's (`w1`, keyed as its tabs are:
 * `keys.ts`). Everything a call names is checked before
 * the first change, so a call that is refused changes nothing, and a group holding the tab the
 * person is on is never collapsed, since Chrome would move them off it. `close` with their ids
 * closes tabs of the person's they asked to close, never the one the chat is beside.
 */
import type { KeyPrefix } from './keys.ts'
import { tabKey } from './keys.ts'
import { clipped } from './reading.ts'

/** Chrome's group colours, in the order a new group with none asked takes the first one free. */
export const GROUP_COLORS = [
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
  'grey',
] as const
type GroupColor = (typeof GROUP_COLORS)[number]

/** A tab as the listing needs it; `groupId` is -1 outside a group. */
export interface TabInfo {
  readonly id: number
  readonly title: string
  readonly url: string
  groupId: number
  readonly pinned: boolean
  readonly active: boolean
}

export interface GroupInfo {
  readonly id: number
  readonly title: string
  readonly color: string
  readonly collapsed: boolean
}

interface GroupChange {
  readonly title?: string
  readonly color?: GroupColor
  readonly collapsed?: boolean
}

/** What the groups reach Chrome through, for the window `window` names. */
export interface WindowTabsPort {
  readonly window: () => Promise<number>
  readonly tabs: (windowId: number) => Promise<readonly TabInfo[]>
  readonly groups: (windowId: number) => Promise<readonly GroupInfo[]>
  /** `ids` put into group `into`, or a new group when null: the group's id. */
  readonly group: (ids: readonly number[], into: number | null, windowId: number) => Promise<number>
  readonly ungroup: (ids: readonly number[]) => Promise<void>
  readonly update: (groupId: number, change: GroupChange) => Promise<void>
  readonly remove: (ids: readonly number[]) => Promise<void>
}

type Input = Readonly<Record<string, unknown>>

const NOTHING = 'nothing was done.'

const refused = (why: string): Error => new Error(`${why}; ${NOTHING}`)

/** An address as a listing shows it: a web page's host and path, anything else whole. */
function shortUrl(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return clipped(url, 80)
    return clipped(`${parsed.host}${parsed.pathname}`.replace(/\/$/, ''), 80)
  } catch {
    return clipped(url, 80)
  }
}

const nameOf = (group: GroupInfo): string =>
  `${group.title === '' ? '' : `"${group.title}" `}(${group.color})${group.collapsed ? ', collapsed' : ''}`

const ids = (list: readonly number[]): string => list.join(', ')

function idsOf(value: unknown): number[] | null {
  if (value === undefined) return null
  const list = Array.isArray(value) ? value : [value]
  const numbers = list.map((one) => (typeof one === 'string' ? Number(one) : one))
  if (numbers.length === 0 || !numbers.every((one) => Number.isInteger(one)))
    throw refused('`ids` are tab ids as `tabs` lists them, numbers')
  return [...new Set(numbers as number[])]
}

function groupOf(value: unknown): number | null {
  if (value === undefined) return null
  const id = typeof value === 'string' ? Number(value) : value
  if (typeof id !== 'number' || !Number.isInteger(id))
    throw refused("`group` is a group's id as `tabs` lists it, a number")
  return id
}

function changeOf(input: Input): GroupChange {
  const { title, color, collapsed } = input
  if (title !== undefined && typeof title !== 'string') throw refused('`title` is text')
  if (color !== undefined && !GROUP_COLORS.includes(color as GroupColor))
    throw refused(`\`color\` is one of ${GROUP_COLORS.join(', ')}`)
  if (collapsed !== undefined && typeof collapsed !== 'boolean')
    throw refused('`collapsed` is true or false')
  return {
    ...(title === undefined ? {} : { title }),
    ...(color === undefined ? {} : { color: color as GroupColor }),
    ...(collapsed === undefined ? {} : { collapsed }),
  }
}

/** Refused when the person is on a tab of the group to fold: Chrome would move them off it. */
function refuseFolding(
  tabs: readonly TabInfo[],
  into: number | null,
  chosen: readonly TabInfo[],
): void {
  const front = tabs.find(
    (tab) => tab.active && ((into !== null && tab.groupId === into) || chosen.includes(tab)),
  )
  if (front !== undefined)
    throw refused(
      `the person is on ${front.id}, a tab of this group, and a group they are on is never collapsed (Chrome would move them off it), even if they say so: ask them to go to another tab first`,
    )
}

/** A new group's change: with no colour asked, one the window's other groups lack, to tell it apart. */
function coloured(change: GroupChange, groups: readonly GroupInfo[]): GroupChange {
  if (change.color !== undefined) return change
  const color = GROUP_COLORS.find((one) => !groups.some((group) => group.color === one))
  return color === undefined ? change : { ...change, color }
}

export class WindowGroups {
  constructor(
    private readonly port: WindowTabsPort,
    private readonly beside: number | null,
    /** What the chat's tabs' keys start with, the one beside it named so. */
    private readonly prefix: KeyPrefix = '',
  ) {}

  /** The window's tabs in their order, each group's under its name. */
  async list(): Promise<string> {
    const window = await this.port.window()
    const [tabs, groups] = await Promise.all([this.port.tabs(window), this.port.groups(window)])
    const lines = [
      `This window's ${tabs.length} tabs, in their order; \`group\` and \`ungroup\` take their ids:`,
    ]
    let open = -1
    for (const tab of tabs) {
      if (tab.groupId !== open && tab.groupId !== -1) {
        const group = groups.find((one) => one.id === tab.groupId)
        lines.push(`Group ${tab.groupId} ${group === undefined ? '' : nameOf(group)}:`)
      }
      open = tab.groupId
      lines.push(`${tab.groupId === -1 ? '' : '  '}- ${this.line(tab)}`)
    }
    return lines.join('\n')
  }

  /** Tabs into a new or named group, and the group's title, colour and fold. */
  async group(input: Input): Promise<string> {
    const named = idsOf(input['ids'])
    const into = groupOf(input['group'])
    const change = changeOf(input)
    if (named === null && into === null)
      throw refused(
        "`group` takes `ids`, the tabs to group (from `tabs`), or `group`, a group's id to change",
      )
    const window = await this.port.window()
    const [tabs, groups] = await Promise.all([this.port.tabs(window), this.port.groups(window)])
    const chosen = this.known(tabs, named ?? [])
    const pinned = chosen.find((tab) => tab.pinned)
    if (pinned !== undefined)
      throw refused(`${pinned.id} is pinned, and pinned tabs stay out of groups`)
    if (into !== null && !groups.some((one) => one.id === into))
      throw refused(`there is no group ${into} in this window: \`tabs\` lists them`)
    if (change.collapsed === true) refuseFolding(tabs, into, chosen)
    const id = named === null ? (into as number) : await this.port.group(named, into, window)
    const asked = named !== null && into === null ? coloured(change, groups) : change
    if (Object.keys(asked).length > 0) await this.port.update(id, asked)
    const after = (await this.port.groups(window)).find((one) => one.id === id)
    const name = after === undefined ? '' : ` ${nameOf(after)}`
    if (named === null) return `Group ${id} is now${name}.`
    return into === null
      ? `Grouped ${ids(named)} as group ${id}${name}.`
      : `Grouped ${ids(named)} into group ${id}${name}.`
  }

  /** Tabs out of their groups: those named, or all of one group. */
  async ungroup(input: Input): Promise<string> {
    const named = idsOf(input['ids'])
    const from = groupOf(input['group'])
    if (named === null && from === null)
      throw refused('`ungroup` takes `ids`, the tabs to take out, or `group`, a group to undo')
    const window = await this.port.window()
    const tabs = await this.port.tabs(window)
    const chosen =
      named === null ? tabs.filter((tab) => tab.groupId === from) : this.known(tabs, named)
    if (chosen.length === 0) throw refused(`there is no group ${from} in this window`)
    const loose = chosen.find((tab) => tab.groupId === -1)
    if (loose !== undefined) throw refused(`${loose.id} is in no group`)
    const out = chosen.map((tab) => tab.id)
    await this.port.ungroup(out)
    return `Took ${ids(out)} out of ${out.length === 1 ? 'its group' : 'their groups'}.`
  }

  /** Closes the person's tabs `ids`, never the one the chat is beside. */
  async close(input: Input): Promise<string> {
    const named = idsOf(input['ids'])
    if (named === null) throw refused("`close` takes `ids`, the person's tabs as `tabs` lists them")
    const window = await this.port.window()
    const chosen = this.known(await this.port.tabs(window), named)
    const own = chosen.find((tab) => tab.id === this.beside)
    if (own !== undefined)
      throw refused(`${own.id} is the tab this chat is beside, and it is never closed here`)
    await this.port.remove(named)
    return `Closed ${ids(named)}: ${chosen.map((tab) => clipped(tab.title, 40)).join(', ')}.`
  }

  /** The tabs `named`, each one in this window. */
  private known(tabs: readonly TabInfo[], named: readonly number[]): TabInfo[] {
    return named.map((id) => {
      const tab = tabs.find((one) => one.id === id)
      if (tab === undefined)
        throw refused(`there is no tab ${id} in this window: \`tabs\` lists them`)
      return tab
    })
  }

  private line(tab: TabInfo): string {
    const marks = [
      tab.pinned ? 'pinned' : '',
      tab.id === this.beside ? `${tabKey(this.prefix, 1)}: beside this chat` : '',
      tab.active ? 'in front' : '',
    ].filter((mark) => mark !== '')
    const page = `${tab.id} ${clipped(tab.title, 80)} (${shortUrl(tab.url)})`
    return marks.length === 0 ? page : `${page}, ${marks.join(', ')}`
  }
}
