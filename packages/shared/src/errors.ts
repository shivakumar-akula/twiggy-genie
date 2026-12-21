import type { GuardrailCode } from "./guardrail-codes.js";

export class TwiggyError extends Error {
  readonly code: GuardrailCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: GuardrailCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "TwiggyError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
