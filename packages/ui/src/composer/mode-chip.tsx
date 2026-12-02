/**
 * The mode in the composer's toolbar: its glyph and name, or the glyph alone when the row is
 * narrow (the name then in the tooltip). A press opens the modes above it, each a row with its
 * glyph (full access in the warning colour), its name and, under it, what it does as the agent
 * describes it. The keys move through them; Enter picks, Escape closes.
 */
import type { SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { listKey } from '../controls/list-keys.ts'
import { Popover } from '../controls/popover.tsx'
import { useHost } from '../host.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'
import type { ModeFace } from './picker-face.ts'
import { modeLook } from './mode-look.ts'
import type { Form } from './toolbar-fit.ts'

/** The trigger's inside in one form: glyph and name, or the glyph alone. */
export function ModeFormView({ face, form }: { readonly face: ModeFace; readonly form: Form }) {
  return (
    <>
      <Codicon
        name={face.look.codicon}
        size={14}
        className={face.look.danger ? 'lx-mode-danger' : undefined}
      />
      {form === 'full' ? <span className="lx-foot-chip-text">{face.name}</span> : null}
      {form === 'full' ? (
        <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
      ) : null}
    </>
  )
}

const modesOf = (face: ModeFace) =>
  'choices' in face.option ? face.option.choices.groups.flatMap((group) => group.values) : []

interface ListProps {
  readonly session: SessionId
  readonly face: ModeFace
  readonly close: () => void
}

function ModeList({ session, face, close }: ListProps) {
  const host = useHost()
  const modes = modesOf(face)
  const panel = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      modes.findIndex((mode) => mode.value === face.option.value),
    ),
  )
  useEffect(() => panel.current?.focus({ preventScroll: true }), [])
  const pick = (index: number) => {
    const mode = modes[index]
    if (mode && mode.value !== face.option.value) {
      host.post({ type: 'option', session, option: face.option.id, value: mode.value })
    }
    close()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (listKey(event, { count: modes.length, active, setActive, pick, close })) {
      event.preventDefault()
    }
  }
  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="lx-mode-list"
      role="listbox"
      aria-label={face.option.name}
      onKeyDown={onKeyDown}
    >
      {modes.map((mode, index) => {
        const look = modeLook(mode.value, mode.name)
        return (
          <div
            key={mode.value}
            role="option"
            aria-selected={mode.value === face.option.value}
            className="lx-mode-row"
            data-active={index === active ? '' : undefined}
            onMouseMove={() => (index === active ? undefined : setActive(index))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(index)}
          >
            <Codicon
              name={look.codicon}
              size={14}
              className={look.danger ? 'lx-mode-danger' : 'lx-mode-glyph'}
            />
            <span className="lx-mode-text">
              <span className="lx-mode-name">{mode.name}</span>
              {mode.description ? <span className="lx-mode-hint">{mode.description}</span> : null}
            </span>
            {mode.value === face.option.value ? (
              <Codicon name="check" size={14} className="lx-mode-check" />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

export interface ModeChipProps {
  readonly session: SessionId
  readonly face: ModeFace
  readonly form: Form
  readonly restore: () => void
}

export function ModeChip({ session, face, form, restore }: ModeChipProps) {
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    restore()
  }, [restore])
  return (
    <div ref={root} className="lx-mode-chip">
      <button
        type="button"
        className="lx-foot-chip"
        data-form={form}
        aria-label={face.title}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={face.title}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <ModeFormView face={face} form={form} />
      </button>
      <Popover open={open} close={close} anchor={root} side="top" className="lx-mode-pop">
        <ModeList session={session} face={face} close={close} />
      </Popover>
    </div>
  )
}
