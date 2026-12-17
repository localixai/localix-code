/**
 * Markdown as the chat draws it: flowdown, streaming with its caret and an even pace while a
 * reply arrives, fenced code highlighted, raw HTML dropped (a page under a strict policy loads
 * nothing more), and flowdown's colours taken from the ui's tokens (`styles/markdown.css`).
 *
 * Inside a session, a settled text also works with the editor (`markdown-parts.tsx`): paths become
 * file links and code blocks get their actions. While a reply streams it is flowdown's own, so its
 * growing code block keeps its fast path; the links arrive with the last word, never one by one.
 */
import { highlight } from '@localix-ai/flowdown/highlight'
import { defaultUrlTransform, Markdown as Flowdown } from '@localix-ai/flowdown/react'
import { memo } from 'react'

import { useMaybeSessionScope } from '../session-context.tsx'
import { LINKED_COMPONENTS, urlTransform } from './markdown-parts.tsx'

export interface MarkdownProps {
  readonly text: string
  readonly streaming?: boolean
  readonly className?: string
}

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  className,
}: MarkdownProps) {
  const linked = useMaybeSessionScope() !== null && !streaming
  return (
    <Flowdown
      className={className ? `lx-markdown ${className}` : 'lx-markdown'}
      streaming={streaming}
      smooth={streaming}
      html={false}
      highlight={highlight}
      urlTransform={linked ? urlTransform : defaultUrlTransform}
      {...(linked ? { components: LINKED_COMPONENTS } : {})}
    >
      {text}
    </Flowdown>
  )
})
