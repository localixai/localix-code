/**
 * The parts of a tool line: the mark that says its state (a turning ring while it works, a shield
 * while a permission waits, a cross when it failed, its kind's glyph when done), its title, what
 * it is about in the monospaced face, and its time.
 */
import type { ReactNode } from 'react'

import { FileIcon } from '../../controls/file-icon.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'
import type { StepState } from '../../lib/tool-face.ts'
import { toolTime } from '../../lib/time.ts'

const STATE_WORDS: { readonly [S in StepState]: string } = {
  working: 'Running',
  waiting: 'Waiting for permission',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
}

/** What the mark draws in each state; done draws the kind's own glyph. */
const MARKS: { readonly [S in StepState]: (icon: IconName) => ReactNode } = {
  working: () => <span className="lx-spinner" />,
  waiting: () => <Icon name="shield" />,
  done: (icon) => <Icon name={icon} />,
  failed: () => <Icon name="cross" />,
  stopped: () => <Icon name="stop" />,
}

function StateMark({ state, icon }: { readonly state: StepState; readonly icon: IconName }) {
  return (
    <span className="lx-tool-mark" data-state={state}>
      {MARKS[state](icon)}
      <span className="lx-sr">{STATE_WORDS[state]}: </span>
    </span>
  )
}

export interface FaceProps {
  readonly state: StepState
  readonly icon: IconName
  readonly title: ReactNode
  readonly subject: string
  /** File path when `subject` names a file: renders its file-type icon beside the path. */
  readonly file?: string | null
  readonly elapsed: number
}

export function ToolFace({ state, icon, title, subject, file = null, elapsed }: FaceProps) {
  const time = toolTime(elapsed)
  return (
    <>
      <StateMark state={state} icon={icon} />
      <span className="lx-tool-title">{title}</span>
      {subject ? (
        <span className="lx-tool-subject" title={subject}>
          {file ? <FileIcon path={file} size={13} /> : null}
          <span className="lx-tool-subject-text">{subject}</span>
        </span>
      ) : null}
      {time ? <span className="lx-tool-time">{time}</span> : null}
    </>
  )
}
