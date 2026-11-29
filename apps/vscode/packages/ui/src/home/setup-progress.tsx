/**
 * While the host sets up localixd (installs, updates or starts it), what it is doing: "Setting up
 * localixd…", the step dim under it, and a quiet bar that runs without a measure. The step comes
 * from the host's `setup` signal; null when nothing is being set up.
 */
import { useEffect, useState } from 'react'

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
      <p className="lx-setup-title">Setting up localixd…</p>
      <p className="lx-setup-step">{step}</p>
      <span className="lx-setup-bar" aria-hidden="true">
        <span className="lx-setup-run" />
      </span>
    </section>
  )
}
