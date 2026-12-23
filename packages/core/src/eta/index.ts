export interface LatLng {
  lat: number;
  lng: number;
}

export const CITY_CENTERS: Record<string, LatLng> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

const DEFAULT_CENTER: LatLng = CITY_CENTERS.bengaluru!;
const EARTH_RADIUS_KM = 6371;
const AVG_SPEED_KMH = 25;
const HANDOFF_BUFFER_MIN = 5;
export const MAX_DELIVERY_RADIUS_KM = 15;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function getCityCenter(city: string): LatLng {
  const key = city.trim().toLowerCase();
  return CITY_CENTERS[key] ?? DEFAULT_CENTER;
}

export function resolveUserCoords(profile: {
  city: string;
  lat: number | null;
  lng: number | null;
}): LatLng {
  if (typeof profile.lat === "number" && typeof profile.lng === "number") {
    return { lat: profile.lat, lng: profile.lng };
  }
  return getCityCenter(profile.city);
}

export function calculateEtaMinutes(
  prepTimeMin: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number,
): number {
  const distKm = haversineKm(userLat, userLng, restLat, restLng);
  const travelMin = Math.ceil((distKm / AVG_SPEED_KMH) * 60);
  return prepTimeMin + travelMin + HANDOFF_BUFFER_MIN;
}

export function calculateDistanceKm(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number,
): number {
  return Math.round(haversineKm(userLat, userLng, restLat, restLng) * 100) / 100;
}

export function isDeliverableDistance(distanceKm: number): boolean {
  return distanceKm <= MAX_DELIVERY_RADIUS_KM;
}
