/**
 * A part of a sent message as a chip, with the composer's look: a file, folder or snippet (its
 * glyph, name and lines; the full path on hover; a click opens files and snippets in the editor
 * and shows a folder in the explorer), gathered context (problems, a terminal, changes) by its
 * label, opened as the very text that was sent, or an image as a thumbnail, opened in the editor's
 * preview.
 * Text parts are the message itself and draw no chip.
 */
import type { Intent, PromptPart } from '@localix-code/contracts'
import type { FC, ReactNode } from 'react'

import { useCan } from '../abilities.tsx'
import { useEnlarged } from '../controls/picture-view.tsx'
import { basename } from '../lib/paths.ts'
import { useCoarse } from '../lib/screen.ts'
import { fileContext } from '../lib/vscode-context.ts'
import type { Glyph } from './ref-face.ts'
import { fileGlyph, linesSuffix, SOURCE_GLYPHS } from './ref-face.ts'
import { ImagePreview } from './ref-chip.tsx'
import { RefGlyph } from './ref-glyph.tsx'

export interface PartChipProps {
  readonly part: PromptPart
  readonly cwd: string | null
  readonly post: (intent: Intent) => void
}

type ChipViews = {
  readonly [K in PromptPart['kind']]: FC<
    PartChipProps & { readonly part: Extract<PromptPart, { kind: K }> }
  >
}

interface FaceProps {
  readonly glyph: Glyph
  readonly label: string
  readonly suffix: string
  readonly title: string
  readonly open: (() => void) | null
  /** The file or folder, for the editor's icon of it. */
  readonly path?: string
  /** What the editor's context menu is about (`data-vscode-context`), for files and folders. */
  readonly context?: string
}

function Face({ glyph, label, suffix, title, open, path, context }: FaceProps): ReactNode {
  const body = (
    <>
      <RefGlyph glyph={glyph} size={13} path={path ?? null} />
      <span className="lx-chip-name">
        {label}
        {suffix ? <span className="lx-chip-range">{suffix}</span> : null}
      </span>
    </>
  )
  return (
    <span className="lx-chip" data-vscode-context={context}>
      {open ? (
        <button type="button" className="lx-chip-main" title={title} onClick={open}>
          {body}
        </button>
      ) : (
        <span className="lx-chip-main" title={title}>
          {body}
        </span>
      )}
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
      suffix={linesSuffix(part.lines)}
      title={part.path + linesSuffix(part.lines)}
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
      title={part.path + linesSuffix(part.lines)}
      open={() => post({ type: 'file.open', path: part.path, lines: part.lines, side: false })}
    />
  ),
  context: function ContextChip({ part, post }) {
    const show = useCan('text.show')
    return (
      <Face
        glyph={SOURCE_GLYPHS[part.source]}
        label={part.label}
        suffix=""
        title={show ? `Show what was sent: ${part.label}` : part.label}
        open={show ? () => post({ type: 'text.show', title: part.label, text: part.text }) : null}
      />
    )
  },
  image: function ImageChip({ part, post }) {
    const opens = useCan('image.open')
    const byHand = useCoarse()
    const name = part.name ?? 'Image'
    const src = `data:${part.mime};base64,${part.data}`
    const large = useEnlarged(src, name)
    return (
      <span className="lx-chip lx-chip-image">
        <button
          type="button"
          className="lx-chip-main"
          title={`Open ${name}`}
          onClick={
            opens && !byHand
              ? () =>
                  post({ type: 'image.open', mime: part.mime, data: part.data, name: part.name })
              : large.open
          }
        >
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
