/**
 * The parts the localixd panel is made of, on the ui's one settings row (`.lx-setting`, the
 * model's settings use it too): a group of rows with an optional small head; a row that opens
 * something (its name, its value soft on the right, a chevron); a row that is a switch (the
 * ui's one switch, `SwitchMark`); a row that only says a fact; and a page inside the panel with
 * Back and its name. One line per thing, no mark per row, the detail one step away.
 */
import type { ReactNode } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { IconButton } from '../controls/button.tsx'
import { SwitchMark } from '../controls/switch.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePanelHead } from './panel-head.tsx'

export function Group(props: { readonly head?: string; readonly children: ReactNode }) {
  return (
    <section className="lx-dgroup">
      {props.head ? <h2 className="lx-dgroup-head">{props.head}</h2> : null}
      <ul className="lx-dgroup-list">{props.children}</ul>
    </section>
  )
}

/** A row that opens something: the whole line is the button. */
export function Row(props: {
  readonly name: string
  readonly value?: string
  readonly open: () => void
}) {
  return (
    <li>
      <button type="button" className="lx-setting" onClick={props.open}>
        <span className="lx-setting-name">{props.name}</span>
        {props.value ? (
          <span className="lx-setting-value" title={props.value}>
            {props.value}
          </span>
        ) : null}
        <Icon name="chevron-right" className="lx-setting-chevron" />
      </button>
    </li>
  )
}

/** A row that is a switch: the whole line toggles it. */
export function SwitchRow(props: {
  readonly name: string
  readonly on: boolean
  readonly toggle: () => void
}) {
  return (
    <li>
      <button
        type="button"
        role="switch"
        aria-checked={props.on}
        className="lx-setting"
        onClick={props.toggle}
      >
        <span className="lx-setting-name">{props.name}</span>
        <SwitchMark on={props.on} />
      </button>
    </li>
  )
}

/** A row that only says a fact: its name and its value, nothing to press. */
export function FactRow(props: { readonly name: string; readonly value: string }) {
  return (
    <li className="lx-setting">
      <span className="lx-setting-name">{props.name}</span>
      <span className="lx-setting-value lx-dfact" title={props.value}>
        {props.value}
      </span>
    </li>
  )
}

/** A page inside the panel: Back, its name, then what it holds. */
export function Page(props: {
  readonly title: string
  readonly back: () => void
  readonly children: ReactNode
}) {
  const claim = usePanelHead()
  const back = useRef(props.back)
  back.current = props.back
  useLayoutEffect(() => {
    if (!claim) return undefined
    claim({ title: props.title, back: () => back.current() })
    return () => claim(null)
  }, [claim, props.title])
  return (
    <div className="lx-dpage">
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
