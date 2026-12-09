/**
 * Settings' Appearance: the colour mode as three small pictures of the app (light, dark, and the
 * system's, half of each), the text's size, and its font, each written in itself.
 */
import { CaseSensitive, Moon, Type } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { feel } from './haptics.ts'
import { prefs, type Font, type TextSize, type Theme } from './prefs.ts'
import { Section, Segmented } from './settings-parts.tsx'

const MODES: readonly { readonly value: Theme; readonly label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

const SIZES: readonly {
  readonly value: TextSize
  readonly label: string
  readonly style: object
}[] = [
  { value: 'small', label: 'Small', style: { fontSize: 13 } },
  { value: 'default', label: 'Default', style: { fontSize: 15 } },
  { value: 'large', label: 'Large', style: { fontSize: 17 } },
]

const FACES: readonly { readonly value: Font; readonly label: string; readonly style: object }[] = [
  { value: 'system', label: 'System', style: { fontFamily: "system-ui, 'Roboto', sans-serif" } },
  { value: 'inter', label: 'Inter', style: { fontFamily: "'Inter', sans-serif" } },
  { value: 'dm-sans', label: 'DM Sans', style: { fontFamily: "'DM Sans', sans-serif" } },
]

/** The app in small: a card with two lines of words and the send button, in a mode's colours. */
function ModePicture({ mode }: { readonly mode: Theme }) {
  return (
    <span className="phone-mode-picture" data-mode={mode} aria-hidden="true">
      <span className="phone-mode-card">
        <span className="phone-mode-line" />
        <span className="phone-mode-line" data-short="" />
        <span className="phone-mode-dot" />
      </span>
    </span>
  )
}

function ColorMode({ value }: { readonly value: Theme }) {
  return (
    <div className="phone-settings-block">
      <p className="phone-settings-block-head">
        <Moon className="size-[22px] stroke-[1.5] text-muted-foreground" />
        <span>Color mode</span>
      </p>
      <div role="radiogroup" aria-label="Color mode" className="phone-modes">
        {MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            role="radio"
            aria-checked={mode.value === value}
            className="phone-mode"
            onClick={() => {
              if (mode.value === value) return
              prefs.set({ theme: mode.value })
              feel('choice')
            }}
          >
            <ModePicture mode={mode.value} />
            <span className="phone-mode-label">{mode.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function Appearance() {
  const now = useSyncExternalStore(prefs.subscribe, prefs.get)
  return (
    <Section title="Appearance">
      <ColorMode value={now.theme} />
      <div className="phone-settings-block">
        <p className="phone-settings-block-head">
          <CaseSensitive className="size-[22px] stroke-[1.5] text-muted-foreground" />
          <span>Text size</span>
        </p>
        <Segmented
          label="Text size"
          options={SIZES}
          value={now.text}
          choose={(text) => prefs.set({ text })}
        />
      </div>
      <div className="phone-settings-block">
        <p className="phone-settings-block-head">
          <Type className="size-[22px] stroke-[1.5] text-muted-foreground" />
          <span>Font</span>
        </p>
        <Segmented
          label="Font"
          options={FACES}
          value={now.font}
          choose={(font) => prefs.set({ font })}
        />
      </div>
    </Section>
  )
}
