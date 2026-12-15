/**
 * One card of the board: its title, why it is blocked, what the person said sending it back, what
 * was handed in (with Accept and Send Back while it is in Review), then who holds it and since
 * when, which its quick action and menu take the place of when it is pointed at. A click or Return
 * opens it; it drags by the ui's one drag (a `task`) into any column and between cards; ⌥← and ⌥→
 * move it a column, ↑ and ↓ move the keys between cards, ← and → between columns; the menu also
 * opens where it is asked for.
 */
import type { TaskView } from '@localix-code/contracts'
import { TASK_COLUMNS } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'
import { dragEnded } from '../drag/payload.ts'
import { useDragSource } from '../drag/use-drag.ts'
import { ago } from '../home/app-updates.ts'
import type { BoardActs } from './board-acts.ts'
import { ownerOf, quickOf, sentBack, since } from './card-facts.ts'
import type { CardOpen } from './card-menu.ts'
import { menuOf, pickFor } from './card-menu.ts'

/**
 * The card a key moved to another column: it takes the keys again where it lands, as the card it
 * was is drawn anew in that column.
 */
let movedByKeys: string | null = null

/** The card's element, given the keys again once a key moved it to another column. */
function useKeysBack(task: TaskView) {
  const self = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (movedByKeys !== task.id) return
    movedByKeys = null
    self.current?.focus()
  }, [task.id, task.column])
  return self
}

/** Moves the keys to the next card up or down, or to the first card of a column aside. */
function moveKeys(here: HTMLElement, key: string): boolean {
  const up = { ArrowUp: -1, ArrowDown: 1 }[key]
  if (up !== undefined) {
    const cards = [...(here.parentElement?.querySelectorAll<HTMLElement>('.lx-board-card') ?? [])]
    cards[cards.indexOf(here) + up]?.focus()
    return true
  }
  const side = { ArrowLeft: -1, ArrowRight: 1 }[key]
  if (side === undefined) return false
  const lanes = [...(here.closest('.lx-board-lanes')?.querySelectorAll('.lx-board-lane') ?? [])]
  const lane = here.closest('.lx-board-lane')
  for (
    let at = (lane ? lanes.indexOf(lane) : -1) + side;
    at >= 0 && at < lanes.length;
    at += side
  ) {
    const card = lanes[at]?.querySelector<HTMLElement>('.lx-board-card')
    if (card) return (card.focus(), true)
  }
  return true
}

/** The card's quick action, Accept and Send Back in Review, and its menu. */
function CardActs(props: {
  readonly task: TaskView
  readonly acts: BoardActs
  readonly open: CardOpen
  readonly ask: MenuAsk | null
}) {
  const { task, acts, open } = props
  const quick = quickOf(task)
  const review = task.column === 'review'
  return (
    <span className="lx-board-acts" onClick={(event) => event.stopPropagation()}>
      {review ? (
        <>
          <IconButton
            icon="check"
            label="Accept"
            size="sm"
            onClick={() => acts.move(task, 'done')}
          />
          <IconButton
            icon="undo"
            label="Send Back…"
            size="sm"
            onClick={() => open.open(task, 'sendBack')}
          />
        </>
      ) : null}
      {quick === null ? null : (
        <IconButton
          icon={quick.icon}
          label={quick.label}
          size="sm"
          onClick={() => {
            if ('move' in quick) acts.move(task, quick.move)
            else if (quick.act === 'unblock') acts.unblock(task)
            else acts.run(task)
          }}
        />
      )}
      <Menu
        label={`${task.title} actions`}
        entries={menuOf(task)}
        pick={pickFor(task, acts, open)}
        align="end"
        fixed
        openAsk={props.ask}
        trigger={(trigger) => <IconButton {...trigger} icon="dots" label="More" size="sm" />}
      />
    </span>
  )
}

/** What the card says of itself beyond its title. */
function CardNotes(props: { readonly task: TaskView }) {
  const { task } = props
  const back = sentBack(task)
  return (
    <>
      {task.blocked === null ? null : (
        <p className="lx-board-note" data-tone="blocked">
          <b>Blocked: </b>
          {task.blocked}
        </p>
      )}
      {back === null ? null : (
        <p className="lx-board-note" data-tone="back">
          <b>Sent back: </b>
          {back}
        </p>
      )}
      {task.column === 'review' && task.result !== null ? (
        <p className="lx-board-note">
          <b>Handed in: </b>
          {task.result}
        </p>
      ) : null}
    </>
  )
}

export function BoardCard(props: {
  readonly task: TaskView
  readonly now: number
  readonly acts: BoardActs
  readonly open: CardOpen
  readonly selected: boolean
}) {
  const { task, acts, open } = props
  const [dragging, setDragging] = useState(false)
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  const owner = ownerOf(task)
  const self = useKeysBack(task)
  const source = useDragSource(() => ({
    payload: { task: { id: task.id, title: task.title } },
    names: [task.title],
    folder: false,
  }))
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return
    const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      open.open(task)
    } else if (event.altKey && side !== undefined) {
      event.preventDefault()
      const at = (TASK_COLUMNS as readonly string[]).indexOf(task.column)
      const to = at < 0 ? undefined : TASK_COLUMNS[at + side]
      if (to === undefined) return
      movedByKeys = task.id
      acts.move(task, to)
    } else if (moveKeys(event.currentTarget, event.key)) event.preventDefault()
  }
  return (
    <div
      ref={self}
      role="button"
      tabIndex={0}
      className="lx-board-card"
      data-column={task.column}
      data-task={task.id}
      {...(props.selected ? { 'aria-current': true } : {})}
      {...(dragging ? { 'data-dragging': '' } : {})}
      {...(task.blocked === null ? {} : { 'data-blocked': '' })}
      aria-label={task.title}
      aria-keyshortcuts="Enter Alt+ArrowLeft Alt+ArrowRight"
      draggable
      onDragStart={(event) => {
        source.onDragStart(event)
        setDragging(true)
      }}
      onDragEnd={() => {
        setDragging(false)
        dragEnded()
      }}
      onClick={() => open.open(task)}
      onContextMenu={(event) => {
        event.preventDefault()
        setAsk({ asked: () => setAsk(null) })
      }}
      onKeyDown={onKeyDown}
    >
      <div className="lx-board-title">{task.title}</div>
      <CardNotes task={task} />
      <div className="lx-board-meta">
        {owner === null ? null : (
          <span
            className="lx-board-who"
            title={owner.past ? `Was ${owner.name}’s` : `${owner.name} has it`}
          >
            {owner.past ? `was ${owner.name}` : owner.name}
          </span>
        )}
        <span className="lx-board-age">{ago(since(task), props.now)}</span>
        <CardActs task={task} acts={acts} open={open} ask={ask} />
      </div>
    </div>
  )
}
