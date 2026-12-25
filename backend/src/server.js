import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, tx } from './db.js';
import { hashPassword, verifyPassword, createSession, deleteSession, loadUser, requireAuth } from './auth.js';
import { LOCALITIES, findLocality, haversineKm } from './geo.js';
import { safetyFlags } from './safety.js';
import { rankOrganizations, scoreMatch } from './matching.js';
import { computeNeedScores, forecast, backtest, DAY_MS } from './prediction.js';
import { seedIfEmpty } from './seed.js';

const PORT = Number(process.env.PORT) || 4000;
const app = express();
app.use(express.json({ limit: '100kb' }));

// ---------- helpers ----------

const nowIso = () => new Date().toISOString();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (message) => new HttpError(400, message);

const LISTING_SELECT = `
  SELECT l.*, d.name AS donor_name, d.phone AS donor_phone, d.donor_type,
         o.org_name AS ngo_name, ou.phone AS ngo_phone,
         v.name AS volunteer_name, v.phone AS volunteer_phone
  FROM listings l
  JOIN users d ON d.id = l.donor_id
  LEFT JOIN organizations o ON o.user_id = l.ngo_id
  LEFT JOIN users ou ON ou.id = l.ngo_id
  LEFT JOIN users v ON v.id = l.volunteer_id`;

function present(l) {
  return {
    ...l,
    packed: !!l.packed,
    hygiene_confirmed: !!l.hygiene_confirmed,
    safety_flags: safetyFlags(l),
    minutes_left: Math.round((Date.parse(l.deadline_at) - Date.now()) / 60000),
  };
}

function getListing(id) {
  const row = db.prepare(`${LISTING_SELECT} WHERE l.id = ?`).get(Number(id));
  if (!row) throw new HttpError(404, 'Listing not found.');
  return row;
}

function logEvent(listingId, actorId, type, message) {
  db.prepare('INSERT INTO events (listing_id, actor_id, type, message, created_at) VALUES (?, ?, ?, ?, ?)').run(
    listingId,
    actorId,
    type,
    message,
    nowIso()
  );
}

