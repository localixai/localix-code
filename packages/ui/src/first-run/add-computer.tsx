/**
 * Add Your Computer (TERM-150): the new chat of an account with no computer, or whose computers
 * are all gone, drawn as the first screens are (`FirstLook`), centred and steady. One short
 * sentence; the one way, Download for Mac (or Open Localix Code where it is already on this
 * computer); and, closed at first, Without the App: the
 * three lines a server runs, as one script with one Copy. What it opens lies under the column
 * without moving it. Only under that disclosure is the engine named. The ways themselves
 * (`ComputerWays`) are the phone's On your computer too (`computer-setup.tsx`, `JoinPage`).
 */
import { ComputerWays } from './computer-setup.tsx'
import { FirstLook } from './first-screen.tsx'

export function AddComputer({ installed = false }: { readonly installed?: boolean }) {
  return (
    <div className="lx-first" data-steady="">
      <div className="lx-first-step">
        <FirstLook
          title="Add Your Computer"
          lead={
            installed
              ? 'Open Localix Code and sign in with this account. It appears here.'
              : 'Install Localix Code and sign in with this account. It appears here.'
          }
        >
          <ComputerWays installed={installed} />
        </FirstLook>
      </div>
    </div>
  )
}
