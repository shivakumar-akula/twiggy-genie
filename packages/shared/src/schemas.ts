import { z } from "zod";
import { GUARDRAIL_CODES } from "./guardrail-codes.js";

export const GuardrailCodeSchema = z.enum(GUARDRAIL_CODES);

export const DietSchema = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export type Diet = z.infer<typeof DietSchema>;

export const ApiTokenKindSchema = z.enum(["web", "eval", "mcp"]);
export type ApiTokenKind = z.infer<typeof ApiTokenKindSchema>;

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ErrorResponseSchema = z.object({
  code: GuardrailCodeSchema,
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const ProfileSchema = z.object({
  user_id: z.string().uuid(),
  address: z.string(),
  city: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  diet: DietSchema,
  allergens: z.array(z.string()),
  default_budget: z.number().int().nullable(),
  name: z.string().optional(),
  email: z.string().optional(),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)).default([]),
  city: z.string().trim().min(1),
  budget: z.number().int().positive().nullable().optional(),
  address: z.string().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const SignupRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1),
  city: z.string().trim().min(1).default("Bengaluru"),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string().trim().min(1)).default([]),
  address: z.string().default(""),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  default_budget: z.number().int().positive().nullable().optional(),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  address: z.string().optional(),
  city: z.string().trim().min(1).optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().trim().min(1)).optional(),
  default_budget: z.number().int().positive().nullable().optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const SearchRestaurantsInputSchema = z.object({
  query: z.string().trim().min(1).optional(),
  cuisine: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  veg_only: z.boolean().optional(),
  max_price: z.number().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_min: z.number().int().positive().optional(),
  spice_level: z.number().int().min(0).max(5).optional(),
  limit: z.number().int().min(1).max(120).default(50),
});
export type SearchRestaurantsInput = z.infer<typeof SearchRestaurantsInputSchema>;

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().trim().min(1),
  max_price: z.number().positive().optional(),
  spice_level: z.number().int().min(0).max(5).optional(),
});
export type GetMenuInput = z.infer<typeof GetMenuInputSchema>;

export const AddToCartInputSchema = z.object({
  restaurant_id: z.string().trim().min(1),
  dish_id: z.string().trim().min(1),
  qty: z.number().int().min(1).max(20),
});
export type AddToCartInput = z.infer<typeof AddToCartInputSchema>;

export const OrderIdInputSchema = z.object({
  order_id: z.string().uuid(),
});
export type OrderIdInput = z.infer<typeof OrderIdInputSchema>;

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().uuid(),
  acknowledge_high_value: z.boolean().optional(),
});
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;

export const JoinGroupInputSchema = z.object({
  display_name: z.string().trim().min(1).max(60),
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)).default([]),
});
export type JoinGroupInput = z.infer<typeof JoinGroupInputSchema>;

export const AddGroupItemInputSchema = z.object({
  member_id: z.string().uuid(),
  dish_id: z.string().trim().min(1),
  qty: z.number().int().min(1).max(20).default(1),
});
export type AddGroupItemInput = z.infer<typeof AddGroupItemInputSchema>;

export { ZodError } from "zod";