/** Add an in-app notification for each user (duplicates and empty ids are skipped). */
function notify(userIds, listingId, type, message) {
  const stmt = db.prepare(
    'INSERT INTO notifications (user_id, listing_id, type, message, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const at = nowIso();
  for (const id of new Set(userIds.filter(Boolean))) stmt.run(id, listingId, type, message, at);
}

const volunteerIds = () => db.prepare(`SELECT id FROM users WHERE role = 'volunteer'`).all().map((r) => r.id);

/** Time in India Standard Time, e.g. "9:30 pm". */
const fmtIst = (iso) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

/** Close every pending request on a listing and tell those NGOs no action is needed. */
function closePendingRequests(listingId, message) {
  const pending = db.prepare(`SELECT ngo_id FROM requests WHERE listing_id = ? AND status = 'pending'`).all(listingId);
  if (!pending.length) return;
  db.prepare(`UPDATE requests SET status = 'closed', responded_at = ? WHERE listing_id = ? AND status = 'pending'`).run(
    nowIso(),
    listingId
  );
  notify(pending.map((p) => p.ngo_id), listingId, 'request_closed', message);
}

/**
 * Claim an open listing for an NGO. Used both by a direct claim and by accepting a donor's request.
 * Marks this NGO's request accepted, closes other pending requests, and notifies donor and volunteers.
 */
function claimListing(listing, user) {
  if (!user.verified) throw new HttpError(403, 'Your organization must be verified by an admin before claiming food.');
  if (listing.status !== 'open') throw new HttpError(409, 'This listing has already been claimed or closed.');
  const ctx = matchingContext();
  const org = ctx.orgs.find((o) => o.user_id === user.id);
  const match = scoreMatch(listing, org, { remainingCapacity: ctx.remaining.get(user.id), nowMs: ctx.nowMs });
  if (!match.eligible) throw bad(`You cannot claim this listing: ${match.reason}.`);

  tx(() => {
    // The status check in WHERE makes the claim atomic if two NGOs click at the same time.
    const { changes } = db
      .prepare(`UPDATE listings SET status = 'claimed', ngo_id = ?, claimed_at = ? WHERE id = ? AND status = 'open'`)
      .run(user.id, nowIso(), listing.id);
    if (changes !== 1) throw new HttpError(409, 'Another organization claimed this listing first.');
    logEvent(listing.id, user.id, 'claimed', `${user.org_name} claimed the food and needs a pickup volunteer.`);
    db.prepare(
      `UPDATE requests SET status = 'accepted', responded_at = ? WHERE listing_id = ? AND ngo_id = ? AND status = 'pending'`
    ).run(nowIso(), listing.id, user.id);
    closePendingRequests(listing.id, `"${listing.title}" was taken by another organization. No action needed.`);
    notify(
      [listing.donor_id],
      listing.id,
      'claimed',
      `${user.org_name} accepted "${listing.title}" (${listing.quantity_meals} meals). A volunteer will be assigned next.`
    );
    notify(
      volunteerIds(),
      listing.id,
      'pickup_needed',
      `Pickup needed: ${listing.quantity_meals} meals from ${listing.donor_name} (${listing.locality}) to ${user.org_name}, before ${fmtIst(listing.deadline_at)}.`
    );
  });
}

/** Listings past their deadline that were never collected become "expired" (food not collected). */
function expireOverdue() {
  const now = nowIso();
  const overdue = db
    .prepare(`SELECT id, title, donor_id, ngo_id, volunteer_id FROM listings WHERE status IN ('open','claimed','assigned') AND deadline_at < ?`)
    .all(now);
  if (!overdue.length) return;
  tx(() => {
    for (const l of overdue) {
      db.prepare(`UPDATE listings SET status = 'expired', closed_at = ? WHERE id = ?`).run(now, l.id);
      logEvent(l.id, null, 'expired', 'Deadline passed before the food was collected.');
      closePendingRequests(l.id, `"${l.title}" expired before anyone accepted it.`);
      notify([l.donor_id, l.ngo_id, l.volunteer_id], l.id, 'expired', `"${l.title}" passed its deadline without being collected.`);
    }
  });
}

function verifiedOrgs() {
  return db
    .prepare(
      `SELECT o.*, u.locality, u.lat, u.lng, u.phone FROM organizations o JOIN users u ON u.id = o.user_id
       WHERE o.verified = 1`
    )
    .all()
    .map((o) => ({ ...o, verified: !!o.verified, accepts_veg: !!o.accepts_veg, accepts_nonveg: !!o.accepts_nonveg }));
}

/** Daily capacity minus meals claimed in the last 24 hours (claims not yet released). */
function remainingCapacityMap(orgs) {
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const used = new Map(
    db
      .prepare(
        `SELECT ngo_id, SUM(quantity_meals) AS meals FROM listings
         WHERE ngo_id IS NOT NULL AND claimed_at >= ? AND status IN ('claimed','assigned','collected','delivered')
         GROUP BY ngo_id`
      )
      .all(since)
      .map((r) => [r.ngo_id, r.meals])
  );
  return new Map(orgs.map((o) => [o.user_id, Math.max(0, o.daily_capacity - (used.get(o.user_id) || 0))]));
}

function needScoreMap(orgs) {
  const deliveries = db
    .prepare(`SELECT ngo_id, quantity_meals, claimed_at FROM listings WHERE status = 'delivered' AND ngo_id IS NOT NULL`)
    .all();
  return computeNeedScores(orgs, deliveries, Date.now());
}

function matchingContext() {
  const orgs = verifiedOrgs();
  return { orgs, remaining: remainingCapacityMap(orgs), need: needScoreMap(orgs), nowMs: Date.now() };
}

function str(v, max = 500) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function int(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}
function validDate(v) {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

// Expire overdue listings before handling any API request.
app.use('/api', (req, res, next) => {
  expireOverdue();
  next();
});

// ---------- public ----------

app.get('/api/health', (req, res) => res.json({ ok: true, time: nowIso() }));

app.get('/api/localities', (req, res) => res.json(LOCALITIES));

app.get('/api/impact', (req, res) => {
  const totals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN quantity_meals END), 0) AS meals_rescued,
         COUNT(CASE WHEN status = 'delivered' THEN 1 END)                         AS donations_completed,
         COUNT(CASE WHEN status = 'expired' THEN 1 END)                           AS donations_not_collected,
         COALESCE(SUM(CASE WHEN status = 'expired' THEN quantity_meals END), 0)   AS meals_not_collected,
         COUNT(CASE WHEN status IN ('open','claimed','assigned','collected') THEN 1 END) AS active_donations
       FROM listings`
    )
    .get();
  const people = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM organizations WHERE verified = 1)   AS verified_organizations,
         (SELECT COUNT(*) FROM users WHERE role = 'donor')         AS donors,
         (SELECT COUNT(*) FROM users WHERE role = 'volunteer')     AS volunteers`
    )
    .get();
  const since = new Date(Date.now() - 8 * 7 * DAY_MS).toISOString();
  const delivered = db
    .prepare(`SELECT delivered_at, quantity_meals FROM listings WHERE status = 'delivered' AND delivered_at >= ?`)
    .all(since);
  const weekly = Array.from({ length: 8 }, (_, i) => ({ week: i, meals: 0 }));
  for (const d of delivered) {
    const weeksAgo = Math.floor((Date.now() - Date.parse(d.delivered_at)) / (7 * DAY_MS));
    if (weeksAgo < 8) weekly[7 - weeksAgo].meals += d.quantity_meals;
  }
  const finished = totals.donations_completed + totals.donations_not_collected;
  res.json({
    ...totals,
    ...people,
    collection_rate: finished ? Math.round((totals.donations_completed / finished) * 100) : null,
    weekly_meals_rescued: weekly.map((w, i) => ({ label: i === 7 ? 'This week' : `${7 - i}w ago`, meals: w.meals })),
  });
});

