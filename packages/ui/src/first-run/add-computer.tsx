/**
 * Add Your Computer (TERM-150, TERM-182): the browser's first step after its sign-in, and the new chat
 * of an account whose computers are all gone, on the start's own screen (`start-screen.tsx`). One
 * short sentence; the one way, Download for Mac (or Open Localix Code where it is already on this
 * computer, or, on a phone, the address to open there); and, closed at first, Without the App: the one line a server runs, whole, with Copy.
 * Under them, what happens next, since the rest is done elsewhere: the page looks for the computer as
 * the person comes back to it. Only under that disclosure is the engine named.
 */
import { useCoarse } from '../lib/screen.ts'
import { Icon } from '../icons/icon.tsx'
import { ComputerWays } from './computer-setup.tsx'
import { FirstHint } from './first-parts.tsx'
import { StartScreen } from './start-screen.tsx'

export function AddComputer({ installed = false }: { readonly installed?: boolean }) {
  const phone = useCoarse()
  return (
    <StartScreen
      at="computer"
      order={0}
      head={{}}
      mark={<Icon name="computer" size={40} />}
      title="Add Your Computer"
      lead={
        phone
          ? 'Your agents work there. On it, open this address and sign in with this account.'
          : installed
            ? 'Your agents work there. Open Localix Code and sign in with this account.'
            : 'Your agents work there. Install Localix Code on it and sign in with this account.'
      }
      foot={<FirstHint>Come back here, and it opens by itself.</FirstHint>}
    >
      <div className="lx-begin-ways">
        <ComputerWays installed={installed} />
      </div>
    </StartScreen>
  )
}
