// AI-based surplus food demand prediction (baseline model).
//
// Supply model: for every (locality, weekday, time slot) cell, the expected surplus is a
// recency-weighted average of the meals listed in that cell over the last N weeks
// (weight = decay^weeksAgo). Weeks with no donation count as 0, so the model also gives a
// probability that any donation appears in that cell.
//
// Need model: an organization's need score is its recent utilization (meals received per day
// divided by its daily capacity), scaled relative to the busiest organization.
//
// This is a deliberately simple, explainable baseline. It is backtested against naive baselines
// so that any future ML model has a number to beat. Predictions only help prioritize
// coordination; they never replace human checks of food quality or safety.
import { haversineKm, findLocality } from './geo.js';

export const DAY_MS = 24 * 3600 * 1000;
export const WEEK_MS = 7 * DAY_MS;
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

export const SLOTS = [
  { id: 0, label: 'Morning (6–11)', endHour: 11 },
  { id: 1, label: 'Afternoon (11–16)', endHour: 16 },
  { id: 2, label: 'Evening (16–21)', endHour: 21 },
  { id: 3, label: 'Night (21–6)', endHour: 30 },
];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function slotOfHour(h) {
  if (h >= 6 && h < 11) return 0;
  if (h >= 11 && h < 16) return 1;
  if (h >= 16 && h < 21) return 2;
  return 3;
}

/** Weekday, hour, slot and date key in India Standard Time. */
export function istParts(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  const hour = d.getUTCHours();
  return { weekday: d.getUTCDay(), hour, slot: slotOfHour(hour), dayKey: d.toISOString().slice(0, 10) };
}

const cellKey = (locality, weekday, slot) => `${locality}|${weekday}|${slot}`;

/**
 * Fit the supply model on rows listed before cutoffMs.
 * rows: [{ locality, created_at, quantity_meals }]
 */
export function fitSupplyModel(rows, cutoffMs, { weeks = 8, decay = 0.8 } = {}) {
  const cells = new Map();
  for (const r of rows) {
    const t = Date.parse(r.created_at);
    if (!(t < cutoffMs)) continue;
    const weeksAgo = Math.floor((cutoffMs - t) / WEEK_MS);
    if (weeksAgo >= weeks) continue;
    const p = istParts(t);
    const key = cellKey(r.locality, p.weekday, p.slot);
    if (!cells.has(key)) cells.set(key, new Array(weeks).fill(0));
    cells.get(key)[weeksAgo] += r.quantity_meals;
  }

  const weights = Array.from({ length: weeks }, (_, k) => decay ** k);
  const weightSum = weights.reduce((a, b) => a + b, 0);

  return {
    weeks,
    decay,
    predict(locality, weekday, slot) {
      const series = cells.get(cellKey(locality, weekday, slot));
      if (!series) return { meals: 0, probability: 0 };
      let meals = 0;
      let prob = 0;
      for (let k = 0; k < weeks; k++) {
        meals += weights[k] * series[k];
        prob += weights[k] * (series[k] > 0 ? 1 : 0);
      }
      return { meals: meals / weightSum, probability: prob / weightSum };
    },
  };
}

/** Sum of actual meals per cell in [fromMs, toMs). */
function actualByCell(rows, fromMs, toMs) {
  const actual = new Map();
  for (const r of rows) {
    const t = Date.parse(r.created_at);
    if (t < fromMs || t >= toMs) continue;
    const p = istParts(t);
    const key = cellKey(r.locality, p.weekday, p.slot);
    actual.set(key, (actual.get(key) || 0) + r.quantity_meals);
  }
  return actual;
}

/**
 * Hold out the most recent week, train on the weeks before it, and compare mean absolute
 * error (meals per cell) against two naive baselines:
 *  - global mean: the same average for every cell
 *  - last week:   the value in the same cell one week earlier (seasonal naive)
 */
export function backtest(rows, nowMs, localityNames, opts = {}) {
  const cutoff = nowMs - WEEK_MS;
  const weeks = opts.weeks ?? 8;
  const model = fitSupplyModel(rows, cutoff, opts);
  const actual = actualByCell(rows, cutoff, nowMs);
  const lastWeek = actualByCell(rows, cutoff - WEEK_MS, cutoff);

  const cellCount = localityNames.length * 7 * SLOTS.length;
  let trainTotal = 0;
  for (const r of rows) {
    const t = Date.parse(r.created_at);
    if (t < cutoff && t >= cutoff - weeks * WEEK_MS) trainTotal += r.quantity_meals;
  }
  const globalMean = trainTotal / (cellCount * weeks);

  let errModel = 0;
  let errMean = 0;
  let errLast = 0;
  for (const loc of localityNames) {
    for (let wd = 0; wd < 7; wd++) {
      for (const s of SLOTS) {
        const key = cellKey(loc, wd, s.id);
        const a = actual.get(key) || 0;
        errModel += Math.abs(a - model.predict(loc, wd, s.id).meals);
        errMean += Math.abs(a - globalMean);
        errLast += Math.abs(a - (lastWeek.get(key) || 0));
      }
    }
  }
  const round = (x) => Math.round(x * 100) / 100;
  const maeModel = errModel / cellCount;
  const maeLast = errLast / cellCount;
  return {
    test_window: { from: new Date(cutoff).toISOString(), to: new Date(nowMs).toISOString() },
    cells: cellCount,
    mae_model: round(maeModel),
    mae_global_mean: round(errMean / cellCount),
    mae_last_week: round(maeLast),
    improvement_vs_last_week_pct: maeLast > 0 ? Math.round((1 - maeModel / maeLast) * 100) : null,
  };
}

