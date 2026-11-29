/**
 * A chip in the composer: a ref (its glyph, label and dimmed suffix; the full path on hover; a
 * click opens files, selections and symbols in the editor) or an image (a small thumbnail), each
 * with a remove button. The implicit chip is the focused editor offered as context: dimmed while
 * left out, with an eye that takes it in or leaves it out of this prompt.
 */
import type { ContextRef, DraftPart, Intent } from '@localix-acp/contracts'
import type { FC } from 'react'

import { Icon } from '../icons/icon.tsx'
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

function RefBody({
  target,
  post,
}: {
  readonly target: ContextRef
  readonly post: ChipProps['post']
}) {
  const face = refFace(target)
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
  if (!open) {
    return (
      <span className="lx-chip-main" title={face.title}>
        {body}
      </span>
    )
  }
  return (
    <button
      type="button"
      className="lx-chip-main"
      title={face.title}
      onClick={(event) =>
        post({ type: 'file.open', path: open.path, lines: open.lines, side: event.altKey })
      }
    >
      {body}
    </button>
  )
}

type Views = {
  readonly [K in DraftPart['kind']]: FC<
    ChipProps & { readonly part: Extract<DraftPart, { kind: K }> }
  >
}

const VIEWS: Views = {
  text: () => null,
  ref: ({ part, post, remove }) => (
    <span className="lx-chip">
      <RefBody target={part.ref} post={post} />
      <Remove remove={remove} name={refFace(part.ref).label} />
    </span>
  ),
  image: ({ part, remove }) => {
    const name = part.name ?? 'Pasted image'
    return (
      <span className="lx-chip lx-chip-image" title={name}>
        <img className="lx-chip-thumb" src={`data:${part.mime};base64,${part.data}`} alt="" />
        <span className="lx-chip-name">{name}</span>
        <Remove remove={remove} name={name} />
      </span>
    )
  },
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
      <RefBody target={target} post={post} />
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
