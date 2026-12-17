/**
 * One column of the board: its name and count, the Doing limit in Doing's head, a fold button, and
 * its cards; a card dragged over it shows where it would land (a slot before the card under the
 * pointer, or at the end) and is moved there by `before`, between columns or within one. A folded
 * column is a narrow rail that still takes a drop. A column a later daemon added shows its cards
 * and takes no drop: this client does not know what moving into it means.
 */
import type { TaskColumn, TaskView } from '@localix-code/contracts'
import { columnTitle, DOING_LIMIT_MOST, knownColumn } from '@localix-code/contracts'
import type { DragEvent, RefObject } from 'react'
import { Fragment, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import { Menu } from '../controls/menu.tsx'
import type { DragPayload } from '../drag/payload.ts'
import { dragUnderWay } from '../drag/payload.ts'
import { useDropTarget } from '../drag/use-drag.ts'
import type { BoardActs } from './board-acts.ts'
import { BoardCard } from './board-card.tsx'
import type { CardOpen } from './card-menu.ts'
import { COLUMN_EMPTY, movedTo, operationOf } from './lanes.ts'
import { MachineWait } from '../home/machine-wait.tsx'

/** The card the pointer at `y` would land before in `list`, the dragged one aside; null: the end. */
function beforeAt(list: HTMLElement | null, y: number, dragged: string | null): string | null {
  if (list === null) return null
  const cards = [...list.querySelectorAll<HTMLElement>('.lx-board-card')].filter(
    (card) => card.dataset['task'] !== dragged,
  )
  const under = cards.find((card) => {
    const box = card.getBoundingClientRect()
    return y < box.top + box.height / 2
  })
  return under?.dataset['task'] ?? null
}

/** The Doing limit in Doing's head: how many cards one worker, or the agent, holds there. */
function LimitMenu(props: { readonly limit: number; readonly acts: BoardActs }) {
  const entries = Array.from({ length: DOING_LIMIT_MOST }, (_, at) => ({
    id: String(at + 1),
    label: `${at + 1} per worker`,
    checked: at + 1 === props.limit,
  }))
  return (
    <Menu
      label="Cards in Doing per worker"
      entries={entries}
      pick={(entry) => props.acts.limit(Number(entry.id))}
      align="end"
      fixed
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          className="lx-board-limit"
          title="How many cards one worker may hold in Doing"
        >
          {props.limit} each
        </button>
      )}
    />
  )
}

/** A folded column: a narrow rail with its name, which opens it and still takes a drop. */
function Rail(props: {
  readonly column: string
  readonly count: number
  readonly over: boolean
  readonly open: () => void
  readonly events: object
}) {
  const title = columnTitle(props.column)
  return (
    <button
      type="button"
      className={`lx-board-rail${props.over ? ' lx-drop-into' : ''}`}
      data-column={props.column}
      aria-label={`Show ${title}, ${props.count}`}
      title={`Show ${title}`}
      onClick={props.open}
      {...props.events}
    >
      <span className="lx-board-rail-name">{title}</span>
      {props.count > 0 ? <span className="lx-board-count">{props.count}</span> : null}
    </button>
  )
}

export interface LaneProps {
  readonly column: string
  readonly cards: readonly TaskView[]
  readonly byId: Readonly<Record<string, TaskView>>
  readonly now: number
  readonly limit: number
  readonly folded: boolean
  readonly fold: (folded: boolean) => void
  readonly acts: BoardActs
  readonly open: CardOpen
  readonly selected: string | null
  /** The folder's tasks are still being read: an empty column is not said empty yet. */
  readonly waiting?: boolean
}

/** A column's cards while the folder's tasks are read: two cards' places, as skeletons. */
function CardsWaiting() {
  return (
    <MachineWait say="nothing">
      {['72%', '54%'].map((width) => (
        <div key={width} className="lx-board-card lx-waiting" data-waiting="" aria-hidden="true">
          <SkeletonBar width={width} height={11} />
          <SkeletonBar width="38%" height={8} />
        </div>
      ))}
    </MachineWait>
  )
}

/**
 * The column as a place to drop a card: before the card under the pointer, or at the end; where
 * the card would land, as it is dragged over.
 */
function useLaneDrop(props: LaneProps, list: RefObject<HTMLDivElement | null>) {
  const { column, cards, acts } = props
  const [before, setBefore] = useState<string | null>(null)
  const known: TaskColumn | null = knownColumn(column) ? column : null
  const dragged = (payload: DragPayload | null): TaskView | undefined =>
    payload !== null && 'task' in payload ? props.byId[payload.task.id] : undefined
  const drop = useDropTarget({
    takes: ({ kind }) => (kind === 'task' && known !== null ? 'move' : null),
    drop: ({ payload, at }) => {
      const task = dragged(payload)
      if (task === undefined || known === null) return
      const to = { column: known, before: beforeAt(list.current, at.y, task.id) }
      if (movedTo(task, to, cards, operationOf()) !== null) acts.move(task, to.column, to.before)
    },
  })
  const events = {
    ...drop.props,
    onDragOver: (event: DragEvent) => {
      drop.props.onDragOver(event)
      const id = dragged(dragUnderWay())?.id ?? null
      if (known !== null) setBefore(beforeAt(list.current, event.clientY, id))
    },
  }
  return { known, events, before, over: drop.over !== null }
}

export function BoardLane(props: LaneProps) {
  const { column, cards, acts } = props
  const list = useRef<HTMLDivElement>(null)
  const { known, events, before, over } = useLaneDrop(props, list)
  const title = columnTitle(column)
  if (props.folded) {
    return (
      <Rail
        column={column}
        count={cards.length}
        over={over}
        open={() => props.fold(false)}
        events={events}
      />
    )
  }
  const slot = <div className="lx-board-slot" aria-hidden="true" />
  return (
    <section
      className={`lx-board-lane${over ? ' lx-drop-into' : ''}`}
      data-column={column}
      aria-label={`${title}, ${cards.length}`}
      {...events}
    >
      <h2>
        {title}
        <span className="lx-board-count">{cards.length}</span>
        <span className="lx-board-head-end">
          {column === 'doing' ? <LimitMenu limit={props.limit} acts={acts} /> : null}
          <IconButton
            icon="minus"
            label={`Fold ${title}`}
            size="sm"
            onClick={() => props.fold(true)}
          />
        </span>
      </h2>
      <div className="lx-board-list" ref={list}>
        {cards.map((task) => (
          <Fragment key={task.id}>
            {over && before === task.id ? slot : null}
            <BoardCard
              task={task}
              now={props.now}
              acts={acts}
              open={props.open}
              selected={props.selected === task.id}
            />
          </Fragment>
        ))}
        {over && before === null ? slot : null}
        {cards.length === 0 && !over && props.waiting === true ? <CardsWaiting /> : null}
        {cards.length === 0 && !over && props.waiting !== true ? (
          <p className="lx-board-empty">
            {known === null ? 'Cards of a newer Localix Code' : COLUMN_EMPTY[known]}
          </p>
        ) : null}
      </div>
    </section>
  )
}
