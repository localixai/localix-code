/**
 * One shortcut in Settings, on the shared settings row: its name, a quiet note where a browser
 * tab keeps the key or another shortcut shares it, and on the right the reset (once changed) and
 * the chord as keycaps. Pressing the chord records a new one; the question of a chord another
 * shortcut has stands under the row (`KeyAsk`).
 */
import { SettingsRow } from '@localix-code/ui-kit'

import { Button } from '../controls/button.tsx'
import type { WorkspaceKey } from '../workspace/key-table.ts'
import { keptByTab } from '../workspace/key-table.ts'
import { keyCaps, keyLabel } from '../workspace/keys.ts'
import { moveKey, resetKey } from '../workspace/shortcuts.ts'
import type { Asking, RecordHint } from './key-recorder.ts'
import { Reset } from './settings-controls.tsx'

export interface KeyRowProps {
  readonly shortcut: WorkspaceKey
  /** Its chord in effect, null when it has none. */
  readonly keys: string | null
  readonly changed: boolean
  /** The other shortcuts its chord is also: only one of them works. */
  readonly sharing: readonly WorkspaceKey[]
  /** What its chip says while it records; absent while it does not. */
  readonly recording: RecordHint | undefined
  readonly toggle: () => void
  readonly stop: () => void
  readonly mac: boolean
}

/** The row's quiet line: a chord shared with another shortcut, or one a browser tab keeps. */
function note(props: KeyRowProps) {
  if (props.sharing.length > 0) {
    const titles = props.sharing.map((other) => other.title).join(', ')
    return <span className="lx-pref-key-clash">Also {titles}: only one works.</span>
  }
  if (keptByTab(props.shortcut) && !props.changed) {
    return 'A browser tab keeps this key; an installed app’s window has it.'
  }
  return undefined
}

/** What the chip holds: the keycaps, the words while recording, or None. */
function Chord(props: KeyRowProps) {
  if (props.recording !== undefined) return <>{props.recording.text}</>
  if (props.keys === null) return <>None</>
  return (
    <span className="lx-pref-caps" aria-hidden="true">
      {keyCaps(props.keys, props.mac).map((cap, at) => (
        <kbd key={at} className="lx-keycap">
          {cap}
        </kbd>
      ))}
    </span>
  )
}

const STATES = { rec: 'rec', none: 'none', keys: 'keys' } as const

export function KeyRow(props: KeyRowProps) {
  const { shortcut, keys, mac } = props
  const written = keys === null ? 'none' : keyLabel(keys, mac)
  const recording = props.recording !== undefined
  const state = recording ? STATES.rec : keys === null ? STATES.none : STATES.keys
  const hint = note(props)
  const given = shortcut.keys === null ? 'None' : keyLabel(shortcut.keys, mac)
  return (
    <SettingsRow label={shortcut.title} {...(hint === undefined ? {} : { hint })} inline>
      <span className="lx-pref-control">
        <Reset
          shown={props.changed}
          title={shortcut.title}
          to={given}
          reset={() => resetKey(shortcut.id)}
        />
        <button
          type="button"
          className="lx-pref-chord"
          data-state={state}
          data-short={props.recording?.short || undefined}
          data-clash={props.sharing.length > 0 || undefined}
          aria-label={`${shortcut.title}: ${written}. Press to change`}
          aria-pressed={recording}
          title={
            recording
              ? `Press Esc to cancel or ${mac ? '⌫' : 'Backspace'} to remove the shortcut`
              : `Default: ${given}`
          }
          onClick={(event) => {
            event.currentTarget.focus()
            props.toggle()
          }}
          onBlur={() => (recording ? props.stop() : undefined)}
        >
          <Chord {...props} />
        </button>
      </span>
    </SettingsRow>
  )
}

/** The question of a chord another shortcut has, under the row that asked for it. */
export function KeyAsk(props: {
  readonly asking: Asking
  readonly title: string
  readonly cancel: () => void
  readonly mac: boolean
}) {
  const { asking } = props
  const chord = keyLabel(asking.keys, props.mac)
  return (
    <div className="lx-pref-ask" role="group" aria-label={`${chord} is taken`}>
      <p className="lx-pref-ask-words">
        {chord} is {asking.owner.title}’s. Give it to {props.title}?
      </p>
      <Button small onClick={props.cancel}>
        Cancel
      </Button>
      <Button
        small
        look="ink"
        onClick={() => {
          moveKey(asking.id, asking.keys, asking.owner.id)
          props.cancel()
        }}
      >
        Use Here
      </Button>
    </div>
  )
}
