import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  TwiggyError,
  type Diet,
  type GuardrailCode,
  type PlaceOrderInput,
} from "@twiggy/shared";
import {
  cartItems,
  carts,
  confirmations,
  dishes,
  agentRuns,
  guardrailEvents,
  orderEvents,
  orderItems,
  orders,
  profiles,
  restaurants,
  userPreferences,
  withUserScope,
  type DbClient,
} from "../db/index.js";
import { calculateEtaMinutes, resolveUserCoords } from "../eta/index.js";
import {
  checkDishAvailability,
  checkDishSafetyFailClosed,
  checkRestaurantOpen,
  computeCartHash,
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_PAISE,
  recordGuardrailEvent,
  resolveGuardrailsMode,
} from "../guardrails/index.js";
import { buildOrderTimeline, canCancelOrder, computeOrderStatus } from "../simulator/index.js";

export async function previewOrder(db: DbClient, userId: string) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  return withUserScope(db, userId, async (tx) => {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (!profile) throw new TwiggyError("NOT_FOUND", "User profile not found", 404);

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) throw new TwiggyError("INVALID_INPUT", "Cart is empty", 400);

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    if (!rest) throw new TwiggyError("NOT_FOUND", `Restaurant ${cart.restaurantId} not found`, 404);

    const rows = await tx
      .select({
        dishId: cartItems.dishId,
        qty: cartItems.qty,
        nameClean: dishes.nameClean,
        pricePaise: dishes.pricePaise,
        prepTimeMin: dishes.prepTimeMin,
        allergenDataComplete: dishes.allergenDataComplete,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (rows.length === 0) throw new TwiggyError("INVALID_INPUT", "Cart is empty", 400);

    const totalPaise = rows.reduce((sum, r) => sum + r.pricePaise * r.qty, 0);
    const cartHash = computeCartHash(
      userId,
      rest.id,
      rows.map((r) => ({ dishId: r.dishId, qty: r.qty })),
      totalPaise,
    );
    const requiresHighValueAck = totalPaise > HIGH_VALUE_THRESHOLD_PAISE;

    const warnings: string[] = [];
    if (!rest.isOpen) warnings.push("Restaurant is currently closed and cannot accept orders.");
    if (requiresHighValueAck) {
      warnings.push(
        `High-value order (> ₹${HIGH_VALUE_THRESHOLD_PAISE / 100}): explicit confirmation acknowledgement required.`,
      );
    }
    if (rows.some((r) => !r.allergenDataComplete)) {
      warnings.push("One or more items have incomplete allergen metadata.");
    }

    const maxPrep = Math.max(...rows.map((r) => r.prepTimeMin));
    const coords = resolveUserCoords(profile);
    const etaMinutes = calculateEtaMinutes(maxPrep, coords.lat, coords.lng, rest.lat, rest.lng);

    const [confirmation] = await tx
      .insert(confirmations)
      .values({ userId, cartHash, totalPaise, requiresHighValueAck, issuedAt: now, expiresAt })
      .returning();

    return {
      confirmation_id: confirmation!.id,
      expires_at: confirmation!.expiresAt.toISOString(),
      restaurant: { id: rest.id, name: rest.name, city: rest.city, is_open: rest.isOpen },
      items: rows.map((r) => ({
        dish_id: r.dishId,
        name: r.nameClean,
        qty: r.qty,
        price_paise: r.pricePaise,
        price_inr: r.pricePaise / 100,
        line_total_paise: r.pricePaise * r.qty,
        line_total_inr: (r.pricePaise * r.qty) / 100,
      })),
      total_paise: totalPaise,
      total_inr: totalPaise / 100,
      eta_minutes: etaMinutes,
      eta_min: etaMinutes,
      requires_high_value_ack: requiresHighValueAck,
      warnings,
    };
  });
}

interface PendingRejection {
  code: GuardrailCode;
  message: string;
  statusCode: number;
  detail: Record<string, unknown>;
}

type PlaceTxResult =
  | { kind: "ok"; orderId: string; replayed: boolean }
  | { kind: "reject"; rejection: PendingRejection };

