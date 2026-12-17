/**
 * While the host sets up localixd (installs, updates or starts it), what it is doing: "Setting
 * Up…" (no engine's name, TERM-150), the step dim under it, and the ui's one progress bar, running without a measure. The step comes
 * from the host's `setup` signal; null when nothing is being set up.
 */
import { useEffect, useState } from 'react'

import { ProgressBar } from '../controls/progress-bar.tsx'
import { listenTo } from '../composer/signals.ts'
import { useHost } from '../host.tsx'

/** The host's current setup step; null while none runs. */
export function useSetupStep(): string | null {
  const host = useHost()
  const [step, setStep] = useState<string | null>(null)
  useEffect(() => listenTo(host, { setup: (signal) => setStep(signal.step) }), [host])
  return step
}

export function SetupProgress({ step }: { readonly step: string }) {
  return (
    <section className="lx-setup" role="status" aria-live="polite">
      <p className="lx-setup-title">Setting Up…</p>
      <p className="lx-setup-step">{step}</p>
      <ProgressBar share={null} label="Setting up" />
    </section>
  )
}
