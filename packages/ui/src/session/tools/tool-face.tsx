/**
 * The parts of a tool line: its kind's glyph (a shield while a permission waits), its words, which
 * a band of light sweeps across while it works, what it is about (a file by its folder and name, a
 * command in the monospaced face), and one fact at its end (`step-facts.ts`): how it failed, what
 * it changed, or its time.
 */
import type { ReactNode } from 'react'

import { FileIcon } from '../../controls/file-icon.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'
import type { StepFact } from '../../lib/step-facts.ts'
import { toolTime } from '../../lib/time.ts'
import type { StepState } from '../../lib/tool-face.ts'
import { shortPath } from '../../lib/tool-words.ts'
import { ChangeCount } from './change-parts.tsx'

const STATE_WORDS: { readonly [S in StepState]: string } = {
  working: 'Running',
  waiting: 'Waiting for permission',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
}

function StateMark({ state, icon }: { readonly state: StepState; readonly icon: IconName }) {
  return (
    <span className="lx-tool-mark" data-state={state}>
      <Icon name={state === 'waiting' ? 'shield' : icon} />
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
  /** `subject` is code or output, set in the monospaced face. */
  readonly code?: boolean
  readonly fact?: StepFact | null
  /** The opened body says the subject whole: the line lets go of its own, cut one. */
  readonly repeated?: boolean
}

type FactViews = {
  readonly [K in StepFact['kind']]: (fact: Extract<StepFact, { kind: K }>) => ReactNode
}

const FACTS: FactViews = {
  failed: ({ words }) => words,
  stopped: () => 'Stopped',
  changed: ({ added, removed }) => <ChangeCount added={added} removed={removed} />,
  time: ({ ms }) => toolTime(ms),
}

function Fact({ fact }: { readonly fact: StepFact }) {
  const view = FACTS[fact.kind] as (one: StepFact) => ReactNode
  return (
    <span className="lx-tool-time" data-fact={fact.kind}>
      {view(fact)}
    </span>
  )
}

export function ToolFace(props: FaceProps) {
  const { state, icon, title, subject, file = null, fact = null } = props
  const { code = false, repeated = false } = props
  return (
    <>
      <StateMark state={state} icon={icon} />
      <span className="lx-tool-title">{title}</span>
      {subject ? (
        <span
          className="lx-tool-subject"
          title={subject}
          data-code={code ? '' : undefined}
          data-repeated={repeated ? '' : undefined}
        >
          {file ? <FileIcon path={file} size={13} /> : null}
          <span className="lx-tool-subject-text">{file ? shortPath(subject) : subject}</span>
        </span>
      ) : null}
      {fact ? <Fact fact={fact} /> : null}
    </>
  )
}
