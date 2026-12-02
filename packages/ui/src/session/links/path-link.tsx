/**
 * A path written in the transcript, made a link once the host says it is a file here. Until the
 * answer comes, and when the text is no file, it draws exactly as written, so a reply never
 * flickers: the link replaces the text only when there is somewhere to go. Paths are resolved
 * against the session's folder. `LinkedText` does the same for every bare path in a run of prose.
 */
import type { LinkHit } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { useHost } from '../../host.tsx'
import { bareSpans } from '../../lib/linkify.ts'
import { useMaybeSessionScope } from '../session-context.tsx'
import { FileAnchor } from './file-anchor.tsx'

/** The host's answer for a written path: undefined while asked, a hit with `path` null for none. */
function useLinkHit(text: string): LinkHit | undefined {
  const host = useHost()
  const base = useMaybeSessionScope()?.cwd ?? null
  const read = useCallback(() => host.links.read(base, text), [host, base, text])
  return useSyncExternalStore(host.links.subscribe, read, read)
}

export interface PathLinkProps {
  /** The path as written, line suffix and all. */
  readonly text: string
  /** What draws when it is no link (yet): the text as it was written. */
  readonly children: ReactNode
  /** A Markdown link's own words, kept as the link's label. */
  readonly label?: ReactNode
  readonly code?: boolean
}

export function PathLink({ text, children, label, code = false }: PathLinkProps) {
  const hit = useLinkHit(text)
  if (!hit || hit.path === null) return children
  const target = { path: hit.path, lines: hit.lines, folder: hit.folder }
  return label === undefined ? (
    <FileAnchor target={target} code={code} />
  ) : (
    <FileAnchor target={target} label={label} code={code} />
  )
}

/** Prose with each bare path in it a `PathLink`; text with none comes back as it was. */
export function LinkedText({ text }: { readonly text: string }): ReactNode {
  const spans = useMemo(() => bareSpans(text), [text])
  if (spans.length === 0) return text
  const parts: ReactNode[] = []
  let at = 0
  for (const span of spans) {
    if (span.start > at) parts.push(text.slice(at, span.start))
    parts.push(
      <PathLink key={span.start} text={span.text}>
        {span.text}
      </PathLink>,
    )
    at = span.end
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}
