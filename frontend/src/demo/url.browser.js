// Browser stand-in for node:url (demo only). seed.js only uses it to detect a CLI run.
export const pathToFileURL = (p) => new URL(`file:///${p}`);
export const fileURLToPath = (u) => String(u);
