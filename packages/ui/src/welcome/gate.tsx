/**
 * The account gate, the one way into a host that signs in first (TERM-122: the Web, the Mac app,
 * the phone), drawn as every first screen is (`FirstLook`: the lab's mark, the product's name and
 * one sentence, then its actions), one goal a step. Sign in: a row per way the host offers, all
 * of one kind (the ways are equal), with what signing in shares said once under them. Signed in, the window
 * opens: this device joining the account is asked over it (`join-ask.tsx`), never a step here.
 * Waiting, only while the person's browser has the sign-in (an app's way, RFC 8252): where to
 * finish it; a wait with nothing to do is the host's window skeleton, never a step here. Stopped: why, with Try Again, and, where the host goes again by
 * itself, a quiet line saying when. A host whose window has machines of its own (the Mac, the
 * phone) offers a quiet Not Now under the ways (TERM-162): its window opens without the account,
 * and what needs the account says so in place (`home/needs-account.tsx`). A browser has nothing
 * without the account, so it offers none. Sign Out is the quiet way back.
 */
import type { FC } from 'react'
import { useEffect, useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { FirstLook } from '../first-run/first-look.tsx'
import { Icon } from '../icons/icon.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { PRESS } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'

/** The ways a host may offer to sign in, in the order they are drawn. */
const SIGN_IN_WAYS = ['github', 'google'] as const
type SignInWay = (typeof SIGN_IN_WAYS)[number]

/** What a host that signs in first gives the gate: its ways, and how to start one. */
interface SignIn {
  readonly ways: readonly SignInWay[]
  readonly start: (way: SignInWay) => void
  /** Puts the sign-in off (TERM-162): the host's window opens with its own machines alone. None
   *  where nothing goes on without the account (a browser). */
  readonly later?: (() => void) | undefined
}

const WAY_NAMES: { readonly [W in SignInWay]: string } = {
  github: 'GitHub',
  google: 'Google',
}

/**
 * Each way's own mark, in the text's colour as every glyph here is: GitHub's octocat and
 * Google's G, drawn from their published one-colour forms.
 */
const WAY_MARKS: { readonly [W in SignInWay]: { readonly box: string; readonly d: string } } = {
  github: {
    box: '0 0 16 16',
    d: 'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z',
  },
  google: {
    box: '0 0 24 24',
    d: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
  },
}

function WayMark({ way }: { readonly way: SignInWay }) {
  const mark = WAY_MARKS[way]
  return (
    <svg className="lx-gate-mark" viewBox={mark.box} aria-hidden="true" focusable="false">
      <path d={mark.d} fill="currentColor" />
    </svg>
  )
}

/** Where the gate stands; each has only what its step shows and does. */
export type GateStage =
  | {
      readonly kind: 'sign-in'
      readonly signIn: SignIn
      /** Why the last sign-in did not finish, in a sentence; none the first time. */
      readonly refused: string | null
    }
  /** The person's browser has the sign-in (an app's way): coming back without finishing it shows
   *  the ways in again by itself, so there is nothing to cancel. */
  | { readonly kind: 'waiting' }
  | {
      readonly kind: 'stopped'
      /** What did not go and what to do, a sentence a person reads. */
      readonly why: string
      /** The host goes again by itself as the person comes back to the screen. */
      readonly resumes?: boolean | undefined
      readonly retry: () => void
      readonly signOut: () => void
    }

type Kind = GateStage['kind']
type Of<K extends Kind> = Extract<GateStage, { kind: K }>

/** Six digits as a command takes them: one word, leading zeros kept. */
export const typedCode = (code: number): string => String(code).padStart(6, '0')

/** Six digits as a person reads them: two groups of three. */
export const spacedCode = (code: number): string => {
  const digits = typedCode(code)
  return `${digits.slice(0, 3)} ${digits.slice(3)}`
}

/** Names as a sentence lists them: `desk`, `desk or box`, `desk, box or studio`. */
export const either = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? 'a computer of your account')
    : `${names.slice(0, -1).join(', ')} or ${names.at(-1) ?? ''}`

function SignInStep({ stage }: { readonly stage: Of<'sign-in'> }) {
  const ways = SIGN_IN_WAYS.filter((way) => stage.signIn.ways.includes(way))
  // The ways are equal to a person, so they are drawn equal: rows of the first screens' own kind,
  // one under another with a line between, none filled and none the primary. What signing in
  // shares is said once under them, in the account service's own words, never under each way.
  return (
    <FirstLook lead="Your coding agents on your computers">
      <div className="lx-gate-ways">
        {ways.map((way) => (
          <button
            key={way}
            type="button"
            className={cn('lx-first-row', PRESS.row)}
            onClick={() => stage.signIn.start(way)}
          >
            <span className="lx-first-row-mark">
              <WayMark way={way} />
            </span>
            <span className="lx-first-row-text">
              <span className="lx-first-row-label">{`Continue with ${WAY_NAMES[way]}`}</span>
            </span>
            <span className="lx-gate-go" aria-hidden="true">
              <Icon name="chevron-right" size={16} />
            </span>
          </button>
        ))}
      </div>
      <p className="lx-first-hint lx-gate-promise">
        We never post anything or read your repositories.
      </p>
      {stage.refused === null ? null : (
        <p className="lx-first-hint" role="status">
          {stage.refused}
        </p>
      )}
      {stage.signIn.later === undefined ? null : (
        <Button look="quiet" block onClick={stage.signIn.later}>
          Not Now
        </Button>
      )}
    </FirstLook>
  )
}

function StoppedStep({ stage }: { readonly stage: Of<'stopped'> }) {
  return (
    <FirstLook lead={stage.why}>
      <Button look="ink" block onClick={stage.retry}>
        Try Again
      </Button>
      {stage.resumes ? (
        <p className="lx-first-hint">This screen tries again by itself when you come back to it.</p>
      ) : null}
      <Button look="quiet" block onClick={stage.signOut}>
        Sign Out
      </Button>
    </FirstLook>
  )
}

/** The person's own browser has the sign-in: where to finish it. A wait with nothing to do is
 *  never a step: the host draws its window's skeleton or the ways in instead. */
function WaitingStep(_props: { readonly stage: Of<'waiting'> }) {
  return (
    <FirstLook
      title="Finish in Your Browser"
      lead="This screen goes on by itself when you are signed in."
    >
      <p className="lx-first-note lx-gate-next" aria-live="polite">
        <ShimmerText>Waiting for your sign-in…</ShimmerText>
      </p>
    </FirstLook>
  )
}

/** Each step's view, a registry over the kinds (S5, LS-TYPE-3). */
const STEPS: { readonly [K in Kind]: FC<{ readonly stage: Of<K> }> } = {
  'sign-in': SignInStep,
  waiting: WaitingStep,
  stopped: StoppedStep,
}

export function AccountGate({ stage }: { readonly stage: GateStage }) {
  const root = useRef<HTMLElement>(null)
  // The gate takes the keys from its first frame, as the welcome does.
  useEffect(() => root.current?.focus(), [])
  const Step = STEPS[stage.kind] as FC<{ readonly stage: GateStage }>
  return (
    <section ref={root} className="lx-first lx-gate" aria-label="Localix Account" tabIndex={-1}>
      <div key={stage.kind} className="lx-first-step" data-step={stage.kind}>
        <Step stage={stage} />
      </div>
    </section>
  )
}
