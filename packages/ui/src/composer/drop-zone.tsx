/**
 * A screen as a drop target for its composer: while a drag it can use is over any of it (the
 * transcript or the composer), a layer says so without moving anything (`drop-overlay.tsx`); a drop
 * attaches what it carries through the composer's handle (`drop-data.ts` reads it, each item once,
 * the chips already there kept). A drag of system files is taken before the editor's frame sees it
 * (`keep`), so it drops without Shift; the editor hands a drag from its own views to a webview only
 * while Shift is held, so the first drag that arrives with nothing usable shows a quiet hint about
 * it, until the person dismisses it (remembered). System files that are not images go to the host
 * as bytes and come back as file chips (`attach.file`). Where the host knows the dropped files'
 * real places (a computer's app, `drag/computer.ts`), each is attached by its path instead of its
 * bytes.
 */
import type { DraftPart } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import type { DragEvent } from 'react'
import { useRef, useState } from 'react'

import { useCan, useDropHint } from '../abilities.tsx'
import { usePageFlag } from '../flags.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import type { ComposerHandle, Slot } from './composer-handle.tsx'
import { ComposerSlot } from './composer-handle.tsx'
import type { Landing } from './drop-overlay.tsx'
import { DropOverlay } from './drop-overlay.tsx'
import { readDrop, usableDrag } from './drop-data.ts'
import { readBase64, readImages } from './read-input.ts'
import { computerFiles, MAX_DROP_BYTES } from '../drag/computer.ts'
import type { ComputerPlace } from '../drag/computer.ts'

/** A file or folder the computer's app placed, attached by its path as picking it with @ does. */
const placeRef = (place: ComputerPlace): DraftPart => ({
  kind: 'ref',
  ref: place.folder
    ? { kind: 'folder', path: place.path }
    : { kind: 'file', path: place.path, lines: null },
})

/** The page flag that remembers the Shift hint was seen and dismissed. */
const HINT_SEEN = 'drop.shift-hint-seen'

const NOTES = ['hint', 'large', 'files'] as const
type Note = (typeof NOTES)[number]

/** A note's words; the hint's are the host's own (`dropHint`). */
const NOTE_WORDS: { readonly [N in Exclude<Note, 'hint'>]: string } = {
  large: 'Files over 25 MB are not attached',
  files: 'Only images and paths can be added here',
}

export interface DropZoneProps {
  readonly slot: Slot
  readonly className: string
  readonly children: ReactNode
}

const types = (event: DragEvent): string[] => [...event.dataTransfer.types]

/**
 * Takes a drag the page can use for itself. The editor's frame around a webview listens on its
 * window: a drag of files it sees there, not taken, makes it stop the page's pointer events and
 * the drop never comes. Stopping the event here keeps it from that listener, so files from the
 * system drop without Shift; a drag from the editor's own views still needs Shift, which the
 * editor checks before the page sees anything.
 */
function keep(event: DragEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

/** What taking the browser's files reports to the drop: what to attach, where it landed, a note. */
interface Taking {
  readonly attach: (parts: readonly DraftPart[]) => void
  readonly setLanding: (at: Landing) => void
  readonly setNote: (note: Note | null) => void
}

/** The browser's files, which bring no path: images as images, the rest's bytes to the host. */
function useTakeBytes({ attach, setLanding, setNote }: Taking) {
  const host = useHost()
  const keepsFiles = useCan('attach.file')
  return (files: readonly File[], read: ReturnType<typeof readDrop>, at: Landing) => {
    const images = read.images.flatMap((index) => files[index] ?? [])
    if (images.length > 0) void readImages(images).then(attach)
    const others = read.others.flatMap((index) => files[index] ?? [])
    if (!keepsFiles) {
      setNote(others.length > 0 ? 'files' : null)
      return
    }
    const fit = others.filter((file) => file.size <= MAX_DROP_BYTES)
    for (const file of fit) {
      void readBase64(file).then((bytes) =>
        host.post({ type: 'attach.file', name: file.name, data: bytes }),
      )
    }
    if (fit.length > 0 && read.parts.length === 0 && images.length === 0) setLanding(at)
    setNote(fit.length < others.length ? 'large' : null)
  }
}

function useDrop(slot: DropZoneProps['slot']) {
  const hintSeen = usePageFlag(HINT_SEEN)
  const hint = useDropHint()
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const [landing, setLanding] = useState<Landing | null>(null)
  const drops = useRef(0)
  const attach = (parts: Parameters<ComposerHandle['attach']>[0]) => {
    if (parts.length > 0) slot.current?.attach(parts)
  }
  const takeBytes = useTakeBytes({ attach, setLanding, setNote })
  return {
    over,
    landing,
    hint,
    landed: () => setLanding(null),
    note,
    dismiss: () => {
      if (note === 'hint') hintSeen.set(true)
      setNote(null)
    },
    props: {
      onDragEnter: (event: DragEvent) => {
        depth.current += 1
        if (!usableDrag(types(event))) {
          if (hint && hintSeen.known && !hintSeen.on) setNote('hint')
          return
        }
        keep(event)
        setOver(true)
      },
      onDragOver: (event: DragEvent) => {
        if (!usableDrag(types(event))) return
        keep(event)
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
        const box = event.currentTarget.getBoundingClientRect()
        drops.current += 1
        const at = { x: event.clientX - box.left, y: event.clientY - box.top, id: drops.current }
        const data = event.dataTransfer
        const files = [...data.files]
        const read = readDrop({ types: [...data.types], getData: (t) => data.getData(t), files })
        if (read.parts.length > 0 || read.images.length > 0) setLanding(at)
        attach(read.parts)
        const placing = computerFiles()
        if (placing !== null && (files.length > 0 || data.types.includes('Files'))) {
          // A computer's app knows where the dropped files are: each is attached by its path.
          void placing.dropped(files.map((file) => file.name)).then(
            (places) => {
              if (places.length === 0) return takeBytes(files, read, at)
              attach(places.map(placeRef))
              setLanding(at)
              setNote(null)
            },
            () => takeBytes(files, read, at),
          )
          return
        }
        takeBytes(files, read, at)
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
        <DropOverlay over={drop.over} landing={drop.landing} landed={drop.landed} />
        {drop.note ? (
          <p className="lx-drop-note" role="status">
            <span>{drop.note === 'hint' ? drop.hint : NOTE_WORDS[drop.note]}</span>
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
