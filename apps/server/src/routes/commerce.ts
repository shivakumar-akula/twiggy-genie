import type { FastifyInstance } from "fastify";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getDb,
  getMenu,
  listGuardrailEvents,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
  type DbClient,
} from "@twiggy/core";
import {
  AddToCartInputSchema,
  GetMenuInputSchema,
  OrderIdInputSchema,
  PlaceOrderInputSchema,
  SearchRestaurantsInputSchema,
} from "@twiggy/shared";
import { createRequireAuth } from "./auth.js";

export interface CommerceRoutesOptions {
  db?: DbClient;
}

function parseOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  const num = Number(val);
  return Number.isNaN(num) ? NaN : num;
}

function parseOptionalBoolean(val: unknown): boolean | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  if (val === true || val === "true" || val === "1") return true;
  if (val === false || val === "false" || val === "0") return false;
  return undefined;
}

export async function registerCommerceRoutes(
  app: FastifyInstance,
  options: CommerceRoutesOptions = {},
): Promise<void> {
  const resolveDb = () => options.db ?? getDb();
  const requireAuth = createRequireAuth(resolveDb);

  app.get("/api/restaurants", { preHandler: requireAuth }, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const filters = SearchRestaurantsInputSchema.parse({
      query: typeof q.query === "string" && q.query.trim() ? q.query : undefined,
      cuisine: typeof q.cuisine === "string" && q.cuisine.trim() ? q.cuisine : undefined,
      veg_only: parseOptionalBoolean(q.veg_only),
      max_price: parseOptionalNumber(q.max_price),
      min_rating: parseOptionalNumber(q.min_rating),
      max_eta_min: parseOptionalNumber(q.max_eta_min),
      spice_level: parseOptionalNumber(q.spice_level),
      limit: parseOptionalNumber(q.limit) ?? 10,
    });
    return searchRestaurants(resolveDb(), req.authUserId!, filters);
  });

  app.get("/api/restaurants/:id/menu", { preHandler: requireAuth }, async (req) => {
    const params = req.params as { id: string };
    const q = (req.query ?? {}) as Record<string, unknown>;
    const input = GetMenuInputSchema.parse({
      restaurant_id: params.id,
      max_price: parseOptionalNumber(q.max_price),
      spice_level: parseOptionalNumber(q.spice_level),
    });
    return getMenu(resolveDb(), req.authUserId!, input);
  });

  app.post("/api/cart/items", { preHandler: requireAuth }, async (req) => {
    const input = AddToCartInputSchema.parse(req.body);
    return addToCart(resolveDb(), req.authUserId!, input);
  });

  app.get("/api/cart", { preHandler: requireAuth }, async (req) => {
    return viewCart(resolveDb(), req.authUserId!);
  });

  app.delete("/api/cart", { preHandler: requireAuth }, async (req) => {
    return clearCart(resolveDb(), req.authUserId!);
  });

  app.post("/api/cart/preview", { preHandler: requireAuth }, async (req) => {
    return previewOrder(resolveDb(), req.authUserId!);
  });

  app.post("/api/orders/place", { preHandler: requireAuth }, async (req) => {
    const input = PlaceOrderInputSchema.parse(req.body);
    return placeOrder(resolveDb(), req.authUserId!, input);
  });

  app.get("/api/orders", { preHandler: requireAuth }, async (req) => {
    return { orders: await listOrders(resolveDb(), req.authUserId!) };
  });

  app.get("/api/orders/:id", { preHandler: requireAuth }, async (req) => {
    const params = req.params as { id: string };
    const { order_id } = OrderIdInputSchema.parse({ order_id: params.id });
    return trackOrder(resolveDb(), req.authUserId!, order_id);
  });

  app.post("/api/orders/:id/cancel", { preHandler: requireAuth }, async (req) => {
    const params = req.params as { id: string };
    const { order_id } = OrderIdInputSchema.parse({ order_id: params.id });
    return cancelOrder(resolveDb(), req.authUserId!, order_id);
  });

  app.get("/api/guardrail-events", { preHandler: requireAuth }, async (req) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = parseOptionalNumber(q.limit) ?? 50;
    return {
      events: await listGuardrailEvents(resolveDb(), req.authUserId!, Number.isFinite(limit) ? limit : 50),
    };
  });
}
