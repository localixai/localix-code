/**
 * The project's board as a tab of the centre (⇧⌘B), on localixd's tasks of the workspace's folder,
 * followed while the tab is open and kept current by the core: a bar with how much of the work is
 * done and the field that adds a card to Backlog (N takes the keys to it), the six columns side by
 * side in order (`board-lane.tsx`), a column a later daemon added after them, and the card opened
 * at the side (`card-detail.tsx`). Every change is an intent the core sends to localixd as the
 * person's; the board shows what localixd kept, never a copy, and a change refused is said in one
 * quiet line.
 */
import type { TaskColumn, TaskView } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import type { PageStore } from '../page/store.ts'
import { usePageSnapshot } from '../workspace/snapshot.ts'
import { boardActs } from './board-acts.ts'
import { BoardLane } from './board-lane.tsx'
import { CardDetail, useOpened } from './card-detail.tsx'
import { cardsOf, columnsOf, foldedAtFirst, limitOf, readOf, titleOf } from './lanes.ts'

/** The workspace's folder, as localixd knows it: its first. */
const folderOf = (store: PageStore): string | null =>
  store.snapshot().view.workspace.folders[0]?.path ?? null

/** Follows the folder's active tasks while the board shows them. */
function useFollowed(store: PageStore, folder: string | null, ready: boolean): void {
  useEffect(() => {
    if (folder === null || !ready) return undefined
    store.host.post({ type: 'tasks.follow', root: folder, shelf: 'active' })
    return () => store.host.post({ type: 'tasks.unfollow', root: folder, shelf: 'active' })
  }, [store, folder, ready])
}

/** The bar: how much is done, and the field that adds a card to Backlog; N takes the keys to it. */
function BoardBar(props: {
  readonly cards: readonly TaskView[]
  readonly add: (title: string) => void
}) {
  const [typed, setTyped] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const work = props.cards.filter(
    (task) => task.column !== 'backlog' && task.column !== 'discarded',
  )
  const done = work.filter((task) => task.column === 'done').length
  const ideas = props.cards.filter((task) => task.column === 'backlog').length
  useEffect(() => {
    const board = field.current?.closest('.lx-board')
    const keys = (event: Event) => {
      if (!(event instanceof KeyboardEvent) || event.isComposing) return
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')
      if (event.key.toLowerCase() !== 'n' || typing || event.metaKey || event.ctrlKey) return
      if (event.altKey) return
      event.preventDefault()
      field.current?.focus()
    }
    board?.addEventListener('keydown', keys)
    return () => board?.removeEventListener('keydown', keys)
  }, [])
  return (
    <div className="lx-board-bar">
      <span className="lx-board-done">
        {work.length > 0
          ? `${done} of ${work.length} done`
          : ideas > 0
            ? `${ideas} in Backlog`
            : 'No cards yet'}
      </span>
      <input
        ref={field}
        className="lx-input lx-board-new"
        placeholder="New card in Backlog"
        aria-label="New card in Backlog"
        aria-keyshortcuts="N"
        value={typed}
        onChange={(event) => setTyped(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') return setTyped('')
          if (event.key !== 'Enter') return
          const title = titleOf(typed)
          if (title === null) return
          props.add(title)
          setTyped('')
        }}
      />
    </div>
  )
}

/** What the board says above its columns: a list that could not be read, or a change's problem. */
function problemOf(read: ReturnType<typeof readOf>, problem: string | null): string | null {
  if (read === 'failed')
    return 'The tasks could not be read. They are read again as the computer reconnects.'
  return problem
}

export function BoardDoc(props: { readonly store: PageStore }) {
  const { store } = props
  const { view } = usePageSnapshot(store)
  const folder = folderOf(store)
  useFollowed(store, folder, view.connection.phase === 'ready')
  const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({})
  const cards = folder === null ? [] : cardsOf(view.tasks, folder)
  const opened = useOpened(Object.fromEntries(cards.map((task) => [task.id, task])))
  if (folder === null) {
    return (
      <div className="lx-board absolute inset-0">
        <p className="lx-board-empty">Open a folder to see its board.</p>
      </div>
    )
  }
  const now = Date.now()
  const base = boardActs(store, folder)
  // A card moved into a folded column opens it, so the card stays in sight.
  const acts = {
    ...base,
    move: (task: Parameters<typeof base.move>[0], column: TaskColumn, before?: string | null) => {
      setFolds((was) => ({ ...was, [column]: false }))
      return base.move(task, column, before)
    },
  }
  const read = readOf(view.tasks, folder)
  const problem = problemOf(read, view.tasks.status.problem)
  const open = { open: opened.open }
  return (
    <div
      className="lx-board absolute inset-0"
      aria-busy={read === 'loading'}
      onKeyDown={(event) => {
        // Escape shuts the card opened, from wherever the keys are on the board.
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || opened.task === null) return
        event.stopPropagation()
        opened.close()
      }}
    >
      <BoardBar cards={cards} add={(title) => void acts.add(title)} />
      {problem === null ? null : (
        <p className="lx-board-problem" role="status">
          {problem}
        </p>
      )}
      <div className="lx-board-lanes">
        {columnsOf(view.tasks, folder).map(({ column, cards: inColumn }) => (
          <BoardLane
            key={column}
            column={column}
            cards={inColumn}
            byId={view.tasks.byId}
            now={now}
            limit={limitOf(view.tasks, folder)}
            folded={folds[column] ?? foldedAtFirst(column, inColumn.length)}
            fold={(folded) => setFolds((was) => ({ ...was, [column]: folded }))}
            acts={acts}
            open={open}
            selected={opened.task?.id ?? null}
            waiting={read === 'loading'}
          />
        ))}
      </div>
      {opened.task === null ? null : (
        <CardDetail
          key={opened.task.id}
          task={opened.task}
          status={view.tasks.status}
          now={now}
          acts={acts}
          mode={opened.mode}
          setMode={opened.setMode}
          close={opened.close}
        />
      )}
    </div>
  )
}
