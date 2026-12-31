/**
 * What a tool call shows when opened: what it was asked where its line does not say (`CallFields`),
 * its results by kind (a file's text or a fenced block as highlighted code with its line numbers,
 * other text as Markdown, a diff, a terminal), the other places it touched (each opens in the
 * editor), a subagent's own calls, and, when it sent nothing else, its output as it came. Long ones
 * keep to a few lines until asked for whole (`clip.tsx`); what can be done with it stands in the
 * call's line (`tool-acts.tsx`).
 */
import type {
  ToolBody as Body,
  ToolItem,
  ToolKind,
  ToolLocation,
  ToolRest,
} from '@localix-code/contracts'
import type { FC, ReactNode } from 'react'
import { memo, useEffect, useRef } from 'react'

import { useEnlarged } from '../../controls/picture-view.tsx'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { appSaid, isAppTool } from '../../lib/app-face.ts'
import { toolCode } from '../../lib/code-text.ts'
import { atWork, toolSubject } from '../../lib/tool-face.ts'
import { toolFilePath, toolPlaces } from '../../lib/tool-input.ts'
import { Markdown } from '../items/markdown.tsx'
import { FileAnchor } from '../links/file-anchor.tsx'
import { LinkedText } from '../links/path-link.tsx'
import { useSessionScope } from '../session-context.tsx'
import { CallFields } from './call-fields.tsx'
import { Clip, ClipPart } from './clip.tsx'
import { CodeView } from './code-view.tsx'
import { DiffView } from './diff-view.tsx'
import { TerminalView } from './terminal-view.tsx'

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

/** Text: code when it is a file's or one fenced block, what a program in the person's apps came to as it is written, else the agent's
 *  Markdown. */
function TextBody({ body, tool, index }: BodyProps<Extract<Body, { kind: 'text' }>>) {
  const place = toolPlaces(tool)[0]
  const read = READS[tool.tool]
  const code = toolCode(body.markdown, {
    path: place?.path ?? (read ? toolSubject(tool, null) : null),
    line: place?.line ?? null,
    read,
  })
  if (code) return <CodeView code={code} id={`${tool.id}:${index}`} />
  return (
    <Clip id={`${tool.id}:${index}`}>
      <ClipPart name="text" lines={12}>
        {isAppTool(tool.title.trim()) ? (
          <pre className="lx-call-output">{appSaid(body.markdown)}</pre>
        ) : (
          <Markdown className="lx-tool-text" text={body.markdown} />
        )}
      </ClipPart>
    </Clip>
  )
}

/** A picture a tool gave: small in the row, large at a press (`controls/picture-view.tsx`). */
function ImageBody({ body }: BodyProps<Extract<Body, { kind: 'image' }>>) {
  const src = `data:${body.mime};base64,${body.data}`
  const { small, shown, open, view } = useEnlarged(src, 'Screenshot')
  // A picture still with the daemon: the line under the call says so (`Rest`).
  if (body.data === '') return null
  return (
    <div className="lx-tool-shot">
      <button
        type="button"
        className="lx-tool-shot-trigger"
        aria-expanded={shown}
        aria-label="Expand screenshot"
        onClick={open}
      >
        <img ref={small} className="lx-tool-shot-img" src={src} alt="Screenshot" />
      </button>
      {view}
    </div>
  )
}

type BodyViews = { readonly [K in Body['kind']]: FC<BodyProps<Extract<Body, { kind: K }>>> }

const BODIES: BodyViews = {
  text: TextBody,
  diff: ({ body, tool }) => (
    <DiffView files={body.files} tool={tool.id} done={!atWork(tool)} undone={tool.undone} />
  ),
  terminal: ({ body, tool, index }) => <TerminalView body={body} id={`${tool.id}:${index}`} />,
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

/** What a call gave back in no form of its own, as it came. */
function Output({ tool }: { readonly tool: ToolItem }) {
  const text = tool.output?.trimEnd() ?? ''
  if (text === '') return null
  const lines = text.split('\n').length
  return (
    <Clip id={`${tool.id}:output`} label={lines > 1 ? `Show all ${lines} lines` : 'Show all'}>
      <ClipPart name="output" lines={10}>
        <pre className="lx-call-output" aria-label="Output">
          <LinkedText text={text} />
        </pre>
      </ClipPart>
    </Clip>
  )
}

/** Places worth listing: not a diff's or a terminal's, which name their own, nor the one file the
 *  call's line names, nor the folder a search looked in, which is among its fields. */
function placesToList(tool: ToolItem): readonly ToolLocation[] {
  if (tool.body.some((body) => 'files' in body)) return []
  if (tool.tool === 'search') return tool.locations.length > 1 ? tool.locations : []
  const named = toolFilePath(tool)
  return toolPlaces(tool).filter((place) => place.path !== named)
}

/**
 * The rest of a call whose pictures and long output are still with the daemon, read as the call
 * is opened: what is here shows meanwhile, and a line under it says where the rest is.
 */
function Rest({ tool }: { readonly tool: ToolItem }) {
  const scope = useSessionScope()
  const { rest, id } = tool
  const read = useRef(() => undefined as void)
  read.current = () => scope.post({ type: 'tool.whole', session: scope.id, tool: id })
  useEffect(() => {
    if (rest === 'away') read.current()
  }, [rest])
  const lines: { readonly [R in ToolRest]: ReactNode } = {
    here: null,
    away: <ShimmerText>Loading the rest</ShimmerText>,
    loading: <ShimmerText>Loading the rest</ShimmerText>,
    failed: (
      <>
        The rest did not load
        <button type="button" className="lx-ghost-button" onClick={() => read.current()}>
          Try Again
        </button>
      </>
    ),
    gone: 'The rest is no longer kept',
  }
  return lines[rest] ? <div className="lx-tool-rest">{lines[rest]}</div> : null
}

export const ToolBody = memo(function ToolBody(props: {
  readonly tool: ToolItem
  readonly nested?: readonly ToolItem[]
  readonly renderNested?: (tools: readonly ToolItem[]) => ReactNode
}) {
  const { tool, nested = [], renderNested } = props
  const places = placesToList(tool)
  const plain = tool.body.length === 0
  return (
    <div className="lx-tool-body">
      <CallFields tool={tool} />
      {tool.body.map((body, index) => (
        // A call's results keep their order: the position is their identity.
        // oxlint-disable-next-line react/no-array-index-key
        <BodyView key={index} body={body} tool={tool} index={index} />
      ))}
      {places.length > 0 ? <Places places={places} /> : null}
      {nested.length > 0 && renderNested ? renderNested(nested) : null}
      {plain ? <Output tool={tool} /> : null}
      <Rest tool={tool} />
    </div>
  )
})
