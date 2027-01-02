/**
 * About This Machine, one step from the machine's page: what the machine says of itself (its
 * connection, system, host name, hardware, projects) and what localixd says of itself (its
 * version, protocol, updates, folder, program, where it listens, its store). Facts only: what can
 * be done to the machine stands on its page, not here.
 */
import type { ViewState } from '@localix-code/contracts'

import { Page } from '../home/panel-page.tsx'
import { FactRow, Group } from '../controls/setting-rows.tsx'
import { factsOf } from '../home/machine-section.tsx'
import { machineFacts } from './machine-facts.ts'
import type { MachineEntry } from './machine-list.ts'

export function MachineAbout(props: {
  readonly state: ViewState
  readonly entry: MachineEntry
  readonly back: () => void
}) {
  const { state, entry } = props
  const facts = machineFacts(state, entry, Date.now())
  return (
    <Page title="About This Computer" back={props.back}>
      <Group>
        {facts.map(([name, value]) => (
          <FactRow key={name} name={name} value={value} />
        ))}
      </Group>
      {state.machine ? (
        <Group head="Engine">
          {factsOf(state.machine).map(([name, value]) => (
            <FactRow key={name} name={name} value={value} />
          ))}
        </Group>
      ) : null}
    </Page>
  )
}
