/**
 * The system's leave to hear the microphone, where the app is a program of its own (a Mac) and the system asks the person for it: the host's shell
 * gives the way to it (`setMicrophone`). A page in a browser has none, and the browser asks by itself.
 */
export interface MicrophonePort {
  /** Shows where the system lets the app hear it. */
  readonly allow: () => void
  /** Whether the system lets the app hear it: it asks the person the first time, and this waits for their word. True where the shell
   *  cannot say. */
  readonly mayHear: () => Promise<boolean>
}

let port: MicrophonePort | null = null

/** The host's shell, once at the page's start; the returned call takes it away (a test). */
export function setMicrophone(next: MicrophonePort): () => void {
  port = next
  return () => {
    if (port === next) port = null
  }
}

/** Whether this app can take the person to where the leave is given. */
export const canAllow = (): boolean => port !== null

export const allowHearing = (): void => port?.allow()

/** True where no shell stands between the page and the system. */
export const mayHear = async (): Promise<boolean> => port === null || (await port.mayHear())
