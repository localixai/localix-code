/**
 * The unified model, mode and effort control in the composer's row: its harness's mark, short
 * model name, active effort level, and a warning mode badge when the agent acts unasked (or the mode always, where the host asks for
 * it: `Slots.modeInSight`). Where
 * the row runs out of room the name is cut at its end, never the mark. A press or Cmd/Ctrl+. in
 * the field opens the picker drawer (`model-panel.tsx`), asking the machine once to check its
 * agents again; a right press opens the recent models instead (`recent-menu.tsx`).
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import { memo, useCallback, useEffect, useRef, useState } from 'react'

import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { Popover } from '../../controls/popover.tsx'
import { useHost } from '../../host.tsx'
import { useSlots } from '../../slots.tsx'
import { Codicon, Icon } from '../../icons/icon.tsx'
import type { ModeFace, ModelFace } from '../picker-face.ts'
import { ModelPanel } from './model-panel.tsx'
import { RecentMenu } from './recent-menu.tsx'
import { PickerFrame } from './picker-frame.tsx'

/** Cmd on a Mac, Ctrl elsewhere, as the keys say it. */
const MODEL_KEYS = 'Meta+. Control+.'

export interface ModelChipProps {
  readonly session: SessionId
  readonly face: ModelFace
  /** The mode, shown in warning tone inside the chip when unguarded. */
  readonly mode?: ModeFace | null
  /** Agent options (mode, effort, switches) managed inside the same model sheet. */
  readonly options?: readonly OptionView[]
  readonly favourites: readonly string[]
  readonly recents: readonly string[]
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Gives the focus back to the composer's field. */
  readonly restore: () => void
}

/** The mode's glyph and name, in the warning tone when the agent acts unasked; a guarded mode is
 *  named only where the host asks for it. */
function ModeBadge({ mode }: { readonly mode: ModeFace | null }) {
  const always = useSlots().modeInSight === true
  if (mode === null || !(always || mode.look.danger)) return null
  const { danger, codicon } = mode.look
  return (
    <span className={danger ? 'lx-model-chip-danger' : 'lx-model-chip-mode'}>
      <Codicon name={codicon} size={13} className={danger ? 'lx-mode-danger' : ''} />
      <span>{mode.name}</span>
    </span>
  )
}

export const ModelChip = memo(function ModelChip(props: ModelChipProps) {
  const {
    session,
    face,
    mode = null,
    options = [],
    favourites,
    recents,
    open,
    setOpen,
    restore,
  } = props
  const host = useHost()
  // Each opening asks the machine to check its agents again (one just installed shows at once).
  useEffect(() => {
    if (open) host.post({ type: 'agents.refresh' })
  }, [open, host])
  const root = useRef<HTMLDivElement>(null)
  const [recent, setRecent] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    restore()
  }, [setOpen, restore])
  const closeRecent = useCallback(() => setRecent(false), [])
  const aria = mode ? `Model: ${face.title} (${mode.title})` : `Model: ${face.title}`
  const tip = [face.title, mode?.title, 'Right-click for recent models'].filter(Boolean).join('\n')
  return (
    <div ref={root} className="lx-model-chip">
      <button
        type="button"
        className="lx-foot-chip lx-model-trigger"
        aria-label={aria}
        aria-haspopup="dialog"
        aria-expanded={open || recent}
        aria-keyshortcuts={MODEL_KEYS}
        title={tip}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : setOpen(true))}
        onContextMenu={(event) => {
          event.preventDefault()
          setOpen(false)
          setRecent(true)
        }}
      >
        <HarnessIcon svg={face.tab?.icon ?? null} name={face.tab?.name ?? ''} size={16} />
        <span className="lx-foot-chip-text lx-model-short">{face.short}</span>
        {face.effort ? <span className="lx-model-chip-effort">{face.effort}</span> : null}
        <ModeBadge mode={mode} />
        <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
      </button>
      <PickerFrame
        open={open}
        close={close}
        anchor={root}
        title="Model"
        className="lx-model-drawer"
        drawer
      >
        <ModelPanel
          session={session}
          face={face}
          options={options}
          favourites={favourites}
          close={close}
        />
      </PickerFrame>
      <Popover open={recent} close={closeRecent} anchor={root} side="top" className="lx-recent-pop">
        <RecentMenu session={session} face={face} recents={recents} close={closeRecent} />
      </Popover>
    </div>
  )
})
