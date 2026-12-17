/**
 * Isolates render faults inside one conversation row or workspace pane so a malformed payload or
 * unexpected view edge never blanks the whole window. Resets automatically when `resetKey` moves on
 * to another item or document, and offers Retry in place.
 */
import type { ReactNode } from 'react'
import { Component } from 'react'

import { Button } from './button.tsx'

export interface PartBoundaryProps {
  readonly resetKey?: unknown
  readonly label?: string
  readonly onError?: (error: unknown) => void
  readonly children: ReactNode
}

interface PartBoundaryState {
  readonly failed: boolean
}

export class PartBoundary extends Component<PartBoundaryProps, PartBoundaryState> {
  override state: PartBoundaryState = { failed: false }

  static getDerivedStateFromError(): PartBoundaryState {
    return { failed: true }
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError?.(error)
  }

  override componentDidUpdate(prevProps: PartBoundaryProps): void {
    if (this.state.failed && !Object.is(prevProps.resetKey, this.props.resetKey)) {
      this.setState({ failed: false })
    }
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div className="lx-part-fault" role="status">
        <span>{this.props.label ?? 'Something went wrong drawing this view.'}</span>
        <Button look="quiet" small onClick={() => this.setState({ failed: false })}>
          Retry
        </Button>
      </div>
    )
  }
}
