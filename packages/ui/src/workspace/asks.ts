/**
 * What the chat asks of the workspace around it (`WorkspaceAsk`, read from its intents by the
 * runtime's `workspaceAnswers` and `workspacePorts`), carried out as the desktop's window does
 * for its chat: a file opens as a tab at its lines and shows in the Files tree, a folder shows in
 * the tree, a terminal comes forward, Git shows in the side, a turn's changes open as one tab, an
 * address opens in a new browser tab. The page makes the channel (`createWorkspaceAsks`) and gives it to both: an ask
 * made before the workspace is drawn waits for it.
 */
import type { WorkspaceAsk } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { goTo } from '../editor/go-to.ts'
import { keepCompare } from './compares.ts'
import type { Doc } from './docs.ts'
import type { SideView } from './side.tsx'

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
  readonly showSide: (view: SideView) => void
  readonly reveal: (path: string) => void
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
    hands.open({ kind: 'file', path: ask.path })
    if (ask.lines !== null) goTo(ask.path, ask.lines)
    hands.reveal(ask.path)
  },
  reveal: (ask, hands) => {
    hands.showSide('files')
    hands.reveal(ask.path)
  },
  terminal: (ask, hands) => hands.open({ kind: 'terminal', id: ask.terminal }),
  git: (_ask, hands) => hands.showSide('git'),
  compare: (ask, hands) =>
    hands.open({ kind: 'compare', id: keepCompare(ask.files), title: ask.title }),
  link: (ask) => void globalThis.open?.(ask.url, '_blank', 'noopener,noreferrer'),
}

const carry = (ask: WorkspaceAsk, hands: Hands): void =>
  (CARRY[ask.kind] as (ask: WorkspaceAsk, hands: Hands) => void)(ask, hands)

/**
 * The chat's asks carried out with `hands` (the latest ones); the entry the Files tree is to show
 * next, a new object each time so the same one shows again.
 */
export function useWorkspaceAsks(
  asks: WorkspaceAsks | undefined,
  hands: Omit<Hands, 'reveal'>,
): { readonly path: string } | null {
  const [revealed, setRevealed] = useState<{ readonly path: string } | null>(null)
  const latest = useRef<Hands>({ ...hands, reveal: (path) => setRevealed({ path }) })
  latest.current = { ...hands, reveal: (path) => setRevealed({ path }) }
  useEffect(() => asks?.listen((ask) => carry(ask, latest.current)), [asks])
  return revealed
}
