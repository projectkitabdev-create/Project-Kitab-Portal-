import { Component, type ReactNode } from 'react';

/** A block that fails to draw leaves itself out; the rest of Today stays. */
export class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

/** The same for what a tool works out from its data. */
export function attempt<T>(work: () => T, otherwise: T): T {
  try { return work(); } catch { return otherwise; }
}
