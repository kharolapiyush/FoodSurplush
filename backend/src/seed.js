// Demo data. Every account uses the password "demo1234".
//
// History listings (source = 'history') are SYNTHETIC: generated from simple weekly patterns
// (banquets on weekend evenings, a canteen on weekday afternoons, ...) so the matching and
// prediction features have something to work with. They are not real records.
import { pathToFileURL } from 'node:url';
import { db, tx, resetSchema } from './db.js';
import { hashPassword } from './auth.js';
import { findLocality, haversineKm } from './geo.js';
import { DAY_MS, istParts } from './prediction.js';

export const DEMO_PASSWORD = 'demo1234';
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const USERS = [
  { key: 'admin', name: 'FoodBridge Admin', email: 'admin@foodbridge.test', role: 'admin', locality: 'Clock Tower' },
  { key: 'banquet', name: 'Sunrise Banquet Hall', email: 'banquet@foodbridge.test', role: 'donor', donor_type: 'Wedding / event venue', locality: 'Rajpur Road', phone: '90000 00001' },
  { key: 'canteen', name: 'Campus Canteen', email: 'canteen@foodbridge.test', role: 'donor', donor_type: 'Canteen', locality: 'Bell Road', phone: '90000 00002' },
  { key: 'cafe', name: 'Green Leaf Café', email: 'cafe@foodbridge.test', role: 'donor', donor_type: 'Café', locality: 'Dalanwala', phone: '90000 00003' },
  { key: 'restaurant', name: 'Spice Route Restaurant', email: 'restaurant@foodbridge.test', role: 'donor', donor_type: 'Restaurant', locality: 'Clock Tower', phone: '90000 00004' },
  { key: 'individual', name: 'Aarav Sharma', email: 'aarav@foodbridge.test', role: 'donor', donor_type: 'Individual', locality: 'Ballupur', phone: '90000 00005' },
  { key: 'roti', name: 'Meera Joshi', email: 'roti@foodbridge.test', role: 'ngo', locality: 'Clock Tower', phone: '90000 00011',
    org: { org_name: 'Roti Seva Trust', registration_no: 'DEMO-NGO-001', service_radius_km: 8, daily_capacity: 150, accepts_veg: 1, accepts_nonveg: 1, verified: 1 } },
  { key: 'hands', name: 'Rahul Negi', email: 'hands@foodbridge.test', role: 'ngo', locality: 'Prem Nagar', phone: '90000 00012',
    org: { org_name: 'Helping Hands Shelter', registration_no: 'DEMO-NGO-002', service_radius_km: 6, daily_capacity: 80, accepts_veg: 1, accepts_nonveg: 0, verified: 1 } },
  { key: 'kitchen', name: 'Sana Ali', email: 'kitchen@foodbridge.test', role: 'ngo', locality: 'Raipur', phone: '90000 00013',
    org: { org_name: 'Doon Community Kitchen', registration_no: 'DEMO-NGO-003', service_radius_km: 10, daily_capacity: 200, accepts_veg: 1, accepts_nonveg: 1, verified: 1 } },
  { key: 'hope', name: 'Vikram Rawat', email: 'hope@foodbridge.test', role: 'ngo', locality: 'Clement Town', phone: '90000 00014',
    org: { org_name: 'New Hope Foundation', registration_no: 'DEMO-NGO-004', service_radius_km: 7, daily_capacity: 60, accepts_veg: 1, accepts_nonveg: 1, verified: 0 } },
  { key: 'ankit', name: 'Ankit Bisht', email: 'volunteer@foodbridge.test', role: 'volunteer', locality: 'Clement Town', phone: '90000 00021' },
  { key: 'neha', name: 'Neha Rana', email: 'neha@foodbridge.test', role: 'volunteer', locality: 'Dalanwala', phone: '90000 00022' },
];