// ---------- auth ----------

app.post('/api/auth/register', (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 100);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  const role = b.role;
  const locality = findLocality(b.locality);

  if (!name) throw bad('Name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email address.');
  if (password.length < 6) throw bad('Password must be at least 6 characters.');
  if (!['donor', 'ngo', 'volunteer'].includes(role)) throw bad('Choose a role: donor, NGO or volunteer.');
  if (!locality) throw bad('Choose your locality.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw bad('An account with this email already exists.');

  let org = null;
  if (role === 'ngo') {
    org = {
      org_name: str(b.org_name, 150),
      registration_no: str(b.registration_no, 100),
      service_radius_km: Number(b.service_radius_km),
      daily_capacity: int(b.daily_capacity),
      accepts_veg: b.accepts_veg ? 1 : 0,
      accepts_nonveg: b.accepts_nonveg ? 1 : 0,
    };
    if (!org.org_name) throw bad('Organization name is required.');
    if (!(org.service_radius_km >= 1 && org.service_radius_km <= 50)) throw bad('Service radius must be 1–50 km.');
    if (!(org.daily_capacity >= 1 && org.daily_capacity <= 5000)) throw bad('Daily capacity must be 1–5000 meals.');
    if (!org.accepts_veg && !org.accepts_nonveg) throw bad('Accept at least one food type.');
  }

  const userId = tx(() => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, phone, donor_type, locality, lat, lng, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        email,
        hashPassword(password),
        role,
        str(b.phone, 20) || null,
        role === 'donor' ? str(b.donor_type, 50) || 'Individual' : null,
        locality.name,
        locality.lat,
        locality.lng,
        nowIso()
      );
    if (org) {
      db.prepare(
        `INSERT INTO organizations (user_id, org_name, registration_no, service_radius_km, daily_capacity, accepts_veg, accepts_nonveg, verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(lastInsertRowid, org.org_name, org.registration_no || null, org.service_radius_km, org.daily_capacity, org.accepts_veg, org.accepts_nonveg);
    }
    return Number(lastInsertRowid);
  });

  res.status(201).json({ token: createSession(userId), user: loadUser(userId) });
});

app.post('/api/auth/login', (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const row = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new HttpError(401, 'Wrong email or password.');
  }
  res.json({ token: createSession(row.id), user: loadUser(row.id) });
});

app.post('/api/auth/logout', requireAuth(), (req, res) => {
  deleteSession(req.token);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth(), (req, res) => res.json(req.user));

app.get('/api/me/stats', requireAuth(), (req, res) => {
  const u = req.user;
  const column = { donor: 'donor_id', ngo: 'ngo_id', volunteer: 'volunteer_id' }[u.role];
  if (!column) return res.json(null);
  const s = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN status = 'delivered' THEN 1 END) AS delivered,
              COALESCE(SUM(CASE WHEN status = 'delivered' THEN quantity_meals END), 0) AS meals_delivered,
              COUNT(CASE WHEN status = 'expired' THEN 1 END) AS expired,
              COUNT(CASE WHEN status IN ('open','claimed','assigned','collected') THEN 1 END) AS active
       FROM listings WHERE ${column} = ?`
    )
    .get(u.id);
  res.json(s);
});

// ---------- listings ----------

app.get('/api/listings', requireAuth(), (req, res) => {
  const u = req.user;
  const scope = req.query.scope;
  let rows;
  if (scope === 'mine' && u.role === 'donor') {
    rows = db.prepare(`${LISTING_SELECT} WHERE l.donor_id = ? ORDER BY l.created_at DESC LIMIT 100`).all(u.id);
  } else if (scope === 'mine' && u.role === 'ngo') {
    rows = db.prepare(`${LISTING_SELECT} WHERE l.ngo_id = ? ORDER BY l.claimed_at DESC LIMIT 100`).all(u.id);
  } else if (u.role === 'admin') {
    rows = db.prepare(`${LISTING_SELECT} ORDER BY l.created_at DESC LIMIT 200`).all();
  } else {
    rows = db.prepare(`${LISTING_SELECT} WHERE l.status = 'open' ORDER BY l.deadline_at ASC`).all();
  }
  res.json(rows.map(present));
});

app.post('/api/listings', requireAuth('donor'), (req, res) => {
  const u = req.user;
  const b = req.body || {};
  const title = str(b.title, 150);
  const quantity = int(b.quantity_meals);
  const preparedAt = b.prepared_at ? validDate(b.prepared_at) : null;
  const deadlineAt = validDate(b.deadline_at);
  const locality = findLocality(b.locality) || findLocality(u.locality);
  const storage = ['hot', 'refrigerated', 'room'].includes(b.storage) ? b.storage : null;

  if (!title) throw bad('Describe the food (for example "Veg biryani and dal").');
  if (!['veg', 'nonveg'].includes(b.food_type)) throw bad('Choose veg or non-veg.');
  if (!(quantity >= 1 && quantity <= 5000)) throw bad('Quantity must be 1–5000 meals.');
  if (b.prepared_at && !preparedAt) throw bad('Preparation time is not a valid date.');
  if (preparedAt && Date.parse(preparedAt) > Date.now() + 5 * 60000) throw bad('Preparation time cannot be in the future.');
  if (!deadlineAt) throw bad('Collection deadline is required.');
  if (Date.parse(deadlineAt) < Date.now() + 15 * 60000) throw bad('Deadline must be at least 15 minutes from now.');
  if (preparedAt && Date.parse(deadlineAt) <= Date.parse(preparedAt)) throw bad('Deadline must be after preparation time.');

  const id = tx(() => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO listings (donor_id, title, food_type, quantity_meals, prepared_at, deadline_at, locality, lat, lng,
           address, notes, storage, packed, allergens, hygiene_confirmed, status, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 'live', ?)`
      )
      .run(
        u.id,
        title,
        b.food_type,
        quantity,
        preparedAt,
        deadlineAt,
        locality.name,
        locality.lat,
        locality.lng,
        str(b.address, 300) || null,
        str(b.notes, 500) || null,
        storage,
        b.packed ? 1 : 0,
        typeof b.allergens === 'string' && b.allergens.trim() ? str(b.allergens, 200) : null,
        b.hygiene_confirmed ? 1 : 0,
        nowIso()
      );
    const listingId = Number(lastInsertRowid);
    logEvent(listingId, u.id, 'created', `${u.name} listed ${quantity} meals.`);
    return listingId;
  });
  res.status(201).json(present(getListing(id)));
});

app.get('/api/listings/:id', requireAuth(), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  const events = db
    .prepare(
      `SELECT e.*, u.name AS actor_name FROM events e LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.listing_id = ? ORDER BY e.created_at ASC, e.id ASC`
    )
    .all(l.id);
  const result = { ...present(l), events };

  if (l.status === 'open' && (u.role === 'admin' || u.id === l.donor_id)) {
    const ctx = matchingContext();
    result.matches = rankOrganizations(l, ctx.orgs, ctx);
  }
  if (u.role === 'admin' || u.id === l.donor_id) {
    result.requests = db
      .prepare(
        `SELECT r.id, r.ngo_id, r.status, r.message, r.response_note, r.created_at, r.responded_at, o.org_name
         FROM requests r JOIN organizations o ON o.user_id = r.ngo_id
         WHERE r.listing_id = ? ORDER BY r.created_at ASC`
      )
      .all(l.id);
  }
  if (l.status === 'open' && u.role === 'ngo') {
    const ctx = matchingContext();
    const org = ctx.orgs.find((o) => o.user_id === u.id) || { ...u, user_id: u.id, verified: u.verified };
    result.my_match = scoreMatch(l, org, {
      remainingCapacity: ctx.remaining.get(u.id) ?? u.daily_capacity,
      needScore: ctx.need.get(u.id)?.need_score ?? 0.5,
      nowMs: ctx.nowMs,
    });
  }
  res.json(result);
});

app.post('/api/listings/:id/cancel', requireAuth('donor', 'admin'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  if (u.role === 'donor' && l.donor_id !== u.id) throw new HttpError(403, 'You can only cancel your own listings.');
  if (!['open', 'claimed'].includes(l.status)) throw bad('Only listings that are open or claimed can be cancelled.');
  tx(() => {
    db.prepare(`UPDATE listings SET status = 'cancelled', closed_at = ? WHERE id = ?`).run(nowIso(), l.id);
    logEvent(l.id, u.id, 'cancelled', `${u.name} cancelled the listing.`);
    closePendingRequests(l.id, `${l.donor_name} cancelled "${l.title}". No action needed.`);
    notify([l.ngo_id], l.id, 'cancelled', `${l.donor_name} cancelled "${l.title}" that you had claimed.`);
  });
  res.json(present(getListing(l.id)));
});

// NGO: listings ranked for this organization.
app.get('/api/ngo/suggestions', requireAuth('ngo'), (req, res) => {
  const u = req.user;
  if (!u.verified) return res.json({ verified: false, suggestions: [], not_eligible: [] });
  const ctx = matchingContext();
  const org = ctx.orgs.find((o) => o.user_id === u.id);
  const open = db.prepare(`${LISTING_SELECT} WHERE l.status = 'open' ORDER BY l.deadline_at ASC`).all();
  const requested = new Set(
    db.prepare(`SELECT listing_id FROM requests WHERE ngo_id = ? AND status = 'pending'`).all(u.id).map((r) => r.listing_id)
  );
  const scored = open.map((l) => ({
    listing: { ...present(l), requested_you: requested.has(l.id) },
    match: scoreMatch(l, org, {
      remainingCapacity: ctx.remaining.get(u.id),
      needScore: ctx.need.get(u.id)?.need_score ?? 0.5,
      nowMs: ctx.nowMs,
    }),
  }));
  res.json({
    verified: true,
    remaining_capacity: ctx.remaining.get(u.id),
    suggestions: scored.filter((s) => s.match.eligible).sort((a, b) => b.match.score - a.match.score),
    not_eligible: scored.filter((s) => !s.match.eligible),
  });
});

app.post('/api/listings/:id/claim', requireAuth('ngo'), (req, res) => {
  const l = getListing(req.params.id);
  claimListing(l, req.user);
  res.json(present(getListing(l.id)));
});

// ---------- pickup requests: donor asks specific matched NGOs ----------

app.post('/api/listings/:id/requests', requireAuth('donor'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  if (l.donor_id !== u.id) throw new HttpError(403, 'You can only send requests for your own listings.');
  if (l.status !== 'open') throw bad('Requests can only be sent while the listing is open.');
  const ngoIds = [...new Set((Array.isArray(req.body?.ngo_ids) ? req.body.ngo_ids : []).map(Number))].filter(Number.isInteger);
  if (!ngoIds.length) throw bad('Choose at least one organization.');
  const message = str(req.body?.message, 300) || null;

  const ctx = matchingContext();
  const already = new Set(db.prepare('SELECT ngo_id FROM requests WHERE listing_id = ?').all(l.id).map((r) => r.ngo_id));
  const sent = [];
  const skipped = [];
  tx(() => {
    for (const ngoId of ngoIds) {
      const org = ctx.orgs.find((o) => o.user_id === ngoId);
      if (!org) {
        skipped.push({ ngo_id: ngoId, reason: 'Not a verified organization' });
        continue;
      }
      if (already.has(ngoId)) {
        skipped.push({ ngo_id: ngoId, org_name: org.org_name, reason: 'Already requested' });
        continue;
      }
      const match = scoreMatch(l, org, {
        remainingCapacity: ctx.remaining.get(ngoId),
        needScore: ctx.need.get(ngoId)?.need_score ?? 0.5,
        nowMs: ctx.nowMs,
      });
      if (!match.eligible) {
        skipped.push({ ngo_id: ngoId, org_name: org.org_name, reason: match.reason });
        continue;
      }
      db.prepare(
        `INSERT INTO requests (listing_id, ngo_id, donor_id, message, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)`
      ).run(l.id, ngoId, u.id, message, nowIso());
      notify(
        [ngoId],
        l.id,
        'request',
        `${u.name} asks you to pick up ${l.quantity_meals} meals of "${l.title}" in ${l.locality} before ${fmtIst(l.deadline_at)}.${message ? ` Message: "${message}"` : ''}`
      );
      sent.push({ ngo_id: ngoId, org_name: org.org_name });
    }
    if (sent.length) {
      logEvent(l.id, u.id, 'requested', `${u.name} sent pickup requests to ${sent.map((s) => s.org_name).join(', ')}.`);
    }
  });
  if (!sent.length) throw bad(`No requests sent: ${skipped.map((s) => `${s.org_name || 'organization'}: ${s.reason}`).join('; ')}.`);
  res.status(201).json({ sent, skipped });
});

app.get('/api/ngo/requests', requireAuth('ngo'), (req, res) => {
  const u = req.user;
  const rows = db
    .prepare(
      `SELECT r.id AS request_id, r.message, r.created_at AS requested_at, r.listing_id
       FROM requests r JOIN listings l ON l.id = r.listing_id
       WHERE r.ngo_id = ? AND r.status = 'pending' AND l.status = 'open'
       ORDER BY l.deadline_at ASC`
    )
    .all(u.id);
  const ctx = u.verified ? matchingContext() : null;
  const org = ctx?.orgs.find((o) => o.user_id === u.id);
  res.json(
    rows.map((r) => {
      const l = getListing(r.listing_id);
      return {
        ...r,
        listing: present(l),
        match: org
          ? scoreMatch(l, org, {
              remainingCapacity: ctx.remaining.get(u.id),
              needScore: ctx.need.get(u.id)?.need_score ?? 0.5,
              nowMs: ctx.nowMs,
            })
          : null,
      };
    })
  );
});

function getOwnPendingRequest(id, user) {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(id));
  if (!r || r.ngo_id !== user.id) throw new HttpError(404, 'Request not found.');
  if (r.status !== 'pending') throw new HttpError(409, `This request is already ${r.status}.`);
  return r;
}

app.post('/api/requests/:id/accept', requireAuth('ngo'), (req, res) => {
  const r = getOwnPendingRequest(req.params.id, req.user);
  claimListing(getListing(r.listing_id), req.user);
  res.json(present(getListing(r.listing_id)));
});

app.post('/api/requests/:id/decline', requireAuth('ngo'), (req, res) => {
  const u = req.user;
  const r = getOwnPendingRequest(req.params.id, u);
  const note = str(req.body?.note, 300) || null;
  const l = getListing(r.listing_id);
  tx(() => {
    db.prepare(`UPDATE requests SET status = 'declined', response_note = ?, responded_at = ? WHERE id = ?`).run(note, nowIso(), r.id);
    logEvent(l.id, u.id, 'declined', `${u.org_name} declined the pickup request.${note ? ` Reason: ${note}` : ''}`);
    notify(
      [l.donor_id],
      l.id,
      'declined',
      `${u.org_name} can't take "${l.title}".${note ? ` Reason: ${note}.` : ''} Try another matched organization.`
    );
  });
  res.json({ ok: true });
});

