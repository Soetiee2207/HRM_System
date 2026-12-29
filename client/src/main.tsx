import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { tryAutoReloadForStaleChunk } from './lib/swRecovery';
import { initStoredTheme } from './lib/themes';
import './index.css';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  tryAutoReloadForStaleChunk();
});

initStoredTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
