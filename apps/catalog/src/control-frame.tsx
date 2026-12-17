/**
 * A primitive alone (`?control=<name>`): its page of states (`control-pages.tsx`,
 * `control-pages-more.tsx`), on the window's ground, as every product draws it.
 */
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { Buttons, Fields, IconButtons, SegmentedRows, Switches } from './control-pages.tsx'
import {
  Commands,
  Folds,
  Limits,
  Lists,
  Menus,
  Progress,
  SettingsRows,
} from './control-pages-more.tsx'
import { AccountStates } from './account-story.tsx'
import { Alerts } from './alert-frame.tsx'
import { DevicesStory } from './devices-story.tsx'
import { PhoneInstall } from './phone-story.tsx'

/** Each primitive's page, by name, in the order the catalogue lists them. */
export const CONTROLS: Readonly<
  Record<string, { readonly label: string; readonly draw: () => ReactNode }>
> = {
  buttons: { label: 'Buttons', draw: () => <Buttons /> },
  'icon-buttons': { label: 'Icon buttons', draw: () => <IconButtons /> },
  switches: { label: 'Switches', draw: () => <Switches /> },
  segmented: { label: 'Segmented', draw: () => <SegmentedRows /> },
  fields: { label: 'Fields and codes', draw: () => <Fields /> },
  menus: { label: 'Menus', draw: () => <Menus /> },
  lists: { label: 'Option lists', draw: () => <Lists /> },
  commands: { label: 'Lines to copy', draw: () => <Commands /> },
  progress: { label: 'Progress and loading', draw: () => <Progress /> },
  folds: { label: 'Folds', draw: () => <Folds /> },
  settings: { label: 'Settings rows', draw: () => <SettingsRows /> },
  limits: { label: 'Plan limits', draw: () => <Limits /> },
  alerts: { label: 'Lines over the composer', draw: () => <Alerts /> },
  account: { label: 'The window’s own account', draw: () => <AccountStates /> },
  devices: { label: 'A machine’s devices', draw: () => <DevicesStory /> },
  'phone-install': { label: 'Phone: first server setup', draw: () => <PhoneInstall /> },
}

export function drawControl(root: HTMLElement, name: string): void {
  root.className = 'lx-ground catalog-page'
  const page = CONTROLS[name]
  createRoot(root).render(page ? page.draw() : <p>No primitive {name}.</p>)
}
