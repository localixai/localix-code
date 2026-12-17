/**
 * Settings' localixd where the host's app keeps it (`Slots.keeper`), on This Computer's page: Check
 * for Updates with what it came to and the last update that failed; while there is no copy, its
 * setting up (Set Up). The engine's state and its Restart are the page's own first line
 * (`machine-section.tsx`), said once; the copy the chats use, where it is from, is a row under
 * Advanced (`KeptCopyRow`) that shows it in the Finder.
 */
import { SettingsRow } from '@localix-code/ui-kit'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { Row } from './daemon-rows.tsx'
import type { Keeper, KeeperTold } from './keeper.ts'
import { capital, keeperTitle, updatedWords } from './keeper.ts'

/** What the person asked is under way, or what it came to. */
type Asked = { readonly busy: string } | { readonly said: string } | null

/** Runs `work`, saying `busy` while it runs and its words or its failure after. */
function useAsk() {
  const [asked, setAsked] = useState<Asked>(null)
  const ask = (busy: string, work: () => Promise<string | null>) => {
    setAsked({ busy })
    work().then(
      (said) => setAsked(said === null ? null : { said }),
      (error: unknown) => setAsked({ said: String(error) }),
    )
  }
  return { asked, ask, busy: asked !== null && 'busy' in asked }
}

/** The last Check for Updates, from Settings or the app menu: under way, or what it came to. */
let checked: Asked = null
const checkers = new Set<() => void>()
const setChecked = (next: Asked) => {
  checked = next
  for (const heard of checkers) heard()
}
const followChecked = (heard: () => void) => {
  checkers.add(heard)
  return () => void checkers.delete(heard)
}

/** Looks for a newer localixd now (Settings' button, the app menu's Check for Updates…). */
export function checkForUpdates(keeper: Keeper): void {
  if (checked !== null && 'busy' in checked) return
  setChecked({ busy: 'Checking for updates…' })
  keeper.update().then(
    (updated) => setChecked({ said: updatedWords(updated) }),
    (error: unknown) => setChecked({ said: String(error) }),
  )
}

/** What an ask says: its words while under way, else what it came to. */
const said = (one: Asked): string | null =>
  one === null ? null : 'busy' in one ? one.busy : one.said

/** The copy the chats use, under This Computer's Advanced: where it is from, shown in the
 *  Finder; nothing while there is none. */
export function KeptCopyRow(props: { readonly keeper: Keeper; readonly told: KeeperTold }) {
  const used = props.told.used
  if (used === null) return null
  return (
    <Row
      name="Show Copy in Finder"
      detail={capital(used.from)}
      open={() => void props.keeper.reveal()}
    />
  )
}

export function KeeperRows(props: { readonly keeper: Keeper; readonly told: KeeperTold }) {
  const { keeper, told } = props
  const { asked, ask, busy } = useAsk()
  const check = useSyncExternalStore(followChecked, () => checked)
  const found = told.used !== null
  const checking = check !== null && 'busy' in check
  const working = busy || checking || told.installing !== null
  const line = said(asked) ?? said(check) ?? told.failed
  return (
    <>
      {found ? null : (
        <SettingsRow
          label={keeperTitle(told)}
          hint={told.looking ? null : 'Localix Code sets up what runs your agents by itself.'}
          inline
        >
          <Button
            look="ink"
            disabled={working || told.looking}
            onClick={() => ask('Setting Up…', () => keeper.install().then(() => null))}
          >
            Set Up
          </Button>
        </SettingsRow>
      )}
      {found ? (
        <SettingsRow
          label="Updates"
          hint={
            <span
              role="status"
              className={
                told.failed !== null && line === told.failed ? 'lx-pref-failed' : undefined
              }
            >
              {line ??
                (told.installing === null
                  ? 'Localix Code keeps the copy it installed up to date.'
                  : 'Updating…')}
            </span>
          }
          inline
        >
          <Button disabled={working} onClick={() => checkForUpdates(keeper)}>
            Check for Updates
          </Button>
        </SettingsRow>
      ) : line ? (
        <p className="lx-settings-row-hint" role="status">
          {line}
        </p>
      ) : null}
    </>
  )
}
