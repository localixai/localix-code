/**
 * This device joining the account's log, asked over the window rather than before it (TERM-122):
 * signed in, the window opens at once, and a machine talks to this device only once a device of
 * the account let it in. The ui's one dialog says so as a story (the browser's picture in motion),
 * raised by the app on its own (the keys stay
 * where they are): where to allow it (Localix Code on the person's machine asks them), the code
 * both ends show once one of them took the request, and the line that does it on a machine with
 * no Localix Code open, with how long the code is still good for where the host knows. Hide puts
 * it away; it comes back as the code comes or the joining stops. Stopped, it says why and offers
 * to ask again, after a wait where the account limits asking.
 */
import type { FC } from 'react'

import { CopyCommand } from '../controls/copy-command.tsx'
import { CodeShown } from '../controls/code-cells.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { useClock } from '../motion/use-clock.ts'
import { either, typedCode } from './gate.tsx'
import { ProductPicture } from './pictures.tsx'

/** Where this device's joining stands, as the window shows it. */
export type JoinStage =
  | {
      readonly kind: 'asking'
      /** The six digits both ends show; none until a device of the account took the request. */
      readonly code: number | null
      /** The account's machines by name, where Localix Code asks to allow this device. */
      readonly on: readonly string[]
      /** Until when the code is good (epoch ms), where the host knows: it is said under it. */
      readonly until?: number
    }
  | {
      readonly kind: 'stopped'
      /** Why it did not go, a sentence a person reads. */
      readonly why: string
      readonly on: readonly string[]
      readonly again: () => void
      /** Asking again starts this device's kept copy of the account's devices over first. */
      readonly over?: true
      /** From when asking again is taken (epoch ms), where the account limits it: until then
       *  the act is off and the dialog says how long. */
      readonly retryAt?: number
    }

/** Title case for a title: `this browser` is `This Browser`. */
const titled = (words: string): string => words.replace(/\b\w/g, (first) => first.toUpperCase())

type Of<K extends JoinStage['kind']> = Extract<JoinStage, { kind: K }>

interface FaceProps<K extends JoinStage['kind']> {
  readonly stage: Of<K>
  readonly self: string
  readonly hide: () => void
}

/** `seconds` as a clock reads: `0:47`, `4:05`. */
const clockOf = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** How long the code is still good for, counted each second; said plainly once it is not. */
function CodeTime({ until }: { readonly until: number }) {
  const left = Math.ceil((until - useClock(true)) / 1000)
  return (
    <p className="lx-join-time" role="timer">
      {left > 0 ? `The code is good for ${clockOf(left)}.` : 'The code’s time ran out.'}
    </p>
  )
}

function Asking(props: FaceProps<'asking'>) {
  const { code, until } = props.stage
  const where = either(props.stage.on)
  const line =
    code === null ? 'localixd devices requests' : `localixd devices approve ${typedCode(code)}`
  const detail =
    code === null
      ? `Your computers talk only to devices you allowed. Open Localix Code on ${where} to allow ${props.self}, or run this there.`
      : `Allow it in Localix Code on ${where} when it shows this code, or run this there.`
  return (
    <Dialog
      open
      tone="neutral"
      icon="shield"
      title={`Allow ${titled(props.self)}`}
      detail={detail}
      yes="Hide"
      solo
      picture={<ProductPicture product="desktop" size="hero" live />}
      onYes={props.hide}
      onClose={props.hide}
      body={
        <>
          {code === null ? null : <CodeShown code={typedCode(code)} label="The code to check" />}
          {code === null || until === undefined ? null : <CodeTime until={until} />}
          <CopyCommand command={line} label="Copy" />
        </>
      }
    />
  )
}

/** A wait in whole minutes, rounded up: what is left of it reads as a person would say it. */
const waitSaid = (ms: number): string => `${Math.max(1, Math.ceil(ms / 60_000))} min`

function Stopped(props: FaceProps<'stopped'>) {
  const { stage } = props
  // The clock runs only while there is a wait to count down.
  const now = useClock(stage.retryAt !== undefined)
  const wait = stage.retryAt === undefined ? 0 : stage.retryAt - now
  return (
    <Dialog
      open
      tone="neutral"
      icon="shield"
      title={stage.over ? 'Start Over on This Device?' : `Ask ${either(stage.on)} Again?`}
      detail={wait > 0 ? `${stage.why} You can ask again in ${waitSaid(wait)}.` : stage.why}
      yes={stage.over ? 'Start Over' : 'Ask Again'}
      off={wait > 0}
      no="Not Now"
      onYes={stage.again}
      onClose={props.hide}
    />
  )
}

/** Each stage's dialog, a registry over the kinds (S5, LS-TYPE-3). */
const FACES: { readonly [K in JoinStage['kind']]: FC<FaceProps<K>> } = {
  asking: Asking,
  stopped: Stopped,
}

/** The join's dialog over the window, while there is something to say; `hide` puts it away. */
export function JoinAsk(props: {
  readonly stage: JoinStage
  /** What this device is, in words: `this browser`, `this phone`. */
  readonly self: string
  readonly hide: () => void
}) {
  const Face = FACES[props.stage.kind] as FC<FaceProps<JoinStage['kind']>>
  return <Face stage={props.stage} self={props.self} hide={props.hide} />
}
