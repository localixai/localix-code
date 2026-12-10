/**
 * The localixd panel, over the screen: one place to see and manage the daemon every client speaks
 * to, the same in each host. On its first page: localixd's state with Restart (`Status`); the
 * agents, the starred models and the plans' usage, each one row that opens it; the chat's
 * settings, kept by localixd for every client; the log and what localixd says of itself, one
 * step away. Each detail is a page inside the panel with Back. Everything shown is localixd's
 * word, read by the core; nothing here asks which host the page runs in. Harnesses are opaque
 * data: nothing branches on one (S21).
 */
import type { ViewState } from '@localix-code/contracts'
import { useState } from 'react'

import { useDaemonActions } from '../abilities.tsx'
import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { DevicePage } from './account-device.tsx'
import { AccountPage, AccountRow } from './account-section.tsx'
import { ChatSettings, CommitRules } from './chat-settings.tsx'
import { DaemonLog } from './daemon-log.tsx'
import { Group, Page, Row } from './daemon-rows.tsx'
import { AboutPage, Status } from './machine-section.tsx'

type Shown = 'main' | 'starred' | 'log' | 'about' | 'account' | { readonly device: string }

/** The agents as their row says them: the first two names and how many more. */
export function agentsSaid(names: readonly string[]): string {
  if (names.length === 0) return 'None'
  const first = names.slice(0, 2).join(', ')
  return names.length > 2 ? `${first} +${names.length - 2}` : first
}

/** A starred value's harness (its first part) and the model after it. */
function split(value: string): { readonly harness: string; readonly model: string } {
  const cut = value.indexOf('/')
  return cut < 0
    ? { harness: '', model: value }
    : { harness: value.slice(0, cut), model: value.slice(cut + 1) }
}

function StarredPage(props: { readonly state: ViewState; readonly back: () => void }) {
  const host = useHost()
  const names = new Map(props.state.connection.harnesses.map((h) => [h.id as string, h.name]))
  const { favourites } = props.state
  return (
    <Page title="Starred Models" back={props.back}>
      {favourites.length === 0 ? (
        <p className="lx-dpage-said">Star a model in the model picker to keep it here.</p>
      ) : (
        <Group>
          {favourites.map((value) => {
            const { harness, model } = split(value)
            return (
              <li key={value} className="lx-setting lx-dstar">
                <span className="lx-setting-name">{model}</span>
                <span className="lx-setting-value">{names.get(harness) ?? harness}</span>
                <IconButton
                  icon="cross"
                  size="sm"
                  label={`Unstar ${model}`}
                  onClick={() => host.post({ type: 'model.favorite', value, on: false })}
                />
              </li>
            )
          })}
        </Group>
      )}
    </Page>
  )
}

export function DaemonPanel(props: {
  readonly state: ViewState
  readonly showAgents: () => void
  readonly showUsage: () => void
}) {
  const host = useHost()
  const offered = useDaemonActions()
  const [shown, show] = useState<Shown>('main')
  const { state } = props
  const back = () => show('main')
  const { machine } = state
  const ready = state.connection.phase === 'ready'
  if (shown === 'starred') return <StarredPage state={state} back={back} />
  if (shown === 'log') return <DaemonLog state={state} back={back} />
  if (shown === 'about' && machine) return <AboutPage machine={machine} back={back} />
  if (shown === 'account')
    return (
      <AccountPage account={state.account} openDevice={(device) => show({ device })} back={back} />
    )
  if (typeof shown === 'object') {
    const device = state.account.devices.find((one) => one.id === shown.device)
    // A device gone from the account (removed here or elsewhere) leaves its page.
    if (device) return <DevicePage device={device} back={() => show('account')} />
  }
  const starred = state.favourites.length
  const log =
    machine && ready
      ? () => show('log')
      : offered.includes('logs')
        ? () => host.post({ type: 'daemon', action: 'logs' })
        : null
  return (
    <div className="lx-dpanel">
      <Status state={state} />
      <AccountRow account={state.account} open={() => show('account')} />
      <Group>
        <Row
          name="Agents"
          value={agentsSaid(state.connection.harnesses.map((h) => h.name))}
          open={props.showAgents}
        />
        <Row
          name="Starred Models"
          value={starred === 0 ? 'None' : String(starred)}
          open={() => show('starred')}
        />
        <Row name="Plan Usage" open={props.showUsage} />
      </Group>
      <ChatSettings state={state} />
      <CommitRules text={state.settings.commitInstructions} />
      <Group>
        {log ? <Row name="Log" open={log} /> : null}
        {machine ? <Row name="About localixd" open={() => show('about')} /> : null}
        {offered.includes('settings') ? (
          <Row
            name="More Settings"
            open={() => host.post({ type: 'daemon', action: 'settings' })}
          />
        ) : null}
      </Group>
    </div>
  )
}
