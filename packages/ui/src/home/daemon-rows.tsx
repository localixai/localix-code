/**
 * The parts the localixd panel is made of, on the ui's one settings row (`.lx-setting`, the
 * model's settings use it too): a group of rows, the kit's settings section (`SettingsSection`:
 * no card, its title over a hairline, rows divided by hairlines), with an optional title and
 * words under it; a row that opens
 * something (its name, its value soft on the right, a chevron); a row that is a switch (the
 * ui's one switch, `SwitchMark`); a row that only says a fact; and a page inside the panel with
 * Back and its name. One line per thing, no mark per row, the detail one step away.
 */
import { SettingsSection } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { IconButton } from '../controls/button.tsx'
import { SwitchMark } from '../controls/switch.tsx'
import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import { usePanelHead } from './panel-head.tsx'
import { useMarkAncestors } from '../lib/mark-ancestors.ts'

export function Group(props: {
  readonly head?: ReactNode
  /** What the group is for, under its title. */
  readonly note?: ReactNode
  /** What stands beside its title, on the right (a search over its rows). */
  readonly actions?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <SettingsSection
      {...(props.head === undefined ? {} : { title: props.head })}
      {...(props.note === undefined ? {} : { description: props.note })}
      {...(props.actions === undefined ? {} : { actions: props.actions })}
    >
      {props.children}
    </SettingsSection>
  )
}

/** A row's name, and under it its softer words where it has them. */
function Words(props: { readonly name: string; readonly detail: string | undefined }) {
  return props.detail === undefined ? (
    <span className="lx-setting-name">{props.name}</span>
  ) : (
    <span className="lx-setting-name lx-setting-stack">
      <span className="lx-setting-line">{props.name}</span>
      <span className="lx-setting-detail">{props.detail}</span>
    </span>
  )
}

/** A row that opens something: the whole line is the button. `detail` is a second, softer line
 *  under its name; `lead` stands before the name (a machine's status dot). */
export function Row(props: {
  readonly name: string
  readonly value?: string
  readonly detail?: string
  readonly lead?: ReactNode
  /** Steps back in soft ink (e.g. an offline computer). */
  readonly faint?: boolean
  /** It removes or ends something: its name in the error tone, alone, with no chevron. */
  readonly danger?: boolean
  readonly open: () => void
}) {
  return (
    <button
      type="button"
      className="lx-setting"
      data-danger={props.danger ? '' : undefined}
      data-faint={props.faint ? '' : undefined}
      data-two={props.detail === undefined ? undefined : true}
      onClick={props.open}
    >
      {props.lead ?? null}
      <Words name={props.name} detail={props.detail} />
      {props.value ? (
        <span className="lx-setting-value" title={props.value}>
          {props.value}
        </span>
      ) : null}
      {props.danger ? null : <Icon name="chevron-right" className="lx-setting-chevron" />}
    </button>
  )
}

/** A row that is a switch: the whole line toggles it; `value`, soft before the switch, says what
 * it costs (a download's size). */
export function SwitchRow(props: {
  readonly name: string
  /** What it does, under its name. */
  readonly detail?: string
  readonly value?: string
  readonly on: boolean
  readonly toggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      className="lx-setting"
      data-two={props.detail === undefined ? undefined : true}
      onClick={() => {
        feelTouch('toggle')
        props.toggle()
      }}
    >
      <Words name={props.name} detail={props.detail} />
      {props.value ? <span className="lx-setting-value">{props.value}</span> : null}
      <SwitchMark on={props.on} />
    </button>
  )
}

/** A row that only says a fact: its name and its value, nothing to press. */
export function FactRow(props: {
  readonly name: string
  readonly value: string
  /** What the fact is, under its name. */
  readonly detail?: string
}) {
  return (
    <div className="lx-setting" data-two={props.detail === undefined ? undefined : true}>
      <Words name={props.name} detail={props.detail} />
      <span className="lx-setting-value lx-dfact" title={props.value}>
        {props.value}
      </span>
    </div>
  )
}

/** A page inside the panel: Back, its name, then what it holds. */
export function Page(props: {
  readonly title: string
  readonly back: () => void
  /** A page of a stream or a table (the log): the place's whole width and height, its own scroll. */
  readonly wide?: boolean
  readonly children: ReactNode
}) {
  const claim = usePanelHead()
  const back = useRef(props.back)
  back.current = props.back
  useLayoutEffect(() => {
    if (!claim) return undefined
    claim([{ title: props.title, back: () => back.current() }])
    return () => claim([])
  }, [claim, props.title])
  const page = useRef<HTMLDivElement>(null)
  // A wide page takes its settings pages' whole place (`prefs.css`, `[data-wide]`).
  useMarkAncestors(page, {
    selector: '.lx-settings-page',
    attribute: 'data-wide',
    on: props.wide === true,
    every: true,
  })
  return (
    <div ref={page} className="lx-dpage" data-wide={props.wide === true ? '' : undefined}>
      {claim ? null : (
        <div className="lx-dpage-head">
          <IconButton icon="back" size="sm" label="Back" onClick={props.back} />
          <h2 className="lx-dpage-title">{props.title}</h2>
        </div>
      )}
      {props.children}
    </div>
  )
}
