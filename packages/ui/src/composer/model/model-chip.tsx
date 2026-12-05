/**
 * The model in the composer's toolbar: its harness's mark, its short name and the effort dimmed,
 * in the form the row has room for (`toolbar-fit.ts`: with the effort, or without; past that the
 * name is cut, never the mark). A press, a tag, or Cmd/Ctrl+. in the field opens the picker above
 * it (`model-panel.tsx`); a right press opens the recent models instead (`recent-menu.tsx`).
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { FC } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { HarnessIcon } from '../../controls/harness-icon.tsx'
import type { PanelPlace } from '../../controls/popover.tsx'
import { Popover } from '../../controls/popover.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { ModelFace } from '../picker-face.ts'
import type { Form } from '../toolbar-fit.ts'
import { ModelPanel } from './model-panel.tsx'
import { panelPlace } from './panel-place.ts'
import { RecentMenu } from './recent-menu.tsx'
import { touchFirst } from '../../lib/caret.ts'
import { useSlots } from '../../slots.tsx'

const Body: FC<{ readonly face: ModelFace; readonly effort: boolean }> = ({ face, effort }) => (
  <>
    <HarnessIcon svg={face.tab?.icon ?? null} name={face.tab?.name ?? ''} size={16} />
    <span className="lx-foot-chip-text lx-model-short">{face.short}</span>
    {effort && face.effort ? <span className="lx-model-effort">{face.effort}</span> : null}
    <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
  </>
)

/** The trigger's inside in one form; `compact` drops the effort. */
export function ModelFormView({ face, form }: { readonly face: ModelFace; readonly form: Form }) {
  return <Body face={face} effort={form === 'full'} />
}

/** Cmd on a Mac, Ctrl elsewhere, as the keys say it. */
const MODEL_KEYS = 'Meta+. Control+.'

export interface ModelChipProps {
  readonly session: SessionId
  readonly face: ModelFace
  readonly settings: readonly OptionView[]
  readonly favourites: readonly string[]
  readonly recents: readonly string[]
  readonly form: Form
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Gives the focus back to the composer's field. */
  readonly restore: () => void
}

/** The picker's place, measured once each time it opens (`panel-place.ts`); null while shut. */
function usePlace(root: RefObject<HTMLDivElement | null>, open: boolean): PanelPlace | null {
  const [place, setPlace] = useState<PanelPlace | null>(null)
  useLayoutEffect(() => {
    const node = root.current
    if (!open || !node) {
      setPlace(null)
      return
    }
    const trigger = node.getBoundingClientRect()
    const composer = node.closest('.lx-composer')?.getBoundingClientRect() ?? trigger
    const app = node.closest('.lx-app')?.getBoundingClientRect()
    const page = app ?? { left: 0, right: document.documentElement.clientWidth, top: 0 }
    setPlace(
      panelPlace({ trigger, composer, page, pageHeight: window.innerHeight, touch: touchFirst() }),
    )
  }, [root, open])
  return place
}

/**
 * Where the picker is drawn: in the host's own frame when it gives one (`Slots.panel`, the
 * phone's sheet from the bottom with its swipes), else in a popover over the chip.
 */
function PickerFrame(props: {
  readonly open: boolean
  readonly place: PanelPlace | null
  readonly close: () => void
  readonly anchor: RefObject<HTMLDivElement | null>
  readonly children: ReactNode
}) {
  const frame = useSlots().panel
  if (frame)
    return frame({ open: props.open, title: 'Model', close: props.close, body: props.children })
  return (
    <Popover
      open={props.open && props.place !== null}
      close={props.close}
      anchor={props.anchor}
      side="top"
      className="lx-model-pop"
      place={props.place}
      escape={false}
    >
      {props.children}
    </Popover>
  )
}

export function ModelChip(props: ModelChipProps) {
  const { session, face, settings, favourites, recents, form, open, setOpen, restore } = props
  const root = useRef<HTMLDivElement>(null)
  const [recent, setRecent] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    restore()
  }, [setOpen, restore])
  const closeRecent = useCallback(() => setRecent(false), [])
  const place = usePlace(root, open)
  return (
    <div ref={root} className="lx-model-chip">
      <button
        type="button"
        className="lx-foot-chip lx-model-trigger"
        data-form={form}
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
        <ModelFormView face={face} form={form} />
      </button>
      <PickerFrame open={open} place={place} close={close} anchor={root}>
        <ModelPanel
          session={session}
          face={face}
          settings={settings}
          favourites={favourites}
          close={close}
        />
      </PickerFrame>
      <Popover open={recent} close={closeRecent} anchor={root} side="top" className="lx-recent-pop">
        <RecentMenu session={session} face={face} recents={recents} close={closeRecent} />
      </Popover>
    </div>
  )
}
