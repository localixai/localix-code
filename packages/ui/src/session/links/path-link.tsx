/**
 * A path written in the transcript, made a link once the host says it is a file here. Until the
 * answer comes, and when the text is no file, it draws exactly as written, so a reply never
 * flickers: the link replaces the text only when there is somewhere to go. Paths are resolved
 * against the session's folder. `LinkedText` does the same for every bare path and note's link in a
 * run of prose.
 */
import type { LinkHit } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { useHost } from '../../host.tsx'
import { proseSpans, splitLines } from '../../lib/linkify.ts'
import { useMaybeSessionScope } from '../session-context.tsx'
import { FileAnchor } from './file-anchor.tsx'

const HOME_DIR = /^(\/(?:Users|home)\/[^/]+)/
const EXT_RE = /\.[a-zA-Z]\w{0,11}$/
const EXTERNAL_ROOT = /^\/(?:Users|home|tmp|etc|var|opt|private)\/\S+/

const resolveExternal = (raw: string, base: string | null): string | null => {
  if (raw.length < 3 || raw.startsWith('//') || raw.endsWith('/')) return null
  if (raw.startsWith('/')) return raw
  if (!raw.startsWith('~/') || base === null) return null
  const home = HOME_DIR.exec(base)?.[1]
  return home ? `${home}/${raw.slice(2)}` : null
}

/** Resolves an explicit absolute or `~/...` file path outside `base` without background directory
 *  probing (avoids macOS folder permission prompts while keeping external files clickable). */
export function externalFileTarget(
  text: string,
  base: string | null,
): { readonly path: string; readonly lines: LinkHit['lines']; readonly folder: false } | null {
  const { path: raw, lines } = splitLines(text.trim())
  const resolved = resolveExternal(raw, base)
  if (resolved === null) return null
  if (base !== null && resolved.startsWith(`${base.replace(/\/+$/, '')}/`)) return null
  if (!EXT_RE.test(resolved) && lines === null && !EXTERNAL_ROOT.test(resolved)) return null
  return { path: resolved, lines, folder: false }
}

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
  const base = useMaybeSessionScope()?.cwd ?? null
  const hit = useLinkHit(text)
  const target =
    hit && hit.path !== null
      ? { path: hit.path, lines: hit.lines, folder: hit.folder }
      : externalFileTarget(text, base)
  if (target === null) return children
  return label === undefined ? (
    <>
      <FileAnchor target={target} code={code} />
      <span className="lx-file-link-end" />
    </>
  ) : (
    <FileAnchor target={target} label={label} code={code} />
  )
}

/** Prose with each bare path and note's link in it a `PathLink`; text with none comes back as it was. */
export function LinkedText({ text }: { readonly text: string }): ReactNode {
  const spans = useMemo(() => proseSpans(text), [text])
  if (spans.length === 0) return text
  const parts: ReactNode[] = []
  let at = 0
  for (const span of spans) {
    if (span.start > at) parts.push(text.slice(at, span.start))
    parts.push(
      <PathLink key={span.start} text={span.text} label={span.label}>
        {text.slice(span.start, span.end)}
      </PathLink>,
    )
    at = span.end
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}
