/**
 * How the agent works, one control in the composer's row in the model's place, for an agent that
 * reports no model (where it has one, the model's chip and its picker hold all of this; TERM-150,
 * owner 2026-12-17: the row of a mode, a settings glyph and a globe was too noisy). At rest it is
 * the mode's glyph and a caret; a mode that lets the agent act unasked is named beside its glyph, in
 * the warning colour, for as long as it is chosen, so it is never out of sight. A press opens the
 * ui's one picker frame (`picker-frame.tsx`: a popover over the control, the one sheet under a
 * finger) with the agent's options (`agent-rows.tsx`): Mode, the effort, the rest as the agent
 * reports them, and Remote Access where the window runs its computer (`remote-page.tsx`). A
 * select opens its values in the same box (`option-page.tsx`), so nothing moves; each change is
 * posted at once. Nothing reported, and no Remote Access: no control.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Icon, Codicon } from '../icons/icon.tsx'
import { useCoarse } from '../lib/screen.ts'
import { PhoneOpen } from '../machines/phone-open.tsx'
import type { RemoteAccess } from '../machines/remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from '../machines/remote-access.tsx'
import { AgentRows, PageRow } from './agent-rows.tsx'
import { PickerFrame } from './model/picker-frame.tsx'
import { OptionPage } from './option-page.tsx'
import type { ModeFace } from './picker-face.ts'
import { RemotePage, remoteValue } from './remote-page.tsx'

/** The page shown in the menu's place: a select's values, or Remote Access's. */
const REMOTE = 'remote'

function Panel(props: {
  readonly session: SessionId
  readonly options: readonly OptionView[]
  readonly remote: RemoteAccess | null
  /** Opened by a key: the keyboard's place is its first row. */
  readonly keyed: boolean
  readonly close: () => void
  readonly openPhone: () => void
}) {
  const { session, options, remote, keyed, close } = props
  const finger = useCoarse()
  const [page, setPage] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // The menu takes the keys as it opens and as a page goes back to it, except on touch: its first
  // row under the keyboard, the menu itself under a mouse, where a row would show a ring nobody
  // asked for and Tab still goes to the first.
  useEffect(() => {
    if (page !== null || finger) return
    const first = keyed ? box.current?.querySelector<HTMLElement>('.lx-setting') : box.current
    first?.focus({ preventScroll: true })
  }, [page, finger, keyed])
  const shown = options.find((option) => option.id === page)
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  }
  const back = () => setPage(null)
  const body =
    page === REMOTE && remote ? (
      <RemotePage remote={remote} back={back} done={close} openPhone={props.openPhone} />
    ) : shown && 'choices' in shown ? (
      <OptionPage session={session} option={shown} back={back} />
    ) : (
      <AgentRows
        session={session}
        options={options}
        open={setPage}
        tail={
          remote ? (
            <PageRow
              name={REMOTE_WORDS.name}
              value={remoteValue(remote)}
              open={() => setPage(REMOTE)}
            />
          ) : null
        }
      />
    )
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="lx-settings-panel"
      role="dialog"
      aria-label="Agent options"
      onKeyDown={onKeyDown}
    >
      {body}
    </div>
  )
}

export interface AgentOptionsProps {
  readonly session: SessionId
  /** The mode, as the row draws it; null where the agent reports none. */
  readonly mode: ModeFace | null
  /** The agent's options other than the model, the mode among them. */
  readonly options: readonly OptionView[]
  /** Gives the focus back to the composer's field. */
  readonly restore: () => void
}

/** What the control says, for its tooltip and assistive tools: what it does and the mode. */
const nameOf = (mode: ModeFace | null): string =>
  mode ? `Set how the agent works (${mode.title})` : 'Set how the agent works'

export function AgentOptions({ session, mode, options, restore }: AgentOptionsProps) {
  const root = useRef<HTMLDivElement>(null)
  const remote = useRemoteAccess()
  const [open, setOpen] = useState(false)
  const [keyed, setKeyed] = useState(false)
  const [phone, setPhone] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    restore()
  }, [restore])
  if (options.length === 0 && remote === null) return null
  const danger = mode?.look.danger === true
  return (
    <div ref={root} className="lx-agent-options">
      <button
        type="button"
        className="lx-foot-chip"
        aria-label={nameOf(mode)}
        title={nameOf(mode)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          // A click a key made has no presses to count.
          setKeyed(event.detail === 0)
          if (open) close()
          else setOpen(true)
        }}
      >
        <Codicon
          name={mode?.look.codicon ?? 'settings'}
          size={14}
          className={danger ? 'lx-mode-danger' : undefined}
        />
        {danger && mode ? <span className="lx-foot-chip-text">{mode.name}</span> : null}
        <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
      </button>
      <PickerFrame
        open={open}
        close={close}
        anchor={root}
        title="Agent options"
        className="lx-settings-pop"
      >
        <Panel
          session={session}
          options={options}
          remote={remote}
          keyed={keyed}
          close={close}
          openPhone={() => setPhone(true)}
        />
      </PickerFrame>
      {remote?.address ? (
        <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
      ) : null}
    </div>
  )
}
