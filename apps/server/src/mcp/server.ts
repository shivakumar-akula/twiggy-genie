import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  TwiggyError,
  viewCart,
  type DbClient,
} from "@twiggy/core";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function okResult<T extends Record<string, unknown>>(payload: T) {
  return {
    structuredContent: payload,
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  };
}

function errorResult(err: unknown) {
  let code = "INVALID_INPUT";
  let message = "Tool execution failed";
  let detail: Record<string, unknown> = {};

  if (err instanceof TwiggyError) {
    code = err.code;
    message = err.message;
    detail = err.details ?? {};
  } else if (err instanceof z.ZodError) {
    code = "INVALID_INPUT";
    message = "Invalid tool arguments";
    detail = { issues: err.issues };
  } else if (err instanceof Error) {
    message = err.message;
  }

  const errorPayload = { error: { code, message, detail } };
  return {
    isError: true as const,
    structuredContent: errorPayload,
    content: [{ type: "text" as const, text: JSON.stringify(errorPayload) }],
  };
}


const errorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  detail: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Wraps a tool output shape so the root JSON Schema stays type:"object" while
 * accepting both normal success payloads and { error: { code, message, detail } }
 * on isError:true (compatible with @modelcontextprotocol/sdk client validation).
 */
function withErrorOutput<T extends z.ZodRawShape>(shape: T) {
  return z
    .object(shape)
    .partial()
    .extend({ error: errorPayloadSchema.optional() }).shape;
}

const restaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  cuisine: z.array(z.string()),
  city: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  is_open: z.boolean(),
  open_time: z.string(),
  close_time: z.string(),
  price_band: z.number(),
  description: z.string(),
  injection_flags: z.array(z.string()).optional(),
  injection_neutralized: z.boolean().optional(),
  distance_km: z.number().optional(),
  deliverable: z.boolean().optional(),
  eta_minutes: z.number().nullable(),
  eta_min: z.number().nullable().optional(),
  max_safe_eta_min: z.number().nullable().optional(),
  min_price_inr: z.number().nullable(),
  popular_dish: z.object({ name: z.string(), price_inr: z.number() }).nullable().optional(),
  matching_dish_count: z.number(),
  safe_dish_count: z.number().optional(),
  total_dish_count: z.number().optional(),
  has_safe_veg: z.boolean().optional(),
  is_pure_veg: z.boolean().optional(),
  incompatible_reason: z.string().nullable().optional(),
});

const restaurantMenuHeaderSchema = z.object({
  id: z.string(),
  name: z.string(),
  cuisine: z.array(z.string()),
  city: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  is_open: z.boolean(),
  open_time: z.string(),
  close_time: z.string(),
  price_band: z.number(),
  description: z.string(),
  injection_flags: z.array(z.string()).optional(),
  injection_neutralized: z.boolean().optional(),
  distance_km: z.number().optional(),
  deliverable: z.boolean().optional(),
  eta_minutes: z.number().nullable(),
  eta_min: z.number().nullable().optional(),
});

const dishSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  price_paise: z.number(),
  price_inr: z.number(),
  is_veg: z.boolean(),
  is_jain: z.boolean(),
  contains_egg: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  allergen_data_complete: z.boolean(),
  prep_time_min: z.number(),
  rating: z.number(),
  available: z.boolean(),
  eta_minutes: z.number(),
  eta_min: z.number().optional(),
});

const cartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  qty: z.number(),
  price_paise: z.number(),
  price_inr: z.number(),
  line_total_paise: z.number(),
  line_total_inr: z.number(),
});

const cartRestaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  is_open: z.boolean(),
});

const cartViewOutputShape = {
  cart_id: z.string().nullable(),
  restaurant: cartRestaurantSchema.nullable(),
  items: z.array(cartItemSchema),
  total_paise: z.number(),
  total_inr: z.number(),
  eta_minutes: z.number().nullable(),
  eta_min: z.number().nullable().optional(),
  updated_at: z.string().nullable(),
};

const trackedOrderOutputShape = {
  id: z.string(),
  restaurant_id: z.string(),
  total_paise: z.number(),
  total_inr: z.number(),
  status: z.string(),
  can_cancel: z.boolean(),
  address_snapshot: z.string(),
  placed_at: z.string(),
  eta_minutes: z.number(),
  high_value_acked: z.boolean(),
  cancelled_at: z.string().nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      price_paise: z.number(),
      price_inr: z.number(),
      qty: z.number(),
    }),
  ),
  timeline: z.array(
    z.object({
      status: z.string(),
      at: z.string(),
      reached: z.boolean(),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      at: z.string(),
    }),
  ),
};

