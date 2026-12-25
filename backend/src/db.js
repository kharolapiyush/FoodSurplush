// SQLite storage using Node's built-in driver (node:sqlite), so no native build step is needed.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const DB_PATH = process.env.DB_PATH || path.join(dataDir, 'foodbridge.db');
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('donor','ngo','volunteer','admin')),
  phone         TEXT,
  donor_type    TEXT,
  locality      TEXT NOT NULL,
  lat           REAL NOT NULL,
  lng           REAL NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  org_name          TEXT NOT NULL,
  registration_no   TEXT,
  service_radius_km REAL NOT NULL,
  daily_capacity    INTEGER NOT NULL,
  accepts_veg       INTEGER NOT NULL DEFAULT 1,
  accepts_nonveg    INTEGER NOT NULL DEFAULT 1,
  verified          INTEGER NOT NULL DEFAULT 0,
  verified_at       TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  donor_id          INTEGER NOT NULL REFERENCES users(id),
  title             TEXT NOT NULL,
  food_type         TEXT NOT NULL CHECK (food_type IN ('veg','nonveg')),
  quantity_meals    INTEGER NOT NULL CHECK (quantity_meals > 0),
  prepared_at       TEXT,
  deadline_at       TEXT NOT NULL,
  locality          TEXT NOT NULL,
  lat               REAL NOT NULL,
  lng               REAL NOT NULL,
  address           TEXT,
  notes             TEXT,
  storage           TEXT,
  packed            INTEGER NOT NULL DEFAULT 0,
  allergens         TEXT,
  hygiene_confirmed INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','claimed','assigned','collected','delivered','expired','cancelled')),
  ngo_id            INTEGER REFERENCES users(id),
  volunteer_id      INTEGER REFERENCES users(id),
  claimed_at        TEXT,
  assigned_at       TEXT,
  collected_at      TEXT,
  delivered_at      TEXT,
  closed_at         TEXT,
  source            TEXT NOT NULL DEFAULT 'live',
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
CREATE INDEX IF NOT EXISTS idx_listings_ngo ON listings(ngo_id);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  actor_id   INTEGER REFERENCES users(id),
  type       TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_listing ON events(listing_id);

-- A donor asking a specific matched NGO to pick up a listing.
CREATE TABLE IF NOT EXISTS requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id    INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  ngo_id        INTEGER NOT NULL REFERENCES users(id),
  donor_id      INTEGER NOT NULL REFERENCES users(id),
  message       TEXT,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','accepted','declined','closed')),
  response_note TEXT,
  created_at    TEXT NOT NULL,
  responded_at  TEXT,
  UNIQUE (listing_id, ngo_id)
);
CREATE INDEX IF NOT EXISTS idx_requests_ngo ON requests(ngo_id, status);

-- In-app notifications shown under the bell icon.
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  message    TEXT NOT NULL,
  read_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);
`;

export function createSchema() {
  db.exec(SCHEMA);
}

export function resetSchema() {
  db.exec(`
    DROP TABLE IF EXISTS notifications;
    DROP TABLE IF EXISTS requests;
    DROP TABLE IF EXISTS events;
    DROP TABLE IF EXISTS listings;
    DROP TABLE IF EXISTS sessions;
    DROP TABLE IF EXISTS organizations;
    DROP TABLE IF EXISTS users;
  `);
  createSchema();
}

/** Run fn inside a transaction; rolls back if it throws. */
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

createSchema();
