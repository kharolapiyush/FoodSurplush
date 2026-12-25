import crypto from 'node:crypto';
import { db } from './db.js';

const SESSION_DAYS = 7;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    new Date().toISOString()
  );
  return token;
}

export function deleteSession(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function loadUser(userId) {
  const user = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.donor_type, u.locality, u.lat, u.lng, u.created_at,
              o.org_name, o.registration_no, o.service_radius_km, o.daily_capacity,
              o.accepts_veg, o.accepts_nonveg, o.verified, o.verified_at
       FROM users u LEFT JOIN organizations o ON o.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId);
  if (!user) return null;
  if (user.role === 'ngo') {
    user.accepts_veg = !!user.accepts_veg;
    user.accepts_nonveg = !!user.accepts_nonveg;
    user.verified = !!user.verified;
  }
  return user;
}

function tokenFrom(req) {
  const header = req.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

/** Express middleware: requires a valid session, optionally limited to some roles. */
export function requireAuth(...roles) {
  return (req, res, next) => {
    const token = tokenFrom(req);
    if (!token) return res.status(401).json({ error: 'Please log in.' });
    const session = db.prepare('SELECT user_id, created_at FROM sessions WHERE token = ?').get(token);
    const maxAge = SESSION_DAYS * 24 * 3600 * 1000;
    if (!session || Date.now() - Date.parse(session.created_at) > maxAge) {
      if (session) deleteSession(token);
      return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
    }
    const user = loadUser(session.user_id);
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    if (roles.length && !roles.includes(user.role)) {
      return res.status(403).json({ error: `This action is only for: ${roles.join(', ')}.` });
    }
    req.user = user;
    req.token = token;
    next();
  };
}
