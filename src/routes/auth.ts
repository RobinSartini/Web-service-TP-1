import { Hono } from "hono";
import * as q from "../queries.ts";
import { hashPassword, verifyPassword } from "../db.ts";
import { clearFailures, lockedForSeconds, recordFailure } from "../lockout.ts";
import { signAccessToken, TOKEN_TTL_SECONDS } from "../tokens.ts";
import { fail, type Env } from "../http.ts";
import { parseLogin, parseRegister } from "../validation.ts";

export const auth = new Hono<Env>();

// Unknown e-mails still pay for one scrypt, so response time does not reveal which accounts exist.
const DUMMY_HASH = hashPassword("dummy-password");

auth.post("/register", async (c) => {
  const input = parseRegister(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);

  const id = q.insertClient(
    input.firstName,
    input.email,
    input.phone,
    hashPassword(input.password),
  );
  if (!id)
    return fail(c, 409, "EMAIL_TAKEN", "Un compte existe déjà avec cet e-mail");
  const u = q.findAccount(id);
  return c.json(
    {
      id: u.id,
      firstName: u.first_name,
      email: u.email,
      role: u.role,
      createdAt: u.created_at,
    },
    201,
  );
});

// Shared by the login route and the consent page: same lockout, same timing, same logs.
export function checkCredentials(email: string, password: string, ip: string) {
  const retryAfter = lockedForSeconds(email);
  if (retryAfter) {
    console.warn(JSON.stringify({ event: "login_blocked", email, ip }));
    return { retryAfter };
  }
  const account = q.findCredentials(email);
  const valid = verifyPassword(password, account?.password_hash ?? DUMMY_HASH);
  if (!account || !valid) {
    const attempts = recordFailure(email);
    console.warn(JSON.stringify({ event: "login_failed", email, ip, attempts }));
    return {};
  }
  clearFailures(email);
  return { account };
}

auth.post("/login", async (c) => {
  const input = parseLogin(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);

  const ip = c.env?.incoming?.socket?.remoteAddress ?? "unknown";
  const { account, retryAfter } = checkCredentials(input.email, input.password, ip);
  if (retryAfter) {
    c.header("Retry-After", String(retryAfter));
    return fail(
      c,
      429,
      "TOO_MANY_LOGIN_ATTEMPTS",
      "Trop d'échecs de connexion pour ce compte, réessayez plus tard",
    );
  }
  if (!account)
    return fail(
      c,
      401,
      "INVALID_CREDENTIALS",
      "E-mail ou mot de passe incorrect",
    );

  return c.json({
    accessToken: await signAccessToken({ id: account.id, role: account.role }),
    tokenType: "Bearer",
    expiresIn: TOKEN_TTL_SECONDS,
  });
});
