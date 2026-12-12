import { Component, type ReactNode } from 'react';

interface State {
  hasError: boolean;
}

export class WebGLErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100vw',
            height: '100vh',
            background: '#0f172a',
            color: '#f8fafc',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          Unable to initialize WebGL2 3D viewport. Please ensure hardware acceleration is enabled.
        </div>
      );
    }
    return this.props.children;
  }
}
