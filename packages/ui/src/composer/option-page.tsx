/**
 * A select setting's values, shown in the model picker's lower area in place of the rail and the
 * list (the same box, so nothing moves): a header "← Agent" that goes back, then the values in
 * rows of fixed height, the current one checked. ↑↓ move, Enter picks and goes back, ← or Escape
 * go back without picking.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { useHost } from '../../host.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { valuesOf } from './model-settings.tsx'

type Select = Extract<OptionView, { kind: 'select' }>

export interface OptionPageProps {
  readonly session: SessionId
  readonly option: Select
  readonly back: () => void
}

const MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 }

export function OptionPage({ session, option, back }: OptionPageProps) {
  const host = useHost()
  const values = valuesOf(option)
  const box = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      values.findIndex((value) => value.value === option.value),
    ),
  )
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  const pick = (index: number) => {
    const value = values[index]
    if (value && value.value !== option.value) {
      host.post({ type: 'option', session, option: option.id, value: value.value })
    }
    back()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const move = MOVES[event.key]
    if (move !== undefined) setActive((now) => Math.max(0, Math.min(values.length - 1, now + move)))
    else if (event.key === 'Enter') pick(active)
    else if (event.key === 'Escape' || event.key === 'ArrowLeft') back()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      ref={box}
      className="lx-option-page"
      tabIndex={-1}
      role="listbox"
      aria-label={option.name}
      onKeyDown={onKeyDown}
    >
      <button
        type="button"
        tabIndex={-1}
        className="lx-option-back"
        onMouseDown={(event) => event.preventDefault()}
        onClick={back}
      >
        <Codicon name="arrow-left" size={14} />
        <span>{option.name}</span>
      </button>
      <div className="lx-option-values">
        {values.map((value, index) => (
          <div
            key={value.value}
            role="option"
            aria-selected={value.value === option.value}
            className="lx-model-row"
            data-active={index === active ? '' : undefined}
            title={value.description ?? undefined}
            onMouseMove={() => (index === active ? undefined : setActive(index))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(index)}
          >
            <span className="lx-model-name">{value.name}</span>
            {value.description ? <span className="lx-model-desc">{value.description}</span> : null}
            <span className="lx-model-check" aria-hidden="true">
              {value.value === option.value ? <Codicon name="check" size={16} /> : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
