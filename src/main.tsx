import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const runningInDesktop =
  typeof window !== 'undefined' && Boolean(window.academiaDesktop?.isDesktop);

if (!runningInDesktop && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('academia:pwa-offline-ready'));
    },
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('academia:pwa-need-refresh'));
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
