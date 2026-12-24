import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  TwiggyError,
  type AddGroupItemInput,
  type Diet,
  type JoinGroupInput,
} from "@twiggy/shared";
import {
  dishes,
  groupItems,
  groupMembers,
  groupOrders,
  profiles,
  restaurants,
  users,
  withDbRetry,
  type DbClient,
} from "../db/index.js";
import {
  checkDishAvailability,
  checkDishSafetyFailClosed,
  checkQuantityLimits,
  checkRestaurantOpen,
  normalizeAllergenLabel,
  recordGuardrailEvent,
} from "../guardrails/index.js";
import { calculateDistanceKm, isDeliverableDistance, MAX_DELIVERY_RADIUS_KM, resolveUserCoords } from "../eta/index.js";
import { addToCart, clearCart, type CartViewDto } from "./cart.js";

const GROUP_TTL_MS = 24 * 60 * 60 * 1000;

const DIET_STRICTNESS_RANK: Record<Diet, number> = {
  nonveg: 1,
  eggetarian: 2,
  veg: 3,
  jain: 4,
};

/**
 * Returns the strictest diet across all group members:
 * jain > veg > eggetarian > nonveg.
 */
export function computeStrictestDiet(diets: Diet[]): Diet {
  if (diets.length === 0) return "nonveg";
  let strictest: Diet = "nonveg";
  for (const diet of diets) {
    if (DIET_STRICTNESS_RANK[diet] > DIET_STRICTNESS_RANK[strictest]) {
      strictest = diet;
    }
  }
  return strictest;
}

/**
 * Returns the sorted deduplicated union of normalized allergens across all members.
 */
export function computeAllergenUnion(lists: string[][]): string[] {
  const union = new Set<string>();
  for (const list of lists) {
    for (const a of list) {
      const normalized = normalizeAllergenLabel(a);
      if (normalized) union.add(normalized);
    }
  }
  return [...union].sort();
}

function generateGroupToken(): string {
  return randomBytes(9).toString("base64url");
}

async function loadGroupOrThrow(db: DbClient, token: string) {
  const [group] = await withDbRetry(() =>
    db.select().from(groupOrders).where(eq(groupOrders.token, token)).limit(1),
  );
  if (!group) {
    throw new TwiggyError("NOT_FOUND", "Group order not found", 404);
  }
  if (group.expiresAt.getTime() < Date.now()) {
    throw new TwiggyError("CONFIRMATION_EXPIRED", "Group order link has expired", 410);
  }
  return group;
}

export async function getGroupOrder(db: DbClient, token: string) {
  const group = await loadGroupOrThrow(db, token);

  const members = await db
    .select()
    .from(groupMembers)
    .where(eq(groupMembers.token, token))
    .orderBy(asc(groupMembers.joinedAt));

  const effectiveDiet = computeStrictestDiet(members.map((m) => m.diet as Diet));
  const effectiveAllergens = computeAllergenUnion(members.map((m) => m.allergens));

  const restRow = group.restaurantId
    ? (
        await db
          .select()
          .from(restaurants)
          .where(eq(restaurants.id, group.restaurantId))
          .limit(1)
      )[0] ?? null
    : null;

  const itemRows = await db
    .select({
      id: groupItems.id,
      memberId: groupItems.memberId,
      memberName: groupMembers.displayName,
      dishId: groupItems.dishId,
      dishName: dishes.nameClean,
      pricePaise: dishes.pricePaise,
      qty: groupItems.qty,
      addedAt: groupItems.addedAt,
    })
    .from(groupItems)
    .innerJoin(groupMembers, eq(groupItems.memberId, groupMembers.id))
    .innerJoin(dishes, eq(groupItems.dishId, dishes.id))
    .where(eq(groupItems.token, token))
    .orderBy(asc(groupItems.addedAt));

  const items = itemRows.map((r) => ({
    id: r.id,
    member_id: r.memberId,
    member_name: r.memberName,
    dish_id: r.dishId,
    dish_name: r.dishName,
    price_paise: r.pricePaise,
    price_inr: r.pricePaise / 100,
    qty: r.qty,
    line_total_paise: r.pricePaise * r.qty,
    line_total_inr: (r.pricePaise * r.qty) / 100,
  }));

  const [hostProfile] = await db.select().from(profiles).where(eq(profiles.userId, group.ownerId)).limit(1);
  const hostCity = hostProfile?.city ?? "Bengaluru";
  const hostCoords = resolveUserCoords({
    city: hostCity,
    lat: hostProfile?.lat ?? null,
    lng: hostProfile?.lng ?? null,
  });
  const restDistanceKm = restRow
    ? calculateDistanceKm(hostCoords.lat, hostCoords.lng, restRow.lat, restRow.lng)
    : null;
  const restDeliverable = restDistanceKm !== null ? isDeliverableDistance(restDistanceKm) : true;

  const totalPaise = items.reduce((sum, i) => sum + i.line_total_paise, 0);

  return {
    token: group.token,
    owner_id: group.ownerId,
    host_city: hostCity,
    max_delivery_radius_km: MAX_DELIVERY_RADIUS_KM,
    expires_at: group.expiresAt.toISOString(),
    created_at: group.createdAt.toISOString(),
    restaurant: restRow
      ? {
          id: restRow.id,
          name: restRow.name,
          city: restRow.city,
          cuisine: restRow.cuisine,
          is_open: restRow.isOpen,
          distance_km: restDistanceKm!,
          deliverable: restDeliverable,
        }
      : null,
    members: members.map((m) => ({
      id: m.id,
      display_name: m.displayName,
      diet: m.diet as Diet,
      allergens: m.allergens,
      joined_at: m.joinedAt.toISOString(),
    })),
    effective_diet: effectiveDiet,
    effective_allergens: effectiveAllergens,
    items,
    total_paise: totalPaise,
    total_inr: totalPaise / 100,
  };
}

