/**
 * Where a person's agents run, asked in plain words: on this phone (everything put inside the
 * app, nothing to know beforehand), where the app can run them there, or on their computer (paired
 * by a code), or the machines of their Localix Account, signed in to. The one choice the first screen, a new chat
 * with no machine and the sheet that adds a machine all show, so they never say it differently:
 * large cards one over the other, each its glyph, what it is, and what it means in one sentence.
 */
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { PRESS } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import type { IconName } from '../lib/icon-names.ts'
import { feelTouch } from '../lib/feel.ts'

export interface WhereChoiceProps {
  /** Chosen: a server set up on this phone; none where the app runs no server of its own (a
   *  browser, a computer's app). */
  readonly phone?: () => void
  /** Chosen: a server on the person's computer. */
  readonly computer: () => void
}

/** One way, as a large card: its glyph, what it is, and what it means in one sentence. Every
 *  first screen's choice is drawn with it (a new chat with no project: its projects too). */
export function Way(props: {
  /** Its glyph; or `mark`, a mark of its own drawn in the glyph's place (a sign-in way's). */
  readonly icon: IconName
  readonly mark?: ReactNode
  readonly title: string
  readonly about: string
  /** What a press does; none, the card only says something (a machine that comes by itself). */
  readonly choose?: () => void
  /** Something is awaited of it: its glyph breathes softly, still under reduced motion. */
  readonly waiting?: boolean
}) {
  const { icon, title, about, choose } = props
  const face = (
    <>
      <span className="lx-where-way-icon" aria-hidden="true">
        {props.mark ?? <Icon name={icon} size={18} />}
      </span>
      <span className="lx-where-way-title">{title}</span>
      <span className="lx-where-way-about">{about}</span>
    </>
  )
  if (choose === undefined)
    return (
      <div className="lx-where-way" role="status" data-waiting={props.waiting ? '' : undefined}>
        {face}
      </div>
    )
  return (
    <button
      type="button"
      className={cn('lx-where-way', PRESS.row)}
      onClick={() => {
        feelTouch('choice')
        choose()
      }}
    >
      {face}
    </button>
  )
}

export function WhereChoice({ phone, computer }: WhereChoiceProps) {
  return (
    <div className="lx-where-ways">
      {phone ? (
        <Way
          icon="phone"
          title="On this phone"
          about="Everything installs inside this app."
          choose={phone}
        />
      ) : null}
      <Way
        icon="computer"
        title="On your computer"
        about="Add your Mac or PC to your account."
        choose={computer}
      />
    </div>
  )
}
