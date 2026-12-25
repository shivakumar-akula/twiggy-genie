import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assignRestaurantImages, CUISINE_IMAGE_POOLS, getDishImage } from "./foodImages";

const PUBLIC_DIR = resolve(process.cwd(), "public");

describe("foodImages local variant pool & non-repeating assignment", () => {
  it("provides distinct local image pools for all 8 cuisines", () => {
    const cuisines = Object.keys(CUISINE_IMAGE_POOLS);
    expect(cuisines).toHaveLength(8);
    expect(CUISINE_IMAGE_POOLS.desserts!.length).toBeGreaterThanOrEqual(5);
    expect(CUISINE_IMAGE_POOLS["south indian"]!.length).toBeGreaterThanOrEqual(5);
    expect(CUISINE_IMAGE_POOLS["north indian"]!.length).toBeGreaterThanOrEqual(5);
    for (const [cuisine, pool] of Object.entries(CUISINE_IMAGE_POOLS)) {
      expect(pool.length, cuisine).toBeGreaterThanOrEqual(3);
      expect(new Set(pool).size, `duplicate paths in ${cuisine}`).toBe(pool.length);
    }
  });

  it("references only image files that exist on disk under apps/web/public/", () => {
    const allPaths = new Set(Object.values(CUISINE_IMAGE_POOLS).flat());
    for (const rel of allPaths) {
      expect(rel.startsWith("/food/")).toBe(true);
      const diskPath = resolve(PUBLIC_DIR, rel.slice(1));
      expect(existsSync(diskPath), `Missing asset: ${diskPath}`).toBe(true);
    }
  });

  it("assigns 5 completely unique images to 5 Desserts restaurants", () => {
    const desserts = [
      { id: "R008", cuisine: ["Desserts"] },
      { id: "R031", cuisine: ["Desserts"] },
      { id: "R055", cuisine: ["Desserts"] },
      { id: "R079", cuisine: ["Desserts"] },
      { id: "R104", cuisine: ["Desserts"] },
    ];
    const map = assignRestaurantImages(desserts);
    const chosen = desserts.map((r) => map[r.id]);
    expect(new Set(chosen).size).toBe(5);
  });

  it("prevents adjacent duplicates across 20 mixed Bengaluru restaurants", () => {
    const cuisines = [
      "Biryani", "South Indian", "North Indian", "Chinese",
      "Street Food", "Healthy", "Seafood", "Desserts",
    ];
    const mixed = Array.from({ length: 20 }, (_, i) => ({
      id: `R${String(i + 1).padStart(3, "0")}`,
      cuisine: [cuisines[i % cuisines.length]!],
    }));
    const map = assignRestaurantImages(mixed);
    const ordered = mixed.map((r) => map[r.id]);
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i], `index ${i} vs ${i - 1}`).not.toBe(ordered[i - 1]);
      if (i >= 3) {
        expect(ordered[i], `index ${i} vs ${i - 3}`).not.toBe(ordered[i - 3]);
      }
    }
  });

  it("resolves Peanut Chikki specifically to peanut-chikki.jpg", () => {
    expect(getDishImage("Peanut Chikki (Combo)", "Desserts")).toBe("/food/dishes/peanut-chikki.jpg");
    expect(getDishImage("Rasmalai", "Desserts")).toBe("/food/dishes/rasmalai.jpg");
    expect(getDishImage("Masala Dosa", "South Indian")).toBe("/food/dishes/masala-dosa.jpg");
    expect(getDishImage("Vada Pav", "Street Food")).toBe("/food/dishes/vada-pav.jpg");
    expect(getDishImage("Mystery Special", "South Indian", "D9999")).toMatch(/^\/food\/dishes\//);
  });
});
