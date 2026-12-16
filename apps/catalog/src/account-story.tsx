/**
 * The window's own Localix Account as Settings draws it where the host signs in itself
 * (`OwnAccount`, a browser), each state the fixtures have a specimen (`OWN_ACCOUNTS`).
 */
import { OWN_ACCOUNTS } from '@localix-code/fixtures'
import type { UiHost } from '@localix-code/ui'
import { HostProvider } from '@localix-code/ui'
import { OwnAccount, SlotsProvider } from '@localix-code/ui/catalog'

import { Specimen, Specimens } from './specimen.tsx'

const host = { post: () => undefined } as unknown as UiHost
const machines = { list: [], current: '', pick: () => undefined, self: 'This browser' }

/** One state alone, as a person has the screen (`&at=<its place in the list>`); none: all. */
function chosen(): typeof OWN_ACCOUNTS {
  const at = new URLSearchParams(location.search).get('at')
  const one = at === null ? undefined : OWN_ACCOUNTS[Number(at)]
  return one === undefined ? OWN_ACCOUNTS : [one]
}

export function AccountStates() {
  return (
    <HostProvider value={host}>
      <SlotsProvider value={{ machines }}>
        <Specimens>
          {chosen().map(([name, account]) => (
            <Specimen key={name} name={name}>
              <div className="catalog-wide catalog-column">
                <OwnAccount account={account} />
              </div>
            </Specimen>
          ))}
        </Specimens>
      </SlotsProvider>
    </HostProvider>
  )
}
