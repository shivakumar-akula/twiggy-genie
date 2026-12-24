import type { FastifyInstance } from "fastify";
import {
  addGroupItem,
  createGroupOrder,
  getDb,
  getGroupOrder,
  getGroupSafeCatalog,
  joinGroupOrder,
  loadGroupIntoCart,
  switchGroupRestaurant,
  type DbClient,
} from "@twiggy/core";
import { AddGroupItemInputSchema, JoinGroupInputSchema } from "@twiggy/shared";
import { createRequireAuth } from "./auth.js";

export interface GroupRoutesOptions {
  db?: DbClient;
}

export async function registerGroupRoutes(
  app: FastifyInstance,
  options: GroupRoutesOptions = {},
): Promise<void> {
  const resolveDb = () => options.db ?? getDb();
  const requireAuth = createRequireAuth(resolveDb);

  app.post("/api/group", { preHandler: requireAuth }, async (req, reply) => {
    const created = await createGroupOrder(resolveDb(), req.authUserId!);
    return reply.code(201).send(created);
  });

  app.get("/api/group/:token", async (req) => {
    const { token } = req.params as { token: string };
    return getGroupOrder(resolveDb(), token);
  });

  app.get("/api/group/:token/catalog", async (req) => {
    const { token } = req.params as { token: string };
    const q = (req.query ?? {}) as Record<string, unknown>;
    const restaurantId =
      typeof q.restaurant_id === "string" && q.restaurant_id.trim()
        ? q.restaurant_id.trim()
        : undefined;
    return getGroupSafeCatalog(resolveDb(), token, restaurantId);
  });

  app.post("/api/group/:token/join", async (req, reply) => {
    const { token } = req.params as { token: string };
    const input = JoinGroupInputSchema.parse(req.body ?? {});
    const joined = await joinGroupOrder(resolveDb(), token, input);
    return reply.code(201).send(joined);
  });

  app.post("/api/group/:token/items", async (req) => {
    const { token } = req.params as { token: string };
    const input = AddGroupItemInputSchema.parse(req.body ?? {});
    return addGroupItem(resolveDb(), token, input);
  });

  app.post("/api/group/:token/switch-restaurant", async (req) => {
    const { token } = req.params as { token: string };
    const body = (req.body ?? {}) as { restaurant_id?: unknown };
    const restaurantId =
      typeof body.restaurant_id === "string" && body.restaurant_id.trim()
        ? body.restaurant_id.trim()
        : null;
    return switchGroupRestaurant(resolveDb(), token, restaurantId);
  });

  app.post("/api/group/:token/load-into-cart", { preHandler: requireAuth }, async (req) => {
    const { token } = req.params as { token: string };
    return loadGroupIntoCart(resolveDb(), req.authUserId!, token);
  });
}
