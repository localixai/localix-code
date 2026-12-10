/**
 * The keys a person may give the agents of a server on this phone instead of signing in (an API
 * key, a long-lived token), each kept by the app outside the server's files. Signing in itself is
 * the ui's one sign-in (the model picker, the agents panel), whose programs this phone runs
 * (`sign-in-run.ts`).
 */
import { Button } from '@localix-code/ui'
import { useEffect, useState } from 'react'

import { feel } from './haptics.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import type { Local } from './local.ts'
import type { Catalog } from './local-wire.ts'

export function KeysSheet(props: {
  readonly local: Local
  readonly id: string | null
  readonly close: () => void
}) {
  const { local, id, close } = props
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [given, setGiven] = useState<readonly string[]>([])
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({})
  useEffect(() => {
    if (id === null) return
    void local.catalog().then(setCatalog)
    void local.keys(id).then(setGiven)
  }, [local, id])
  const save = (name: string, value: string) => {
    if (id === null) return
    void local.setKey(id, name, value).then(async () => {
      feel('success')
      setTyped({ ...typed, [name]: '' })
      setGiven(await local.keys(id))
    })
  }
  return (
    <MobileDrawer
      open={id !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title="Keys"
      showHeader={false}
    >
      <div className="flex flex-col gap-5 overflow-y-auto px-4 pt-1 pb-8">
        <p className="phone-note">
          A key reaches this server's agents only. The server starts again to take it.
        </p>
        {(catalog?.keys ?? []).map((key) => {
          const set = given.includes(key.name)
          const value = typed[key.name] ?? ''
          return (
            <label key={key.name} className="phone-field">
              <span className="phone-label">{key.label}</span>
              <span className="flex gap-2">
                <input
                  className="lx-input min-w-0 flex-1"
                  type="password"
                  placeholder={set ? 'Saved' : 'Not set'}
                  value={value}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setTyped({ ...typed, [key.name]: event.target.value })}
                />
                <Button
                  look="quiet"
                  className="phone-small"
                  disabled={value.trim() === '' && !set}
                  onClick={() => save(key.name, value)}
                >
                  {value.trim() === '' && set ? 'Clear' : 'Save'}
                </Button>
              </span>
            </label>
          )
        })}
      </div>
    </MobileDrawer>
  )
}
