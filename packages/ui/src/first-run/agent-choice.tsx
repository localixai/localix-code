/**
 * Choose Your Agent, the one question of a start (TERM-182): the agents people know best, in the
 * order the computer offers them, one of them chosen, and one act at the thumb that names it.
 * Nothing is fetched by a touch on a row, so a person looks round freely; the act says what comes
 * next. One is chosen already
 * (`offeredFirst`). The agents are the computer's to name (S21).
 */
import type { HarnessId } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { feelTouch } from '../lib/feel.ts'
import type { FirstRow } from './agent-rows.ts'
import { offeredFirst } from './agent-rows.ts'
import type { StartHead } from './start-screen.tsx'
import { StartRow } from './start-row.tsx'
import { StartScreen } from './start-screen.tsx'

/** The step of the arrow key in the list, as a set of radio buttons moves. */
const STEP: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
}

function Rows(props: {
  readonly rows: readonly FirstRow[]
  readonly chosen: HarnessId | null
  readonly choose: (id: HarnessId) => void
}) {
  const { rows, chosen } = props
  const list = useRef<HTMLDivElement>(null)
  const choose = (id: HarnessId): void => {
    if (id !== chosen) feelTouch('choice')
    props.choose(id)
  }
  const move = (key: string): boolean => {
    const step = STEP[key]
    const at = rows.findIndex((row) => row.id === chosen)
    const next = step === undefined ? undefined : rows[(at + step + rows.length) % rows.length]
    if (next === undefined) return false
    choose(next.id)
    list.current?.querySelector<HTMLElement>(`[data-agent="${next.id}"]`)?.focus()
    return true
  }
  return (
    <div ref={list} className="lx-begin-agents" role="radiogroup" aria-label="Agent">
      {rows.map((row) => (
        <StartRow
          key={row.id}
          mark={<HarnessIcon svg={row.icon} name={row.name} size={24} />}
          name={row.name}
          about={row.about}
          role="radio"
          data-agent={row.id}
          aria-checked={row.id === chosen}
          tabIndex={row.id === chosen ? 0 : -1}
          onClick={() => choose(row.id)}
          onKeyDown={(event) => (move(event.key) ? event.preventDefault() : undefined)}
        />
      ))}
    </div>
  )
}

export function AgentChoice(props: {
  readonly head: StartHead
  readonly lead: string
  readonly rows: readonly FirstRow[]
  /** The list is still being read. */
  readonly waits: boolean
  readonly chosen: HarnessId | null
  readonly choose: (id: HarnessId) => void
  /** Goes on with the one chosen. */
  readonly go: (row: FirstRow) => void
  readonly busy?: boolean
  /** Over the act: what it brings, or why the last press did not go. */
  readonly note?: ReactNode
  /** Under the list: the rest of them. */
  readonly more?: ReactNode
  /** Under the act: another way to go. */
  readonly other?: ReactNode
}) {
  const { rows, waits, go } = props
  const row = rows.find((each) => each.id === props.chosen) ?? offeredFirst(rows)
  return (
    <StartScreen
      at="choose"
      order={0}
      head={props.head}
      title="Choose Your Agent"
      lead={props.lead}
      foot={
        <>
          {props.note}
          <Button
            look="ink"
            block
            disabled={row === undefined || props.busy === true}
            onClick={() => {
              if (row === undefined) return
              feelTouch('press')
              go(row)
            }}
          >
            {row === undefined ? 'Continue' : `Continue with ${row.name}`}
          </Button>
          {props.other}
        </>
      }
    >
      {rows.length > 0 ? <Rows rows={rows} chosen={row?.id ?? null} choose={props.choose} /> : null}
      {waits ? <SkeletonRows count={rows.length > 0 ? 4 : 5} /> : null}
      {props.more}
    </StartScreen>
  )
}
