/**
 * About This Machine, one step from the machine's page: what the machine says of itself (its
 * connection, system, host name, hardware, projects) and what localixd says of itself (its
 * version, protocol, updates, folder, program, where it listens, its store). Facts only: what can
 * be done to the machine stands on its page, not here.
 */
import type { ViewState } from '@localix-code/contracts'

import { FactRow, Group, Page } from '../home/daemon-rows.tsx'
import { factsOf } from '../home/machine-section.tsx'
import { machineFacts } from './machine-facts.ts'
import type { MachineEntry } from './machine-list.ts'

/** The machine's line on its page's About row: its system, as short as it reads. */
export function systemSaid(state: ViewState, entry: MachineEntry): string {
  const facts = new Map(machineFacts(state, entry, Date.now()))
  return facts.get('System') ?? ''
}

export function MachineAbout(props: {
  readonly state: ViewState
  readonly entry: MachineEntry
  readonly back: () => void
}) {
  const { state, entry } = props
  // The agents have a page of their own; the rest of the machine's facts read here.
  const facts = machineFacts(state, entry, Date.now()).filter(([name]) => name !== 'Agents')
  return (
    <Page title="About This Machine" back={props.back}>
      <Group>
        {facts.map(([name, value]) => (
          <FactRow key={name} name={name} value={value} />
        ))}
      </Group>
      {state.machine ? (
        <Group head="localixd">
          {factsOf(state.machine).map(([name, value]) => (
            <FactRow key={name} name={name} value={value} />
          ))}
        </Group>
      ) : null}
    </Page>
  )
}
