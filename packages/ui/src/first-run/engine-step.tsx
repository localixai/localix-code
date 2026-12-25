/**
 * The computer's own engine set up for the first time, the step of a start before its agent
 * (TERM-182): the host's app installs localixd by itself (`home/keeper.ts`), and until there is a copy
 * the middle of the window says so with the progress every host shows, never a project or an agent
 * to choose on a computer that cannot answer yet. One that could not be set up says why, with Try
 * Again. It gives way once the computer answers. Where the host keeps no engine there is no step.
 */
import type { Phase } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useRef } from 'react'

import { Button } from '../controls/button.tsx'
import type { KeeperTold } from '../home/keeper.ts'
import { useKeeper } from '../home/use-keeper.ts'
import { Icon } from '../icons/icon.tsx'
import { StartRing } from './start-ring.tsx'
import { StartScreen } from './start-screen.tsx'

/** How the first copy stands: there is one, it is on its way, or it could not be had. */
function engineOf(told: KeeperTold): 'here' | 'coming' | 'failed' {
  if (told.used !== null) return 'here'
  return told.failed !== null && told.installing === null ? 'failed' : 'coming'
}

/** The step on the start's own screen: the computer in its ring, turning while the engine comes, and
 *  the act that asks for it again where it did not. */
function Engine(props: { readonly why: string | null; readonly again: () => void }) {
  const { why } = props
  const title = why === null ? 'Getting This Computer Ready' : 'Not Set Up Yet'
  return (
    <StartScreen
      at="engine"
      order={0}
      head={{}}
      moment
      mark={
        <StartRing share={null} label={title} stopped={why !== null}>
          <Icon name="computer" size={40} />
        </StartRing>
      }
      title={title}
      lead={why ?? 'The part of Localix your agents run on. It takes a minute, only this once.'}
      foot={
        why === null ? null : (
          <Button look="ink" block onClick={props.again}>
            Try Again
          </Button>
        )
      }
    />
  )
}

/** The step while it stands; null where there is none. `settled`: the computer answers, and whether
 *  it has an agent is known, so what comes next can take the place at once. */
export function useEngineStep(phase: Phase, settled: boolean): ReactNode {
  const kept = useKeeper()
  const stood = useRef(false)
  if (kept === null) return null
  const { keeper, told } = kept
  const engine = engineOf(told)
  // A copy found at once is no first start: only one that was brought in is seen to its end.
  if (engine !== 'here' && (told.installing !== null || !told.looking)) stood.current = true
  if (phase === 'ready' && settled) stood.current = false
  if (!stood.current) return null
  // The next word of the keeper says how it went.
  const again = (): void => void keeper.install().catch(() => undefined)
  return <Engine why={engine === 'failed' ? (told.failed ?? '') : null} again={again} />
}
