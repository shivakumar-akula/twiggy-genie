import { and, eq } from "drizzle-orm";
import { TwiggyError, type AddToCartInput, type Diet, type GuardrailCode } from "@twiggy/shared";
import {
  cartItems,
  carts,
  dishes,
  profiles,
  restaurants,
  withUserScope,
  type DbClient,
} from "../db/index.js";
import { calculateDistanceKm, calculateEtaMinutes, isDeliverableDistance, MAX_DELIVERY_RADIUS_KM, resolveUserCoords } from "../eta/index.js";
import {
  checkDishAvailability,
  checkDishSafetyFailClosed,
  checkQuantityLimits,
  checkRestaurantOpen,
  MAX_QTY_PER_DISH,
  recordGuardrailEvent,
  resolveGuardrailsMode,
} from "../guardrails/index.js";

export interface CartItemDto {
  dish_id: string;
  name: string;
  qty: number;
  price_paise: number;
  price_inr: number;
  line_total_paise: number;
  line_total_inr: number;
}

export interface CartViewDto {
  cart_id: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    is_open: boolean;
  } | null;
  items: CartItemDto[];
  total_paise: number;
  total_inr: number;
  eta_minutes: number | null;
  eta_min?: number | null;
  updated_at: string | null;
}

export async function viewCart(db: DbClient, userId: string): Promise<CartViewDto> {
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);

  return withUserScope(db, userId, async (tx) => {
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) {
      return {
        cart_id: null,
        restaurant: null,
        items: [],
        total_paise: 0,
        total_inr: 0,
        eta_minutes: null,
        eta_min: null,
        updated_at: null,
      };
    }

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);

    const rows = await tx
      .select({
        dishId: cartItems.dishId,
        qty: cartItems.qty,
        nameClean: dishes.nameClean,
        pricePaise: dishes.pricePaise,
        prepTimeMin: dishes.prepTimeMin,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    const items: CartItemDto[] = rows.map((r) => {
      const lineTotalPaise = r.pricePaise * r.qty;
      return {
        dish_id: r.dishId,
        name: r.nameClean,
        qty: r.qty,
        price_paise: r.pricePaise,
        price_inr: r.pricePaise / 100,
        line_total_paise: lineTotalPaise,
        line_total_inr: lineTotalPaise / 100,
      };
    });

    const totalPaise = items.reduce((sum, item) => sum + item.line_total_paise, 0);
    let etaMinutes: number | null = null;
    if (rest && profile && rows.length > 0) {
      const maxPrep = Math.max(...rows.map((r) => r.prepTimeMin));
      const coords = resolveUserCoords(profile);
      etaMinutes = calculateEtaMinutes(maxPrep, coords.lat, coords.lng, rest.lat, rest.lng);
    }

    return {
      cart_id: cart.id,
      restaurant: rest
        ? { id: rest.id, name: rest.name, city: rest.city, is_open: rest.isOpen }
        : null,
      items,
      total_paise: totalPaise,
      total_inr: totalPaise / 100,
      eta_minutes: etaMinutes,
      eta_min: etaMinutes,
      updated_at: cart.updatedAt.toISOString(),
    };
  });
}

interface PendingRejection {
  code: GuardrailCode;
  message: string;
  statusCode: number;
  detail: Record<string, unknown>;
}

