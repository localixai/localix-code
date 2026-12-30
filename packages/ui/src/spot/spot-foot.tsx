/**
 * What the window over other apps adds to the composer it has in common with Localix Code, whose
 * tools stand under its field as they do there (`toolbar.tsx`): among them the menu of what can be
 * done, Copy and Insert of an answer, and the project a new chat is of; and over them a line of its
 * own, where there is something to say: what can be done here at once, or what became of an answer.
 */
import type { VoiceEnd } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useMemo } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { onMac } from '../workspace/key-table.ts'
import { keyLabel } from '../workspace/keys.ts'
import { usePreferences } from '../lib/preferences.ts'
import { useVoice } from '../voice/voice-context.tsx'
import { wordsOf } from '../voice/voice-ends.ts'
import type { DeedId } from './deeds.ts'
import { DEEDS } from './deeds.ts'
import type { Offers } from './offers.ts'
import { offersOf } from './offers.ts'
import { pathOf } from './native.ts'
import type { Look, MenuCommand } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

const NO_OFFERS: Offers = { atHand: [], all: [] }

export const useOffers = (look: Look | null): Offers =>
  useMemo(() => (look === null ? NO_OFFERS : offersOf(look.spot)), [look])

/** How the person talks to it, and everywhere in Localix Code; there where a voice can be heard. */
const TALK = { id: ':talk', label: 'Talk by Voice' }

/** The last of all: the folded button goes too. */
const HIDE = { id: ':hide', label: 'Hide Wing' }

/** What the window's answer is, as far as its line needs. */
export interface Answered {
  readonly busy: boolean
  /** What Copy takes; null, there is nothing. */
  readonly copies: string | null
  /** Puts the text in; null, there is none to put in. */
  readonly put: (() => void) | null
  /** The text had no mistakes. */
  readonly clean: boolean
}

interface FootProps {
  readonly state: SpotState
  readonly talk: SpotTalk
  readonly offers: Offers
  readonly answer: Answered
}

/** All that is not at hand, and what is done with the window itself. */
function More(props: FootProps & { readonly restore: () => void }) {
  const { state, talk, offers, restore } = props
  const canSpeak = useVoice() !== null
  const byVoice = usePreferences().talksBy === 'voice'
  const own = new Map([
    [TALK.id, talk.talkBy],
    [HIDE.id, talk.hide],
  ])
  // Those at hand are a line over it, until something is asked.
  const deeds = offers.all.filter((id) => state.asked !== null || !offers.atHand.includes(id))
  const native = new Map<string, MenuCommand>(
    state.native.flatMap((each) => (each.on ? [[`:menu ${pathOf(each)}`, each] as const] : [])),
  )
  const act = (id: string): void => {
    const command = native.get(id)
    if (command !== undefined) return void talk.native.choose(command)
    return (own.get(id) ?? (() => talk.press(id as DeedId)))()
  }
  return (
    <Menu
      label="More to Do Here"
      filter="Find"
      align="end"
      restore={restore}
      entries={[
        ...deeds.map((id) => ({ id, label: DEEDS[id].label })),
        ...(canSpeak ? [{ ...TALK, checked: byVoice }] : []),
        HIDE,
        // The app's own commands, once something is looked for.
        ...[...native].map(([id, each]) => ({
          id,
          label: pathOf(each),
          ...(each.keys === '' ? {} : { keys: each.keys }),
          sought: true,
        })),
      ]}
      pick={({ id }) => act(id)}
      trigger={(trigger) => <IconButton {...trigger} icon="dots" size="sm" label="More" />}
    />
  )
}

/** The window's own among the composer's tools. */
export function SpotTools(
  props: FootProps & {
    /** Something was said in the chat. */
    readonly begun: boolean
    /** The project a new chat is of, and the way to another. */
    readonly project: ReactNode
    /** The keys go back to the field. */
    readonly restore: () => void
  },
) {
  const { state, answer, begun, project } = props
  const { copies, put } = answer
  const isAnswer = state.asked !== null && !answer.busy
  return (
    <>
      {begun ? null : project}
      <More {...props} />
      {!isAnswer || copies === null ? null : (
        <IconButton
          icon="copy"
          size="sm"
          label="Copy"
          onClick={() => void navigator.clipboard.writeText(copies)}
        />
      )}
      {!isAnswer || put === null ? null : (
        <Button small look="ink" hint="⏎" onClick={put}>
          Insert
        </Button>
      )}
    </>
  )
}

/** Why a voice ended by itself, and what lets the next one be heard. */
function Fell({ why, allow }: { readonly why: VoiceEnd; readonly allow: () => void }) {
  const [text, detail] = wordsOf(why)
  return (
    <>
      <span className="lx-spot-note" role="status" title={detail}>
        {text}
      </span>
      {why === 'microphone-refused' ? (
        <Button small title={detail} onClick={allow}>
          Allow…
        </Button>
      ) : null}
    </>
  )
}

/** The buttons at hand, the first one Return's. */
const AtHand = ({ offers, talk }: Pick<FootProps, 'offers' | 'talk'>) =>
  offers.atHand.map((id, at) => (
    <Button
      key={id}
      small
      title={keyLabel(`cmd+${at + 1}`, onMac())}
      hint={at === 0 ? '⏎' : undefined}
      onClick={() => talk.press(id)}
    >
      {DEEDS[id].label}
    </Button>
  ))

const Kept = (props: { readonly title: string; readonly undo: () => void }) => (
  <>
    <span className="lx-spot-note" role="status" title={props.title}>
      Idea saved
    </span>
    <Button small onClick={props.undo}>
      Undo
    </Button>
  </>
)

const Clean = () => (
  <>
    <Icon name="check" className="lx-spot-check" />
    <span className="lx-spot-note" role="status">
      No mistakes found
    </span>
  </>
)

/** What the line says, the most pressing first; null, nothing, and there is no line. */
function saidIn(props: FootProps & { readonly allow: () => void }): ReactNode {
  const { state, talk, offers, answer, allow } = props
  if (state.fell !== null) return <Fell why={state.fell} allow={allow} />
  if (state.asked === null)
    return offers.atHand.length === 0 ? null : <AtHand offers={offers} talk={talk} />
  if (state.kept !== null) return <Kept title={state.kept.title} undo={talk.puts.undo} />
  return answer.clean && !answer.busy ? <Clean /> : null
}

export function SpotRow(props: FootProps & { readonly allow: () => void }) {
  const says = saidIn(props)
  if (says === null) return null
  const name = props.state.asked === null ? 'What to do here' : 'What came of it'
  return (
    <div className="lx-spot-row" role="group" aria-label={name}>
      {says}
    </div>
  )
}

/** What became of the answer, under the field and as wide as the window: why its text is not in, or
 *  why it ended before it was done. In the buttons' row it would take the field's room. */
export function SpotSays({ says }: { readonly says: string }) {
  return (
    <p className="lx-spot-tells" role="status">
      {says}
    </p>
  )
}
