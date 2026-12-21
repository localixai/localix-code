/**
 * The ways to a machine, before a window has one: the lab's mark and one sentence, the
 * places the agents may run (`WhereChoice`, with the Localix Account where the host has one), and on the phone's first run Skip for Now under them.
 * Each place leads to a step of its own with a back arrow (`first-steps.tsx`): this phone's agents
 * with their sizes and Set up, then the install with its progress, then the chat (where the app
 * runs a server of its own); or how the person's computer joins the account (`computer-setup.tsx`).
 * One screen for every width and host: the phone's first screen alone, and inside a window with
 * no machine its new chat (`Slots.noDaemon`), never in the way of the window around it. A wide
 * window holds it in one centred column, its action under its field.
 */
import type { PhoneAgent, PhoneServers } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'
import type { Product } from '../welcome/products.ts'
import type { AccountAsk } from '../home/needs-account.tsx'
import { JoinPage } from './computer-setup.tsx'
import { FirstInstall } from './first-install.tsx'
import { StepHead, useFirstSteps } from './first-steps.tsx'
import type { FirstStep } from './first-steps.tsx'
import { ServerNew } from '../servers/server-new.tsx'
import type { AgentMarks } from '../servers/server-new.tsx'
import { WhereChoice } from './where-choice.tsx'

/** A server on this phone, where the app runs one of its own. */
export interface OnThisPhone {
  readonly servers: PhoneServers
  readonly marks: AgentMarks
  /** A server of this phone still being set up: the screen opens on its install. */
  readonly setting: string | null
  /** Makes a server on this phone with these agents; its id, while its install goes on. */
  readonly create: (agents: readonly PhoneAgent[]) => Promise<string>
  /** Opens the chat on this phone's server `id`. */
  readonly ready: (id: string) => void
}

export interface FirstScreenProps {
  /** The step it opens on: the choice, or a place chosen before. */
  readonly first: Exclude<FirstStep, 'install'>
  /** This phone's own server; none where the app runs none (a browser, a computer's app). */
  readonly phone?: OnThisPhone
  /** Opens the app with no machine; given only where the screen stands alone (a phone's first
   *  run), never inside a window. */
  readonly skip?: () => void
  /** Where the Localix Account stands, which a computer joins, and its sign-in; none, signed in
   *  (`AddPlacesProps.account`). */
  readonly account?: AccountAsk | undefined
  /** Opens a chosen place over the window (Add Computer's sheet on its page), where the screen
   *  stands inside a window; none, the place's step takes the screen's place. */
  readonly open?: (place: 'phone' | 'computer') => void
}

/**
 * The first screen's look, one for every empty start: the lab's mark, as a new chat's, the
 * product's name and one question, then the actions that answer it. A host with a picture of its
 * own (Chrome's side panel) shows that instead, moving where `live`, still with reduced motion. A
 * new chat with no project open (`home/no-folder.tsx`) is drawn with it as well.
 */
export function FirstLook(props: {
  /** A host's own picture (Chrome's side panel); else the lab's mark. */
  readonly product?: Product
  /** A host's own title for the step; else the product's name. */
  readonly title?: string
  readonly lead: string
  readonly children: ReactNode
}) {
  return (
    <>
      <div className="lx-first-top">
        {props.product === undefined ? (
          <span className="lx-empty-mark" aria-hidden="true" />
        ) : (
          <ProductPicture product={props.product} size="hero" live />
        )}
        <h1 className="lx-first-title">{props.title ?? 'Localix Code'}</h1>
        <p className="lx-first-lead">{props.lead}</p>
      </div>
      <div className="lx-first-actions">{props.children}</div>
    </>
  )
}

function Start(props: {
  readonly go: (to: 'phone' | 'computer') => void
  readonly phone: boolean
  readonly skip: (() => void) | undefined
}) {
  const { go, skip } = props
  return (
    <FirstLook lead="Where should your agents run?">
      <WhereChoice
        {...(props.phone ? { phone: () => go('phone') } : {})}
        computer={() => go('computer')}
      />
      {skip ? (
        <Button look="quiet" block onClick={skip}>
          Skip for Now
        </Button>
      ) : null}
    </FirstLook>
  )
}

export function FirstScreen(props: FirstScreenProps) {
  const { phone, skip } = props
  const [setting, setSetting] = useState(phone?.setting ?? null)
  const { step, way, go } = useFirstSteps(setting === null ? props.first : 'install')
  const made = async (agents: readonly PhoneAgent[]): Promise<void> => {
    if (!phone) return
    setSetting(await phone.create(agents))
    go('install')
  }
  const shown: { readonly [S in FirstStep]: () => ReactNode } = {
    start: () => <Start go={props.open ?? go} phone={phone !== undefined} skip={skip} />,
    phone: () =>
      phone ? (
        <>
          <StepHead title="On this phone" />
          <ServerNew servers={phone.servers} marks={phone.marks} base act="Set up" done={made} />
        </>
      ) : null,
    computer: () => (
      <>
        <StepHead title="On your computer" />
        <JoinPage account={props.account} />
      </>
    ),
    install: () =>
      setting === null || !phone ? null : (
        <FirstInstall servers={phone.servers} id={setting} ready={phone.ready} />
      ),
  }
  return (
    <div className="lx-first">
      <div key={step} className="lx-first-step" data-way={way}>
        {shown[step]()}
      </div>
    </div>
  )
}
