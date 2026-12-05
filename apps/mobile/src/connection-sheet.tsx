/**
 * A server's form in a sheet over the chat: the connected server's own (its name, port, token and
 * open project, and Remove), or a new one's. Saving starts the page again on what was saved, as
 * switching servers does; the sheet's close leaves everything as it was.
 */
import type { Daemons, NewConnection } from './connections.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { typedOf } from './settings.ts'
import { Setup } from './setup.tsx'

/** Which form is open: the connected server's, a new one's, or none. */
export type FormShown = 'edit' | 'add' | null

export interface ConnectionSheetProps {
  readonly shown: FormShown
  readonly close: () => void
  readonly daemons: Daemons
}

export function ConnectionSheet({ shown, close, daemons }: ConnectionSheetProps) {
  const editing = shown === 'edit'
  const { current } = daemons
  return (
    <MobileDrawer
      open={shown !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title={editing ? 'Edit server' : 'Add server'}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown === null ? null : (
          <Setup
            key={shown}
            inSheet
            typed={typedOf(editing ? current : null)}
            name={editing ? current.name : ''}
            done={(given: NewConnection) => (editing ? daemons.save(given) : daemons.create(given))}
            remove={editing ? daemons.forget : undefined}
          />
        )}
      </div>
    </MobileDrawer>
  )
}
