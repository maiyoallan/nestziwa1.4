import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { PwaInstallProvider } from './PwaInstall.jsx';
import './styles.css';
import './themes.css';
import './advanced.css';

class RootErrorBoundary extends React.Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('Nest Ziwa failed to render:', error);
  }

  render() {
    if (this.state.hasError) {
      return <main role="alert" style={{ maxWidth: 560, margin: '12vh auto', padding: 24, fontFamily: 'system-ui, sans-serif', color: '#24143d' }}>
        <h1>We couldn’t open Nest Ziwa</h1>
        <p>Please check your connection and reload the app. If the problem continues, clear the app’s site data and open it again.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ padding: '12px 18px', cursor: 'pointer' }}>Reload app</button>
      </main>;
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
      createRoot(rootElement).render(<RootErrorBoundary><PwaInstallProvider><React.StrictMode><App /></React.StrictMode></PwaInstallProvider></RootErrorBoundary>);
} else {
  document.body.textContent = 'Nest Ziwa could not start because its root element is missing.';
}

// Remove registrations left by older releases. This app is online-first and
// does not register a worker that could serve stale HTML or JavaScript.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then(registrations => Promise.all(registrations
      .filter(registration => registration.active?.scriptURL === new URL('/sw.js', window.location.origin).href)
      .map(registration => registration.unregister())))
    .catch(error => console.warn('Could not remove the old service worker:', error));
  if ('caches' in window) {
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('nest-ziwa-shell-')).map(key => caches.delete(key))))
      .catch(error => console.warn('Could not clear the old app cache:', error));
  }
}
