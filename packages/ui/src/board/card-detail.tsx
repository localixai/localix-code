/**
 * A card opened: a layer over the board's side (the board's whole width where it is narrow), its
 * head the ui's one path back ("Board › title"), then the column it is in as a menu to move it, who
 * holds it, Run in Chat for one waiting, and Delete, which asks once more in place. Below: its
 * title, why it is blocked with Unblock, what was handed in with Accept and Send Back… (and the
 * words of what is still wrong), its note, a comment to the agent, and its history, a quiet list
 * the newest first. Every field keeps what the person wrote through a change that met another
 * (`card-fields.tsx`). It takes the keys as it opens, on its Back, and gives them to its card on
 * the board as it shuts.
 */
import type { TaskView, TasksStatus } from '@localix-code/contracts'
import { columnTitle, TASK_COLUMN_TITLE, TASK_COLUMNS } from '@localix-code/contracts'
import type { ReactNode, RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { CrumbPath } from '../controls/crumb-path.tsx'
import { Menu } from '../controls/menu.tsx'
import { Ago } from '../motion/ago.tsx'
import type { BoardActs } from './board-acts.ts'
import { byWords, ownerOf, runWords, stepWords, waiting } from './card-facts.ts'
import { CardText, Writer } from './card-fields.tsx'
import { titleOf } from './lanes.ts'

export type DetailMode = 'view' | 'sendBack' | 'delete'

function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="lx-card-section" aria-label={props.title}>
      <h3>{props.title}</h3>
      {props.children}
    </section>
  )
}

function History(props: { readonly task: TaskView }) {
  return (
    <ol className="lx-card-history">
      {props.task.steps.toReversed().map((step, at) => (
        <li key={`${step.at}-${at}`} title={step.device === '' ? undefined : `On ${step.device}`}>
          <span>
            <b>{byWords(step.by)}</b> {stepWords(step)} · <Ago at={step.at} />
          </span>
          {step.text === null ? null : <span className="lx-card-said">{step.text}</span>}
        </li>
      ))}
    </ol>
  )
}

/** How long an armed Delete waits to be confirmed. */
const ARMED_MS = 4000

/**
 * Delete, armed: it takes the keys from the button it stands in for, and lets go by itself if the
 * person does not confirm it, though never while the keyboard is on it. Return still held from that
 * button confirms nothing: it takes a press of its own.
 */
function ArmedDelete(props: { readonly remove: () => void; readonly letGo: () => void }) {
  const { remove, letGo } = props
  const self = useRef<HTMLButtonElement>(null)
  const [keyed, setKeyed] = useState(false)
  useLayoutEffect(() => self.current?.focus(), [])
  useEffect(() => {
    if (keyed) return undefined
    const later = setTimeout(letGo, ARMED_MS)
    return () => clearTimeout(later)
  }, [keyed, letGo])
  return (
    <Button
      ref={self}
      look="danger"
      small
      onFocus={(event) => setKeyed(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => setKeyed(false)}
      onKeyDown={(event) => {
        if (event.repeat) event.preventDefault()
      }}
      onClick={remove}
    >
      Delete
    </Button>
  )
}

/** The head's second line: the column as a menu, who holds it, Run in Chat, Delete. */
function DetailBar(props: {
  readonly task: TaskView
  readonly acts: BoardActs
  readonly mode: DetailMode
  readonly setMode: (mode: DetailMode) => void
  readonly close: () => void
}) {
  const { task, acts, setMode } = props
  const letGo = useCallback(() => setMode('view'), [setMode])
  const owner = ownerOf(task)
  const moves = TASK_COLUMNS.map((column) => ({
    id: column,
    label: TASK_COLUMN_TITLE[column],
    checked: column === task.column,
  }))
  return (
    <div className="lx-card-bar">
      <Menu
        label="Move the card to another column"
        entries={moves}
        pick={(entry) => {
          if (entry.id !== task.column) acts.move(task, entry.id as (typeof TASK_COLUMNS)[number])
        }}
        fixed
        trigger={(trigger) => (
          <Button {...trigger} small trail="chevron-down">
            {columnTitle(task.column)}
          </Button>
        )}
      />
      {owner === null ? null : (
        <span className="lx-board-who">{owner.past ? `was ${owner.name}` : owner.name}</span>
      )}
      <span className="lx-card-gap" />
      {waiting(task) ? (
        <IconButton icon="chat" label={runWords(task)} onClick={() => acts.run(task)} />
      ) : null}
      {props.mode === 'delete' ? (
        <ArmedDelete
          remove={() => {
            acts.remove(task)
            props.close()
          }}
          letGo={letGo}
        />
      ) : (
        <IconButton icon="trash" label="Delete Card" onClick={() => setMode('delete')} />
      )}
    </div>
  )
}

/** What the card waits on: why it is blocked, and what was handed in for the person to judge. */
function CardWork(props: {
  readonly task: TaskView
  readonly status: TasksStatus
  readonly acts: BoardActs
  readonly mode: DetailMode
  readonly setMode: (mode: DetailMode) => void
}) {
  const { task, status, acts, mode, setMode } = props
  const review = task.column === 'review'
  return (
    <>
      {task.blocked === null ? null : (
        <Section title="Blocked">
          <p className="lx-card-box" data-tone="blocked">
            {task.blocked}
          </p>
          <div className="lx-card-row">
            <Button small onClick={() => acts.unblock(task)}>
              Unblock
            </Button>
          </div>
        </Section>
      )}
      {review ? (
        <Section title="Handed In">
          {task.result === null ? null : <p className="lx-card-box">{task.result}</p>}
          <div className="lx-card-row">
            <Button look="ink" small icon="check" onClick={() => acts.move(task, 'done')}>
              Accept
            </Button>
            {mode === 'sendBack' ? null : (
              <Button small onClick={() => setMode('sendBack')}>
                Send Back…
              </Button>
            )}
          </div>
        </Section>
      ) : null}
      {review && mode === 'sendBack' ? (
        <Section title="What Is Still Wrong">
          <Writer
            label="The agent reads this; the card goes back to the top of Todo."
            button="Send Back"
            status={status}
            send={(text) => acts.sendBack(task, text)}
            done={() => setMode('view')}
            focus
          />
        </Section>
      ) : null}
    </>
  )
}

/** Puts the keys on the card's Back. */
const toBack = (detail: Element): void =>
  detail.querySelector<HTMLElement>('.lx-crumbs button')?.focus()

/** Leaves a field of the opened card `target` is in, which keeps its words; false when in none. */
export function leaveField(target: EventTarget): boolean {
  const field = target instanceof Element ? target.closest('.lx-card-detail textarea') : null
  const detail = field?.closest('.lx-card-detail')
  if (!detail) return false
  toBack(detail)
  return true
}

/** The keys go to the card as it opens, unless a part of it took them, and to its place on the
 *  board as it shuts with them inside. */
function useCardKeys(id: string): RefObject<HTMLElement | null> {
  const self = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const detail = self.current
    if (detail === null) return undefined
    const board = detail.closest('.lx-board')
    if (!detail.contains(document.activeElement)) toBack(detail)
    return () => {
      if (!detail.contains(document.activeElement)) return
      const cards = board?.querySelectorAll<HTMLElement>('.lx-board-card') ?? []
      ;[...cards].find((card) => card.dataset['task'] === id)?.focus()
    }
  }, [id])
  return self
}