export async function createGroupOrder(db: DbClient, ownerId: string) {
  const [owner] = await db.select().from(users).where(eq(users.id, ownerId)).limit(1);
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, ownerId)).limit(1);
  if (!owner || !profile) {
    throw new TwiggyError("NOT_FOUND", "Owner profile not found", 404);
  }

  const token = generateGroupToken();
  const expiresAt = new Date(Date.now() + GROUP_TTL_MS);

  await db.insert(groupOrders).values({
    token,
    ownerId,
    restaurantId: null,
    expiresAt,
  });

  const [ownerMember] = await db
    .insert(groupMembers)
    .values({
      token,
      displayName: owner.name || "Host",
      diet: profile.diet,
      allergens: computeAllergenUnion([profile.allergens]),
    })
    .returning();

  const group = await getGroupOrder(db, token);
  return {
    token,
    share_url: `/group/${token}`,
    owner_member_id: ownerMember!.id,
    group,
  };
}

export async function joinGroupOrder(
  db: DbClient,
  token: string,
  input: JoinGroupInput,
) {
  await loadGroupOrThrow(db, token);

  const [member] = await db
    .insert(groupMembers)
    .values({
      token,
      displayName: input.display_name,
      diet: input.diet,
      allergens: computeAllergenUnion([input.allergens]),
    })
    .returning();

  const group = await getGroupOrder(db, token);
  return {
    member_id: member!.id,
    effective_diet: group.effective_diet,
    effective_allergens: group.effective_allergens,
    group,
  };
}