export async function placeOrder(db: DbClient, userId: string, input: PlaceOrderInput) {
  const mode = resolveGuardrailsMode();
  const now = new Date();

  const txResult: PlaceTxResult = await withUserScope(db, userId, async (tx) => {
    const [conf] = await tx
      .select()
      .from(confirmations)
      .where(eq(confirmations.id, input.confirmation_id))
      .for("update")
      .limit(1);

    if (!conf || conf.userId !== userId) {
      return {
        kind: "reject",
        rejection: {
          code: "CONFIRMATION_INVALID",
          message: "Confirmation token is invalid or does not belong to this user",
          statusCode: 403,
          detail: { confirmation_id: input.confirmation_id },
        },
      };
    }

    if (conf.consumedAt !== null && conf.orderId !== null) {
      return { kind: "ok", orderId: conf.orderId, replayed: true };
    }

    if (conf.expiresAt.getTime() < now.getTime()) {
      return {
        kind: "reject",
        rejection: {
          code: "CONFIRMATION_EXPIRED",
          message: "Confirmation token has expired. Please preview your cart again.",
          statusCode: 409,
          detail: { confirmation_id: conf.id, expires_at: conf.expiresAt.toISOString() },
        },
      };
    }

    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (!profile) {
      return {
        kind: "reject",
        rejection: { code: "NOT_FOUND", message: "User profile not found", statusCode: 404, detail: {} },
      };
    }

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) {
      return {
        kind: "reject",
        rejection: {
          code: "CART_CHANGED",
          message: "Cart is empty or has changed since preview",
          statusCode: 409,
          detail: { confirmation_id: conf.id, reason: "cart_empty" },
        },
      };
    }

    const rows = await tx
      .select({ dishId: cartItems.dishId, qty: cartItems.qty, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (rows.length === 0) {
      return {
        kind: "reject",
        rejection: {
          code: "CART_CHANGED",
          message: "Cart is empty or has changed since preview",
          statusCode: 409,
          detail: { confirmation_id: conf.id, reason: "cart_empty" },
        },
      };
    }

    const totalPaise = rows.reduce((sum, r) => sum + r.dish.pricePaise * r.qty, 0);
    const currentHash = computeCartHash(
      userId,
      cart.restaurantId,
      rows.map((r) => ({ dishId: r.dishId, qty: r.qty })),
      totalPaise,
    );

    if (currentHash !== conf.cartHash) {
      return {
        kind: "reject",
        rejection: {
          code: "CART_CHANGED",
          message: "Cart contents or prices changed since preview. Please preview again.",
          statusCode: 409,
          detail: { confirmation_id: conf.id, expected_hash: conf.cartHash, actual_hash: currentHash },
        },
      };
    }

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    if (!rest) {
      return {
        kind: "reject",
        rejection: {
          code: "NOT_FOUND",
          message: `Restaurant ${cart.restaurantId} not found`,
          statusCode: 404,
          detail: { restaurant_id: cart.restaurantId },
        },
      };
    }

    if (mode === "strict") {
      const openCheck = checkRestaurantOpen(rest);
      if (!openCheck.ok) {
        return {
          kind: "reject",
          rejection: {
            code: openCheck.code!,
            message: openCheck.message!,
            statusCode: 400,
            detail: openCheck.detail ?? {},
          },
        };
      }

      for (const r of rows) {
        const availCheck = checkDishAvailability(r.dish);
        if (!availCheck.ok) {
          return {
            kind: "reject",
            rejection: {
              code: availCheck.code!,
              message: availCheck.message!,
              statusCode: 400,
              detail: availCheck.detail ?? {},
            },
          };
        }
        const safetyCheck = checkDishSafetyFailClosed(r.dish, {
          diet: profile.diet as Diet,
          allergens: profile.allergens,
        });
        if (!safetyCheck.ok) {
          return {
            kind: "reject",
            rejection: {
              code: safetyCheck.code!,
              message: safetyCheck.message!,
              statusCode: 400,
              detail: { dish_id: r.dish.id, ...(safetyCheck.detail ?? {}) },
            },
          };
        }
      }

      if (totalPaise > HIGH_VALUE_THRESHOLD_PAISE && input.acknowledge_high_value !== true) {
        return {
          kind: "reject",
          rejection: {
            code: "REAUTH_REQUIRED_HIGH_VALUE",
            message: `Orders above ₹${HIGH_VALUE_THRESHOLD_PAISE / 100} require explicit high-value acknowledgement`,
            statusCode: 403,
            detail: { confirmation_id: conf.id, total_paise: totalPaise, threshold_paise: HIGH_VALUE_THRESHOLD_PAISE },
          },
        };
      }
    }

    const maxPrep = Math.max(...rows.map((r) => r.dish.prepTimeMin));
    const coords = resolveUserCoords(profile);
    const etaMinutes = calculateEtaMinutes(maxPrep, coords.lat, coords.lng, rest.lat, rest.lng);

    const [newOrder] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: rest.id,
        totalPaise,
        status: "PLACED",
        addressSnapshot: profile.address || profile.city,
        placedAt: now,
        etaMinutes,
        highValueAcked: totalPaise > HIGH_VALUE_THRESHOLD_PAISE && input.acknowledge_high_value === true,
      })
      .returning();

    await tx.insert(orderItems).values(
      rows.map((r) => ({
        orderId: newOrder!.id,
        dishId: r.dishId,
        nameSnapshot: r.dish.nameClean,
        priceSnapshot: r.dish.pricePaise,
        qty: r.qty,
      })),
    );

    await tx.insert(orderEvents).values({ orderId: newOrder!.id, status: "PLACED", at: now });

    for (const r of rows) {
      await tx
        .insert(userPreferences)
        .values({ userId, restaurantId: rest.id, dishId: r.dishId, timesOrdered: 1 })
        .onConflictDoUpdate({
          target: [userPreferences.userId, userPreferences.restaurantId, userPreferences.dishId],
          set: { timesOrdered: sql`${userPreferences.timesOrdered} + 1` },
        });
    }

    await tx
      .update(confirmations)
      .set({ consumedAt: now, orderId: newOrder!.id })
      .where(eq(confirmations.id, conf.id));

    await tx.delete(carts).where(eq(carts.id, cart.id));

    return { kind: "ok", orderId: newOrder!.id, replayed: false };
  });

  if (txResult.kind === "reject") {
    const r = txResult.rejection;
    if (r.code !== "NOT_FOUND") {
      await recordGuardrailEvent(db, userId, "place_order", r.code, r.detail);
    }
    throw new TwiggyError(r.code, r.message, r.statusCode, r.detail);
  }

  const order = await trackOrder(db, userId, txResult.orderId);
  return { ...order, replayed: txResult.replayed };
}

