/**
 * An account with no machine on, as a new chat says it on every host (TERM-122), in the first
 * screen's look (`FirstLook`) with its cards (`Way`). Machines the account's log holds that are
 * all off: one line saying so, a card for each that breathes while it is awaited (it shows by
 * itself once on), and Add Another Computer. None yet: This Mac, the app to download, and Another
 * Computer, one command in its terminal (the host's Add Machine dialog).
 */
import { MAC_DOWNLOAD } from '@localix-code/contracts'

import { either } from '../welcome/gate.tsx'
import { FirstLook } from './first-screen.tsx'
import { Way } from './where-choice.tsx'

export function InstallFirst(props: {
  /** The account's machines by name, all off; none when it has none yet. */
  readonly offline?: readonly string[]
  /** Opens the host's Add Machine dialog. */
  readonly add: () => void
}) {
  const offline = props.offline ?? []
  const off = offline.length > 0
  return (
    <div className="lx-first">
      <div className="lx-first-step">
        <FirstLook
          lead={
            off
              ? `${either(offline)} ${offline.length > 1 ? 'are' : 'is'} offline`
              : 'Add a computer to work on'
          }
        >
          <div className="lx-where-ways">
            {off ? (
              <>
                {offline.map((name) => (
                  <Way
                    key={name}
                    icon="computer"
                    title={name}
                    about="Offline · shows here once it is on"
                    waiting
                  />
                ))}
                <Way
                  icon="plus"
                  title="Add Another Computer"
                  about="One command in its terminal"
                  choose={props.add}
                />
              </>
            ) : (
              <>
                <Way
                  icon="computer"
                  title="This Mac"
                  about="Download Localix Code"
                  choose={() => void window.open(MAC_DOWNLOAD, '_blank', 'noopener')}
                />
                <Way
                  icon="terminal"
                  title="Another Computer"
                  about="One command in its terminal"
                  choose={props.add}
                />
              </>
            )}
          </div>
        </FirstLook>
      </div>
    </div>
  )
}
