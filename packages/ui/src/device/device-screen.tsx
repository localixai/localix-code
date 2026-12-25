/**
 * A running device's live screen in its tab (TERM-183): its picture as large as the tab holds, with
 * the pointer and the keys on it (`screen-hands.ts`), and under it one quiet row of what the
 * device's own body has: a phone's Home, Back, Lock and Rotate, and Stop at the end. While its way
 * is made anew the last picture stands; ended, the place says why.
 */
import type { DeviceButton, ScreenStanding, ScreenState } from '@localix-code/contracts'
import type { ReactNode, RefObject } from 'react'
import { useRef, useSyncExternalStore } from 'react'

import { IconButton } from '../controls/button.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { COARSE_QUERY, matches } from '../lib/screen.ts'
import type { LiveScreen } from './devices-port.ts'
import { cornerOf } from './screen-corner.ts'
import { FIELD_HOLDS, useScreenKeys, useScreenPointer, useScreenWheel } from './screen-hands.ts'
import { useScreenPlace } from './screen-place.ts'

const BUTTONS: {
  readonly [B in DeviceButton]: { readonly icon: IconName; readonly label: string }
} = {
  home: { icon: 'home', label: 'Home' },
  back: { icon: 'back', label: 'Back' },
  recents: { icon: 'recents', label: 'Recent Apps' },
  lock: { icon: 'lock', label: 'Lock' },
  volumeUp: { icon: 'plus', label: 'Volume Up' },
  volumeDown: { icon: 'minus', label: 'Volume Down' },
  rotate: { icon: 'rotate', label: 'Rotate' },
}

/** The buttons a device's body has; a computer's has none a window should press. */
const BODY: Readonly<Record<string, readonly DeviceButton[]>> = {
  ios: ['home', 'lock', 'rotate'],
  android: ['back', 'home', 'recents', 'lock', 'rotate'],
}

/** The picture, with the pointer and the keys on it. */
function Picture(props: {
  readonly screen: LiveScreen
  readonly name: string
  readonly os: string
  readonly size: { readonly width: number; readonly height: number } | null
  /** How round the device's own screen is, in points of the picture; null where not known. */
  readonly corner: number | null
  readonly frame: RefObject<HTMLDivElement | null>
  readonly field: RefObject<HTMLTextAreaElement | null>
}) {
  const { screen, name, size, corner, frame, field } = props
  const pointer = useScreenPointer(screen.act, props.os)
  useScreenWheel(frame, screen.act)
  const keys = useScreenKeys(screen.act)
  return (
    <div
      ref={frame}
      className="lx-device-picture"
      style={{ ...size, ...(corner === null ? {} : { borderRadius: corner }) }}
      {...pointer}
      onPointerDown={(event) => {
        // A finger's tap is the device's: its keyboard here is asked for by the row's button.
        if (event.pointerType !== 'touch') {
          event.preventDefault()
          field.current?.focus({ preventScroll: true })
        }
        pointer.onPointerDown(event)
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <textarea
        ref={field}
        className="lx-tty-field"
        aria-label={`${name}’s screen`}
        defaultValue={FIELD_HOLDS}
        rows={1}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        {...keys}
      />
    </div>
  )
}

function Row(props: {
  readonly os: string
  readonly press: (button: DeviceButton) => void
  readonly keyboard: () => void
  readonly stop: () => void
}) {
  return (
    <div className="lx-device-row" role="toolbar" aria-label="Device">
      {(BODY[props.os] ?? []).map((button) => (
        <IconButton key={button} {...BUTTONS[button]} onClick={() => props.press(button)} />
      ))}
      {matches(COARSE_QUERY) ? (
        <IconButton icon="keyboard" label="Show Keyboard" onClick={props.keyboard} />
      ) : null}
      <IconButton icon="stop-round" label="Stop Device" onClick={props.stop} />
    </div>
  )
}

/** Whether the picture is worth drawing as things stand: its last one stays while the way is
 *  made anew. */
const DRAWN: { readonly [K in ScreenStanding['kind']]: boolean } = {
  opening: true,
  live: true,
  lost: true,
  ended: false,
}

const useScreen = (screen: LiveScreen): ScreenState =>
  useSyncExternalStore(screen.follow, screen.now)

export function DeviceScreen(props: {
  readonly screen: LiveScreen
  readonly name: string
  /** The device's system, until its screen says its own. */
  readonly os: string
  readonly stop: () => void
  /** What stands in the picture's place once it ended, with why where there is one. */
  readonly ended: (why: string | null) => ReactNode
}) {
  const { screen, name } = props
  const { standing, shape } = useScreen(screen)
  const slot = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const size = useScreenPlace(screen, shape, slot, frame)
  const os = shape?.os || props.os
  const corner = size === null ? null : cornerOf(shape, size)
  const drawn = DRAWN[standing.kind]
  return (
    <div className="lx-device" data-standing={standing.kind}>
      <div ref={slot} className="lx-device-place" hidden={!drawn}>
        <Picture {...{ screen, name, os, size, corner, frame, field }} />
      </div>
      {drawn ? null : props.ended(whyOf(standing))}
      {drawn && shape !== null ? (
        <Row
          os={os}
          press={(button) => screen.act({ kind: 'button', name: button })}
          keyboard={() => field.current?.focus()}
          stop={props.stop}
        />
      ) : null}
    </div>
  )
}

const whyOf = (standing: ScreenStanding): string | null => ('why' in standing ? standing.why : null)
