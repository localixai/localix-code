/**
 * The one wait of a start (`start-line.ts`): the chosen agent's mark in its ring, and under it the
 * few parts that have to come, each saying what it does while it is at it. It goes on without being
 * watched, and says so. Each part that lands is a light tick in the hand. Where it stopped, why, and
 * the act that takes it up again.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { WorkSaid } from '../home/agent-install.tsx'
import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import { FirstHint } from './first-parts.tsx'
import type { Coming } from './start-line.ts'
import type { StartPart } from './start-parts.ts'
import { StartRing } from './start-ring.tsx'
import type { StartHead } from './start-screen.tsx'
import { StartScreen } from './start-screen.tsx'

/** What stands at the end of a part's row, by where it is. */
const END: { readonly [A in StartPart['at']]: (part: StartPart) => ReactNode } = {
  waiting: () => null,
  running: ({ said, runs }) => <WorkSaid runs={runs}>{said ?? 'Working…'}</WorkSaid>,
  done: () => (
    <>
      <Icon name="check" size={16} />
      <span className="lx-sr">Done</span>
    </>
  ),
  stopped: () => 'Stopped',
}

/** A tick for each part that lands while the person watches; none for those here as it opens. */
function useLanded(parts: readonly StartPart[]): void {
  const did = parts.filter((part) => part.at === 'done').length
  const last = useRef(did)
  useEffect(() => {
    if (did > last.current) feelTouch('landed')
    last.current = did
  }, [did])
}

/** A stop is felt as it comes, whoever is to blame. */
export function useStopped(why: string | null): void {
  useEffect(() => {
    if (why !== null) feelTouch('error')
  }, [why])
}

/** The parts that have to come, one under another, each with what it does at its end. */
export function Parts({ parts }: { readonly parts: readonly StartPart[] }) {
  useLanded(parts)
  return (
    <ul className="lx-begin-parts">
      {parts.map((part) => (
        <li key={part.id} data-at={part.at}>
          <span className="lx-begin-part">{part.name}</span>
          <span className="lx-begin-said">{END[part.at](part)}</span>
        </li>
      ))}
    </ul>
  )
}

/** What the only part does now, under the title that names it: no list of one. */
function OnlyPart({ part }: { readonly part: StartPart }) {
  return part.at === 'running' ? <p className="lx-begin-now">{END.running(part)}</p> : null
}

/** How a stop is named, by what stopped. */
const STOPS: { readonly [W in NonNullable<Coming['stopped']>['what']]: string } = {
  computer: 'The Setup Stopped',
  agent: 'The Setup Stopped',
  paused: 'Setup Paused',
}

export function AgentComing(props: {
  readonly head: StartHead
  readonly name: string
  readonly icon: string | null
  readonly coming: Coming
  /** Takes it up again where it stopped. */
  readonly again: () => void
  /** Another way out of a stop. */
  readonly other?: ReactNode
}) {
  const { name, coming } = props
  const { parts, stopped } = coming
  const [only, ...rest] = parts
  const paused = stopped?.what === 'paused'
  const failed = stopped !== null && !paused
  useStopped(failed ? stopped.why : null)
  const title = stopped === null ? `Setting Up ${name}` : STOPS[stopped.what]
  return (
    <StartScreen
      at="coming"
      order={1}
      head={props.head}
      moment
      mark={
        <StartRing
          share={coming.share}
          label={title}
          stopped={failed}
          waits={stopped === null && !parts.some((part) => part.runs)}
        >
          <HarnessIcon svg={props.icon} name={name} size={48} />
        </StartRing>
      }
      title={title}
      lead={stopped === null ? 'A minute or two, only this once.' : stopped.why}
      foot={
        stopped === null ? (
          <FirstHint>You can leave. This goes on by itself.</FirstHint>
        ) : (
          <>
            <Button
              look="ink"
              block
              onClick={() => {
                feelTouch('press')
                props.again()
              }}
            >
              {paused ? 'Continue' : 'Try Again'}
            </Button>
            {props.other}
          </>
        )
      }
    >
      {only === undefined || rest.length > 0 ? <Parts parts={parts} /> : <OnlyPart part={only} />}
    </StartScreen>
  )
}
