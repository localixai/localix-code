/** The system's leave to hear the microphone over the shell's commands (`src-tauri/src/platform/macos/microphone.rs`). */
import { boolean } from '@localix-code/contracts'
import type { MicrophonePort } from '@localix-code/ui'

import type { ShellCalls } from './port.ts'

export const tauriMicrophone = (
  shell: Pick<ShellCalls, 'invoke'>,
  warn: (text: string) => void,
): MicrophonePort => ({
  allow: () =>
    void shell
      .invoke('microphone_settings')
      .catch((error: unknown) => warn(`microphone_settings: ${String(error)}`)),
  mayHear: async () => {
    const said = await shell
      .invoke('microphone_heard')
      .then((answer) => boolean(answer) ?? 'it could not be read', String)
    if (typeof said === 'boolean') return said
    warn(`whether the microphone may be heard: ${said}`)
    return true
  },
})
