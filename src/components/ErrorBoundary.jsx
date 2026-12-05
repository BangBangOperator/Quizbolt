import { Component } from "react";

// Catches render errors so one broken screen never turns the whole app white.
// `resetKey` (the current URL) clears the error when the person navigates elsewhere.
// Deliberately uses no router or context, so it also works as the outermost wrapper.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Unhandled UI error:", error, info.componentStack); // hook for Sentry/etc. later
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="content quiz-view">
        <div className="error-state" role="alert">
          <span className="error-icon" aria-hidden="true">!</span>
          <strong>Something went wrong</strong>
          <span>This screen hit an unexpected problem. Your saved progress is safe.</span>
          <div className="error-actions">
            <button className="secondary-btn" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button className="primary-btn" onClick={() => window.location.assign(import.meta.env.BASE_URL)}>
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
