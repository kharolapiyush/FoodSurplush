// Smart food matching: ranks verified organizations for a listing (and listings for an
// organization) using hard eligibility rules plus a weighted, explainable score.
import { haversineKm, estimateTravelMinutes } from './geo.js';

export const WEIGHTS = { distance: 0.4, capacity: 0.3, time: 0.2, need: 0.1 };

/**
 * Score one listing against one organization.
 * Returns null when the organization is not eligible, otherwise { score, reasons, ... }.
 *
 * Hard rules: org verified, accepts the food type, donor inside its service radius,
 * spare capacity left today, and a pickup can reach the donor before the deadline.
 */
export function scoreMatch(listing, org, { remainingCapacity, needScore = 0.5, nowMs = Date.now() }) {
  const why = (reason) => ({ eligible: false, reason });
  if (!org.verified) return why('Organization is not verified yet');
  const accepts = listing.food_type === 'veg' ? org.accepts_veg : org.accepts_nonveg;
  if (!accepts) return why(`Organization does not accept ${listing.food_type === 'veg' ? 'veg' : 'non-veg'} food`);

  const distanceKm = haversineKm(listing.lat, listing.lng, org.lat, org.lng);
  if (distanceKm > org.service_radius_km) {
    return why(`Pickup is ${distanceKm.toFixed(1)} km away, outside the ${org.service_radius_km} km service area`);
  }
  if (remainingCapacity <= 0) return why('Organization has no capacity left today');

  const travelMin = estimateTravelMinutes(distanceKm);
  const minutesLeft = (Date.parse(listing.deadline_at) - nowMs) / 60000;
  if (minutesLeft < travelMin) {
    return why(`Needs about ${travelMin} min to reach, but only ${Math.max(0, Math.round(minutesLeft))} min are left`);
  }

  const qty = listing.quantity_meals;
  const distanceScore = 1 - distanceKm / org.service_radius_km;
  const capacityScore = Math.min(remainingCapacity, qty) / qty;
  const timeScore = Math.min(1, (minutesLeft - travelMin) / 120); // 2 h of slack or more scores full
  const score =
    WEIGHTS.distance * distanceScore +
    WEIGHTS.capacity * capacityScore +
    WEIGHTS.time * timeScore +
    WEIGHTS.need * needScore;

  return {
    eligible: true,
    org_id: org.user_id,
    org_name: org.org_name,
    locality: org.locality,
    distance_km: Math.round(distanceKm * 10) / 10,
    travel_min: travelMin,
    minutes_left: Math.round(minutesLeft),
    remaining_capacity: remainingCapacity,
    can_take_all: remainingCapacity >= qty,
    need_score: Math.round(needScore * 100) / 100,
    score: Math.round(score * 100),
    breakdown: {
      distance: Math.round(distanceScore * 100),
      capacity: Math.round(capacityScore * 100),
      time: Math.round(timeScore * 100),
      need: Math.round(needScore * 100),
    },
    reasons: [
      `${distanceKm.toFixed(1)} km away (serves up to ${org.service_radius_km} km)`,
      remainingCapacity >= qty
        ? `Can take all ${qty} meals (${remainingCapacity} capacity left today)`
        : `Can take ${remainingCapacity} of ${qty} meals today`,
      `About ${travelMin} min pickup, ${Math.round(minutesLeft)} min until deadline`,
      `Recent need score ${Math.round(needScore * 100)}%`,
    ],
  };
}

/** Rank organizations for a listing; eligible first by score, then ineligible with reasons. */
export function rankOrganizations(listing, orgs, ctx) {
  const results = orgs.map((org) => ({
    org,
    match: scoreMatch(listing, org, {
      remainingCapacity: ctx.remaining.get(org.user_id) ?? org.daily_capacity,
      needScore: ctx.need.get(org.user_id)?.need_score ?? 0.5,
      nowMs: ctx.nowMs,
    }),
  }));
  const eligible = results.filter((r) => r.match.eligible).map((r) => r.match).sort((a, b) => b.score - a.score);
  const ineligible = results
    .filter((r) => !r.match.eligible)
    .map((r) => ({ org_id: r.org.user_id, org_name: r.org.org_name, reason: r.match.reason }));
  return { eligible, ineligible };
}
