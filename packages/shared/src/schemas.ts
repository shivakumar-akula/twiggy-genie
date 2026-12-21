import { z } from "zod";
import { GUARDRAIL_CODES } from "./guardrail-codes.js";

export const GuardrailCodeSchema = z.enum(GUARDRAIL_CODES);

export const DietSchema = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export type Diet = z.infer<typeof DietSchema>;

export const ApiTokenKindSchema = z.enum(["web", "eval", "mcp"]);
export type ApiTokenKind = z.infer<typeof ApiTokenKindSchema>;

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
export { ZodError } from "zod";
