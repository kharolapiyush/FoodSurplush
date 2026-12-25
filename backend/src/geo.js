// Fixed list of Dehradun localities with approximate centre coordinates.
// Using a fixed list avoids depending on a paid geocoding API for the prototype.
// Coordinates are approximate and only used for distance estimates.
export const LOCALITIES = [
  { name: 'Clement Town', lat: 30.269, lng: 78.008 },
  { name: 'Bell Road', lat: 30.2685, lng: 77.995 },
  { name: 'ISBT', lat: 30.287, lng: 77.999 },
  { name: 'Patel Nagar', lat: 30.3, lng: 78.015 },
  { name: 'Race Course', lat: 30.31, lng: 78.035 },
  { name: 'Clock Tower', lat: 30.3245, lng: 78.0418 },
  { name: 'Dalanwala', lat: 30.32, lng: 78.056 },
  { name: 'Ballupur', lat: 30.334, lng: 78.011 },
  { name: 'Prem Nagar', lat: 30.335, lng: 77.96 },
  { name: 'Rajpur Road', lat: 30.344, lng: 78.06 },
  { name: 'Sahastradhara Road', lat: 30.357, lng: 78.079 },
  { name: 'Raipur', lat: 30.31, lng: 78.09 },
];

const byName = new Map(LOCALITIES.map((l) => [l.name, l]));

export function findLocality(name) {
  return byName.get(name) || null;
}

/** Great-circle distance in km (haversine formula). */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Rough pickup time: straight-line distance × 1.4 road factor at 20 km/h city speed,
 * plus 10 minutes to reach the donor and load. An assumption, not a routing engine.
 */
export function estimateTravelMinutes(distanceKm) {
  return Math.round(((distanceKm * 1.4) / 20) * 60 + 10);
}
