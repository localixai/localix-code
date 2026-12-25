/**
 * How the computer's devices are said wherever they are listed (TERM-183): each one's glyph and the
 * line under its name, their order, and the ones that can be made here.
 */
import type { Device, DeviceState, MadeSystem } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'

/** A device's system as a person says it. */
const SYSTEMS: Readonly<Record<string, string>> = {
  ios: 'iPhone',
  android: 'Android',
  macos: 'Mac',
  linux: 'Linux',
}
const systemOf = (os: string): string => SYSTEMS[os] ?? os

/** What a row says of a device after its system; a stopped one says nothing more. */
const STATES: { readonly [S in DeviceState]: string | null } = {
  running: 'Running',
  starting: 'Starting',
  stopped: null,
}
/** Those that run first, then those on their way. */
const RANK: { readonly [S in DeviceState]: number } = { running: 0, starting: 1, stopped: 2 }

const GLYPHS: Readonly<Record<string, IconName>> = {
  ios: 'phone',
  android: 'phone',
  macos: 'computer',
  linux: 'server',
}
/** A device's glyph, by its system. */
export const glyphOf = (os: string, size: number): ReactNode => (
  <Icon name={GLYPHS[os] ?? 'computer'} size={size} />
)

/** The devices that can be made here, as the places that offer them say them. */
export const NEW: {
  readonly [S in MadeSystem]: {
    /** Its row, and what it needs or takes. */
    readonly name: string
    readonly about: string
    /** As a sentence has it. */
    readonly one: string
    readonly the: string
    readonly takes?: string
  }
} = {
  ios: {
    name: 'New iPhone',
    about: 'With Xcode on this computer',
    one: 'an iPhone',
    the: 'The iPhone',
  },
  android: {
    name: 'New Android Phone',
    about: 'With Android Studio on this computer',
    one: 'an Android phone',
    the: 'The Android phone',
  },
  linux: {
    name: 'New Linux Machine',
    about: 'Ubuntu, downloaded for the first one',
    one: 'a Linux machine',
    the: 'The Linux machine',
    takes: 'The first one downloads Ubuntu, which takes a few minutes.',
  },
}

/** What stands under a device's name. */
export const aboutOf = ({ os, state }: Device): string =>
  [systemOf(os), STATES[state]].filter((part) => part !== null).join(' · ')

/** The devices in the order of a list. */
export const inOrder = (devices: readonly Device[]): readonly Device[] =>
  devices.toSorted((one, two) => RANK[one.state] - RANK[two.state])
