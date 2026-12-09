import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isChunkLoadError, reloadOnceForNewVersion } from '../lib/chunkReload';

type Props = { children: ReactNode };
type State = { error: Error | null; reloading: boolean };

/**
 * Catches a page that fails to draw, so the menu and top bar stay and the member can move on.
 * App.tsx gives it the page's path as its key, so opening another page starts it fresh.
 * A page file missing after a deploy reloads the portal once, quietly.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error) && reloadOnceForNewVersion(error)) { this.setState({ reloading: true }); return; }
    console.error('Page failed to draw', error, info.componentStack);
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) return <div className="page card state" role="status"><p>Updating the portal…</p></div>;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const chunk = isChunkLoadError(error);
    return (
      <div className="page card state page-error" role="alert">
        <h1>This page didn’t open</h1>
        <p>
          {offline && chunk ? 'You’re offline and this page hasn’t been saved on this device yet. Reconnect and try again.'
            : chunk ? 'The portal was updated while you had it open. Reload to get the new version.'
            : 'Something went wrong while drawing this page. Reloading usually fixes it; your saved work is safe.'}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
