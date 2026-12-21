import { describe, expect, it } from "vitest";
import {
  calculateEtaMinutes,
  CITY_CENTERS,
  getCityCenter,
  haversineKm,
  resolveUserCoords,
} from "./index.js";

describe("eta", () => {
  it("computes ~0 km for identical coordinates", () => {
    expect(haversineKm(12.9716, 77.5946, 12.9716, 77.5946)).toBeCloseTo(0, 6);
  });

  it("computes accurate Bengaluru -> Mumbai distance", () => {
    const dist = haversineKm(
      CITY_CENTERS.bengaluru!.lat,
      CITY_CENTERS.bengaluru!.lng,
      CITY_CENTERS.mumbai!.lat,
      CITY_CENTERS.mumbai!.lng,
    );
    expect(dist).toBeGreaterThan(830);
    expect(dist).toBeLessThan(860);
  });

  it("uses exact formula prep + ceil((dist/25)*60) + 5", () => {
    const etaSameSpot = calculateEtaMinutes(15, 12.9716, 77.5946, 12.9716, 77.5946);
    expect(etaSameSpot).toBe(20); // 15 + 0 + 5

    const restLat = 13.04221;
    const restLng = 77.61355;
    const dist = haversineKm(12.9716, 77.5946, restLat, restLng);
    const expected = 10 + Math.ceil((dist / 25) * 60) + 5;
    expect(calculateEtaMinutes(10, 12.9716, 77.5946, restLat, restLng)).toBe(expected);
  });

  it("falls back to deterministic city center when user coords are missing", () => {
    expect(resolveUserCoords({ city: "Pune", lat: null, lng: null })).toEqual(CITY_CENTERS.pune);
    expect(resolveUserCoords({ city: "hyderabad", lat: null, lng: 78.5 })).toEqual(
      CITY_CENTERS.hyderabad,
    );
    expect(resolveUserCoords({ city: "Pune", lat: 18.55, lng: 73.81 })).toEqual({
      lat: 18.55,
      lng: 73.81,
    });
    expect(getCityCenter("UnknownCity")).toEqual(CITY_CENTERS.bengaluru);
  });
});