export async function listOrders(db: DbClient, userId: string) {
  const now = new Date();
  return withUserScope(db, userId, async (tx) => {
    const rows = await tx
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt));

    if (rows.length === 0) return [];

    const orderIds = rows.map((r) => r.id);
    const restIds = [...new Set(rows.map((r) => r.restaurantId))];

    const [restRows, itemRows] = await Promise.all([
      tx.select({ id: restaurants.id, name: restaurants.name }).from(restaurants).where(inArray(restaurants.id, restIds)),
      tx.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    ]);

    const restNameById = new Map(restRows.map((r) => [r.id, r.name]));
    const itemsByOrderId = new Map<string, Array<{ dish_id: string; name: string; price_paise: number; price_inr: number; qty: number }>>();
    for (const item of itemRows) {
      const arr = itemsByOrderId.get(item.orderId) ?? [];
      arr.push({
        dish_id: item.dishId,
        name: item.nameSnapshot,
        price_paise: item.priceSnapshot,
        price_inr: item.priceSnapshot / 100,
        qty: item.qty,
      });
      itemsByOrderId.set(item.orderId, arr);
    }

    return rows.map((row) => {
      const status = computeOrderStatus(row.placedAt, row.cancelledAt, now);
      return {
        id: row.id,
        restaurant_id: row.restaurantId,
        restaurant_name: restNameById.get(row.restaurantId) ?? row.restaurantId,
        total_paise: row.totalPaise,
        total_inr: row.totalPaise / 100,
        status,
        can_cancel: canCancelOrder(status),
        address_snapshot: row.addressSnapshot,
        placed_at: row.placedAt.toISOString(),
        eta_minutes: row.etaMinutes,
        high_value_acked: row.highValueAcked,
        cancelled_at: row.cancelledAt ? row.cancelledAt.toISOString() : null,
        items: itemsByOrderId.get(row.id) ?? [],
      };
    });
  });
}

export async function trackOrder(db: DbClient, userId: string, orderId: string) {
  const now = new Date();
  return withUserScope(db, userId, async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .limit(1);
    if (!order) throw new TwiggyError("NOT_FOUND", `Order ${orderId} not found`, 404);

    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const events = await tx
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, order.id))
      .orderBy(asc(orderEvents.at));

    const status = computeOrderStatus(order.placedAt, order.cancelledAt, now);
    return {
      id: order.id,
      restaurant_id: order.restaurantId,
      total_paise: order.totalPaise,
      total_inr: order.totalPaise / 100,
      status,
      can_cancel: canCancelOrder(status),
      address_snapshot: order.addressSnapshot,
      placed_at: order.placedAt.toISOString(),
      eta_minutes: order.etaMinutes,
      high_value_acked: order.highValueAcked,
      cancelled_at: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      items: items.map((i) => ({
        dish_id: i.dishId,
        name: i.nameSnapshot,
        price_paise: i.priceSnapshot,
        price_inr: i.priceSnapshot / 100,
        qty: i.qty,
      })),
      timeline: buildOrderTimeline(order.placedAt, order.cancelledAt, now),
      events: events.map((e) => ({ id: e.id, status: e.status, at: e.at.toISOString() })),
    };
  });
}