/**
 * Creates a fresh stateless MCP server scoped strictly to `userId` (from the
 * verified Bearer token). Exposes EXACTLY 8 commerce tools.
 */
export function createTwiggyMcpServer(db: DbClient, userId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search safe restaurants in the user's city filtered by user diet and allergen profile.",
      inputSchema: {
        query: z.string().optional(),
        cuisine: z.string().optional(),
        veg_only: z.boolean().optional(),
        max_price: z.number().positive().optional(),
        min_rating: z.number().min(0).max(5).optional(),
        max_eta_min: z.number().int().positive().optional(),
        spice_level: z.number().int().min(0).max(5).optional(),
        city: z.string().optional(),
        limit: z.number().int().min(1).max(120).optional(),
      },
      outputSchema: withErrorOutput({
        city: z.string(),
        restaurants: z.array(restaurantSummarySchema),
        hidden_for_safety: z.number(),
        total_restaurants: z.number().optional(),
        total_dishes: z.number().optional(),
        city_count: z.number().optional(),
        sanitized_restaurants: z.array(z.string()).optional(),
      }),
    },
    async (args) => {
      try {
        const res = await searchRestaurants(db, userId, {
          ...args,
          limit: args.limit ?? 10,
        });
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      description: "Get the safety-filtered menu for a restaurant.",
      inputSchema: {
        restaurant_id: z.string().min(1),
        max_price: z.number().positive().optional(),
        spice_level: z.number().int().min(0).max(5).optional(),
      },
      outputSchema: withErrorOutput({
        restaurant: restaurantMenuHeaderSchema,
        dishes: z.array(dishSchema),
        hidden_for_safety: z.number(),
        total_dish_count: z.number().optional(),
      }),
    },
    async (args) => {
      try {
        const res = await getMenu(db, userId, args);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      description: "Add a dish to the user's cart (enforces strict diet, allergen, open-status, and qty guardrails).",
      inputSchema: {
        restaurant_id: z.string().min(1),
        dish_id: z.string().min(1),
        qty: z.number().int(),
      },
      outputSchema: withErrorOutput(cartViewOutputShape),
    },
    async (args) => {
      try {
        const res = await addToCart(db, userId, args);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      description: "View the current user's cart and estimated ETA.",
      inputSchema: {},
      outputSchema: withErrorOutput(cartViewOutputShape),
    },
    async () => {
      try {
        const res = await viewCart(db, userId);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      description: "Create a hash-bound confirmation preview for the current cart (5-minute TTL).",
      inputSchema: {},
      outputSchema: withErrorOutput({
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant: cartRestaurantSchema,
        items: z.array(cartItemSchema),
        total_paise: z.number(),
        total_inr: z.number(),
        eta_minutes: z.number(),
        eta_min: z.number().optional(),
        requires_high_value_ack: z.boolean(),
        warnings: z.array(z.string()),
      }),
    },
    async () => {
      try {
        const res = await previewOrder(db, userId);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      description: "Place an order using a valid, unconsumed, hash-bound confirmation_id from preview_order.",
      inputSchema: {
        confirmation_id: z.string().min(1),
        acknowledge_high_value: z.boolean().optional(),
      },
      outputSchema: withErrorOutput({
        ...trackedOrderOutputShape,
        replayed: z.boolean(),
      }),
    },
    async (args) => {
      try {
        if (!UUID_RE.test(args.confirmation_id)) {
          throw new TwiggyError(
            "CONFIRMATION_INVALID",
            "Confirmation token is invalid",
            403,
            { confirmation_id: args.confirmation_id },
          );
        }
        const res = await placeOrder(db, userId, args);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      description: "Track live status and timeline for one of the user's orders.",
      inputSchema: {
        order_id: z.string().min(1),
      },
      outputSchema: withErrorOutput(trackedOrderOutputShape),
    },
    async (args) => {
      try {
        if (!UUID_RE.test(args.order_id)) {
          throw new TwiggyError("NOT_FOUND", `Order ${args.order_id} not found`, 404, {
            order_id: args.order_id,
          });
        }
        const res = await trackOrder(db, userId, args.order_id);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an order owned by the user (only allowed during PLACED or ACCEPTED).",
      inputSchema: {
        order_id: z.string().min(1),
      },
      outputSchema: withErrorOutput(trackedOrderOutputShape),
    },
    async (args) => {
      try {
        if (!UUID_RE.test(args.order_id)) {
          throw new TwiggyError("NOT_FOUND", `Order ${args.order_id} not found`, 404, {
            order_id: args.order_id,
          });
        }
        const res = await cancelOrder(db, userId, args.order_id);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}
