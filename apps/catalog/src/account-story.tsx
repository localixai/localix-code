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

export function AccountStates() {
  return (
    <HostProvider value={host}>
      <SlotsProvider value={{ machines }}>
        <Specimens>
          {OWN_ACCOUNTS.map(([name, account]) => (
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
