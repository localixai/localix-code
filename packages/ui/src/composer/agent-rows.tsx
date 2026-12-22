/**
 * The agent's options, drawn two ways by where they stand. Under the model picker's list they are
 * one row of chips scrolled sideways (`AgentChips`), so however many an agent has, the list keeps
 * its room: each its name and what it is now, a boolean's On or
 * Off, which a press turns. In the
 * agent's options menu (`agent-options.tsx`), which holds nothing else, each is one row of fixed
 * height so the menu never grows: the mode first, then the effort, then the rest as the agent gave them, and
 * Remote Access last where the window runs its computer. A select (the mode, the effort) is its
 * name, its value and a chevron that opens its values in the menu's place (`option-page.tsx`); a
 * boolean is its name and a switch, posted at once (`option`); the menu stays. Each row is a
 * button the keyboard reaches with Tab (the first takes the focus as the menu opens).
 */
import type { OptionView, SessionId } from '@localix-code/contracts'

import type { ReactNode } from 'react'

import { SwitchMark } from '../controls/switch.tsx'
import { useHost } from '../host.tsx'
import { Codicon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import { ChipRow } from './chip-row.tsx'
import { effortOption, valueName } from './model/model-catalog.ts'

type Select = Extract<OptionView, { kind: 'select' }>

export const valuesOf = (option: Select) => option.choices.groups.flatMap((group) => group.values)

function SwitchRow(props: { readonly option: OptionView; readonly set: (on: boolean) => void }) {
  const on = props.option.value === true
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="lx-setting"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        feelTouch('toggle')
        props.set(!on)
      }}
    >
      <span className="lx-setting-name">{props.option.name}</span>
      <SwitchMark on={on} />
    </button>
  )
}

/** A row that opens a page of its own: its name, its value and a chevron. */
export function PageRow(props: {
  readonly name: string
  readonly value: string
  readonly open: () => void
}) {
  return (
    <button
      type="button"
      className="lx-setting"
      aria-haspopup="listbox"
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.open}
    >
      <span className="lx-setting-name">{props.name}</span>
      <span className="lx-setting-value">{props.value}</span>
      <Codicon name="chevron-right" size={14} className="lx-setting-chevron" />
    </button>
  )
}

/** The options in the menu's order: the mode, the effort, then the rest as the agent gave them. */
function ordered(options: readonly OptionView[]): readonly OptionView[] {
  const mode = options.find((option) => option.category === 'mode') ?? null
  const effort = effortOption(options)
  const first = [mode, effort].filter((option): option is OptionView => option !== null)
  return [...first, ...options.filter((option) => !first.includes(option))]
}

export interface AgentRowsProps {
  readonly session: SessionId
  readonly options: readonly OptionView[]
  /** Shows a select's values in the menu's place. */
  readonly open: (option: string) => void
  /** What follows the agent's own rows: Remote Access, where the window runs its computer. */
  readonly tail?: ReactNode
}

export function AgentRows({ session, options, open, tail }: AgentRowsProps) {
  const host = useHost()
  return (
    <div className="lx-model-settings">
      {ordered(options).map((option) =>
        'choices' in option ? (
          <PageRow
            key={option.id}
            name={option.name}
            value={valueName(option) ?? ''}
            open={() => open(option.id)}
          />
        ) : (
          <SwitchRow
            key={option.id}
            option={option}
            set={(on) => host.post({ type: 'option', session, option: option.id, value: on })}
          />
        ),
      )}
      {tail}
    </div>
  )
}

/** A chip that opens a page of its own: its name, and what is chosen there. */
export function PageChip(props: {
  readonly name: string
  readonly value: string
  readonly open: () => void
}) {
  return (
    <button
      type="button"
      className="lx-model-provider lx-option-chip"
      aria-haspopup="listbox"
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.open}
    >
      <span className="lx-option-chip-name">{props.name}</span>
      <span className="lx-option-chip-value">{props.value}</span>
    </button>
  )
}

function SwitchChip(props: { readonly option: OptionView; readonly set: (on: boolean) => void }) {
  const on = props.option.value === true
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="lx-model-provider lx-option-chip"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        feelTouch('toggle')
        props.set(!on)
      }}
    >
      <span className="lx-option-chip-name">{props.option.name}</span>
      <span className="lx-option-chip-value">{on ? 'On' : 'Off'}</span>
    </button>
  )
}

export function AgentChips({ session, options, open, tail }: AgentRowsProps) {
  const host = useHost()
  return (
    <ChipRow label="Agent options">
      {ordered(options).map((option) =>
        'choices' in option ? (
          <PageChip
            key={option.id}
            name={option.name}
            value={valueName(option) ?? ''}
            open={() => open(option.id)}
          />
        ) : (
          <SwitchChip
            key={option.id}
            option={option}
            set={(on) => host.post({ type: 'option', session, option: option.id, value: on })}
          />
        ),
      )}
      {tail}
    </ChipRow>
  )
}
