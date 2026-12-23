import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  authenticateBearerToken,
  createEvalToken,
  getDb,
  getProfile,
  loginUser,
  signupUser,
  TwiggyError,
  updateProfile,
  type DbClient,
} from "@twiggy/core";
import {
  EvalTokenRequestSchema,
  LoginRequestSchema,
  SignupRequestSchema,
  UpdateProfileRequestSchema,
} from "@twiggy/shared";

declare module "fastify" {
  interface FastifyRequest {
    authUserId?: string;
    authTokenKind?: string;
  }
}

export interface AuthRoutesOptions {
  db?: DbClient;
}

export function extractBearerHeader(authHeader: string | undefined): string {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new TwiggyError("UNAUTHORIZED", "Missing or malformed Authorization Bearer header", 401);
  }
  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken) {
    throw new TwiggyError("UNAUTHORIZED", "Empty Bearer token", 401);
  }
  return authHeader;
}

export function createRequireAuth(resolveDb: () => DbClient) {
  return async function requireAuth(req: FastifyRequest): Promise<void> {
    const authHeader = extractBearerHeader(req.headers.authorization);
    const { userId, kind } = await authenticateBearerToken(resolveDb(), authHeader);
    req.authUserId = userId;
    req.authTokenKind = kind;
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthRoutesOptions = {},
): Promise<void> {
  const resolveDb = () => options.db ?? getDb();
  const requireAuth = createRequireAuth(resolveDb);

  app.post("/api/eval/token", async (req, reply) => {
    const input = EvalTokenRequestSchema.parse(req.body);
    const result = await createEvalToken(resolveDb(), input);
    return reply.code(201).send(result);
  });

  app.post("/api/auth/signup", async (req, reply) => {
    const input = SignupRequestSchema.parse(req.body);
    const result = await signupUser(resolveDb(), input);
    return reply.code(201).send(result);
  });

  app.post("/api/auth/login", async (req, reply) => {
    const input = LoginRequestSchema.parse(req.body);
    const result = await loginUser(resolveDb(), input);
    return reply.code(200).send(result);
  });

  app.get("/api/profile", { preHandler: requireAuth }, async (req) => {
    return getProfile(resolveDb(), req.authUserId!);
  });

  app.put("/api/profile", { preHandler: requireAuth }, async (req) => {
    const patch = UpdateProfileRequestSchema.parse(req.body);
    return updateProfile(resolveDb(), req.authUserId!, patch);
  });
}
