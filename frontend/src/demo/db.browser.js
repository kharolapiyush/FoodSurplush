// Browser replacement for backend/src/db.js, used only by the GitHub Pages demo.
// It runs real SQLite (compiled to WebAssembly by sql.js) and mimics the small part of
// Node's node:sqlite API that the backend uses: exec(), prepare().run/get/all.
// The database is saved in this browser's localStorage, so it never leaves the device.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { SCHEMA, DROP_ALL } from '../../../backend/src/schema.js';

const STORAGE_KEY = 'foodbridge_demo_db';
const SAVED_AT_KEY = 'foodbridge_demo_saved_at';
// Demo donations are timed relative to when the data was created, so stale data is rebuilt.
const MAX_AGE_MS = 6 * 3600 * 1000;

const SQL = await initSqlJs({ locateFile: () => wasmUrl });

function loadSaved() {
  const savedAt = Number(localStorage.getItem(SAVED_AT_KEY));
  const data = localStorage.getItem(STORAGE_KEY);
  if (!data || !savedAt || Date.now() - savedAt > MAX_AGE_MS) return null;
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    return new SQL.Database(bytes);
  } catch {
    return null;
  }
}

const saved = loadSaved();
const raw = saved || new SQL.Database();
export const restoredFromStorage = !!saved;

const params = (args) => args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

class Statement {
  constructor(sql) {
    this.sql = sql;
  }
  all(...args) {
    const stmt = raw.prepare(this.sql);
    try {
      stmt.bind(params(args));
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }
  get(...args) {
    return this.all(...args)[0];
  }
  run(...args) {
    const stmt = raw.prepare(this.sql);
    try {
      stmt.bind(params(args));
      stmt.step();
    } finally {
      stmt.free();
    }
    const changes = raw.getRowsModified();
    const lastInsertRowid = raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
    return { changes, lastInsertRowid };
  }
}

export const db = {
  exec(sql) {
    raw.exec(sql);
  },
  prepare(sql) {
    return new Statement(sql);
  },
};

export const DB_PATH = 'browser:localStorage';

export function createSchema() {
  db.exec(SCHEMA);
}

export function resetSchema() {
  db.exec(DROP_ALL);
  createSchema();
}

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Write the database to localStorage. Called after every change. */
export function persist() {
  const bytes = raw.export();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  try {
    localStorage.setItem(STORAGE_KEY, btoa(binary));
    if (!localStorage.getItem(SAVED_AT_KEY)) localStorage.setItem(SAVED_AT_KEY, String(Date.now()));
  } catch {
    /* storage full or blocked: the demo still works for this visit */
  }
}

export function clearSaved() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(SAVED_AT_KEY);
}

db.exec('PRAGMA foreign_keys = ON;');
createSchema();
