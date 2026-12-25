// The GitHub Pages demo's "server": the real FoodBridge API routes running in the browser.
import { registerRoutes, errorHandler } from '../../../backend/src/routes.js';
import { seed } from '../../../backend/src/seed.js';
import { persist, clearSaved, restoredFromStorage } from './db.browser.js';
import { createApp } from './router.js';

if (!restoredFromStorage) {
  seed();
  persist();
}

const app = createApp();
registerRoutes(app);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(errorHandler);

export async function handle({ method, url, headers, body }) {
  const result = await app.handle({ method, url, headers, body });
  // Save after actions that change data. (Expiring overdue listings is recalculated on every request.)
  if (method !== 'GET') persist();
  return result;
}

/** Start the demo again with fresh data. */
export function resetDemo() {
  clearSaved();
  localStorage.removeItem('foodbridge_token');
}
