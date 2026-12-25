import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreMatch } from '../src/matching.js';
import { safetyFlags } from '../src/safety.js';
import { fitSupplyModel, computeNeedScores, WEEK_MS, istParts } from '../src/prediction.js';
import { haversineKm } from '../src/geo.js';

const NOW = Date.parse('2026-12-25T06:30:00Z'); // 12:00 IST, a Friday
const org = {
  user_id: 1, org_name: 'Test NGO', verified: true, accepts_veg: true, accepts_nonveg: false,
  service_radius_km: 8, daily_capacity: 100, lat: 30.3245, lng: 78.0418, locality: 'Clock Tower',
};
const listing = {
  food_type: 'veg', quantity_meals: 40, lat: 30.32, lng: 78.056,
  deadline_at: new Date(NOW + 3 * 3600e3).toISOString(),
};

test('haversine gives a sensible distance', () => {
  const d = haversineKm(30.3245, 78.0418, 30.32, 78.056);
  assert.ok(d > 1 && d < 2, `expected ~1.4 km, got ${d}`);
});

test('eligible match has a score and reasons', () => {
  const m = scoreMatch(listing, org, { remainingCapacity: 100, needScore: 0.5, nowMs: NOW });
  assert.equal(m.eligible, true);
  assert.ok(m.score > 50 && m.score <= 100);
  assert.equal(m.can_take_all, true);
  assert.equal(m.reasons.length, 4);
});

test('hard rules reject ineligible organizations', () => {
  const ctx = { remainingCapacity: 100, nowMs: NOW };
  assert.equal(scoreMatch(listing, { ...org, verified: false }, ctx).eligible, false);
  assert.equal(scoreMatch({ ...listing, food_type: 'nonveg' }, org, ctx).eligible, false);
  assert.equal(scoreMatch({ ...listing, lat: 30.17, lng: 78.11 }, org, ctx).eligible, false); // too far
  assert.equal(scoreMatch(listing, org, { ...ctx, remainingCapacity: 0 }).eligible, false);
  const soon = { ...listing, deadline_at: new Date(NOW + 5 * 60000).toISOString() };
  assert.match(scoreMatch(soon, org, ctx).reason, /min/);
});

test('closer organization scores higher, other things equal', () => {
  const ctx = { remainingCapacity: 100, needScore: 0.5, nowMs: NOW };
  const near = scoreMatch(listing, org, ctx);
  const far = scoreMatch(listing, { ...org, lat: 30.28, lng: 78.0 }, ctx);
  assert.ok(near.score > far.score);
});

test('safety flags catch missing information and long unrefrigerated holding', () => {
  assert.equal(
    safetyFlags({ prepared_at: '2026-12-25T05:00:00Z', deadline_at: '2026-12-25T08:00:00Z', storage: 'hot', packed: 1, allergens: 'none', hygiene_confirmed: 1 }).length,
    0
  );
  const flags = safetyFlags({ prepared_at: '2026-12-25T00:00:00Z', deadline_at: '2026-12-25T09:00:00Z', storage: 'room', packed: 0, allergens: '', hygiene_confirmed: 0 });
  assert.equal(flags.length, 4);
});

test('supply model learns a weekly pattern and weights recent weeks more', () => {
  const slotTime = NOW - 2 * 3600e3; // 10:00 IST Friday: morning slot
  const p = istParts(slotTime);
  const rows = [];
  for (let w = 0; w < 8; w++) rows.push({ locality: 'A', quantity_meals: w < 2 ? 50 : 10, created_at: new Date(slotTime - w * WEEK_MS).toISOString() });
  const model = fitSupplyModel(rows, NOW);
  const pred = model.predict('A', p.weekday, p.slot);
  assert.equal(pred.probability, 1);
  assert.ok(pred.meals > 20, 'recent weeks (50 meals) should pull the estimate above the plain mean of 20');
  assert.deepEqual(model.predict('B', p.weekday, p.slot), { meals: 0, probability: 0 });
});

test('need scores are relative to the busiest organization', () => {
  const orgs = [{ user_id: 1, daily_capacity: 100 }, { user_id: 2, daily_capacity: 100 }, { user_id: 3, daily_capacity: 50 }];
  const at = new Date(NOW - 3600e3).toISOString();
  const deliveries = [{ ngo_id: 1, quantity_meals: 280, claimed_at: at }, { ngo_id: 2, quantity_meals: 140, claimed_at: at }];
  const s = computeNeedScores(orgs, deliveries, NOW);
  assert.equal(s.get(1).need_score, 1);
  assert.equal(s.get(2).need_score, 0.5);
  assert.equal(s.get(3).need_score, 0.5); // no history: neutral default
});