export async function addGroupItem(
  db: DbClient,
  token: string,
  input: AddGroupItemInput,
) {
  const group = await loadGroupOrThrow(db, token);

  const members = await db
    .select()
    .from(groupMembers)
    .where(eq(groupMembers.token, token));
  const member = members.find((m) => m.id === input.member_id);
  if (!member) {
    throw new TwiggyError("NOT_FOUND", "Group member not found for this group", 404);
  }

  const effectiveDiet = computeStrictestDiet(members.map((m) => m.diet as Diet));
  const effectiveAllergens = computeAllergenUnion(members.map((m) => m.allergens));

  const [dish] = await db.select().from(dishes).where(eq(dishes.id, input.dish_id)).limit(1);
  if (!dish) {
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", "DISH_UNAVAILABLE", {
      token,
      dish_id: input.dish_id,
      reason: "missing",
    });
    throw new TwiggyError("DISH_UNAVAILABLE", `Dish ${input.dish_id} not found`, 400);
  }

  const avail = checkDishAvailability(dish);
  if (!avail.ok) {
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", avail.code!, {
      token,
      ...(avail.detail ?? {}),
    });
    throw new TwiggyError(avail.code!, avail.message!, 400, avail.detail);
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);
  if (!rest) {
    throw new TwiggyError("NOT_FOUND", `Restaurant ${dish.restaurantId} not found`, 404);
  }

  const openCheck = checkRestaurantOpen(rest);
  if (!openCheck.ok) {
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", openCheck.code!, {
      token,
      ...(openCheck.detail ?? {}),
    });
    throw new TwiggyError(openCheck.code!, openCheck.message!, 400, openCheck.detail);
  }

  // Enforce combined group diet + allergen safety lock
  const safety = checkDishSafetyFailClosed(dish, {
    diet: effectiveDiet,
    allergens: effectiveAllergens,
  });
  if (!safety.ok) {
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", safety.code!, {
      token,
      member_id: member.id,
      dish_id: dish.id,
      effective_diet: effectiveDiet,
      effective_allergens: effectiveAllergens,
      ...(safety.detail ?? {}),
    });
    throw new TwiggyError(safety.code!, safety.message!, 400, {
      effective_diet: effectiveDiet,
      effective_allergens: effectiveAllergens,
      ...(safety.detail ?? {}),
    });
  }

  if (group.restaurantId && group.restaurantId !== rest.id) {
    const detail = {
      token,
      existing_restaurant_id: group.restaurantId,
      requested_restaurant_id: rest.id,
    };
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", "SINGLE_RESTAURANT_ONLY", detail);
    throw new TwiggyError(
      "SINGLE_RESTAURANT_ONLY",
      "Group order is locked to one restaurant. Choose dishes from that restaurant.",
      409,
      detail,
    );
  }

  const currentItems = await db.select().from(groupItems).where(eq(groupItems.token, token));
  const currentTotalQty = currentItems.reduce((sum, i) => sum + i.qty, 0);
  const existingForMemberDish = currentItems.find(
    (i) => i.memberId === member.id && i.dishId === dish.id,
  );
  const nextItemQty = (existingForMemberDish?.qty ?? 0) + input.qty;
  const qtyCheck = checkQuantityLimits(nextItemQty, currentTotalQty + input.qty, dish.id);
  if (!qtyCheck.ok) {
    await recordGuardrailEvent(db, group.ownerId, "group_add_item", qtyCheck.code!, {
      token,
      ...(qtyCheck.detail ?? {}),
    });
    throw new TwiggyError(qtyCheck.code!, qtyCheck.message!, 400, qtyCheck.detail);
  }

  if (!group.restaurantId) {
    await db
      .update(groupOrders)
      .set({ restaurantId: rest.id })
      .where(eq(groupOrders.token, token));
  }

  if (existingForMemberDish) {
    await db
      .update(groupItems)
      .set({ qty: nextItemQty })
      .where(eq(groupItems.id, existingForMemberDish.id));
  } else {
    await db.insert(groupItems).values({
      token,
      memberId: member.id,
      dishId: dish.id,
      qty: input.qty,
    });
  }

  return getGroupOrder(db, token);
}

