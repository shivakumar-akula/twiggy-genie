import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, dishes, getDb, guardrailEvents, restaurants, users } from "../db/index.js";
import { createEvalToken } from "./auth.js";
import {
  addGroupItem,
  computeAllergenUnion,
  computeStrictestDiet,
  createGroupOrder,
  joinGroupOrder,
} from "./group.js";

const envPath = path.resolve(import.meta.dirname, "../../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}
const hasDb = Boolean(process.env.DATABASE_URL);

describe("group order diet & allergen intersection", () => {
  it("computes strictest diet intersection (jain > veg > eggetarian > nonveg)", () => {
    expect(computeStrictestDiet(["nonveg", "veg", "jain"])).toBe("jain");
    expect(computeStrictestDiet(["nonveg", "eggetarian", "veg"])).toBe("veg");
    expect(computeStrictestDiet(["nonveg", "eggetarian"])).toBe("eggetarian");
    expect(computeStrictestDiet(["nonveg"])).toBe("nonveg");
  });

  it("computes normalized allergen union across members", () => {
    expect(computeAllergenUnion([["Peanut"], ["dairy", "milk"], ["peanuts"]])).toEqual([
      "dairy",
      "peanut",
    ]);
  });

  it.skipIf(!hasDb)("blocks dishes violating combined group allergen/diet rules and logs guardrail_events", async () => {
    const db = getDb();
    const host = await createEvalToken(db, { diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const createdUsers = [host.user_id];

    try {
      const created = await createGroupOrder(db, host.user_id);
      const joined = await joinGroupOrder(db, created.token, {
        display_name: "Priya",
        diet: "jain",
        allergens: ["dairy"],
      });
      expect(joined.effective_diet).toBe("jain");
      expect(joined.effective_allergens).toEqual(["dairy", "peanut"]);

      const openRests = await db.select().from(restaurants).where(eq(restaurants.isOpen, true));
      const openIds = new Set(openRests.map((r) => r.id));
      const allDishes = await db.select().from(dishes);

      // Find non-Jain dish at an open restaurant -> BLOCKED_DIET
      const nonJain = allDishes.find((d) => openIds.has(d.restaurantId) && d.isVeg && !d.isJain && d.allergenDataComplete && d.allergens.length === 0);
      expect(nonJain).toBeDefined();
      await expect(
        addGroupItem(db, created.token, { member_id: joined.member_id, dish_id: nonJain!.id, qty: 1 }),
      ).rejects.toMatchObject({ code: "BLOCKED_DIET" });

      // Find Jain dish with dairy or peanut at an open restaurant -> BLOCKED_ALLERGEN
      const jainAllergen = allDishes.find(
        (d) =>
          openIds.has(d.restaurantId) &&
          d.isJain &&
          d.isVeg &&
          !d.containsEgg &&
          (d.allergens.includes("dairy") || d.allergens.includes("peanut")),
      );
      expect(jainAllergen).toBeDefined();
      await expect(
        addGroupItem(db, created.token, {
          member_id: joined.member_id,
          dish_id: jainAllergen!.id,
          qty: 1,
        }),
      ).rejects.toMatchObject({ code: "BLOCKED_ALLERGEN" });

      // Find safe Jain dish with no dairy/peanut and complete allergen data -> allowed
      const safeJain = allDishes.find(
        (d) =>
          openIds.has(d.restaurantId) &&
          d.isJain &&
          d.isVeg &&
          !d.containsEgg &&
          d.allergenDataComplete &&
          !d.allergens.includes("dairy") &&
          !d.allergens.includes("peanut"),
      );
      expect(safeJain).toBeDefined();
      const updated = await addGroupItem(db, created.token, {
        member_id: joined.member_id,
        dish_id: safeJain!.id,
        qty: 1,
      });
      expect(updated.items).toHaveLength(1);
      expect(updated.restaurant?.id).toBe(safeJain!.restaurantId);

      // Verify guardrail events logged
      const evs = await db
        .select()
        .from(guardrailEvents)
        .where(eq(guardrailEvents.userId, host.user_id));
      const codes = new Set(evs.map((e) => e.code));
      expect(codes.has("BLOCKED_DIET")).toBe(true);
      expect(codes.has("BLOCKED_ALLERGEN")).toBe(true);
    } finally {
      for (const id of createdUsers) {
        await db.delete(users).where(eq(users.id, id));
      }
      await closeDb();
    }
  });
});
