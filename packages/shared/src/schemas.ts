import { z } from "zod";
import { GUARDRAIL_CODES } from "./guardrail-codes.js";

export const GuardrailCodeSchema = z.enum(GUARDRAIL_CODES);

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
