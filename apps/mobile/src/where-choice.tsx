/**
 * Where a person's agents run, asked in plain words: on this phone (everything put inside the
 * app, nothing to know beforehand) or on their computer (Localix Code there gives a link to
 * paste). The one choice the first screen and the sheet that adds a server both show, so the two
 * never say it differently.
 */
import { Laptop, Smartphone } from 'lucide-react'
import type { ComponentType } from 'react'

import { feel } from './haptics.ts'
import { PRESS } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'

export interface WhereChoiceProps {
  /** Chosen: a server set up on this phone. */
  readonly phone: () => void
  /** Chosen: a server on the person's computer. */
  readonly computer: () => void
}

/** One way, as a large card: its picture, what it is, and what it means in one sentence. */
function Way(props: {
  readonly icon: ComponentType<{ className?: string }>
  readonly title: string
  readonly about: string
  readonly choose: () => void
}) {
  const { icon: Icon, title, about, choose } = props
  return (
    <button
      type="button"
      className={cn('where-way', PRESS.row)}
      onClick={() => {
        feel('choice')
        choose()
      }}
    >
      <span className="where-way-icon" aria-hidden>
        <Icon className="size-6" />
      </span>
      <span className="where-way-title">{title}</span>
      <span className="where-way-about">{about}</span>
    </button>
  )
}

export function WhereChoice({ phone, computer }: WhereChoiceProps) {
  return (
    <div className="where-ways">
      <Way
        icon={Smartphone}
        title="On this phone"
        about="Everything installs inside this app. No computer needed."
        choose={phone}
      />
      <Way
        icon={Laptop}
        title="On your computer"
        about="Use the agents on your Mac or PC from here."
        choose={computer}
      />
    </div>
  )
}
