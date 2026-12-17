/**
 * The elements the chat draws in flowdown's place, so the answer works with the editor: inline
 * code that is a path, a link to a file and a bare path in a paragraph, a list item or a table
 * cell become file links once the host finds them (`links/path-link.tsx`); a fenced block gets the
 * editor's actions (`code-block.tsx`). Fenced code keeps flowdown's own highlighting. Web links stay
 * web links, and `file:` targets pass the URL filter so they can be opened as files.
 */
import type { MarkdownComponents, UrlTransform } from '@localix-ai/flowdown/react'
import { childrenToText, Code, defaultUrlTransform } from '@localix-ai/flowdown/react'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Children } from 'react'

import { isPathLike, linkTarget, splitLines } from '../../lib/linkify.ts'
import { FileAnchor } from '../links/file-anchor.tsx'
import { LinkedText, PathLink } from '../links/path-link.tsx'
import { CodeBlock } from './code-block.tsx'

interface Drawn {
  readonly node?: { readonly type?: string } | undefined
  readonly children?: ReactNode
}

/** flowdown's node types for code in a fence (not inline code). */
const FENCED: ReadonlySet<string> = new Set(['code'])

function InlineCode({ node, children, ...props }: ComponentPropsWithoutRef<'code'> & Drawn) {
  if (FENCED.has(node?.type ?? '')) return <Code {...props}>{children}</Code>
  const text = childrenToText(children)
  const plain = <code {...props}>{children}</code>
  if (!isPathLike(text)) return plain
  return (
    <PathLink text={text.trim()} code>
      {plain}
    </PathLink>
  )
}

function Link({ node: _node, children, href, ...props }: ComponentPropsWithoutRef<'a'> & Drawn) {
  const target = href ? linkTarget(href) : null
  if (target === null) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    )
  }
  const words = childrenToText(children)
  // `[src/a.ts](src/a.ts)` reads as the file itself; other words stay the link's label.
  const label = words === target || words === '' ? undefined : children
  // Explicit `file://` links work even for files outside the project without folder-listing probes.
  if (href && /^file:/i.test(href.trim())) {
    const parsed = splitLines(target)
    return (
      <FileAnchor
        target={{ path: parsed.path, lines: parsed.lines, folder: false }}
        {...(label === undefined ? {} : { label })}
      />
    )
  }
  return (
    <PathLink text={target} label={label}>
      <span className="lx-unlinked">{children}</span>
    </PathLink>
  )
}

/** A block of prose's own text runs (not those inside code or links), each bare path linked. */
function linkProse(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === 'string' ? <LinkedText text={child} /> : child,
  )
}

type Prose<T extends 'p' | 'li' | 'td' | 'th'> = ComponentPropsWithoutRef<T> & Drawn

const Paragraph = ({ node: _node, children, ...props }: Prose<'p'>) => (
  <p {...props}>{linkProse(children)}</p>
)
const ListItem = ({ node: _node, children, ...props }: Prose<'li'>) => (
  <li {...props}>{linkProse(children)}</li>
)
const Cell = ({ node: _node, children, ...props }: Prose<'td'>) => (
  <td {...props}>{linkProse(children)}</td>
)
const HeadCell = ({ node: _node, children, ...props }: Prose<'th'>) => (
  <th {...props}>{linkProse(children)}</th>
)

export const LINKED_COMPONENTS: MarkdownComponents = {
  code: InlineCode,
  pre: CodeBlock,
  a: Link,
  p: Paragraph,
  li: ListItem,
  td: Cell,
  th: HeadCell,
}

/** The default filter, and `file:` links kept: they open as files, never in the page. */
export const urlTransform: UrlTransform = (url) =>
  /^file:/i.test(url.trim()) ? url : defaultUrlTransform(url)
