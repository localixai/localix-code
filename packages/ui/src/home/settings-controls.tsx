/**
 * The rows of the Settings page, each the shared settings row (`@localix-code/ui-kit`): the
 * colour mode as three small pictures of the window, a setting with a pop-up of its choices, the
 * terminals' size with − and + and a sample in the code font. A reset shows beside a setting once
 * it differs from the default. In a phone's window a choice is a phone's own row: its name over
 * the value it holds, the whole row opening the system's picker.
 */
import { SettingsRow } from '@localix-code/ui-kit'
import { useId, useSyncExternalStore } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import type { Preferences } from '../lib/preferences.ts'
import { setPreference, THEMES } from '../lib/preferences.ts'
import { FONT, keepFont, keptFont, watchFont } from '../terminals/terminal-pad.ts'

export type Choices = readonly (readonly [string, string])[]

const THEME_WORDS = { system: 'System', light: 'Light', dark: 'Dark' } as const

/**
 * A setting's reset, before its control: shown once the setting differs from its default, and
 * keeping its place unseen otherwise so the column of controls stays straight. Every row of
 * Settings that can be reset uses it, the shortcuts' too.
 */
export function Reset(props: {
  readonly shown: boolean
  readonly title: string
  readonly to: string
  readonly reset: () => void
}) {
  return (
    <IconButton
      icon="undo"
      size="sm"
      label={`Reset ${props.title}`}
      title={`Reset to ${props.to}`}
      className="lx-pref-reset"
      data-shown={props.shown || undefined}
      tabIndex={props.shown ? 0 : -1}
      onClick={props.reset}
    />
  )
}

/** A setting with its words, and a pop-up of its choices. */
export function Choice(props: {
  readonly title: string
  readonly note?: string
  readonly value: string
  readonly initial: string
  readonly choices: Choices
  readonly set: (value: string) => void
}) {
  const id = useId()
  const phone = usePhoneWindow()
  const wordsOf = (key: string) => props.choices.find(([at]) => at === key)?.[1] ?? ''
  const select = (
    <select
      id={id}
      className="lx-select"
      data-over={phone || undefined}
      value={props.value}
      onChange={(event) => props.set(event.target.value)}
    >
      {props.choices.map(([key, words]) => (
        <option key={key} value={key}>
          {words}
        </option>
      ))}
    </select>
  )
  // A phone's row says its value at its end with a chevron, as a phone's own settings do, its
  // hint under its name; the picker, laid over the whole row unseen, opens at a touch anywhere on
  // it, and the system's own list is the way back to the default.
  if (phone)
    return (
      <SettingsRow label={props.title} labelFor={id} hint={props.note} inline>
        <span className="lx-settings-choice" aria-hidden="true">
          {wordsOf(props.value)}
          <Icon name="chevron-down" size={14} />
        </span>
        {select}
      </SettingsRow>
    )
  return (
    <SettingsRow label={props.title} labelFor={id} hint={props.note}>
      <span className="lx-pref-control">
        <Reset
          shown={props.value !== props.initial}
          title={props.title}
          to={wordsOf(props.initial)}
          reset={() => props.set(props.initial)}
        />
        {select}
      </span>
    </SettingsRow>
  )
}

/**
 * The colour mode as three small pictures of the window: as the system is (light and dark side
 * by side), light, dark. Each picture is drawn in the page's own colours, its scheme set on it.
 */
export function ColorMode({ theme }: { readonly theme: Preferences['theme'] }) {
  return (
    <SettingsRow label="Color mode" hint="Light, dark, or as the system is.">
      <span className="lx-modes" role="radiogroup" aria-label="Color mode">
        {THEMES.map((each) => (
          <button
            key={each}
            type="button"
            role="radio"
            aria-checked={each === theme}
            aria-label={THEME_WORDS[each]}
            title={THEME_WORDS[each]}
            className="lx-mode"
            data-mode={each}
            onClick={() => setPreference('theme', each)}
          >
            <Miniature scheme={each === 'dark' ? 'dark' : 'light'} />
            {each === 'system' ? <Miniature scheme="dark" half /> : null}
          </button>
        ))}
      </span>
    </SettingsRow>
  )
}

/** The window in small: its side, a few lines of a chat, the field to type in. */
function Miniature(props: { readonly scheme: 'light' | 'dark'; readonly half?: boolean }) {
  return (
    <span className="lx-mini" data-scheme={props.scheme} data-half={props.half || undefined}>
      <span className="lx-mini-side" />
      <span className="lx-mini-body">
        <span className="lx-mini-line" />
        <span className="lx-mini-line" data-short="" />
        <span className="lx-mini-line" data-mine="" />
        <span className="lx-mini-field" />
      </span>
    </span>
  )
}

/** The terminals' font size: − and + by one, and two lines of a shell in the code font at it. */
export function FontSize() {
  const size = useSyncExternalStore(watchFont, keptFont)
  const sample = (
    <span className="lx-pref-sample" aria-hidden="true" style={{ fontSize: `${size}px` }}>
      <span className="lx-pref-sample-path">~/project</span>{' '}
      <span className="lx-pref-sample-dim">$</span>
      {' cargo test\nrunning 230 tests  '}
      <span className="lx-pref-sample-path">ok</span>
      {'  0O 1lI {}[]=> ->'}
    </span>
  )
  return (
    <SettingsRow label="Terminal font size" hint={sample} inline>
      <span className="lx-pref-control">
        <Reset
          shown={size !== FONT.first}
          title="Terminal font size"
          to={`${FONT.first} px`}
          reset={() => keepFont(FONT.first)}
        />
        <span className="lx-stepper" role="group" aria-label="Terminal font size">
          <button
            type="button"
            aria-label="Smaller"
            disabled={size <= FONT.least}
            onClick={() => keepFont(size - 1)}
          >
            <Icon name="minus" size={12} />
          </button>
          <span aria-live="polite">{size} px</span>
          <button
            type="button"
            aria-label="Larger"
            disabled={size >= FONT.most}
            onClick={() => keepFont(size + 1)}
          >
            <Icon name="plus" size={12} />
          </button>
        </span>
      </span>
    </SettingsRow>
  )
}
