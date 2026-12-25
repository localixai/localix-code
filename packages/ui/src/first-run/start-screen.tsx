/**
 * The one screen every step of a start is drawn on (TERM-182): a head with the way back, how far
 * along the start is and the way to put it off; the step, its title over what it holds; and its one
 * main act at the thumb. A step that asks (an agent, an account) reads from its leading edge; one
 * that a person only watches stands in the middle (`moment`). It fills a phone's screen, or takes
 * the place of a new chat in a window, whose own top line then carries Back (`home/ground-page.tsx`)
 * so a screen never has two heads.
 */
import type { ReactNode } from 'react'
import { useRef } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { cn } from '../kit/cn.ts'
import { useGroundBack } from '../home/ground-page.tsx'

export interface StartHead {
  /** The step before; none at the first. */
  readonly back?: (() => void) | undefined
  /** Which step of how many; none where the start is one step of a window. */
  readonly step?: { readonly at: number; readonly of: number } | undefined
  /** Puts what is left off. */
  readonly later?: (() => void) | undefined
}

/** How far along the start is: a bar a step, those passed and this one lit. */
function Steps({ at, of }: { readonly at: number; readonly of: number }) {
  return (
    <span className="lx-begin-steps" role="img" aria-label={`Step ${String(at)} of ${String(of)}`}>
      {Array.from({ length: of }, (_, index) => (
        <span key={index} data-lit={index < at ? '' : undefined} />
      ))}
    </span>
  )
}

function Head({ head }: { readonly head: StartHead }) {
  const { back, step, later } = head
  const lined = useGroundBack(back)
  if (step === undefined && later === undefined && (back === undefined || lined)) return null
  return (
    <header className="lx-begin-head">
      <span className="lx-begin-side">
        {back && !lined ? <IconButton icon="back" label="Back" onClick={back} /> : null}
      </span>
      {step ? <Steps {...step} /> : <span />}
      <span className="lx-begin-side">
        {later ? <Button onClick={later}>Not Now</Button> : null}
      </span>
    </header>
  )
}

/** The way the step came in: from the trailing side going on, from the leading one going back. */
function useWay(at: number): 'on' | 'back' {
  const last = useRef<{ readonly at: number; readonly way: 'on' | 'back' }>({ at, way: 'on' })
  if (last.current.at !== at) last.current = { at, way: at < last.current.at ? 'back' : 'on' }
  return last.current.way
}

export function StartScreen(props: {
  /** The step's name; its content comes in anew as it changes. */
  readonly at: string
  /** Its place in the order, by which it comes in from one side or the other. */
  readonly order: number
  readonly head: StartHead
  readonly moment?: boolean
  /** A page a person comes back to (a tab's), and not a step of a start: it does not come in. */
  readonly still?: boolean
  readonly mark?: ReactNode
  readonly title: string
  readonly lead?: string | undefined
  readonly children?: ReactNode
  readonly foot?: ReactNode
}) {
  const { at, moment } = props
  const way = useWay(props.order)
  return (
    <section
      className={cn('lx-begin', moment && 'lx-begin-moment')}
      data-at={at}
      aria-label={props.title}
    >
      <Head head={props.head} />
      <div className="lx-begin-scroll">
        <div key={at} className="lx-begin-page" data-way={props.still ? 'none' : way}>
          <div className="lx-begin-top">
            {props.mark}
            <h1 className="lx-begin-title">{props.title}</h1>
            {props.lead === undefined ? null : <p className="lx-begin-lead">{props.lead}</p>}
          </div>
          {props.children}
        </div>
      </div>
      {props.foot ? <footer className="lx-begin-foot">{props.foot}</footer> : null}
    </section>
  )
}
