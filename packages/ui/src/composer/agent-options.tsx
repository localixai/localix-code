/**
 * The model's settings beside the model's chip: a glyph that opens the agent's options other than
 * the mode and the model (the effort first, then the rest as the agent gave them) in the same
 * frame as the model's picker (`picker-frame.tsx`). A select opens its values in the same box
 * (`option-page.tsx`), so nothing moves; a boolean is a switch. Each change is posted at once.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useCallback, useRef, useState } from 'react'

import { Icon } from '../../icons/icon.tsx'
import { ModelSettings } from './model-settings.tsx'
import { OptionPage } from './option-page.tsx'
import { PickerFrame } from './picker-frame.tsx'

/** The settings, or one select's values in their place; Escape on the list closes. */
function SettingsPanel(props: {
  readonly session: SessionId
  readonly settings: readonly OptionView[]
  readonly close: () => void
}) {
  const { session, settings, close } = props
  const [open, setOpen] = useState<string | null>(null)
  const shown = settings.find((option) => option.id === open)
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  }
  return (
    <div
      className="lx-settings-panel"
      role="dialog"
      aria-label="Model settings"
      onKeyDown={onKeyDown}
    >
      {shown && 'choices' in shown ? (
        <OptionPage session={session} option={shown} back={() => setOpen(null)} />
      ) : (
        <ModelSettings session={session} settings={settings} open={setOpen} />
      )}
    </div>
  )
}

export interface SettingsChipProps {
  readonly session: SessionId
  readonly settings: readonly OptionView[]
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Gives the focus back to the composer's field. */
  readonly restore: () => void
}

/** The glyph and its panel; only drawn when the agent has settings beside the mode and model. */
export function SettingsChip(props: SettingsChipProps) {
  const { session, settings, open, setOpen, restore } = props
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setOpen(false)
    restore()
  }, [setOpen, restore])
  return (
    <div ref={root} className="lx-settings-chip">
      <button
        type="button"
        className="lx-foot-icon"
        aria-label="Model settings"
        title="Model settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name="sliders" size={14} />
      </button>
      <PickerFrame
        open={open}
        place={null}
        placed={false}
        close={close}
        anchor={root}
        title="Model settings"
        className="lx-settings-pop"
      >
        <SettingsPanel session={session} settings={settings} close={close} />
      </PickerFrame>
    </div>
  )
}