export function CardDetail(props: {
  readonly task: TaskView
  readonly status: TasksStatus
  readonly acts: BoardActs
  readonly mode: DetailMode
  readonly setMode: (mode: DetailMode) => void
  readonly close: () => void
}) {
  const { task, status, acts, mode, setMode } = props
  const self = useCardKeys(task.id)
  return (
    <aside ref={self} className="lx-card-detail" aria-label={task.title} data-card={task.id}>
      <CrumbPath
        label="Card"
        back={props.close}
        backLabel="Close Card"
        steps={[
          { key: 'board', label: 'Board', go: props.close },
          { key: 'card', label: task.title, go: null },
        ]}
      />
      <DetailBar task={task} acts={acts} mode={mode} setMode={setMode} close={props.close} />
      <div className="lx-card-body">
        <CardText
          title
          value={task.title}
          status={status}
          label="Title"
          keep={(text) => {
            const title = titleOf(text)
            return title === null ? null : acts.rename(task, title)
          }}
        />
        <CardWork task={task} status={status} acts={acts} mode={mode} setMode={setMode} />
        <Section title="Note">
          <CardText
            value={task.note ?? ''}
            status={status}
            label="Note"
            placeholder="What it is about, and how to tell it is done"
            keep={(text) => acts.note(task, text)}
          />
        </Section>
        <Section title="Comment">
          <Writer
            label="The agent reads this."
            button="Comment"
            status={status}
            send={(text) => acts.comment(task, text)}
          />
        </Section>
        {task.steps.length === 0 ? null : (
          <Section title="History">
            <History task={task} />
          </Section>
        )}
      </div>
    </aside>
  )
}

/** Which card is open, and how: the board's own state, a card gone closing it. */
export function useOpened(cards: Readonly<Record<string, TaskView>>) {
  const [opened, setOpened] = useState<{ readonly id: string; readonly mode: DetailMode } | null>(
    null,
  )
  const task = opened === null ? undefined : cards[opened.id]
  useEffect(() => {
    if (opened !== null && task === undefined) setOpened(null)
  }, [opened, task])
  return {
    task: task ?? null,
    mode: opened?.mode ?? 'view',
    open: (card: TaskView, mode: DetailMode = 'view') => setOpened({ id: card.id, mode }),
    setMode: (mode: DetailMode) => setOpened((was) => (was === null ? null : { ...was, mode })),
    close: () => setOpened(null),
  }
}
