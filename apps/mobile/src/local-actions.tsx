/**
 * The two actions on a server of this phone that ask something first, each in the ui's one
 * dialog over the sheet, so the sheet under it never moves: its new name (Save), and its
 * removal, which says how much room it frees before the person confirms, since it takes the
 * server's Ubuntu, agents and their sign-ins with it.
 */
import { Dialog } from '@localix-code/ui'
import { useEffect, useState } from 'react'

import { feel } from './haptics.ts'
import type { Local } from './local.ts'
import { megabytes } from './local.ts'

export function RenameDialog(props: {
  readonly open: boolean
  readonly name: string
  readonly save: (name: string) => void
  readonly close: () => void
}) {
  return (
    <Dialog
      open={props.open}
      tone="neutral"
      icon="edit"
      title="Rename server"
      detail="The name this phone shows for it."
      yes="Save"
      field={{ label: 'Name', value: props.name, maxLength: 60 }}
      onYes={(name) => {
        if (name) props.save(name)
        props.close()
      }}
      onClose={props.close}
    />
  )
}

export function RemoveDialog(props: {
  readonly open: boolean
  readonly local: Local
  readonly id: string
  readonly name: string
  readonly removed: () => void
  readonly close: () => void
}) {
  const { open, local, id, name, removed, close } = props
  const [size, setSize] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) void local.size(id).then(setSize)
  }, [open, local, id])
  const remove = () => {
    setBusy(true)
    local
      .remove(id)
      .then(() => {
        feel('done')
        setBusy(false)
        close()
        removed()
      })
      .catch(() => {
        setBusy(false)
        feel('error')
      })
  }
  return (
    <Dialog
      open={open}
      tone="danger"
      icon="trash"
      title={`Remove ${name}?`}
      detail={`Its Ubuntu, its agents and their sign-ins go with it${
        size === null ? '.' : `, and ${megabytes(size)} is freed.`
      }`}
      yes="Remove"
      busy={busy}
      onYes={remove}
      onClose={close}
    />
  )
}