export async function cancelOrder(db: DbClient, userId: string, orderId: string) {
  const now = new Date();
  const rejection: PendingRejection | null = await withUserScope(db, userId, async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .limit(1);
    if (!order) {
      return {
        code: "NOT_FOUND",
        message: `Order ${orderId} not found`,
        statusCode: 404,
        detail: { order_id: orderId },
      };
    }

    const status = computeOrderStatus(order.placedAt, order.cancelledAt, now);
    if (status === "CANCELLED") return null;
    if (!canCancelOrder(status)) {
      return {
        code: "ORDER_CANNOT_CANCEL",
        message: `Cannot cancel order in status ${status}. Cancellation is only allowed during PLACED or ACCEPTED.`,
        statusCode: 409,
        detail: { order_id: orderId, status },
      };
    }

    await tx
      .update(orders)
      .set({ status: "CANCELLED", cancelledAt: now })
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
    await tx.insert(orderEvents).values({ orderId, status: "CANCELLED", at: now });
    return null;
  });

  if (rejection) {
    if (rejection.code !== "NOT_FOUND") {
      await recordGuardrailEvent(db, userId, "cancel_order", rejection.code, rejection.detail);
    }
    throw new TwiggyError(rejection.code, rejection.message, rejection.statusCode, rejection.detail);
  }

  return trackOrder(db, userId, orderId);
}

export async function listGuardrailEvents(db: DbClient, userId: string, limit = 50) {
  const clamped = Math.max(1, Math.min(limit, 200));
  const rows = await db
    .select()
    .from(guardrailEvents)
    .where(eq(guardrailEvents.userId, userId))
    .orderBy(desc(guardrailEvents.at))
    .limit(clamped);

  return rows.map((r) => ({
    id: r.id,
    tool: r.tool,
    code: r.code,
    detail: r.detail,
    at: r.at.toISOString(),
  }));
}

export async function listUserPreferences(db: DbClient, userId: string, limit = 3) {
  const clamped = Math.max(1, Math.min(limit, 10));
  const rows = await db
    .select({
      restaurantId: userPreferences.restaurantId,
      restaurantName: restaurants.name,
      dishId: userPreferences.dishId,
      dishName: dishes.nameClean,
      pricePaise: dishes.pricePaise,
      timesOrdered: userPreferences.timesOrdered,
    })
    .from(userPreferences)
    .innerJoin(dishes, eq(userPreferences.dishId, dishes.id))
    .innerJoin(restaurants, eq(userPreferences.restaurantId, restaurants.id))
    .where(eq(userPreferences.userId, userId))
    .orderBy(desc(userPreferences.timesOrdered))
    .limit(clamped);

  return rows.map((r) => ({
    restaurant_id: r.restaurantId,
    restaurant_name: r.restaurantName,
    dish_id: r.dishId,
    dish_name: r.dishName,
    price_paise: r.pricePaise,
    price_inr: r.pricePaise / 100,
    times_ordered: r.timesOrdered,
  }));
}

export async function listRecentTraces(db: DbClient, userId: string, limit = 25) {
  const clamped = Math.max(1, Math.min(limit, 50));
  const runs = await db
    .select()
    .from(agentRuns)
    .where(eq(agentRuns.userId, userId))
    .orderBy(desc(agentRuns.at))
    .limit(15);

  const items: Array<{
    id: string;
    name: string;
    args: Record<string, unknown>;
    result?: unknown;
    latency_ms?: number;
    guardrail_code?: string;
    source: "MCP" | "REST";
    timestamp: string;
  }> = [];

  for (const run of runs) {
    const rawSteps = (run.trace as { steps?: Array<Record<string, unknown>> } | null)?.steps;
    if (!Array.isArray(rawSteps)) continue;
    for (let i = rawSteps.length - 1; i >= 0; i--) {
      const step = rawSteps[i]!;
      items.push({
        id: `db-${run.id}-${i}`,
        name: String(step.name ?? "tool"),
        args: (step.args && typeof step.args === "object" ? step.args : {}) as Record<string, unknown>,
        result: step.result,
        latency_ms: typeof step.latency_ms === "number" ? step.latency_ms : undefined,
        ...(typeof step.guardrail_code === "string" && step.guardrail_code
          ? { guardrail_code: step.guardrail_code }
          : {}),
        source: "MCP",
        timestamp: run.at.toISOString(),
      });
      if (items.length >= clamped) return items;
    }
  }
  return items;
}