/**
 * Need score per organization from the last `days` days of delivered donations.
 * orgs: [{ user_id, daily_capacity }], deliveries: [{ ngo_id, quantity_meals, claimed_at }]
 * Returns Map(user_id -> { utilization, need_score }). Orgs without history get 0.5.
 */
export function computeNeedScores(orgs, deliveries, nowMs, days = 28) {
  const from = nowMs - days * DAY_MS;
  const meals = new Map();
  for (const d of deliveries) {
    if (Date.parse(d.claimed_at) < from) continue;
    meals.set(d.ngo_id, (meals.get(d.ngo_id) || 0) + d.quantity_meals);
  }
  const util = new Map();
  for (const o of orgs) {
    if (meals.has(o.user_id)) util.set(o.user_id, meals.get(o.user_id) / days / o.daily_capacity);
  }
  const maxUtil = Math.max(0, ...util.values());
  const result = new Map();
  for (const o of orgs) {
    if (util.has(o.user_id) && maxUtil > 0) {
      const u = util.get(o.user_id);
      result.set(o.user_id, { utilization: u, need_score: u / maxUtil });
    } else {
      result.set(o.user_id, { utilization: null, need_score: 0.5 });
    }
  }
  return result;
}

/**
 * Forecast the next 7 days: hotspots (where and when surplus is likely), totals per locality,
 * a weekday × slot heatmap, and the organizations most likely to need each hotspot's food.
 */
export function forecast(rows, orgs, needScores, nowMs, localityNames, opts = {}) {
  const model = fitSupplyModel(rows, nowMs, opts);
  const nowParts = istParts(nowMs);
  const items = [];
  for (let d = 0; d < 7; d++) {
    const day = istParts(nowMs + d * DAY_MS);
    for (const s of SLOTS) {
      if (d === 0 && s.endHour <= nowParts.hour) continue; // slot already over today
      for (const loc of localityNames) {
        const p = model.predict(loc, day.weekday, s.id);
        if (p.meals < 1) continue;
        items.push({
          date: day.dayKey,
          weekday: WEEKDAYS[day.weekday],
          day_offset: d,
          slot: s.id,
          slot_label: s.label,
          locality: loc,
          expected_meals: Math.round(p.meals),
          probability: Math.round(p.probability * 100) / 100,
        });
      }
    }
  }

  const likelyOrgs = (locName) => {
    const loc = findLocality(locName);
    if (!loc) return [];
    return orgs
      .map((o) => {
        const distance = haversineKm(loc.lat, loc.lng, o.lat, o.lng);
        return { o, distance };
      })
      .filter(({ o, distance }) => distance <= o.service_radius_km)
      .map(({ o, distance }) => ({
        org_id: o.user_id,
        org_name: o.org_name,
        distance_km: Math.round(distance * 10) / 10,
        need_score: Math.round((needScores.get(o.user_id)?.need_score ?? 0.5) * 100) / 100,
      }))
      .sort((a, b) => b.need_score - a.need_score || a.distance_km - b.distance_km)
      .slice(0, 3);
  };

  const hotspots = [...items]
    .sort((a, b) => b.expected_meals * b.probability - a.expected_meals * a.probability)
    .slice(0, 10)
    .map((h) => ({ ...h, likely_organizations: likelyOrgs(h.locality) }));

  const byLocality = new Map();
  for (const it of items) byLocality.set(it.locality, (byLocality.get(it.locality) || 0) + it.expected_meals);

  const heatmap = WEEKDAYS.map((label, wd) => ({
    weekday: label,
    slots: SLOTS.map((s) => Math.round(localityNames.reduce((sum, loc) => sum + model.predict(loc, wd, s.id).meals, 0))),
  }));

  return {
    generated_at: new Date(nowMs).toISOString(),
    model: { type: 'recency-weighted seasonal average', weeks: model.weeks, decay: model.decay },
    hotspots,
    by_locality: [...byLocality.entries()]
      .map(([locality, expected_meals]) => ({ locality, expected_meals }))
      .sort((a, b) => b.expected_meals - a.expected_meals),
    heatmap,
    slots: SLOTS.map((s) => s.label),
  };
}
