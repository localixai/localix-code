/**
 * Settings' localixd where the host's app keeps it (`Slots.keeper`): which copy the chats speak to,
 * where it is from and its path, the last update that failed, Show in Finder and Restart localixd
 * (its shared daemon stopped, so the next connection starts it anew: the repair); when there is
 * none, Install localixd; and Check for Updates with what it came to. A secondary action is an icon
 * alone, its words its tooltip.
 */
import { SettingsRow } from '@localix-code/ui-kit'
import { useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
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

/** The copy's line under the title: where it is from and its path, or what to do with none. */
function CopyHint({ told }: { readonly told: KeeperTold }) {
  const used = told.used
  if (used === null)
    return told.looking ? null : <>Localix Code installs the signed release into ~/.localixd.</>
  return (
    <>
      {capital(used.from)}: <span className="lx-pref-path">{used.shown}</span>
    </>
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
      <SettingsRow label={keeperTitle(told)} hint={<CopyHint told={told} />} inline>
        {found ? (
          <span className="lx-keeper-acts">
            <IconButton icon="folder" label="Show in Finder" onClick={() => void keeper.reveal()} />
            <IconButton
              icon="retry"
              label="Restart localixd"
              disabled={working}
              onClick={() => ask('Restarting localixd…', () => keeper.restart().then(() => null))}
            />
          </span>
        ) : (
          <Button
            look="ink"
            disabled={working || told.looking}
            onClick={() => ask('Installing localixd…', () => keeper.install().then(() => null))}
          >
            Install localixd
          </Button>
        )}
      </SettingsRow>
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
              {line ?? 'Localix Code keeps the copy it installed up to date.'}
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
