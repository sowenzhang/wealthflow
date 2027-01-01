import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Keeps a rendering failure from blanking the app, and reports it to the activity log. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string; onError: (error: unknown) => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { resetKey: string }) {
    // Moving to another page or workspace gives that screen a fresh try.
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (error instanceof Error && info.componentStack) error.stack = `${error.stack ?? ''}\nComponents:${info.componentStack}`;
    this.props.onError(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="ledger-recovery" role="alert">
      <h1>Something went wrong on this screen</h1>
      <p>Saved records and plans are not affected. The problem was added to the activity log in Backup &amp; settings.</p>
      <div className="actions">
        <button type="button" onClick={() => this.setState({ failed: false })}>Try again</button>
        <button type="button" className="secondary" onClick={() => window.location.reload()}>Reload Wealthflow</button>
      </div>
    </section>;
  }
}
