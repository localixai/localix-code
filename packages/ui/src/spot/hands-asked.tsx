/**
 * What the agent may not do in an app without the person, said in one line and answered by a press
 * or by Return and Escape: in the place of the window's field, and in the stack while the person is elsewhere.
 */
import { useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { useYesNoKeys } from '../dock/ask-focus.ts'
import { useEdges } from '../lib/use-edges.ts'
import { useVoiceAnswer, yesOrNo } from '../voice/voice-answer.ts'
import type { HandsAsk } from './hands-ask.ts'

export function HandsAsked({ ask }: { readonly ask: HandsAsk }) {
  useVoiceAnswer(yesOrNo(ask.allow, ask.refuse))
  // The agent's own words are the first line, and what is really done all that follows: a text to be typed may have lines of its own.
  const [words = '', ...facts] = ask.words.split('\n')
  const of = facts.join('\n')
  const long = useRef<HTMLSpanElement>(null)
  const edges = useEdges(long, 'y')
  const keys = useYesNoKeys<HTMLDivElement>(ask.allow, ask.refuse)
  return (
    <div {...keys} className="lx-hands-asked" role="alertdialog" aria-label={ask.words}>
      <span className="lx-spot-words">
        {words}
        {of === '' ? null : (
          <span
            ref={long}
            className="lx-hands-of lx-scroll-down"
            data-fade-start={edges.start ? '' : undefined}
            data-fade-end={edges.end ? '' : undefined}
            // The arrow keys go through it where it is long.
            tabIndex={edges.start || edges.end ? 0 : undefined}
          >
            {of}
          </span>
        )}
      </span>
      <Button small hint="esc" onClick={ask.refuse}>
        Don’t
      </Button>
      <Button small look="ink" hint="⏎" onClick={ask.allow}>
        {ask.yes}
      </Button>
    </div>
  )
}
