/**
 * What a tool call shows when opened: its results by kind (a file's text or a fenced block as
 * highlighted code with its line numbers, other text as Markdown, a diff, a terminal),
 * the places it touched (each opens in the editor), a subagent's own calls, and, when it sent
 * nothing else, its raw input and output. A running call that can be stopped offers Stop.
 */
import type {
  ToolBody as Body,
  ToolItem,
  ToolKind,
  ToolLocation,
  ToolStatus,
} from '@localix-code/contracts'
import type { FC, ReactNode } from 'react'
import { memo, useCallback, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { noLayer, useEscape, useFirstFocus } from '../../controls/dialog-hooks.ts'
import { useSlots } from '../../slots.tsx'
import { Fold } from '../../controls/fold.tsx'
import { Icon } from '../../icons/icon.tsx'
import { toolCode } from '../../lib/code-text.ts'
import { toolSubject } from '../../lib/tool-face.ts'
import { toolPlaces } from '../../lib/tool-input.ts'
import { Markdown } from '../items/markdown.tsx'
import { FileAnchor } from '../links/file-anchor.tsx'
import { LinkedText } from '../links/path-link.tsx'
import { useSessionScope } from '../session-context.tsx'
import { CodeView } from './code-view.tsx'
import { DiffView } from './diff-view.tsx'
import { TerminalView } from './terminal-view.tsx'

/** The statuses in which a call is still at work and can be stopped. */
const AT_WORK: { readonly [S in ToolStatus]: boolean } = {
  pending: true,
  running: true,
  paused: true,
  completed: false,
  failed: false,
  cancelled: false,
}

/** The kinds whose text is a file's: code even without a fence. */
const READS: { readonly [K in ToolKind]: boolean } = {
  read: true,
  edit: false,
  delete: false,
  move: false,
  search: false,
  execute: false,
  think: false,
  fetch: false,
  switch_mode: false,
  other: false,
}

interface BodyProps<B extends Body> {
  readonly body: B
  readonly tool: ToolItem
  /** The body's place among the call's, for its key. */
  readonly index: number
}

/** Text: code when it is a file's or one fenced block, else the agent's Markdown. */
function TextBody({ body, tool, index }: BodyProps<Extract<Body, { kind: 'text' }>>) {
  const place = toolPlaces(tool)[0]
  const read = READS[tool.tool]
  const code = toolCode(body.markdown, {
    path: place?.path ?? (read ? toolSubject(tool, null) : null),
    line: place?.line ?? null,
    read,
  })
  if (code) return <CodeView code={code} id={`${tool.id}:${index}`} />
  return <Markdown className="lx-tool-text" text={body.markdown} />
}

function ShotLightbox({ src, close }: { readonly src: string; readonly close: () => void }) {
  const useLayer = useSlots().useLayer ?? noLayer
  const card = useRef<HTMLDivElement>(null)
  const shut = useRef<HTMLButtonElement>(null)
  useLayer(true, close)
  useEscape(close)
  useFirstFocus(card, shut)
  return createPortal(
    <div
      ref={card}
      className="lx-tool-shot-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
    >
      <div className="lx-tool-shot-backdrop" aria-hidden="true" onClick={close} />
      <div className="lx-tool-shot-stage">
        <img className="lx-tool-shot-full" src={src} alt="Screenshot" />
        <button
          ref={shut}
          type="button"
          className="lx-tool-shot-close"
          aria-label="Close screenshot"
          onClick={close}
        >
          <Icon name="cross" size={14} />
          <span>Close</span>
        </button>
      </div>
    </div>,
    document.body,
  )
}

/** A screenshot returned by a tool call: inline preview with click-to-expand lightbox view. */
function ImageBody({ body }: BodyProps<Extract<Body, { kind: 'image' }>>) {
  const [expanded, setExpanded] = useState(false)
  const close = useCallback(() => setExpanded(false), [])
  const src = `data:${body.mime};base64,${body.data}`
  return (
    <div className="lx-tool-shot">
      <button
        type="button"
        className="lx-tool-shot-trigger"
        aria-expanded={expanded}
        aria-label="Expand screenshot"
        onClick={() => setExpanded(true)}
      >
        <img className="lx-tool-shot-img" src={src} alt="Screenshot" />
      </button>
      {expanded && typeof document !== 'undefined' ? (
        <ShotLightbox src={src} close={close} />
      ) : null}
    </div>
  )
}

type BodyViews = { readonly [K in Body['kind']]: FC<BodyProps<Extract<Body, { kind: K }>>> }

const BODIES: BodyViews = {
  text: TextBody,
  diff: ({ body, tool }) => (
    <DiffView files={body.files} tool={tool.id} done={!AT_WORK[tool.status]} />
  ),
  terminal: ({ body }) => <TerminalView body={body} />,
  image: ImageBody,
}

function BodyView(props: BodyProps<Body>) {
  const View = BODIES[props.body.kind] as FC<BodyProps<Body>>
  return <View {...props} />
}

function Places({ places }: { readonly places: readonly ToolLocation[] }) {
  return (
    <ul className="lx-tool-places" aria-label="Places">
      {places.map((place) => (
        <li key={`${place.path}:${place.line ?? ''}`}>
          <FileAnchor
            target={{
              path: place.path,
              lines: place.line ? { start: place.line, end: place.line } : null,
              folder: false,
            }}
          />
        </li>
      ))}
    </ul>
  )
}

function Raw({ label, text }: { readonly label: string; readonly text: string | null }) {
  if (!text) return null
  return (
    <section className="lx-tool-raw" aria-label={label}>
      <span className="lx-tool-raw-label">{label}</span>
      <pre>
        <LinkedText text={text} />
      </pre>
    </section>
  )
}

/** Places worth listing: a diff or a terminal already names its own. */
function placesToList(tool: ToolItem): readonly ToolLocation[] {
  return tool.body.some((body) => 'files' in body) ? [] : toolPlaces(tool)
}

export const ToolBody = memo(function ToolBody(props: {
  readonly tool: ToolItem
  readonly nested?: readonly ToolItem[]
  readonly renderNested?: (tools: readonly ToolItem[]) => ReactNode
}) {
  const { tool, nested = [], renderNested } = props
  const scope = useSessionScope()
  const places = placesToList(tool)
  const plain = tool.body.length === 0
  return (
    <div className="lx-tool-body">
      {tool.body.map((body, index) => (
        // A call's results keep their order: the position is their identity.
        // oxlint-disable-next-line react/no-array-index-key
        <BodyView key={index} body={body} tool={tool} index={index} />
      ))}
      {places.length > 0 ? <Places places={places} /> : null}
      {nested.length > 0 && renderNested ? renderNested(nested) : null}
      {plain ? <Raw label="Output" text={tool.output} /> : null}
      {tool.input ? (
        <Fold className="lx-tool-details" summary={<span>Input</span>}>
          <Raw label="Input" text={tool.input} />
        </Fold>
      ) : null}
      {tool.cancellable && AT_WORK[tool.status] ? (
        <button
          type="button"
          className="lx-ghost-button"
          onClick={() => scope.post({ type: 'tool.cancel', session: scope.id, tool: tool.id })}
        >
          <Icon name="stop" size={12} />
          Stop this call
        </button>
      ) : null}
    </div>
  )
})