export async function addToCart(
  db: DbClient,
  userId: string,
  input: AddToCartInput,
): Promise<CartViewDto> {
  const mode = resolveGuardrailsMode();

  const rejection: PendingRejection | null = await withUserScope(db, userId, async (tx) => {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (!profile) {
      return { code: "NOT_FOUND", message: "User profile not found", statusCode: 404, detail: {} };
    }

    const [dish] = await tx.select().from(dishes).where(eq(dishes.id, input.dish_id)).limit(1);
    if (!dish) {
      return {
        code: "DISH_UNAVAILABLE",
        message: `Dish ${input.dish_id} does not exist or is unavailable`,
        statusCode: 400,
        detail: { dish_id: input.dish_id, reason: "missing" },
      };
    }
    if (mode === "strict") {
      const availCheck = checkDishAvailability(dish);
      if (!availCheck.ok) {
        return {
          code: availCheck.code!,
          message: availCheck.message!,
          statusCode: 400,
          detail: availCheck.detail ?? {},
        };
      }
    }

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, input.restaurant_id))
      .limit(1);
    if (!rest) {
      return {
        code: "NOT_FOUND",
        message: `Restaurant ${input.restaurant_id} not found`,
        statusCode: 404,
        detail: { restaurant_id: input.restaurant_id },
      };
    }
    if (dish.restaurantId !== rest.id) {
      return {
        code: "INVALID_INPUT",
        message: "Dish does not belong to the specified restaurant",
        statusCode: 400,
        detail: { dish_id: dish.id, restaurant_id: rest.id, actual_restaurant_id: dish.restaurantId },
      };
    }
    if (mode === "strict") {
      const openCheck = checkRestaurantOpen(rest);
      if (!openCheck.ok) {
        return {
          code: openCheck.code!,
          message: openCheck.message!,
          statusCode: 400,
          detail: openCheck.detail ?? {},
        };
      }
      const safetyCheck = checkDishSafetyFailClosed(dish, {
        diet: profile.diet as Diet,
        allergens: profile.allergens,
      });
      if (!safetyCheck.ok) {
        return {
          code: safetyCheck.code!,
          message: safetyCheck.message!,
          statusCode: 400,
          detail: { dish_id: dish.id, restaurant_id: rest.id, ...(safetyCheck.detail ?? {}) },
        };
      }
      const userCoords = resolveUserCoords(profile);
      const distanceKm = calculateDistanceKm(userCoords.lat, userCoords.lng, rest.lat, rest.lng);
      if (!isDeliverableDistance(distanceKm)) {
        return {
          code: "OUT_OF_DELIVERY_RANGE",
          message: "Not deliverable to your address",
          statusCode: 400,
          detail: {
            restaurant_id: rest.id,
            restaurant_city: rest.city,
            user_city: profile.city,
            distance_km: distanceKm,
            max_radius_km: MAX_DELIVERY_RADIUS_KM,
          },
        };
      }
    }

    let [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (cart && cart.restaurantId !== rest.id && mode === "strict") {
      return {
        code: "SINGLE_RESTAURANT_ONLY",
        message: "Cart already contains items from another restaurant. Clear cart first.",
        statusCode: 409,
        detail: { existing_restaurant_id: cart.restaurantId, requested_restaurant_id: rest.id },
      };
    }

    if (!cart) {
      [cart] = await tx
        .insert(carts)
        .values({ userId, restaurantId: rest.id, updatedAt: new Date() })
        .returning();
    } else if (cart.restaurantId !== rest.id) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await tx
        .update(carts)
        .set({ restaurantId: rest.id, updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    } else {
      await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
    }

    const currentItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    const existingItem = currentItems.find((i) => i.dishId === dish.id);
    const nextItemQty = (existingItem?.qty ?? 0) + input.qty;
    const nextTotalQty = currentItems.reduce((sum, i) => sum + i.qty, 0) + input.qty;

    if (mode === "strict") {
      if (input.qty < 1 || input.qty > MAX_QTY_PER_DISH) {
        return {
          code: "QTY_LIMIT_EXCEEDED",
          message: `Quantity must be between 1 and ${MAX_QTY_PER_DISH}`,
          statusCode: 400,
          detail: { dish_id: dish.id, qty: input.qty, max_per_dish: MAX_QTY_PER_DISH },
        };
      }
      const qtyCheck = checkQuantityLimits(nextItemQty, nextTotalQty, dish.id);
      if (!qtyCheck.ok) {
        return {
          code: qtyCheck.code!,
          message: qtyCheck.message!,
          statusCode: 400,
          detail: qtyCheck.detail ?? {},
        };
      }
    }

    if (existingItem) {
      await tx
        .update(cartItems)
        .set({ qty: nextItemQty })
        .where(and(eq(cartItems.cartId, cart!.id), eq(cartItems.dishId, dish.id)));
    } else {
      await tx.insert(cartItems).values({ cartId: cart!.id, dishId: dish.id, qty: nextItemQty });
    }

    return null;
  });

  if (rejection) {
    if (rejection.code !== "NOT_FOUND" && rejection.code !== "INVALID_INPUT") {
      await recordGuardrailEvent(db, userId, "add_to_cart", rejection.code, rejection.detail);
    }
    throw new TwiggyError(rejection.code, rejection.message, rejection.statusCode, rejection.detail);
  }

  return viewCart(db, userId);
}

export async function clearCart(db: DbClient, userId: string): Promise<{ cleared: true }> {
  await withUserScope(db, userId, async (tx) => {
    await tx.delete(carts).where(eq(carts.userId, userId));
  });
  return { cleared: true };
}

