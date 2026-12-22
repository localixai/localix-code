/**
 * Markdown as the chat draws it: flowdown, streaming with its caret and an even pace while a
 * reply arrives, fenced code highlighted, formulas (`$…$`, `$$…$$`) typeset and ```mermaid
 * fences drawn as diagrams (each fetched the first time a reply holds one), raw HTML read through
 * flowdown's allow-list (`<details>`, a table cell's `<br>`; never a script, a style or a frame),
 * what a reply asks the person to work (questions, cards, widgets: `interactive.tsx`), and
 * flowdown's colours taken from the ui's tokens (`styles/markdown.css`).
 *
 * Inside a session, a settled text also works with the editor (`markdown-parts.tsx`): paths become
 * file links and code blocks get their actions. While a reply streams it is flowdown's own, so its
 * growing code block keeps its fast path; the links arrive with the last word, never one by one.
 * A picture is drawn, or its words lead to it, in both (`picture.tsx`).
 */
import { highlight } from '@localix-ai/flowdown/highlight'
import { defaultUrlTransform, Markdown as Flowdown } from '@localix-ai/flowdown/react'
import { memo } from 'react'

import { useMaybeSessionScope } from '../session-context.tsx'
import { INTERACTIVE_COMPONENTS, INTERACTIVE_EXTENSIONS, Interactive } from './interactive.tsx'
import { LINKED_COMPONENTS, urlTransform } from './markdown-parts.tsx'
import { Picture } from './picture.tsx'

/** The math stage, fetched once for every reply the first time one holds a formula. */
const loadMath = () => import('@localix-ai/flowdown/math')

export interface MarkdownProps {
  readonly text: string
  readonly streaming?: boolean
  readonly className?: string
  /** The reply's id, which keeps what the person set in it; a text that is no reply has none. */
  readonly reply?: string
}

const PLAIN = { ...INTERACTIVE_COMPONENTS, img: Picture }
const LINKED = { ...PLAIN, ...LINKED_COMPONENTS }

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  className,
  reply = '',
}: MarkdownProps) {
  const linked = useMaybeSessionScope() !== null && !streaming
  return (
    <Interactive reply={reply}>
      <Flowdown
        className={className ? `lx-markdown ${className}` : 'lx-markdown'}
        streaming={streaming}
        smooth={streaming}
        highlight={highlight}
        math={loadMath}
        mermaid
        extensions={INTERACTIVE_EXTENSIONS}
        urlTransform={linked ? urlTransform : defaultUrlTransform}
        components={linked ? LINKED : PLAIN}
      >
        {text}
      </Flowdown>
    </Interactive>
  )
})