// ---------- notifications ----------

app.get('/api/notifications', requireAuth(), (req, res) => {
  const items = db
    .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30`)
    .all(req.user.id);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.user.id);
  res.json({ unread: n, items });
});

app.post('/api/notifications/read', requireAuth(), (req, res) => {
  db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowIso(), req.user.id);
  res.json({ ok: true });
});

app.post('/api/listings/:id/release', requireAuth('ngo'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  if (l.ngo_id !== u.id || l.status !== 'claimed') throw bad('You can only release food you claimed that has no volunteer yet.');
  tx(() => {
    db.prepare(`UPDATE listings SET status = 'open', ngo_id = NULL, claimed_at = NULL WHERE id = ?`).run(l.id);
    logEvent(l.id, u.id, 'released', `${u.org_name} released the claim; the listing is open again.`);
    notify([l.donor_id], l.id, 'released', `${u.org_name} released "${l.title}". It is open again; you can request another organization.`);
  });
  res.json(present(getListing(l.id)));
});

// Volunteer: pickups waiting for a volunteer, and my own tasks.
app.get('/api/volunteer/tasks', requireAuth('volunteer'), (req, res) => {
  const u = req.user;
  const withDistance = (l) => {
    const p = present(l);
    p.distance_from_you_km = Math.round(haversineKm(u.lat, u.lng, l.lat, l.lng) * 10) / 10;
    return p;
  };
  const available = db
    .prepare(`${LISTING_SELECT} WHERE l.status = 'claimed' AND l.volunteer_id IS NULL ORDER BY l.deadline_at ASC`)
    .all()
    .map(withDistance);
  const mine = db
    .prepare(
      `${LISTING_SELECT} WHERE l.volunteer_id = ? AND l.status IN ('assigned','collected') ORDER BY l.deadline_at ASC`
    )
    .all(u.id)
    .map(withDistance);
  const history = db
    .prepare(
      `${LISTING_SELECT} WHERE l.volunteer_id = ? AND l.status IN ('delivered','expired') ORDER BY COALESCE(l.delivered_at, l.closed_at) DESC LIMIT 10`
    )
    .all(u.id)
    .map(present);
  res.json({ available, mine, history });
});

app.post('/api/listings/:id/assign', requireAuth('volunteer'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  tx(() => {
    const { changes } = db
      .prepare(
        `UPDATE listings SET status = 'assigned', volunteer_id = ?, assigned_at = ?
         WHERE id = ? AND status = 'claimed' AND volunteer_id IS NULL`
      )
      .run(u.id, nowIso(), l.id);
    if (changes !== 1) throw new HttpError(409, 'This pickup is no longer available.');
    logEvent(l.id, u.id, 'assigned', `${u.name} will pick up the food.`);
    notify([l.donor_id, l.ngo_id], l.id, 'assigned', `Volunteer ${u.name}${u.phone ? ` (${u.phone})` : ''} will pick up "${l.title}".`);
  });
  res.json(present(getListing(l.id)));
});

app.post('/api/listings/:id/collect', requireAuth('volunteer'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  if (l.volunteer_id !== u.id || l.status !== 'assigned') throw bad('Only the assigned volunteer can mark this as collected.');
  tx(() => {
    db.prepare(`UPDATE listings SET status = 'collected', collected_at = ? WHERE id = ?`).run(nowIso(), l.id);
    logEvent(l.id, u.id, 'collected', `${u.name} collected the food from the donor.`);
    notify([l.donor_id, l.ngo_id], l.id, 'collected', `${u.name} collected "${l.title}" and is on the way to ${l.ngo_name}.`);
  });
  res.json(present(getListing(l.id)));
});

app.post('/api/listings/:id/deliver', requireAuth('volunteer', 'ngo'), (req, res) => {
  const u = req.user;
  const l = getListing(req.params.id);
  const allowed = (u.role === 'volunteer' && l.volunteer_id === u.id) || (u.role === 'ngo' && l.ngo_id === u.id);
  if (!allowed || l.status !== 'collected') throw bad('Food can be marked delivered only after it has been collected.');
  tx(() => {
    db.prepare(`UPDATE listings SET status = 'delivered', delivered_at = ?, closed_at = ? WHERE id = ?`).run(nowIso(), nowIso(), l.id);
    logEvent(l.id, u.id, 'delivered', `Delivered to ${l.ngo_name}. ${l.quantity_meals} meals rescued.`);
    notify(
      [l.donor_id, l.ngo_id, l.volunteer_id].filter((id) => id !== u.id),
      l.id,
      'delivered',
      `"${l.title}" was delivered to ${l.ngo_name}. ${l.quantity_meals} meals rescued. Thank you!`
    );
  });
  res.json(present(getListing(l.id)));
});

// ---------- admin ----------

app.get('/api/admin/organizations', requireAuth('admin'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT o.*, u.name AS contact_name, u.email, u.phone, u.locality, u.created_at
       FROM organizations o JOIN users u ON u.id = o.user_id
       ORDER BY o.verified ASC, u.created_at DESC`
    )
    .all()
    .map((o) => ({ ...o, verified: !!o.verified, accepts_veg: !!o.accepts_veg, accepts_nonveg: !!o.accepts_nonveg }));
  res.json(rows);
});