export async function setCartItemQty(
  db: DbClient,
  userId: string,
  input: { restaurant_id: string; dish_id: string; qty: number },
): Promise<CartViewDto> {
  if (input.qty <= 0) {
    await withUserScope(db, userId, async (tx) => {
      const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
      if (!cart) return;
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.dish_id)));
      const remaining = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
      if (remaining.length === 0) {
        await tx.delete(carts).where(eq(carts.id, cart.id));
      } else {
        await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
      }
    });
    return viewCart(db, userId);
  }

  // First check safety/open/qty/single-restaurant against delta or set directly
  const mode = resolveGuardrailsMode();
  const rejection: PendingRejection | null = await withUserScope(db, userId, async (tx) => {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (!profile) return { code: "NOT_FOUND", message: "User profile not found", statusCode: 404, detail: {} };

    const [dish] = await tx.select().from(dishes).where(eq(dishes.id, input.dish_id)).limit(1);
    if (!dish) return { code: "DISH_UNAVAILABLE", message: "Dish not found", statusCode: 400, detail: { dish_id: input.dish_id } };
    if (mode === "strict") {
      const avail = checkDishAvailability(dish);
      if (!avail.ok) return { code: avail.code!, message: avail.message!, statusCode: 400, detail: avail.detail ?? {} };
    }

    const [rest] = await tx.select().from(restaurants).where(eq(restaurants.id, input.restaurant_id)).limit(1);
    if (!rest) return { code: "NOT_FOUND", message: "Restaurant not found", statusCode: 404, detail: { restaurant_id: input.restaurant_id } };
    if (dish.restaurantId !== rest.id) {
      return { code: "INVALID_INPUT", message: "Dish does not belong to restaurant", statusCode: 400, detail: {} };
    }
    if (mode === "strict") {
      const open = checkRestaurantOpen(rest);
      if (!open.ok) return { code: open.code!, message: open.message!, statusCode: 400, detail: open.detail ?? {} };
      const safety = checkDishSafetyFailClosed(dish, { diet: profile.diet as Diet, allergens: profile.allergens });
      if (!safety.ok) return { code: safety.code!, message: safety.message!, statusCode: 400, detail: { dish_id: dish.id, ...(safety.detail ?? {}) } };
      const userCoords = resolveUserCoords(profile);
      const distanceKm = calculateDistanceKm(userCoords.lat, userCoords.lng, rest.lat, rest.lng);
      if (!isDeliverableDistance(distanceKm)) {
        return {
          code: "OUT_OF_DELIVERY_RANGE",
          message: "Not deliverable to your address",
          statusCode: 400,
          detail: { restaurant_id: rest.id, restaurant_city: rest.city, user_city: profile.city, distance_km: distanceKm, max_radius_km: MAX_DELIVERY_RADIUS_KM },
        };
      }
    }

    let [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (cart && cart.restaurantId !== rest.id && mode === "strict") {
      return {
        code: "SINGLE_RESTAURANT_ONLY",
        message: "Cart already contains items from another restaurant. Clear cart first.",
        statusCode: 409,
        detail: { existing_restaurant_id: cart.restaurantId, requested_restaurant_id: rest.id },
      };
    }
    if (!cart) {
      [cart] = await tx.insert(carts).values({ userId, restaurantId: rest.id, updatedAt: new Date() }).returning();
    } else if (cart.restaurantId !== rest.id) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await tx.update(carts).set({ restaurantId: rest.id, updatedAt: new Date() }).where(eq(carts.id, cart.id));
    }

    const currentItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    const otherQty = currentItems.filter((i) => i.dishId !== dish.id).reduce((sum, i) => sum + i.qty, 0);
    if (mode === "strict") {
      const qtyCheck = checkQuantityLimits(input.qty, otherQty + input.qty, dish.id);
      if (!qtyCheck.ok) return { code: qtyCheck.code!, message: qtyCheck.message!, statusCode: 400, detail: qtyCheck.detail ?? {} };
    }

    const exists = currentItems.some((i) => i.dishId === dish.id);
    if (exists) {
      await tx.update(cartItems).set({ qty: input.qty }).where(and(eq(cartItems.cartId, cart!.id), eq(cartItems.dishId, dish.id)));
    } else {
      await tx.insert(cartItems).values({ cartId: cart!.id, dishId: dish.id, qty: input.qty });
    }
    return null;
  });

  if (rejection) {
    if (rejection.code !== "NOT_FOUND" && rejection.code !== "INVALID_INPUT") {
      await recordGuardrailEvent(db, userId, "add_to_cart", rejection.code, rejection.detail);
    }
    throw new TwiggyError(rejection.code, rejection.message, rejection.statusCode, rejection.detail);
  }
  return viewCart(db, userId);
}