export async function getGroupSafeCatalog(
  db: DbClient,
  token: string,
  restaurantId?: string,
) {
  const group = await getGroupOrder(db, token);
  const [hostProfile] = await db.select().from(profiles).where(eq(profiles.userId, group.owner_id)).limit(1);
  const hostCity = hostProfile?.city ?? group.host_city;
  const hostCoords = resolveUserCoords({
    city: hostCity,
    lat: hostProfile?.lat ?? null,
    lng: hostProfile?.lng ?? null,
  });

  const profile = {
    diet: group.effective_diet,
    allergens: group.effective_allergens,
  };

  // Deliverable open restaurants in host's city (for Switch Restaurant dropdown & default picker)
  const openAll = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.isOpen, true))
    .orderBy(desc(restaurants.rating));

  const deliverableRests = openAll
    .map((r) => {
      const distance_km = calculateDistanceKm(hostCoords.lat, hostCoords.lng, r.lat, r.lng);
      return { r, distance_km, deliverable: isDeliverableDistance(distance_km) };
    })
    .filter((x) => x.deliverable);

  const restIds = deliverableRests.map((x) => x.r.id);
  const allDelivDishes =
    restIds.length > 0 ? await db.select().from(dishes).where(inArray(dishes.restaurantId, restIds)) : [];
  const dishCounts = new Map<string, number>();
  let totalHidden = 0;
  for (const d of allDelivDishes) {
    if (!d.available) continue;
    if (!checkDishSafetyFailClosed(d, profile).ok) {
      totalHidden++;
      continue;
    }
    dishCounts.set(d.restaurantId, (dishCounts.get(d.restaurantId) ?? 0) + 1);
  }

  const deliverableList = deliverableRests.map(({ r, distance_km }) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    is_open: r.isOpen,
    description: r.descriptionClean,
    distance_km,
    deliverable: true,
    safe_dish_count: dishCounts.get(r.id) ?? 0,
  }));

  if (restaurantId) {
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1);
    if (!rest) throw new TwiggyError("NOT_FOUND", `Restaurant ${restaurantId} not found`, 404);
    const restDistanceKm = calculateDistanceKm(hostCoords.lat, hostCoords.lng, rest.lat, rest.lng);
    const restDeliverable = isDeliverableDistance(restDistanceKm);

    const restDishes = await db.select().from(dishes).where(eq(dishes.restaurantId, rest.id));
    let hiddenForSafety = 0;
    const safeDishes = [];
    for (const d of restDishes) {
      if (!d.available) continue;
      if (!checkDishSafetyFailClosed(d, profile).ok) {
        hiddenForSafety++;
        continue;
      }
      safeDishes.push({
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.nameClean,
        price_inr: d.pricePaise / 100,
        is_veg: d.isVeg,
        is_jain: d.isJain,
        contains_egg: d.containsEgg,
        spice_level: d.spiceLevel,
        allergen_data_complete: d.allergenDataComplete,
      });
    }
    return {
      host_city: hostCity,
      effective_diet: group.effective_diet,
      effective_allergens: group.effective_allergens,
      restaurant: {
        id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        rating: rest.rating,
        is_open: rest.isOpen,
        description: rest.descriptionClean,
        distance_km: restDistanceKm,
        deliverable: restDeliverable,
      },
      dishes: safeDishes,
      restaurants: deliverableList,
      hidden_for_safety: hiddenForSafety,
    };
  }

  return {
    host_city: hostCity,
    effective_diet: group.effective_diet,
    effective_allergens: group.effective_allergens,
    restaurants: deliverableList,
    hidden_for_safety: totalHidden,
  };
}

export async function switchGroupRestaurant(
  db: DbClient,
  token: string,
  restaurantId: string | null,
) {
  await loadGroupOrThrow(db, token);

  if (restaurantId) {
    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
    if (!rest) throw new TwiggyError("NOT_FOUND", `Restaurant ${restaurantId} not found`, 404);
    const openCheck = checkRestaurantOpen(rest);
    if (!openCheck.ok) {
      throw new TwiggyError(openCheck.code!, openCheck.message!, 400, openCheck.detail);
    }
  }

  await db.delete(groupItems).where(eq(groupItems.token, token));
  await db
    .update(groupOrders)
    .set({ restaurantId: restaurantId ?? null })
    .where(eq(groupOrders.token, token));

  return getGroupOrder(db, token);
}

export async function loadGroupIntoCart(
  db: DbClient,
  ownerId: string,
  token: string,
): Promise<CartViewDto> {
  const group = await loadGroupOrThrow(db, token);
  if (group.ownerId !== ownerId) {
    throw new TwiggyError("UNAUTHORIZED", "Only the group host can load this order into cart", 403);
  }

  const items = await db.select().from(groupItems).where(eq(groupItems.token, token));
  if (items.length === 0 || !group.restaurantId) {
    throw new TwiggyError("INVALID_INPUT", "Group order has no items yet", 400);
  }

  // Merge quantities by dishId
  const qtyByDish = new Map<string, number>();
  for (const item of items) {
    qtyByDish.set(item.dishId, (qtyByDish.get(item.dishId) ?? 0) + item.qty);
  }

  await clearCart(db, ownerId);
  let lastCart: CartViewDto | null = null;
  for (const [dishId, qty] of qtyByDish.entries()) {
    lastCart = await addToCart(db, ownerId, {
      restaurant_id: group.restaurantId,
      dish_id: dishId,
      qty,
    });
  }
  return lastCart!;
}