// Weekly patterns for synthetic history. weekdays: 0 = Sunday.
const PATTERNS = [
  { donor: 'banquet', weekdays: [5, 6, 0], slot: [17, 21], p: 0.8, meals: [40, 120], nonvegShare: 0.5, titles: ['Wedding buffet: paneer, dal, rice, rotis', 'Reception leftovers: biryani and curries'] },
  { donor: 'canteen', weekdays: [1, 2, 3, 4, 5], slot: [12, 15], p: 0.7, meals: [15, 40], nonvegShare: 0, titles: ['Lunch thalis: rajma, rice, sabzi', 'Chole, rice and rotis'] },
  { donor: 'cafe', weekdays: [0, 1, 2, 3, 4, 5, 6], slot: [18, 21], p: 0.5, meals: [5, 15], nonvegShare: 0, titles: ['Sandwiches and pastries', 'Veg wraps and muffins'] },
  { donor: 'restaurant', weekdays: [0, 1, 2, 3, 4, 5, 6], slot: [21, 23], p: 0.6, meals: [10, 30], nonvegShare: 0.6, titles: ['Butter chicken, dal makhani and naan', 'Mixed veg curry and jeera rice'] },
  { donor: 'individual', weekdays: [0, 1, 2, 3, 4, 5, 6], slot: [8, 22], p: 0.08, meals: [5, 20], nonvegShare: 0.3, titles: ['Home function leftovers: puri sabzi', 'Pooja prasad and khichdi'] },
];

const iso = (ms) => new Date(ms).toISOString();
const startOfIstDay = (ms) => Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

