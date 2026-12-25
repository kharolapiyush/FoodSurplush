import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { IS_DEMO } from './api.js';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { ToastProvider } from './components.jsx';
import './styles.css';

// GitHub Pages cannot rewrite URLs, so the demo uses #/ routes.
const Router = IS_DEMO ? HashRouter : BrowserRouter;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Router>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </Router>
  </StrictMode>
);
