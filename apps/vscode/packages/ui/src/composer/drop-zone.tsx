/**
 * A screen as a drop target for its composer: while a drag it can use is over any of it (the
 * transcript or the composer), an outlined overlay says so without moving anything; a drop
 * attaches what it carries through the composer's handle (`drop-data.ts` reads it, each item
 * once, the chips already there kept). The editor hands a drag to a webview only while Shift is
 * held, so the first drag that arrives with nothing usable shows a quiet hint about it, until the
 * person dismisses it (remembered); system files that are not images say how to attach them.
 */
import type { ReactNode } from 'react'
import type { DragEvent } from 'react'
import { useRef, useState } from 'react'

import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import type { ComposerHandle, Slot } from './composer-handle.tsx'
import { ComposerSlot } from './composer-handle.tsx'
import { readDrop, usableDrag } from './drop-data.ts'
import { readImages } from './read-input.ts'

/** The page flag that remembers the Shift hint was seen and dismissed. */
const HINT_SEEN = 'dropShiftHint'

const NOTES = ['shift', 'unreadable'] as const
type Note = (typeof NOTES)[number]

const NOTE_WORDS: { readonly [N in Note]: string } = {
  shift: 'Hold Shift while dropping files from VS Code',
  unreadable: 'Drop from the Explorer with Shift to attach files',
}

export interface DropZoneProps {
  readonly slot: Slot
  readonly className: string
  readonly children: ReactNode
}

const types = (event: DragEvent): string[] => [...event.dataTransfer.types]

function useDrop(slot: DropZoneProps['slot']) {
  const host = useHost()
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const attach = (parts: Parameters<ComposerHandle['attach']>[0]) => {
    if (parts.length > 0) slot.current?.attach(parts)
  }
  return {
    over,
    note,
    dismiss: () => {
      if (note === 'shift') host.writeFlag(HINT_SEEN, true)
      setNote(null)
    },
    props: {
      onDragEnter: (event: DragEvent) => {
        depth.current += 1
        if (usableDrag(types(event))) setOver(true)
        else if (!host.readFlag(HINT_SEEN)) setNote('shift')
      },
      onDragOver: (event: DragEvent) => {
        if (!usableDrag(types(event))) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      },
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        depth.current = 0
        setOver(false)
        const data = event.dataTransfer
        const files = [...data.files]
        const read = readDrop({ types: [...data.types], getData: (t) => data.getData(t), files })
        attach(read.parts)
        const images = read.images.flatMap((index) => files[index] ?? [])
        if (images.length > 0) void readImages(images).then(attach)
        setNote(read.unreadable > 0 ? 'unreadable' : null)
      },
    },
  }
}

export function DropZone({ slot, className, children }: DropZoneProps) {
  const drop = useDrop(slot)
  return (
    <ComposerSlot slot={slot}>
      <div
        className={`${className} lx-drop-zone`}
        data-drag={drop.over ? '' : undefined}
        {...drop.props}
      >
        {children}
        {drop.over ? (
          <div className="lx-drop-overlay" aria-hidden="true">
            <span>Drop to add to the message</span>
          </div>
        ) : null}
        {drop.note ? (
          <p className="lx-drop-note" role="status">
            <span>{NOTE_WORDS[drop.note]}</span>
            <button
              type="button"
              className="lx-drop-note-close"
              aria-label="Dismiss"
              onClick={drop.dismiss}
            >
              <Icon name="cross" size={12} />
            </button>
          </p>
        ) : null}
      </div>
    </ComposerSlot>
  )
}