export function seed({ historyDays = 70, seedValue = 42 } = {}) {
  const rand = mulberry32(seedValue);
  const between = (a, b) => a + rand() * (b - a);
  const intBetween = (a, b) => Math.floor(between(a, b + 1));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const now = Date.now();
  const passwordHash = hashPassword(DEMO_PASSWORD);

  resetSchema();
  tx(() => {
    const ids = {};
    const insertUser = db.prepare(
      `INSERT INTO users (name, email, password_hash, role, phone, donor_type, locality, lat, lng, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertOrg = db.prepare(
      `INSERT INTO organizations (user_id, org_name, registration_no, service_radius_km, daily_capacity, accepts_veg, accepts_nonveg, verified, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const created = iso(now - (historyDays + 5) * DAY_MS);
    for (const u of USERS) {
      const loc = findLocality(u.locality);
      const { lastInsertRowid } = insertUser.run(u.name, u.email, passwordHash, u.role, u.phone || null, u.donor_type || null, loc.name, loc.lat, loc.lng, created);
      ids[u.key] = Number(lastInsertRowid);
      if (u.org) {
        const o = u.org;
        insertOrg.run(ids[u.key], o.org_name, o.registration_no, o.service_radius_km, o.daily_capacity, o.accepts_veg, o.accepts_nonveg, o.verified, o.verified ? created : null);
      }
    }

    const userByKey = Object.fromEntries(
      USERS.map((u) => {
        const { lat, lng } = findLocality(u.locality);
        return [u.key, { ...u, lat, lng, id: ids[u.key] }];
      })
    );
    const verifiedNgos = USERS.filter((u) => u.org?.verified).map((u) => userByKey[u.key]);
    const volunteers = [userByKey.ankit, userByKey.neha];

    const insertListing = db.prepare(
      `INSERT INTO listings (donor_id, title, food_type, quantity_meals, prepared_at, deadline_at, locality, lat, lng, address, notes,
         storage, packed, allergens, hygiene_confirmed, status, ngo_id, volunteer_id, claimed_at, assigned_at, collected_at, delivered_at, closed_at, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertEvent = db.prepare('INSERT INTO events (listing_id, actor_id, type, message, created_at) VALUES (?, ?, ?, ?, ?)');

    const addListing = (l) => {
      const d = userByKey[l.donor];
      const r = insertListing.run(
        d.id, l.title, l.food_type, l.quantity, iso(l.prepared), iso(l.deadline), d.locality,
        d.lat, d.lng, l.address ?? null, l.notes ?? null, l.storage ?? 'hot', l.packed ?? 1, l.allergens === undefined ? 'none' : l.allergens,
        l.hygiene ?? 1, l.status, l.ngo?.id ?? null, l.volunteer?.id ?? null,
        l.claimed ? iso(l.claimed) : null, l.assigned ? iso(l.assigned) : null, l.collected ? iso(l.collected) : null,
        l.delivered ? iso(l.delivered) : null, l.closed ? iso(l.closed) : null, l.source ?? 'live', iso(l.created)
      );
      return Number(r.lastInsertRowid);
    };

    // ---- synthetic history ----
    for (let daysAgo = historyDays; daysAgo >= 1; daysAgo--) {
      const dayStart = startOfIstDay(now - daysAgo * DAY_MS);
      const weekday = istParts(dayStart + 12 * 3600 * 1000).weekday;
      for (const pat of PATTERNS) {
        if (!pat.weekdays.includes(weekday) || rand() > pat.p) continue;
        const donor = userByKey[pat.donor];
        const createdMs = dayStart + between(pat.slot[0], pat.slot[1]) * 3600 * 1000;
        const foodType = rand() < pat.nonvegShare ? 'nonveg' : 'veg';
        const quantity = intBetween(pat.meals[0], pat.meals[1]);
        const deadline = createdMs + between(2, 4) * 3600 * 1000;
        const eligible = verifiedNgos.filter(
          (n) => haversineKm(donor.lat, donor.lng, n.lat, n.lng) <= n.org.service_radius_km && (foodType === 'veg' ? n.org.accepts_veg : n.org.accepts_nonveg)
        );
        const expired = !eligible.length || rand() < 0.15;
        const base = { donor: pat.donor, title: pick(pat.titles), food_type: foodType, quantity, prepared: createdMs - between(30, 90) * 60000, deadline, created: createdMs, source: 'history' };
        if (expired) {
          addListing({ ...base, status: 'expired', closed: deadline });
        } else {
          const claimed = createdMs + between(10, 40) * 60000;
          const assigned = claimed + between(10, 30) * 60000;
          const collected = assigned + between(20, 50) * 60000;
          const delivered = collected + between(20, 40) * 60000;
          addListing({ ...base, status: 'delivered', ngo: pick(eligible), volunteer: pick(volunteers), claimed, assigned, collected, delivered, closed: delivered });
        }
      }
    }

    // ---- live demo listings, one for each step of the flow ----
    const min = 60000;
    const hr = 3600 * 1000;
    const live = (l, events) => {
      const id = addListing(l);
      for (const [actor, type, message, at] of events) insertEvent.run(id, actor?.id ?? null, type, message, iso(at));
      return id;
    };
    const B = userByKey;

    const buffetId = live(
      { donor: 'banquet', title: 'Wedding buffet: paneer butter masala, dal, jeera rice, rotis', food_type: 'veg', quantity: 60, prepared: now - 40 * min, deadline: now + 3 * hr, created: now - 20 * min, status: 'open', address: 'Hall B, rear kitchen gate', notes: 'Bring large containers if possible.' },
      [
        [B.banquet, 'created', 'Sunrise Banquet Hall listed 60 meals.', now - 20 * min],
        [B.banquet, 'requested', 'Sunrise Banquet Hall sent pickup requests to Doon Community Kitchen.', now - 15 * min],
      ]
    );
    // A pending pickup request so the NGO inbox and notifications have something to show.
    db.prepare(
      `INSERT INTO requests (listing_id, ngo_id, donor_id, message, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)`
    ).run(buffetId, B.kitchen.id, B.banquet.id, 'Please come to the rear gate; food is packed in trays.', iso(now - 15 * min));
    db.prepare(
      `INSERT INTO notifications (user_id, listing_id, type, message, created_at) VALUES (?, ?, 'request', ?, ?)`
    ).run(
      B.kitchen.id,
      buffetId,
      'Sunrise Banquet Hall asks you to pick up 60 meals of "Wedding buffet: paneer butter masala, dal, jeera rice, rotis" in Rajpur Road. Message: "Please come to the rear gate; food is packed in trays."',
      iso(now - 15 * min)
    );
    live(
      { donor: 'cafe', title: 'Veg sandwiches and muffins', food_type: 'veg', quantity: 12, prepared: now - 2 * hr, deadline: now + 90 * min, created: now - 10 * min, status: 'open', storage: 'room', allergens: null, hygiene: 0, packed: 0 },
      [[B.cafe, 'created', 'Green Leaf Café listed 12 meals.', now - 10 * min]]
    );
    live(
      { donor: 'restaurant', title: 'Dal makhani, mixed veg and naan', food_type: 'veg', quantity: 25, prepared: now - 60 * min, deadline: now + 2 * hr, created: now - 45 * min, status: 'claimed', ngo: B.roti, claimed: now - 30 * min },
      [
        [B.restaurant, 'created', 'Spice Route Restaurant listed 25 meals.', now - 45 * min],
        [B.roti, 'claimed', 'Roti Seva Trust claimed the food and needs a pickup volunteer.', now - 30 * min],
      ]
    );
    live(
      { donor: 'individual', title: 'Pooja prasad: puri, aloo sabzi, halwa', food_type: 'veg', quantity: 18, prepared: now - 90 * min, deadline: now + 150 * min, created: now - 70 * min, status: 'assigned', ngo: B.roti, volunteer: B.ankit, claimed: now - 60 * min, assigned: now - 40 * min, allergens: 'gluten, dairy' },
      [
        [B.individual, 'created', 'Aarav Sharma listed 18 meals.', now - 70 * min],
        [B.roti, 'claimed', 'Roti Seva Trust claimed the food and needs a pickup volunteer.', now - 60 * min],
        [B.ankit, 'assigned', 'Ankit Bisht will pick up the food.', now - 40 * min],
      ]
    );
    live(
      { donor: 'canteen', title: 'Lunch thalis: rajma, rice, sabzi', food_type: 'veg', quantity: 30, prepared: now - 5 * hr, deadline: now - 1 * hr, created: now - 4.5 * hr, status: 'delivered', ngo: B.roti, volunteer: B.ankit, claimed: now - 4.2 * hr, assigned: now - 4 * hr, collected: now - 3.4 * hr, delivered: now - 3 * hr, closed: now - 3 * hr },
      [
        [B.canteen, 'created', 'Campus Canteen listed 30 meals.', now - 4.5 * hr],
        [B.roti, 'claimed', 'Roti Seva Trust claimed the food and needs a pickup volunteer.', now - 4.2 * hr],
        [B.ankit, 'assigned', 'Ankit Bisht will pick up the food.', now - 4 * hr],
        [B.ankit, 'collected', 'Ankit Bisht collected the food from the donor.', now - 3.4 * hr],
        [B.ankit, 'delivered', 'Delivered to Roti Seva Trust. 30 meals rescued.', now - 3 * hr],
      ]
    );
    live(
      { donor: 'cafe', title: 'Pastries and cold coffee', food_type: 'veg', quantity: 8, prepared: now - 26 * hr, deadline: now - 23 * hr, created: now - 25.5 * hr, status: 'expired', closed: now - 23 * hr, storage: 'room' },
      [
        [B.cafe, 'created', 'Green Leaf Café listed 8 meals.', now - 25.5 * hr],
        [null, 'expired', 'Deadline passed before the food was collected.', now - 23 * hr],
      ]
    );
  });

  const count = db.prepare('SELECT COUNT(*) AS n FROM listings').get().n;
  return { users: USERS.length, listings: count };
}

export function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n === 0) {
    const r = seed();
    console.log(`Seeded demo data: ${r.users} users, ${r.listings} listings (password for all: ${DEMO_PASSWORD})`);
  }
}

// `npm run seed` resets the database to fresh demo data.
if (globalThis.process?.argv?.[1] && import.meta.url === pathToFileURL(globalThis.process.argv[1]).href) {
  const r = seed();
  console.log(`Database reset: ${r.users} users, ${r.listings} listings. Password for all demo accounts: ${DEMO_PASSWORD}`);
}
