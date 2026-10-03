import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
import { migrateLegacySecrets } from './lib/store';
import './index.css';

// Move any raw keys persisted by older versions into secure storage.
void migrateLegacySecrets();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
