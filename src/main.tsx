import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

if ('serviceWorker' in navigator) {
  const isLocalOrEmbedded =
    window.self !== window.top ||
    /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

  if (isLocalOrEmbedded) {
    // In local/side-panel previews, proactively unregister any older Service Worker so fresh builds never break
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  } else if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
        // Ignore registration failure in restricted environments
      });
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
