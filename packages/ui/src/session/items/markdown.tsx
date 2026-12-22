/**
 * Markdown as the chat draws it: flowdown, streaming with its caret and an even pace while a
 * reply arrives, fenced code highlighted, formulas (`$…$`, `$$…$$`) typeset and ```mermaid
 * fences drawn as diagrams (each fetched the first time a reply holds one), raw HTML read through
 * flowdown's allow-list (`<details>`, a table cell's `<br>`; never a script, a style or a frame),
 * and flowdown's colours taken from the ui's tokens (`styles/markdown.css`).
 *
 * What a text asks the person to work (questions, cards, widgets: `interactive.tsx`) is drawn in
 * the agent's reply alone (`reply`), since it answers as the person. Any other text (a tool's
 * result, a thought, a summary, a report, a file) may be anyone's words: it is only to be read.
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
  /** The id of the agent's reply this text is: what it asks is worked, and kept under the id as the
   *  person left it. A text that is no reply has none, and nothing in it can be worked. */
  readonly reply?: string
}

const READ = { img: Picture }
const WORKED = { ...INTERACTIVE_COMPONENTS, ...READ }

/** What each text is drawn with, once each: a new object each render would read every block again. */
const COMPONENTS = {
  read: { plain: READ, linked: { ...READ, ...LINKED_COMPONENTS } },
  worked: { plain: WORKED, linked: { ...WORKED, ...LINKED_COMPONENTS } },
}

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  className,
  reply,
}: MarkdownProps) {
  const linked = useMaybeSessionScope() !== null && !streaming
  const worked = reply !== undefined
  const components = COMPONENTS[worked ? 'worked' : 'read']
  const drawn = (
    <Flowdown
      className={className ? `lx-markdown ${className}` : 'lx-markdown'}
      streaming={streaming}
      smooth={streaming}
      highlight={highlight}
      math={loadMath}
      mermaid
      {...(worked ? { extensions: INTERACTIVE_EXTENSIONS } : {})}
      urlTransform={linked ? urlTransform : defaultUrlTransform}
      components={linked ? components.linked : components.plain}
    >
      {text}
    </Flowdown>
  )
  return worked ? <Interactive reply={reply}>{drawn}</Interactive> : drawn
})
