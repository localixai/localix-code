/**
 * The touch bottom sheet for the composer's "+" ("Add to the message"): framed media capture and
 * picker cards across the top (Camera, Photos, Files) and the standard menu option list beneath
 * (Add Context…, Use a Command). Designed for phones and foldables under a finger; desktop mice
 * keep the compact popover menu in `add-menu.tsx`.
 */
import type { AttachKind } from '@localix-code/contracts'
import { useId } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { OptionList } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'

export interface AddSheetProps {
  readonly open: boolean
  readonly close: () => void
  readonly canAttach: boolean
  readonly onAttach: (kind: AttachKind) => void
  readonly onContext: () => void
  readonly onCommand: () => void
}

const MEDIA_CARDS: readonly {
  readonly kind: AttachKind
  readonly icon: IconName
  readonly label: string
}[] = [
  { kind: 'camera', icon: 'camera', label: 'Camera' },
  { kind: 'photos', icon: 'image', label: 'Photos' },
  { kind: 'files', icon: 'file-add', label: 'Files' },
]

export function AddSheet(props: AddSheetProps) {
  const { open, close, canAttach, onAttach, onContext, onCommand } = props
  const prefix = useId()
  return (
    <Drawer open={open} close={close} title="Add to the message" fit>
      <div className="lx-menu-panel lx-add-sheet">
        <div className="lx-add-head" aria-hidden="true">
          <span className="lx-add-title">Add to the message</span>
        </div>
        {canAttach ? (
          <div className="lx-add-media" role="group" aria-label="Attach">
            {MEDIA_CARDS.map((card) => (
              <button
                key={card.kind}
                type="button"
                className="lx-add-card"
                onClick={() => {
                  // Trigger file input synchronously inside the user tap so mobile browsers and
                  // Android WebView allow opening the camera or picker without losing activation.
                  onAttach(card.kind)
                  close()
                }}
              >
                <span className="lx-add-card-icon" aria-hidden="true">
                  <Icon name={card.icon} size={18} />
                </span>
                <span className="lx-add-card-label">{card.label}</span>
              </button>
            ))}
          </div>
        ) : null}
        <OptionList
          entries={[
            {
              id: 'context',
              lead: (
                <span className="lx-add-glyph" aria-hidden="true">
                  <Icon name="at" size={16} />
                </span>
              ),
              label: 'Add Context…',
              detail: (
                <span className="lx-add-trail">
                  <span className="lx-add-key">@</span>
                  <Icon name="chevron-right" size={14} />
                </span>
              ),
            },
            {
              id: 'command',
              lead: (
                <span className="lx-add-glyph" aria-hidden="true">
                  <Icon name="slash" size={16} />
                </span>
              ),
              label: 'Use a Command',
              detail: (
                <span className="lx-add-trail">
                  <span className="lx-add-key">/</span>
                  <Icon name="chevron-right" size={14} />
                </span>
              ),
            },
          ]}
          active={-1}
          setActive={() => undefined}
          pick={(index) => {
            close()
            if (index === 0) onContext()
            else onCommand()
          }}
          role="menu"
          label="Add to the message"
          idPrefix={prefix}
          empty=""
        />
      </div>
    </Drawer>
  )
}
