/**
 * A program run with literal arguments and no shell, its input written and its output read, with
 * a deadline after which it is killed: how the installer runs `ssh-keygen`, `sysctl` and the new
 * `localixd --version`.
 */
import { spawn } from 'node:child_process'

export interface Ran {
  readonly code: number | null
  readonly stdout: string
  /** Null when it started; the reason when it could not (not installed, not executable). */
  readonly failed: string | null
}

const MAX_OUTPUT = 64 * 1024

export function runLiteral(
  command: string,
  args: readonly string[],
  options: {
    readonly input?: Uint8Array
    readonly env?: NodeJS.ProcessEnv
    readonly timeoutMs: number
  },
): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      shell: false,
      env: options.env ?? process.env,
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: options.timeoutMs,
      killSignal: 'SIGKILL',
    })
    let stdout = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk
    })
    child.once('error', (error) => resolve({ code: null, stdout, failed: error.message }))
    child.once('close', (code) => resolve({ code, stdout, failed: null }))
    child.stdin.on('error', () => undefined)
    child.stdin.end(options.input ?? new Uint8Array())
  })
}
