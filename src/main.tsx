import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import './styles/adventure.css';
import './styles/skins.css';
import { App } from './App';

if (import.meta.env.PROD && navigator.serviceWorker) {
  void navigator.serviceWorker.register('./offline.js').catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
