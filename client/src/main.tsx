import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { initStoredTheme } from './lib/themes';
import './index.css';

initStoredTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
