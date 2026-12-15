import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './styles/app.css';
import App from './App';

// After a new deploy, files from the old version disappear; reload once to get the new version.
window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('hr_reloaded_for_update')) { sessionStorage.setItem('hr_reloaded_for_update', '1'); window.location.reload(); }
});
import { applyPrefs } from './lib/auth';

applyPrefs();
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('hr_reloaded_for_update'), 5000));
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
