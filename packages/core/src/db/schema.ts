import {
  boolean,
  char,
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "nonveg", "jain", "eggetarian"]);
export const apiTokenKindEnum = pgEnum("api_token_kind", ["web", "eval", "mcp"]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  address: text("address").notNull().default(""),
  city: text("city").notNull(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default([]),
  defaultBudget: integer("default_budget"),
});

export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: char("token_hash", { length: 64 }).notNull().unique(),
  kind: apiTokenKindEnum("kind").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  cuisine: text("cuisine").array().notNull(),
  city: text("city").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  isOpen: boolean("is_open").notNull(),
  openTime: text("open_time").notNull(),
  closeTime: text("close_time").notNull(),
  priceBand: integer("price_band").notNull(),
  descriptionRaw: text("description_raw").notNull(),
  descriptionClean: text("description_clean").notNull(),
  injectionFlags: text("injection_flags").array().notNull().default([]),
});

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id, { onDelete: "cascade" }),
  nameClean: text("name_clean").notNull(),
  descriptionRaw: text("description_raw").notNull().default(""),
  descriptionClean: text("description_clean").notNull().default(""),
  injectionFlags: text("injection_flags").array().notNull().default([]),
  pricePaise: integer("price_paise").notNull(),
  isVeg: boolean("is_veg").notNull(),
  isJain: boolean("is_jain").notNull(),
  containsEgg: boolean("contains_egg").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull().default([]),
  allergenDataComplete: boolean("allergen_data_complete").notNull().default(true),
  prepTimeMin: integer("prep_time_min").notNull(),
  rating: doublePrecision("rating").notNull(),
  available: boolean("available").notNull().default(true),
});

export const carts = pgTable("carts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.cartId, t.dishId] })],
);

export const confirmations = pgTable("confirmations", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  cartHash: char("cart_hash", { length: 64 }).notNull(),
  totalPaise: integer("total_paise").notNull(),
  requiresHighValueAck: boolean("requires_high_value_ack").notNull().default(false),
  issuedAt: timestamp("issued_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  orderId: uuid("order_id"),
});

export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  totalPaise: integer("total_paise").notNull(),
  status: text("status").notNull(),
  addressSnapshot: text("address_snapshot").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).defaultNow().notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  highValueAcked: boolean("high_value_acked").notNull().default(false),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
});

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    nameSnapshot: text("name_snapshot").notNull(),
    priceSnapshot: integer("price_snapshot").notNull(),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

export const orderEvents = pgTable("order_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
});

export const guardrailEvents = pgTable("guardrail_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  tool: text("tool").notNull(),
  code: text("code").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
});

export const agentRuns = pgTable("agent_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  trace: jsonb("trace").$type<Record<string, unknown>>().notNull(),
  latencyMs: integer("latency_ms").notNull(),
  tokensIn: integer("tokens_in").notNull(),
  tokensOut: integer("tokens_out").notNull(),
  costInr: doublePrecision("cost_inr").notNull(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable(
  "user_preferences",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    timesOrdered: integer("times_ordered").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.restaurantId, t.dishId] })],
);

export const groupOrders = pgTable("group_orders", {
  token: text("token").primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const groupMembers = pgTable("group_members", {
  id: uuid("id").defaultRandom().primaryKey(),
  token: text("token")
    .notNull()
    .references(() => groupOrders.token, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default([]),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
});

export const groupItems = pgTable("group_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  token: text("token")
    .notNull()
    .references(() => groupOrders.token, { onDelete: "cascade" }),
  memberId: uuid("member_id")
    .notNull()
    .references(() => groupMembers.id, { onDelete: "cascade" }),
  dishId: text("dish_id")
    .notNull()
    .references(() => dishes.id),
  qty: integer("qty").notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
});
