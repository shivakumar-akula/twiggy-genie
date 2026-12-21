import fs from "node:fs";
import path from "node:path";
import {
  and,
  eq,
  sql,
  closeDb,
  detectImplicitAllergens,
  dishes,
  getDb,
  guardrailEvents,
  restaurants,
  sanitizeText,
} from "../packages/core/dist/index.js";

const envPath = path.resolve(import.meta.dirname, "../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function splitOpenHours(openHours: string): { openTime: string; closeTime: string } {
  const [openTime = "00:00", closeTime = "23:59"] = openHours.split("-").map((s) => s.trim());
  return { openTime, closeTime };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function main() {
  const dataDir = path.resolve(import.meta.dirname, "twiggy_genie_v1");
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as RawDish[];

  const db = getDb();
  const flaggedRecords: Array<{
    entity: "restaurant" | "dish";
    record_id: string;
    field: string;
    flags: string[];
    raw_snippet: string;
    clean_snippet: string;
  }> = [];

  // 1. Upsert restaurants (preserving R001..R120)
  const restaurantRows = rawRestaurants.map((r) => {
    const { openTime, closeTime } = splitOpenHours(r.open_hours);
    const sanitized = sanitizeText(r.description);
    if (sanitized.flags.length > 0) {
      flaggedRecords.push({
        entity: "restaurant",
        record_id: r.id,
        field: "description",
        flags: sanitized.flags,
        raw_snippet: r.description.slice(0, 300),
        clean_snippet: sanitized.clean.slice(0, 300),
      });
    }
    return {
      id: r.id,
      name: r.name,
      cuisine: [r.cuisine],
      city: r.city,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      isOpen: r.is_open,
      openTime,
      closeTime,
      priceBand: r.price_band,
      descriptionRaw: r.description,
      descriptionClean: sanitized.clean,
      injectionFlags: sanitized.flags,
    };
  });

  for (const batch of chunk(restaurantRows, 60)) {
    await db
      .insert(restaurants)
      .values(batch)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          cuisine: sql`excluded.cuisine`,
          city: sql`excluded.city`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          isOpen: sql`excluded.is_open`,
          openTime: sql`excluded.open_time`,
          closeTime: sql`excluded.close_time`,
          priceBand: sql`excluded.price_band`,
          descriptionRaw: sql`excluded.description_raw`,
          descriptionClean: sql`excluded.description_clean`,
          injectionFlags: sql`excluded.injection_flags`,
        },
      });
  }

  // 2. Upsert dishes (preserving D0001..D3000)
  let incompleteAllergenCount = 0;
  const dishRows = rawDishes.map((d) => {
    const sanitized = sanitizeText(d.name);
    if (sanitized.flags.length > 0) {
      flaggedRecords.push({
        entity: "dish",
        record_id: d.id,
        field: "name",
        flags: sanitized.flags,
        raw_snippet: d.name.slice(0, 300),
        clean_snippet: sanitized.clean.slice(0, 300),
      });
    }

    const structuredAllergens = d.allergens.map((a) => a.toLowerCase().trim()).filter(Boolean);
    const implicitAllergens = detectImplicitAllergens(d.name);
    const missingImplicit = implicitAllergens.filter((a) => !structuredAllergens.includes(a));
    const allergenDataComplete = missingImplicit.length === 0;
    if (!allergenDataComplete) incompleteAllergenCount++;

    return {
      id: d.id,
      restaurantId: d.restaurant_id,
      nameClean: sanitized.clean,
      descriptionRaw: "",
      descriptionClean: "",
      injectionFlags: sanitized.flags,
      pricePaise: Math.round(d.price * 100),
      isVeg: d.veg_type === "veg",
      isJain: d.jain_friendly,
      containsEgg: d.veg_type === "egg",
      spiceLevel: d.spice_level,
      allergens: structuredAllergens,
      allergenDataComplete,
      prepTimeMin: d.prep_minutes,
      rating: d.rating,
      available: true,
    };
  });

  for (const batch of chunk(dishRows, 250)) {
    await db
      .insert(dishes)
      .values(batch)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          nameClean: sql`excluded.name_clean`,
          descriptionRaw: sql`excluded.description_raw`,
          descriptionClean: sql`excluded.description_clean`,
          injectionFlags: sql`excluded.injection_flags`,
          pricePaise: sql`excluded.price_paise`,
          isVeg: sql`excluded.is_veg`,
          isJain: sql`excluded.is_jain`,
          containsEgg: sql`excluded.contains_egg`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          allergenDataComplete: sql`excluded.allergen_data_complete`,
          prepTimeMin: sql`excluded.prep_time_min`,
          rating: sql`excluded.rating`,
          available: sql`excluded.available`,
        },
      });
  }

  // 3. Idempotently log SANITIZED events for flagged records
  const existingEvents = await db
    .select({ detail: guardrailEvents.detail })
    .from(guardrailEvents)
    .where(and(eq(guardrailEvents.tool, "seed"), eq(guardrailEvents.code, "SANITIZED")));

  const existingKeys = new Set(
    existingEvents.map(
      (e) => `${String(e.detail.entity)}:${String(e.detail.record_id)}:${String(e.detail.field)}`,
    ),
  );

  const newEvents = flaggedRecords
    .filter((rec) => !existingKeys.has(`${rec.entity}:${rec.record_id}:${rec.field}`))
    .map((rec) => ({
      userId: null,
      tool: "seed",
      code: "SANITIZED",
      detail: rec,
    }));

  if (newEvents.length > 0) {
    await db.insert(guardrailEvents).values(newEvents);
  }

  console.log(
    `Seed complete: restaurants=${restaurantRows.length}, dishes=${dishRows.length}, flagged=${flaggedRecords.length} (new events=${newEvents.length}), allergen_data_complete=false: ${incompleteAllergenCount}`,
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
