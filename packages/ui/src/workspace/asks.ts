/**
 * What the chat asks of the workspace around it (`WorkspaceAsk`, read from its intents by the
 * runtime's `workspaceAnswers` and `workspacePorts`), carried out for it: a file opens as a tab at
 * its lines and shows in the Files tree, a folder shows in the tree, a terminal comes forward, Git
 * shows in the side (with its branch menu open, for the composer's branch chip), a turn's changes
 * open as one tab, an address is asked about as any link is (`link-leave.tsx`), and Open in
 * Localix Code opens it as a page tab here. The page makes the channel
 * (`createWorkspaceAsks`) and gives it to both: an ask made before the workspace is drawn waits for
 * it.
 */
import type { WorkspaceAsk } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import type { MenuAsk } from '../controls/menu.tsx'
import { goTo } from '../editor/go-to.ts'
import type { FilesPort } from '../files/files-port.ts'
import { keyIn } from '../lib/project-key.ts'
import { askAboutLink } from '../page/link-leave.tsx'
import { newPageId, useOpenInside } from '../web/in-app.ts'
import { useWebPages } from '../web/web-context.ts'
import { keepCompare } from './compares.ts'
import { keepImage } from './images.ts'
import type { Doc } from './docs.ts'
import { normalizeDocPath } from './docs.ts'
import type { SideView } from './side-views.ts'

export interface WorkspaceAsks {
  readonly ask: (ask: WorkspaceAsk) => void
  /** Hears each ask, the waiting ones first; returns how to stop. */
  readonly listen: (listener: (ask: WorkspaceAsk) => void) => () => void
}

export function createWorkspaceAsks(): WorkspaceAsks {
  const listeners = new Set<(ask: WorkspaceAsk) => void>()
  const waiting: WorkspaceAsk[] = []
  return {
    ask: (ask) => {
      if (listeners.size === 0) waiting.push(ask)
      for (const listener of listeners) listener(ask)
    },
    listen: (listener) => {
      listeners.add(listener)
      for (const ask of waiting.splice(0)) listener(ask)
      return () => listeners.delete(listener)
    },
  }
}

/** What the workspace does an ask with. */
interface Hands {
  readonly open: (doc: Doc) => void
  /** The tab that shows the page at an address already; null for none. */
  readonly tabAt: (url: string) => Doc | null
  readonly showSide: (view: SideView) => void
  readonly reveal: (path: string) => void
  /** Opens the Git view's branch menu. */
  readonly branches: () => void
  /** The project root folder, used to collapse absolute project paths onto relative tab keys. */
  readonly root?: string | undefined
  /** The project's files: lines are asked of its own file alone. */
  readonly files: FilesPort
}

type Carry = {
  readonly [K in WorkspaceAsk['kind']]: (
    ask: Extract<WorkspaceAsk, { kind: K }>,
    hands: Hands,
  ) => void
}

/** How each ask is carried out, one entry per kind so a new kind is given one. */
const CARRY: Carry = {
  file: (ask, hands) => {
    const path = normalizeDocPath(ask.path, hands.root)
    hands.open({ kind: 'file', path })
    if (ask.lines !== null) goTo(keyIn(hands.files, path), ask.lines)
    // Only project-relative paths exist in the project's Files tree.
    if (!path.startsWith('/')) hands.reveal(path)
  },
  reveal: (ask, hands) => {
    const path = normalizeDocPath(ask.path, hands.root)
    hands.showSide('files')
    hands.reveal(path)
  },
  terminal: (ask, hands) => hands.open({ kind: 'terminal', id: ask.terminal }),
  git: (_ask, hands) => hands.showSide('git'),
  branches: (_ask, hands) => {
    hands.showSide('git')
    hands.branches()
  },
  compare: (ask, hands) =>
    hands.open({ kind: 'compare', id: keepCompare(ask.files), title: ask.title }),
  image: (ask, hands) =>
    hands.open({ kind: 'image', id: keepImage(ask), title: ask.name ?? 'Image' }),
  link: (ask) => askAboutLink(ask.url),
}

const carry = (ask: WorkspaceAsk, hands: Hands): void =>
  (CARRY[ask.kind] as (ask: WorkspaceAsk, hands: Hands) => void)(ask, hands)

/** What the asks leave for the side to show: the entry the Files tree shows, the branch menu. */
export interface AskedShows {
  /** The entry the Files tree is to show next, a new object each time so the same one shows again. */
  readonly revealed: { readonly path: string } | null
  /** An ask to open the Git view's branch menu, spent once the menu opens. */
  readonly branchMenu: MenuAsk | null
}

/** The chat's asks carried out with `hands` (the latest ones), and what they leave to show. */
export function useWorkspaceAsks(
  asks: WorkspaceAsks | undefined,
  hands: Omit<Hands, 'reveal' | 'branches'>,
): AskedShows {
  // An entry is shown in the project it was asked in: another has its own at the same path, or none.
  const [revealed, setRevealed] = useState<{
    readonly root: string | undefined
    readonly shown: { readonly path: string }
  } | null>(null)
  const [branchMenu, setBranchMenu] = useState<MenuAsk | null>(null)
  const own = {
    reveal: (path: string) => setRevealed({ root: hands.root, shown: { path } }),
    branches: () => setBranchMenu({ asked: () => setBranchMenu(null) }),
  }
  const latest = useRef<Hands>({ ...hands, ...own })
  latest.current = { ...hands, ...own }
  useEffect(() => asks?.listen((ask) => carry(ask, latest.current)), [asks])
  const pages = useWebPages() !== null
  const show = (url: string) => {
    const { open, tabAt } = latest.current
    open(tabAt(url) ?? { kind: 'page', id: newPageId(), url })
  }
  useOpenInside(pages ? show : null)
  return { revealed: revealed?.root === hands.root ? (revealed?.shown ?? null) : null, branchMenu }
}
