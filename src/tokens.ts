import { sign, verify } from "hono/jwt";

const secret = process.env.JWT_SECRET ?? "";
if (secret.length < 32)
  throw new Error("JWT_SECRET must be set and at least 32 characters long");

const MAX_TTL_SECONDS = 900;
export const TOKEN_TTL_SECONDS = Math.min(
  Number(process.env.JWT_TTL_SECONDS) || MAX_TTL_SECONDS,
  MAX_TTL_SECONDS,
);

export const PARTNER_TOKEN_TTL_SECONDS = 30 * 24 * 3600;

export type AuthUser = { id: number; role: string; restaurantId?: number };

export function signAccessToken(user: AuthUser, ttl = TOKEN_TTL_SECONDS) {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    { sub: String(user.id), role: user.role, iat: now, exp: now + ttl },
    secret,
    "HS256",
  );
}

export function signPartnerToken(tokenId: number, restaurantId: number) {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: String(tokenId),
      role: "partner",
      restaurant_id: restaurantId,
      iat: now,
      exp: now + PARTNER_TOKEN_TTL_SECONDS,
    },
    secret,
    "HS256",
  );
}

// Pinning the algorithm rejects "alg: none" and algorithm-swap tokens.
export async function readAccessToken(token: string): Promise<AuthUser | null> {
  try {
    const payload = await verify(token, secret, "HS256");
    if (payload.role === "partner")
      return {
        id: Number(payload.sub),
        role: "partner",
        restaurantId: Number(payload.restaurant_id),
      };
    return { id: Number(payload.sub), role: String(payload.role) };
  } catch {
    return null;
  }
}
