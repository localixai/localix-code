/**
 * A tab's menu, opened by a right click on it: a terminal in its place (a file's folder, else the
 * project's), the place shown in the Finder where the host's machine is this computer, Open in
 * Split View (beside the pane in front) or, on a split tab, Move Pane to New Tab, then closing it,
 * the others, or those to its right; an item it cannot do is left out. The tab itself is the menu's
 * anchor, so the menu opens under it; a plain click still shows the tab.
 */
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Menu } from '../controls/menu.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import type { Doc } from './docs.ts'
import { docKey, pathOf } from './docs.ts'

const TAB_ACTS = [
  'new-terminal',
  'download',
  'reveal',
  'split-view',
  'pane-out',
  'close',
  'close-others',
  'close-right',
] as const
export type TabAct = (typeof TAB_ACTS)[number]

const WORDS: { readonly [A in TabAct]: string } = {
  'new-terminal': 'New Terminal Here',
  download: 'Download',
  reveal: 'Show in Finder',
  'split-view': 'Open in Split View',
  'pane-out': 'Move Pane to New Tab',
  close: 'Close Tab',
  'close-others': 'Close Other Tabs',
  'close-right': 'Close Tabs to the Right',
}

/** What the host gives the tabs' menu: the project's folder, a terminal in a folder, the Finder. */
export interface TabWays {
  readonly folder: string
  readonly addIn: (cwd: string) => void
  readonly download?: ((path: string) => void) | undefined
  readonly reveal?: ((path: string) => void) | undefined
  /** Open in Split View: the tab `key` beside the pane in front. */
  readonly splitView?: ((key: string) => void) | undefined
  /** Move Pane to New Tab: pane `key` out of its split. */
  readonly paneOut?: ((key: string) => void) | undefined
  /** Tab `key` torn out of the row into a window of its own (`tear-out.ts`). */
  readonly tearOut?: ((key: string) => void) | undefined
  /** The row's work session, where the page has other windows: a dragged tab carries it. */
  readonly session?: string | undefined
}

/** Where a tab stands to the split: one beside the tab in front could be, or a split's. */
export type TabSplit = 'beside' | 'in' | null

/** The groups of the menu of the tab `key` in the row `keys`; a group with nothing is left out. */
export function tabMenu(
  keys: readonly string[],
  key: string,
  offers: boolean | { readonly reveal?: boolean; readonly download?: boolean },
  split: TabSplit = null,
): readonly (readonly TabAct[])[] {
  const reveals = typeof offers === 'boolean' ? offers : offers.reveal === true
  const downloads = typeof offers === 'boolean' ? false : offers.download === true
  const at = keys.indexOf(key)
  const place: TabAct[] = ['new-terminal']
  if (downloads) place.push('download')
  if (reveals) place.push('reveal')
  const close: TabAct[] = ['close']
  if (keys.length > 1) close.push('close-others')
  if (at >= 0 && at < keys.length - 1) close.push('close-right')
  const splits: readonly TabAct[] =
    split === null ? [] : [split === 'in' ? 'pane-out' : 'split-view']
  return splits.length === 0 ? [place, close] : [place, splits, close]
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const under = (folder: string, path: string) =>
  path === '' ? folder : `${folder.replace(/\/$/, '')}/${path}`

/** The ask to open a tab's menu, and its opening: by a right click on the tab. */
export function useTabMenu() {
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  return { ask, open: () => setAsk({ asked: () => setAsk(null) }) }
}

/** The tab's button, the menu's too: the menu opens over it when asked, a click shows the tab. */
export function TabMenu(props: {
  readonly doc: Doc
  readonly keys: readonly string[]
  readonly ways: TabWays
  readonly close: (key: string) => void
  readonly split?: TabSplit | undefined
  readonly ask: MenuAsk | null
  readonly button: (ref: (node: HTMLButtonElement | null) => void) => ReactNode
}) {
  const { doc, keys, ways } = props
  const key = docKey(doc)
  const path = pathOf(doc)
  const place = path === null ? ways.folder : under(ways.folder, path)
  const folder = path === null ? ways.folder : under(ways.folder, parentOf(path))
  const does: { readonly [A in TabAct]: () => void } = {
    'new-terminal': () => ways.addIn(folder),
    download: () => (path === null ? undefined : ways.download?.(path)),
    reveal: () => ways.reveal?.(place),
    'split-view': () => ways.splitView?.(key),
    'pane-out': () => ways.paneOut?.(key),
    close: () => props.close(key),
    'close-others': () => keys.filter((each) => each !== key).forEach(props.close),
    'close-right': () => keys.slice(keys.indexOf(key) + 1).forEach(props.close),
  }
  const entries = tabMenu(
    keys,
    key,
    { reveal: ways.reveal !== undefined, download: ways.download !== undefined && path !== null },
    props.split ?? null,
  ).flatMap((group) =>
    group.map((act, index) => ({ id: act, label: WORDS[act], divided: index === 0 })),
  )
  return (
    <Menu
      label="Tab Actions"
      entries={entries}
      openAsk={props.ask}
      fixed
      pick={({ id }) => does[id as TabAct]()}
      trigger={(trigger) => props.button(trigger.ref)}
    />
  )
}
