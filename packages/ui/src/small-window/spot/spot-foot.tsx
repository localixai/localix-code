/**
 * What the window over other apps adds to the composer it has in common with Localix Code, whose
 * tools stand under its field as they do there (`toolbar.tsx`): among them Copy of an answer, the project a
 * new chat is of, and the way to have the window out of sight, its folded button too; and over them, for a moment, why a voice ended by itself.
 */
import type { ReactNode } from 'react'

import { Button, IconButton } from '../../controls/button.tsx'
import type { Fell } from '../../voice/voice-ends.ts'
import { wordsOf } from '../../voice/voice-ends.ts'
import type { AnswerNow } from './spot-answer.ts'
import type { SpotTalk } from './spot-talk.ts'

interface ToolsProps {
  readonly talk: SpotTalk
  readonly answer: AnswerNow
  /** The project a new chat is of, and the way to another; null, something was said in the chat. */
  readonly project: ReactNode
}

/** The window's own among the composer's tools. */
export function SpotTools({ talk, answer, project }: ToolsProps) {
  const { busy, said } = answer
  return (
    <>
      {project}
      <IconButton
        icon="eye-off"
        size="sm"
        label="Hide Small Window"
        title="Hide until it is opened again"
        onClick={talk.hide}
      />
      {busy || said === '' ? null : (
        <IconButton
          icon="copy"
          size="sm"
          label="Copy"
          onClick={() => void navigator.clipboard.writeText(said)}
        />
      )}
    </>
  )
}

/** Why a voice ended by itself, and what lets the next one be heard. */
export function SpotEnded({ why, allow }: { readonly why: Fell; readonly allow: () => void }) {
  const [text, detail] = wordsOf(why)
  return (
    <div className="lx-spot-row">
      <span className="lx-spot-note" role="status" title={detail}>
        {text}
      </span>
      {why === 'microphone-refused' ? (
        <Button small title={detail} onClick={allow}>
          Allow…
        </Button>
      ) : null}
    </div>
  )
}

/** Why an answer ended before it was done, under the field and as wide as the window. */
export function SpotSays({ says }: { readonly says: string }) {
  return (
    <p className="lx-spot-tells" role="status">
      {says}
    </p>
  )
}
