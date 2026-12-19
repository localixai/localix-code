/**
 * A chip in the composer: a ref (its glyph, label and dimmed suffix; the full path on hover; a
 * click opens files, selections and symbols in the editor, another chat here, and anything else
 * where the editor keeps it: Problems, a terminal, Source Control, GitHub) or an image (opened in
 * the editor's preview on a click) (a small thumbnail), each
 * with a remove button. The implicit chip is the focused editor offered as context: dimmed while
 * left out, with an eye that takes it in or leaves it out of this prompt.
 */
import type { ContextRef, DraftPart, Intent } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import type { FC, KeyboardEvent } from 'react'

import { useCan } from '../abilities.tsx'
import { Icon } from '../icons/icon.tsx'
import { fileContext } from '../lib/vscode-context.ts'
import type { RefFace } from './ref-face.ts'
import { refFace } from './ref-face.ts'
import { RefGlyph } from './ref-glyph.tsx'

interface ChipProps {
  readonly part: DraftPart
  readonly post: (intent: Intent) => void
  readonly remove: () => void
}

function Remove({ remove, name }: { readonly remove: () => void; readonly name: string }) {
  return (
    <button
      type="button"
      className="lx-chip-remove"
      aria-label={`Remove ${name}`}
      title="Remove"
      tabIndex={-1}
      onClick={remove}
    >
      <Icon name="cross" size={10} />
    </button>
  )
}

/** Backspace or Delete on a focused chip takes it out of the message, as in the editor's chat. */
function removeKey(event: KeyboardEvent, remove: () => void): void {
  if (event.key !== 'Backspace' && event.key !== 'Delete') return
  event.preventDefault()
  const chip = event.currentTarget.closest('.lx-chip')
  const next = chip?.nextElementSibling?.querySelector<HTMLElement>('.lx-chip-main')
  remove()
  // The next chip takes the focus, else the field the chips belong to.
  if (next) next.focus()
  else document.querySelector<HTMLElement>('.lx-composer-input')?.focus()
}

/** What the editor's menu needs of a chip that names a file or a folder. */
function contextOf(target: ContextRef, face: RefFace): string | undefined {
  if (face.open) return fileContext(face.open.path, face.open.lines, false, true)
  // A folder opens nothing in the editor but has a path its menu reveals.
  if (face.glyph === 'folder' && 'path' in target && typeof target.path === 'string') {
    return fileContext(target.path, null, true, true)
  }
  return undefined
}

function RefBody({
  target,
  face,
  post,
  remove,
}: {
  readonly target: ContextRef
  readonly face: RefFace
  readonly post: ChipProps['post']
  readonly remove?: () => void
}) {
  const open = face.open
  const body = (
    <>
      <RefGlyph glyph={face.glyph} size={13} path={'path' in target ? target.path : null} />
      <span className="lx-chip-name">
        {face.label}
        {face.suffix ? <span className="lx-chip-range">{face.suffix}</span> : null}
      </span>
    </>
  )
  return (
    <button
      type="button"
      className="lx-chip-main"
      title={face.title}
      onClick={(event) => post(showIntent(target, open, event.altKey))}
      onKeyDown={remove ? (event) => removeKey(event, remove) : undefined}
    >
      {body}
    </button>
  )
}

/**
 * What a click on a chip asks: a file at its lines (beside the editor with Alt), another chat
 * opened here, anything else shown where the editor keeps it (`ref.show`).
 */
function showIntent(target: ContextRef, open: RefFace['open'], side: boolean): Intent {
  if (open) return { type: 'file.open', path: open.path, lines: open.lines, side }
  const chat = 'session' in target ? sessionId(target.session) : null
  if (chat) return { type: 'route', route: { kind: 'session', session: chat } }
  return { type: 'ref.show', ref: target }
}

type Views = {
  readonly [K in DraftPart['kind']]: FC<
    ChipProps & { readonly part: Extract<DraftPart, { kind: K }> }
  >
}

const VIEWS: Views = {
  text: () => null,
  ref: ({ part, post, remove }) => {
    const face = refFace(part.ref)
    return (
      <span className="lx-chip" data-vscode-context={contextOf(part.ref, face)}>
        <RefBody target={part.ref} face={face} post={post} remove={remove} />
        <Remove remove={remove} name={face.label} />
      </span>
    )
  },
  image: function ImageChip({ part, post, remove }) {
    const opens = useCan('image.open')
    const name = part.name ?? 'Pasted image'
    // A button either way: it is where the keyboard removes the chip.
    return (
      <span className="lx-chip lx-chip-image">
        <button
          type="button"
          className="lx-chip-main"
          title={opens ? `Open ${name}` : name}
          onClick={
            opens
              ? () =>
                  post({ type: 'image.open', mime: part.mime, data: part.data, name: part.name })
              : undefined
          }
          onKeyDown={(event) => removeKey(event, remove)}
        >
          <img className="lx-chip-thumb" src={`data:${part.mime};base64,${part.data}`} alt="" />
          <span className="lx-chip-name">{name}</span>
        </button>
        <ImagePreview mime={part.mime} data={part.data} />
        <Remove remove={remove} name={name} />
      </span>
    )
  },
}

/** A larger look at an attached image while the chip is pointed at or focused. */
export function ImagePreview({ mime, data }: { readonly mime: string; readonly data: string }) {
  return (
    <span className="lx-chip-preview" aria-hidden="true">
      <img src={`data:${mime};base64,${data}`} alt="" />
    </span>
  )
}

export function RefChip(props: ChipProps) {
  const View = VIEWS[props.part.kind] as FC<ChipProps>
  return <View {...props} />
}

export interface ImplicitChipProps {
  readonly target: ContextRef
  readonly included: boolean
  readonly toggle: () => void
  readonly post: (intent: Intent) => void
}

export function ImplicitChip({ target, included, toggle, post }: ImplicitChipProps) {
  const face = refFace(target)
  const verb = included ? 'Leave out' : 'Include'
  return (
    <span className="lx-chip lx-chip-implicit" data-off={included ? undefined : ''}>
      <RefBody target={target} face={face} post={post} />
      <button
        type="button"
        className="lx-chip-remove"
        aria-label={`${verb} ${face.label}`}
        aria-pressed={included}
        title={included ? 'Sent with this prompt. Click to leave it out' : 'Click to include'}
        tabIndex={-1}
        onClick={toggle}
      >
        <Icon name={included ? 'eye' : 'eye-off'} size={12} />
      </button>
    </span>
  )
}
