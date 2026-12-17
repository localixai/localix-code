/**
 * The model in the composer's row: its harness's mark and its short name (the effort is the
 * agent's options', `agent-options.tsx`, and in this chip's tooltip); where the row runs out of
 * room the name is cut at its end, never the mark. A press or Cmd/Ctrl+. in the field opens the
 * picker in the drawer from the bottom (`model-panel.tsx`), asking the machine once to check its
 * agents again; a right press opens the recent models instead (`recent-menu.tsx`).
 */
import type { SessionId } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { Popover } from '../../controls/popover.tsx'
import { useHost } from '../../host.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { ModelFace } from '../picker-face.ts'
import { ModelPanel } from './model-panel.tsx'
import { RecentMenu } from './recent-menu.tsx'
import { PickerFrame } from './picker-frame.tsx'

/** Cmd on a Mac, Ctrl elsewhere, as the keys say it. */
const MODEL_KEYS = 'Meta+. Control+.'

export interface ModelChipProps {
  readonly session: SessionId
  readonly face: ModelFace
  readonly favourites: readonly string[]
  readonly recents: readonly string[]
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Gives the focus back to the composer's field. */
  readonly restore: () => void
}

export function ModelChip(props: ModelChipProps) {
  const { session, face, favourites, recents, open, setOpen, restore } = props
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
  return (
    <div ref={root} className="lx-model-chip">
      <button
        type="button"
        className="lx-foot-chip lx-model-trigger"
        aria-label={`Model: ${face.title}`}
        aria-haspopup="dialog"
        aria-expanded={open || recent}
        aria-keyshortcuts={MODEL_KEYS}
        title={`${face.title}\nRight-click for recent models`}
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
        <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
      </button>
      <PickerFrame
        open={open}
        place={null}
        close={close}
        anchor={root}
        title="Model"
        className="lx-model-drawer"
        drawer
      >
        <ModelPanel session={session} face={face} favourites={favourites} close={close} />
      </PickerFrame>
      <Popover open={recent} close={closeRecent} anchor={root} side="top" className="lx-recent-pop">
        <RecentMenu session={session} face={face} recents={recents} close={closeRecent} />
      </Popover>
    </div>
  )
}
