import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerRoutes, errorHandler } from './routes.js';
import { seedIfEmpty } from './seed.js';

const PORT = Number(process.env.PORT) || 4000;
const app = express();
app.use(express.json({ limit: '100kb' }));
registerRoutes(app);

// Production: serve the built frontend from the same port.
const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(errorHandler);

seedIfEmpty();
app.listen(PORT, () => console.log(`FoodBridge API listening on http://localhost:${PORT}`));
