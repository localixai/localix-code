/**
 * A part of a sent message as a chip, with the composer's look: a file, folder or snippet (its
 * glyph, name and lines; the full path on hover; a click opens files and snippets in the editor
 * and shows a folder in the explorer) or an image as a thumbnail, opened in the editor's preview.
 * Text parts are the message itself and draw no chip; gathered context is the message's own
 * (`session/items/user-message.tsx`), which unfolds the text that was sent.
 */
import type { Intent, PromptPart } from '@localix-code/contracts'
import type { FC, ReactNode } from 'react'

import { lineSuffix } from '../lib/linkify.ts'
import { basename } from '../lib/paths.ts'
import { fileContext } from '../lib/vscode-context.ts'
import type { Glyph } from './ref-face.ts'
import { fileGlyph } from './ref-face.ts'
import { ImagePreview, useImageChip } from './ref-chip.tsx'
import { RefGlyph } from './ref-glyph.tsx'

type ChipPart = Exclude<PromptPart, { kind: 'context' }>

interface PartChipProps {
  readonly part: ChipPart
  readonly post: (intent: Intent) => void
}

type ChipViews = {
  readonly [K in ChipPart['kind']]: FC<
    PartChipProps & { readonly part: Extract<ChipPart, { kind: K }> }
  >
}

interface FaceProps {
  readonly glyph: Glyph
  readonly label: string
  readonly suffix: string
  readonly title: string
  readonly open: () => void
  /** The file or folder, for the editor's icon of it. */
  readonly path?: string
  /** What the editor's context menu is about (`data-vscode-context`), for files and folders. */
  readonly context?: string
}

function Face({ glyph, label, suffix, title, open, path, context }: FaceProps): ReactNode {
  return (
    <span className="lx-chip" data-vscode-context={context}>
      <button type="button" className="lx-chip-main" title={title} onClick={open}>
        <RefGlyph glyph={glyph} size={13} path={path ?? null} />
        <span className="lx-chip-name">
          {label}
          {suffix ? <span className="lx-chip-range">{suffix}</span> : null}
        </span>
      </button>
    </span>
  )
}

const CHIPS: ChipViews = {
  text: () => null,
  file: ({ part, post }) => (
    <Face
      glyph={fileGlyph(part.path)}
      path={part.path}
      context={fileContext(part.path, part.lines, false)}
      label={basename(part.path)}
      suffix={lineSuffix(part.lines)}
      title={part.path + lineSuffix(part.lines)}
      open={() => post({ type: 'file.open', path: part.path, lines: part.lines, side: false })}
    />
  ),
  folder: ({ part, post }) => (
    <Face
      glyph="folder"
      path={part.path}
      context={fileContext(part.path, null, true)}
      label={basename(part.path)}
      suffix=""
      title={part.path}
      open={() => post({ type: 'file.reveal', path: part.path })}
    />
  ),
  snippet: ({ part, post }) => (
    <Face
      glyph="selection"
      context={fileContext(part.path, part.lines, false)}
      label={part.label}
      suffix=""
      title={part.path + lineSuffix(part.lines)}
      open={() => post({ type: 'file.open', path: part.path, lines: part.lines, side: false })}
    />
  ),
  image: function ImageChip({ part, post }) {
    const name = part.name ?? 'Image'
    const { src, large, press } = useImageChip(part, name, post)
    return (
      <span className="lx-chip lx-chip-image">
        <button type="button" className="lx-chip-main" title={`Open ${name}`} onClick={press}>
          <img ref={large.small} className="lx-chip-thumb" src={src} alt="" />
          <span className="lx-chip-name">{name}</span>
        </button>
        <ImagePreview mime={part.mime} data={part.data} />
        {large.view}
      </span>
    )
  },
}

export function PartChip(props: PartChipProps) {
  const Chip = CHIPS[props.part.kind] as FC<PartChipProps>
  return <Chip {...props} />
}
