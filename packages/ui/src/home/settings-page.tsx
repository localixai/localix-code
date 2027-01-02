/**
 * The one Settings (TERM-121), the same on every host: its sections in a list on the left, with a
 * search over their names and what they hold, and the chosen section's page on the right under its
 * title and one line. Account: the Localix Account, the machines, the agents of the machine in use,
 * the plans' usage. App: General (how chats behave), Appearance, Terminal, Keyboard (not under a
 * finger), Small Window (where there is one) and About (where the host is an app). Each thing has one section and no other place.
 * Every way in asks for its section (`settings-at.ts`). In the window it is a layer of the side
 * (`side-stack.tsx`): the list in the side, the section in the main place; in a place of its own,
 * narrow, the list is a page and a section opens over it with Back. One `SettingsPage` is both, so
 * a phone folded or unfolded moves the list and leaves the section's page as it stands.
 */
import type { ViewState } from '@localix-code/contracts'
import { motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { matchesQuery } from '../lib/paths.ts'
import { useNarrower } from '../lib/use-narrower.ts'
import { useCoarse, usePhone } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import { MachinesPage } from '../machines/machines-page.tsx'
import { OwnAccount } from '../machines/own-account.tsx'
import { useSlots } from '../slots.tsx'
import { AccountBody } from './account-section.tsx'
import { AgentsPanel } from './agents-panel.tsx'
import type { SettingsPlace } from '../workspace/settings-at.ts'
import {
  askSettings,
  PLACE_WORDS,
  putSectionOver,
  putSectionPath,
  SETTINGS_PLACES,
  useSectionOver,
  useSettingsAt,
} from '../workspace/settings-at.ts'
import type { ClaimHead, PanelHead } from './panel-head.tsx'
import { PanelHeadContext, usePanelHead } from './panel-head.tsx'
import { SectionHead } from './section-head.tsx'
import { AppSections } from './settings-app.tsx'
import { GeneralSection } from './settings-general.tsx'
import { KeysSection } from './settings-keys.tsx'
import { AppearanceSection, TerminalSection } from './settings-look.tsx'
import { Usage } from './usage-page.tsx'
import { SectionBody, sectionWaits } from './settings-waiting.tsx'
import { useReached } from './use-reached.ts'
import { ChosenMark } from '../motion/chosen-mark.tsx'
import { SearchField } from '../controls/fields.tsx'
import { useSmallWindow } from '../small-window/switch.ts'
import { VoiceSection } from '../voice/settings-voice.tsx'
import { useVoice } from '../voice/voice-context.tsx'
import { SmallWindowSection } from './settings-small-window.tsx'

/** The Localix Account: the window's own where the host signs in itself, else localixd's. */
function AccountPlace({ state }: { readonly state: ViewState }) {
  const { machines } = useSlots()
  return machines?.account === true ? (
    <OwnAccount account={state.account} />
  ) : (
    <AccountBody account={state.account} />
  )
}

function AboutPlace({ state }: { readonly state: ViewState }) {
  const { app } = useSlots()
  return app ? <AppSections app={app} state={state} /> : null
}

/** Each section's page. */
const BODIES: {
  readonly [P in SettingsPlace]: (props: {
    readonly state: ViewState
    /** The ask's number: Computers is made anew at each. */
    readonly n: number
  }) => ReactNode
} = {
  account: ({ state }) => <AccountPlace state={state} />,
  computers: ({ state, n }) => <MachinesPage key={n} state={state} />,
  agents: ({ state }) => <AgentsPanel state={state} />,
  usage: ({ state }) => <Usage state={state} />,
  general: ({ state }) => <GeneralSection state={state} />,
  appearance: () => <AppearanceSection />,
  voice: () => <VoiceSection />,
  terminal: () => <TerminalSection />,
  keyboard: () => <KeysSection />,
  'small-window': () => <SmallWindowSection />,
  about: ({ state }) => <AboutPlace state={state} />,
}

/** The sections this host has: no keys to record under a finger, no Small Window where none is
 *  beside the app, no About without an app. */
function usePlaces(): readonly SettingsPlace[] {
  const touch = useCoarse()
  const { app } = useSlots()
  const small = useSmallWindow()
  const voice = useVoice()
  return SETTINGS_PLACES.filter(
    (place) =>
      !(place === 'keyboard' && touch) &&
      !(place === 'small-window' && small === null) &&
      !(place === 'voice' && voice === null) &&
      !(place === 'about' && app === undefined),
  )
}

/** The sections whose name or words hold every word of `query`. */
function found(places: readonly SettingsPlace[], query: string): readonly SettingsPlace[] {
  return places.filter((place) =>
    matchesQuery(query, PLACE_WORDS[place].label, PLACE_WORDS[place].words),
  )
}

function Nav(props: {
  readonly places: readonly SettingsPlace[]
  readonly at: SettingsPlace
  readonly pick: (place: SettingsPlace) => void
  readonly close: (() => void) | undefined
}) {
  const [query, setQuery] = useState('')
  // A phone's top line says Settings with its Back, and its list is short enough to see whole:
  // no Back to App row and no search under it.
  const phone = usePhone()
  const shown = found(props.places, query)
  const groups = (['Account', 'App'] as const).map((group) => ({
    group,
    places: shown.filter((place) => PLACE_WORDS[place].group === group),
  }))
  return (
    <nav className="lx-settings-nav" aria-label="Settings">
      {props.close && !phone ? (
        <button type="button" className="lx-settings-leave" onClick={props.close}>
          <Icon name="back" />
          Back to App
        </button>
      ) : null}
      {phone ? null : (
        <SearchField query={query} set={setQuery} label="Search settings" hint="Search" />
      )}
      {groups.map(({ group, places }) =>
        places.length === 0 ? null : (
          <div key={group} className="lx-settings-group">
            <h2 className="lx-settings-group-name">{group}</h2>
            {places.map((place) => (
              <button
                key={place}
                type="button"
                className="lx-settings-place"
                aria-current={place === props.at ? 'page' : undefined}
                onClick={() => props.pick(place)}
              >
                {place === props.at ? (
                  <ChosenMark group="lx-settings-here" className="lx-settings-here" />
                ) : null}
                {/* A phone's rows are a phone's own settings list: the name alone, no glyph per
                    row, and a chevron saying each leads on to a page of its own. */}
                {phone ? null : <Icon name={PLACE_WORDS[place].icon} />}
                <span>{PLACE_WORDS[place].label}</span>
                {phone ? <Icon name="chevron-right" size={16} className="lx-settings-go" /> : null}
              </button>
            ))}
          </div>
        ),
      )}
      {shown.length === 0 ? <p className="lx-quiet lx-settings-none">Nothing matches.</p> : null}
    </nav>
  )
}

/** The sections' list bound to the one Settings: the side's, or the left of the two columns. */
export function SettingsNav(props: { readonly close?: (() => void) | undefined }) {
  const { place: at } = useSettingsAt()
  const places = usePlaces()
  return <Nav places={places} at={at} pick={(place) => askSettings(place)} close={props.close} />
}

/** A section's page comes in as it is chosen: a short fade and a small rise (only the fade under
 *  Reduce Motion), its scroll at its top. */
const PAGE_IN = { opacity: 0, y: 6 } as const
const PAGE_SHOWN = { opacity: 1, y: 0 } as const

/** The chosen section's page: its title and line, then what it holds; `back` at its head. */
function SettingsSectionPage(props: { readonly state: ViewState; readonly back?: ReactNode }) {
  const { place: at, n } = useSettingsAt()
  const words = PLACE_WORDS[at]
  // Where no panel frames it, the section's own head says the way down its pages.
  const outer = usePanelHead()
  const [path, setPath] = useState<readonly PanelHead[]>([])
  // The way down is the store's too, for a phone's top line to name the page shown.
  const claim = useCallback<ClaimHead>((next) => {
    setPath(next)
    putSectionPath(next)
  }, [])
  // Framed by a panel, the way down is the panel's to say; the section still hears it, so a page
  // of one thing (a computer) is headed by that thing, not by the list it was opened from.
  const told = useCallback<ClaimHead>(
    (next) => {
      setPath(next)
      outer?.(next)
    },
    [outer],
  )
  useEffect(() => () => putSectionPath([]), [])
  const reached = useReached(props.state.connection.phase)
  // Rows still on their way wait at their places, never an empty page or an answer said early.
  const body = (
    <SectionBody key={at} waits={sectionWaits(at, props.state, reached)}>
      {BODIES[at]({ state: props.state, n })}
    </SectionBody>
  )
  return (
    <motion.section
      key={at}
      className="lx-settings-page"
      aria-label={words.label}
      initial={PAGE_IN}
      animate={PAGE_SHOWN}
      transition={MOTION.item}
    >
      {props.back ?? null}
      <SectionHead
        title={words.label}
        lead={words.lead}
        path={outer === null ? path : []}
        page={outer === null ? null : (path.at(-1)?.title ?? null)}
      />
      <PanelHeadContext.Provider value={outer === null ? claim : told}>
        {body}
      </PanelHeadContext.Provider>
    </motion.section>
  )
}

/**
 * Settings in one place of its own (a panel over the screen, a phone's page): the list and the
 * section side by side, or, narrow, the list and then the section over it with Back. With the list
 * `aside`, in the window's side, the place is the section's alone.
 */
export function SettingsPage(props: {
  readonly state: ViewState
  /** Where Settings stands in place of the window's work: Back to App puts it away. */
  readonly close?: () => void
  readonly aside?: boolean
}) {
  const aside = props.aside === true
  // Narrow, whether a section's page stands over the list: an ask puts it there (`settings-at.ts`).
  const chosen = useSectionOver()
  const open = aside || chosen
  const frame = useRef<HTMLDivElement>(null)
  const phone = usePhone()
  const narrower = useNarrower(frame, NARROW_REM)
  const over = (phone || narrower) && open
  const head = useSectionHead(over)
  // A panel's head says the way back where there is one, and a phone's top line does (its title
  // and Back follow the section, `title-bar.tsx`); else the section draws its own Back.
  const back =
    head.owned || phone || aside ? null : (
      <button type="button" className="lx-settings-back" onClick={() => putSectionOver(false)}>
        <Icon name="back" />
        Settings
      </button>
    )
  return (
    <div ref={frame} className="lx-settings-frame" data-aside={aside || undefined}>
      <div className="lx-settings" data-open={open ? '' : undefined}>
        {aside ? null : <SettingsNav close={props.close} />}
        <PanelHeadContext.Provider value={head.inner}>
          <SettingsSectionPage state={props.state} back={back} />
        </PanelHeadContext.Provider>
      </div>
    </div>
  )
}

/** The width under which the section stands over the list (`prefs.css`, its container query). */
const NARROW_REM = 40

/**
 * The panel's head while Settings has a way back: narrow, the section standing over the list
 * (`over`) is a step, its pages' steps after it; wide, the list beside the section, its pages'
 * steps alone. `inner` is what its pages claim by; none where no panel gives a head.
 */
function useSectionHead(over: boolean): {
  readonly owned: boolean
  readonly inner: ClaimHead | null
} {
  const claim = usePanelHead()
  const { place } = useSettingsAt()
  const [inner, setInner] = useState<readonly PanelHead[]>([])
  const shown = over || inner.length > 0
  useLayoutEffect(() => {
    if (claim === null || !shown) return undefined
    const section = { title: PLACE_WORDS[place].label, back: () => putSectionOver(false) }
    claim(over ? [section, ...inner] : inner)
    return () => claim([])
  }, [claim, shown, over, place, inner])
  return { owned: claim !== null, inner: claim === null ? null : setInner }
}