app.post('/api/admin/organizations/:id/verify', requireAuth('admin'), (req, res) => {
  const verified = req.body?.verified ? 1 : 0;
  const { changes } = db
    .prepare('UPDATE organizations SET verified = ?, verified_at = ? WHERE user_id = ?')
    .run(verified, verified ? nowIso() : null, Number(req.params.id));
  if (!changes) throw new HttpError(404, 'Organization not found.');
  res.json({ ok: true, verified: !!verified });
});

// ---------- AI predictions ----------

app.get('/api/predictions', requireAuth(), (req, res) => {
  const rows = db
    .prepare(`SELECT locality, created_at, quantity_meals FROM listings WHERE status != 'cancelled'`)
    .all();
  const orgs = verifiedOrgs();
  const need = needScoreMap(orgs);
  const names = LOCALITIES.map((l) => l.name);
  const nowMs = Date.now();
  res.json({
    ...forecast(rows, orgs, need, nowMs, names),
    backtest: backtest(rows, nowMs, names),
    need_scores: orgs.map((o) => ({
      org_name: o.org_name,
      daily_capacity: o.daily_capacity,
      utilization: need.get(o.user_id)?.utilization,
      need_score: need.get(o.user_id)?.need_score,
    })),
    training_rows: rows.length,
  });
});

// ---------- production: serve the built frontend ----------

const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

seedIfEmpty();
app.listen(PORT, () => console.log(`FoodBridge API listening on http://localhost:${PORT}`));
