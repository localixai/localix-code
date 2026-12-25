/**
 * What is done to a server that is not running, in the ui's one sheet over its screen: the same rows
 * its page in the window has (`server-acts.tsx`).
 */
import { Drawer } from '../controls/drawer.tsx'
import type { ServerActsProps } from './server-acts.tsx'
import { ServerActs } from './server-acts.tsx'

export function ServerSheet(
  props: ServerActsProps & { readonly open: boolean; readonly close: () => void },
) {
  const { open, close, ...acts } = props
  return (
    <Drawer open={open} close={close} title={acts.server.name} head={{}} fit>
      <div className="lx-server-sheet lx-dpanel">
        <ServerActs {...acts} />
      </div>
    </Drawer>
  )
}
