/**
 * The phone plugin's servers as the page reaches them (`src-tauri/plugins/phone`): its commands,
 * each `plugin:localix-phone|local_*` and allowed by the plugin's permissions, and its events
 * (`local://server`, `local://open`), each payload handed on as it came, to be read at the edge
 * (`../phone/wire.ts`).
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import type { ServersShell } from '../phone/servers.ts'

export const phoneServersShell: ServersShell = {
  invoke: (command, args) => invoke(`plugin:localix-phone|${command}`, args),
  listen: async (event, heard) => listen(event, ({ payload }) => heard(payload)),
}
