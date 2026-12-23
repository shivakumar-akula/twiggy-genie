import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import {
  TwiggyError,
  type ApiTokenKind,
  type Diet,
  type EvalTokenRequest,
  type LoginRequest,
  type Profile,
  type SignupRequest,
  type UpdateProfileRequest,
} from "@twiggy/shared";
import { apiTokens, profiles, users, withDbRetry, type DbClient } from "../db/index.js";

const EVAL_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WEB_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateRawToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function toProfileDto(row: typeof profiles.$inferSelect): Profile {
  return {
    user_id: row.userId,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet as Diet,
    allergens: row.allergens,
    default_budget: row.defaultBudget,
  };
}

function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map((a) => a.toLowerCase().trim()).filter(Boolean))];
}

async function issueToken(
  db: DbClient,
  userId: string,
  kind: ApiTokenKind,
  ttlMs: number,
): Promise<string> {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.insert(apiTokens).values({
    userId,
    tokenHash,
    kind,
    expiresAt,
  });

  return rawToken;
}

export interface AuthSessionResult {
  token: string;
  user_id: string;
  profile: Profile;
}

export async function createEvalToken(
  db: DbClient,
  input: EvalTokenRequest,
): Promise<AuthSessionResult> {
  const uniqueSuffix = randomBytes(8).toString("hex");
  const email = `eval-${uniqueSuffix}@twiggy.local`;
  const passwordHash = hashPassword(randomBytes(24).toString("hex"));

  const [user] = await db
    .insert(users)
    .values({ email, passwordHash, name: "Eval User" })
    .returning();
  if (!user) throw new TwiggyError("INVALID_INPUT", "Failed to create eval user", 500);

  const [profile] = await db
    .insert(profiles)
    .values({
      userId: user.id,
      address: input.address ?? "",
      city: input.city,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      diet: input.diet,
      allergens: normalizeAllergens(input.allergens),
      defaultBudget: input.budget ?? null,
    })
    .returning();
  if (!profile) throw new TwiggyError("INVALID_INPUT", "Failed to create eval profile", 500);

  const token = await issueToken(db, user.id, "eval", EVAL_TOKEN_TTL_MS);
  return { token, user_id: user.id, profile: toProfileDto(profile) };
}

export async function signupUser(
  db: DbClient,
  input: SignupRequest,
): Promise<AuthSessionResult> {
  const email = input.email.toLowerCase();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    throw new TwiggyError("INVALID_INPUT", "Email is already registered", 409);
  }

  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: hashPassword(input.password), name: input.name })
    .returning();
  if (!user) throw new TwiggyError("INVALID_INPUT", "Failed to create user", 500);

  const [profile] = await db
    .insert(profiles)
    .values({
      userId: user.id,
      address: input.address,
      city: input.city,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      diet: input.diet,
      allergens: normalizeAllergens(input.allergens),
      defaultBudget: input.default_budget ?? null,
    })
    .returning();
  if (!profile) throw new TwiggyError("INVALID_INPUT", "Failed to create profile", 500);

  const token = await issueToken(db, user.id, "web", WEB_TOKEN_TTL_MS);
  return { token, user_id: user.id, profile: toProfileDto(profile) };
}

export async function loginUser(
  db: DbClient,
  input: LoginRequest,
): Promise<AuthSessionResult> {
  const email = input.email.toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid email or password", 401);
  }

  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, user.id)).limit(1);
  if (!profile) throw new TwiggyError("NOT_FOUND", "User profile not found", 404);

  const token = await issueToken(db, user.id, "web", WEB_TOKEN_TTL_MS);
  return { token, user_id: user.id, profile: toProfileDto(profile) };
}

export async function authenticateBearerToken(
  db: DbClient,
  authHeader: string | undefined,
): Promise<{ userId: string; kind: ApiTokenKind }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new TwiggyError("UNAUTHORIZED", "Missing or malformed Authorization Bearer header", 401);
  }
  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken) {
    throw new TwiggyError("UNAUTHORIZED", "Empty Bearer token", 401);
  }

  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const [row] = await withDbRetry(() =>
    db
      .select({ userId: apiTokens.userId, kind: apiTokens.kind })
      .from(apiTokens)
      .where(and(eq(apiTokens.tokenHash, tokenHash), gt(apiTokens.expiresAt, now)))
      .limit(1),
  );

  if (!row) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid or expired token", 401);
  }

  return { userId: row.userId, kind: row.kind as ApiTokenKind };
}

export async function getProfile(db: DbClient, userId: string): Promise<Profile> {
  const [row] = await withDbRetry(() =>
    db
      .select({ profile: profiles, name: users.name, email: users.email })
      .from(profiles)
      .innerJoin(users, eq(profiles.userId, users.id))
      .where(eq(profiles.userId, userId))
      .limit(1),
  );
  if (!row) throw new TwiggyError("NOT_FOUND", "Profile not found", 404);
  return { ...toProfileDto(row.profile), name: row.name, email: row.email };
}

export async function updateProfile(
  db: DbClient,
  userId: string,
  patch: UpdateProfileRequest,
): Promise<Profile> {
  const updates: Partial<typeof profiles.$inferInsert> = {};
  if (patch.address !== undefined) updates.address = patch.address;
  if (patch.city !== undefined) updates.city = patch.city;
  if (patch.lat !== undefined) updates.lat = patch.lat;
  if (patch.lng !== undefined) updates.lng = patch.lng;
  if (patch.diet !== undefined) updates.diet = patch.diet;
  if (patch.allergens !== undefined) updates.allergens = normalizeAllergens(patch.allergens);
  if (patch.default_budget !== undefined) updates.defaultBudget = patch.default_budget;

  if (Object.keys(updates).length === 0) return getProfile(db, userId);

  const [updated] = await db
    .update(profiles)
    .set(updates)
    .where(eq(profiles.userId, userId))
    .returning();
  if (!updated) throw new TwiggyError("NOT_FOUND", "Profile not found", 404);
  return toProfileDto(updated);
}
