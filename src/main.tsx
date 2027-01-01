import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import './styles/adventure.css';
import './styles/skins.css';
import { createApp } from './App';

if (import.meta.env.PROD && navigator.serviceWorker) {
  void navigator.serviceWorker.register('./offline.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => undefined);
}

async function start() {
  const hash = window.location.hash;
  const params = new URLSearchParams(hash.startsWith('#/') ? '' : hash.slice(1));
  const type = params.get('type');
  if (type === 'recovery' || type === 'signup' || params.has('error')) {
    let result = 'expired';
    if ((type === 'recovery' || type === 'signup') && !params.has('error') && params.has('access_token') && params.has('refresh_token')) {
      try {
        const { backend } = await import('./services/backend');
        if (backend.hostEmail) {
          await backend.hostEmail.finishLink(type);
          result = type === 'recovery' ? 'reset' : 'confirmed';
        }
      } catch {
        result = 'expired';
      }
    }
    window.history.replaceState(null, '', `${window.location.pathname}#/host?link=${result}`);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {createApp()}
    </StrictMode>
  );
}

void start();
